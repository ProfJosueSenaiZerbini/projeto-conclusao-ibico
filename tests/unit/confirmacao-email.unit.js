// Confirmação de e-mail do cadastro (spec 001, T028): o cadastro gera o token e manda o link, /confirmar-email gasta o
// token, "reenviar" troca o link, e o aviso aparece só para quem ainda não confirmou. Sem banco real nem e-mail real.
// Executar com: npm run test:unit
import { test, describe, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// A pool do MariaDB é criada ao importar os controllers: apontamos para uma porta fechada.
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const { criarCadastradorUsuario } = await import('../../controllers/authController.js');
const { criarConfirmadorEmail, criarReenviadorConfirmacao } =
    await import('../../controllers/emailConfirmacaoController.js');
const { criarToken, consumirToken, DURACAO_CONFIRMAR_EMAIL_SEGUNDOS } = await import('../../services/tokens.js');
const { EmailNaoConfiguradoError } = await import('../../services/email.js');
const { criarCarregadorDadosDaSessao } = await import('../../middleware/sessaoMiddleware.js');
const { limitarReenvio } = await import('../../middleware/limitesMiddleware.js');
const { requireAuth } = await import('../../middleware/authMiddleware.js');
const { default: authRoutes } = await import('../../routes/authRoutes.js');
const { default: pool } = await import('../../config/database.js');
const { criarBancoFalso } = await import('./suporte/bancoTokensFalso.js');

after(async () => {
    await pool.end().catch(() => {});
});

const APP_URL_ANTES = process.env.APP_URL;
beforeEach(() => {
    process.env.APP_URL = 'https://ibico.exemplo.com';
});
afterEach(() => {
    if (APP_URL_ANTES === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = APP_URL_ANTES;
});

const hasherFalso = { genSalt: async () => 'salt', hash: async () => 'hash-falso' };

const criarRespostaFalsa = () => ({
    statusCode: 200,
    status(codigo) {
        this.statusCode = codigo;
        return this;
    },
    render(view, dados) {
        this.view = view;
        this.dados = dados;
        return this;
    },
    redirect(url) {
        this.redirecionadoPara = url;
        return this;
    }
});

const corpoCadastro = (extra = {}) => ({
    nome: 'Maria Teste',
    email: 'maria@exemplo.com',
    cpf: '52998224725',
    idade: '30',
    senha: '12345678',
    confirmarSenha: '12345678',
    tipoPerfil: 'trabalhador',
    termos: 'on',
    maiorIdade: 'true',
    ...extra
});

// Serviços de e-mail falsos: guardam o que seria enviado.
const criarEnvioFalso = ({ falhar } = {}) => {
    const enviados = [];
    return {
        enviados,
        enviarEmail: async (mensagem) => {
            if (falhar) throw falhar(mensagem);
            enviados.push(mensagem);
        }
    };
};

// Captura console.error/warn para conferir que o token nunca vai para o log.
const capturarLog = () => {
    const linhas = [];
    const originais = { error: console.error, warn: console.warn, log: console.log };
    for (const nivel of Object.keys(originais)) console[nivel] = (...args) => linhas.push(args.map(String).join(' '));
    return {
        linhas,
        restaurar: () => Object.assign(console, originais)
    };
};

const tokenDoLink = (texto) => /confirmar-email\?token=([0-9a-f]{64})/.exec(texto)?.[1];

describe('cadastro gera o token e manda o link', () => {
    test('token de 24 h no banco (só o hash) e e-mail com link do APP_URL', async () => {
        const banco = criarBancoFalso();
        const envio = criarEnvioFalso();
        const res = criarRespostaFalsa();

        await criarCadastradorUsuario(banco, hasherFalso, { enviarEmail: envio.enviarEmail })(
            { body: corpoCadastro() },
            res
        );

        assert.equal(res.redirecionadoPara, '/login');
        assert.equal(banco.usuarios.length, 1);
        assert.equal(banco.usuarios[0].email_confirmado_em, null, 'nasce sem confirmar');

        assert.equal(envio.enviados.length, 1);
        const [email] = envio.enviados;
        assert.equal(email.para, 'maria@exemplo.com');
        const token = tokenDoLink(email.texto);
        assert.ok(token, 'o texto traz o link com o token');
        assert.ok(email.texto.includes(`https://ibico.exemplo.com/confirmar-email?token=${token}`));

        const [linha] = banco.linhas;
        assert.equal(linha.tipo, 'confirmar_email');
        assert.equal(linha.usuario_id, banco.usuarios[0].id);
        assert.equal(linha.expira_em - banco.agora, DURACAO_CONFIRMAR_EMAIL_SEGUNDOS * 1000);
        assert.notEqual(linha.hash_token, token);
    });

    test('o link nunca usa o cabeçalho Host do pedido', async () => {
        const banco = criarBancoFalso();
        const envio = criarEnvioFalso();

        await criarCadastradorUsuario(banco, hasherFalso, { enviarEmail: envio.enviarEmail })(
            {
                body: corpoCadastro(),
                headers: { host: 'site-do-golpista.example', 'x-forwarded-host': 'site-do-golpista.example' },
                hostname: 'site-do-golpista.example',
                get: () => 'site-do-golpista.example'
            },
            criarRespostaFalsa()
        );

        const { texto } = envio.enviados[0];
        assert.ok(!texto.includes('golpista'));
        assert.ok(texto.includes('https://ibico.exemplo.com/confirmar-email?token='));
    });

    test('sem APP_URL o link usa http://localhost:3000', async () => {
        delete process.env.APP_URL;
        const envio = criarEnvioFalso();
        await criarCadastradorUsuario(criarBancoFalso(), hasherFalso, { enviarEmail: envio.enviarEmail })(
            { body: corpoCadastro() },
            criarRespostaFalsa()
        );
        assert.ok(envio.enviados[0].texto.includes('http://localhost:3000/confirmar-email?token='));
    });

    test('SMTP não configurado: o cadastro termina, o erro é registrado e o token não vai para o log', async () => {
        const banco = criarBancoFalso();
        const log = capturarLog();
        const res = criarRespostaFalsa();
        try {
            await criarCadastradorUsuario(banco, hasherFalso, {
                enviarEmail: async () => {
                    throw new EmailNaoConfiguradoError();
                }
            })({ body: corpoCadastro() }, res);
        } finally {
            log.restaurar();
        }

        assert.equal(res.redirecionadoPara, '/login');
        assert.equal(banco.usuarios.length, 1, 'a conta foi criada');
        assert.ok(
            log.linhas.some((l) => l.includes('EMAIL_NAO_CONFIGURADO')),
            'o erro foi registrado'
        );
        assert.ok(!log.linhas.some((l) => /[0-9a-f]{64}/.test(l)), 'nenhum token no log');
    });

    test('falha do provedor cujo erro traz o texto do e-mail: o log ainda não mostra o token', async () => {
        const banco = criarBancoFalso();
        const log = capturarLog();
        const res = criarRespostaFalsa();
        try {
            await criarCadastradorUsuario(banco, hasherFalso, {
                enviarEmail: async (mensagem) => {
                    throw Object.assign(new Error(`rejeitado: ${mensagem.texto}`), { code: 'EMESSAGE' });
                }
            })({ body: corpoCadastro() }, res);
        } finally {
            log.restaurar();
        }

        assert.equal(res.redirecionadoPara, '/login');
        assert.ok(log.linhas.some((l) => l.includes('EMESSAGE')));
        assert.ok(!log.linhas.some((l) => /[0-9a-f]{64}/.test(l) || l.includes('confirmar-email')));
    });

    test('falha ao criar o token também não derruba o cadastro', async () => {
        const banco = criarBancoFalso();
        const consultar = banco.query;
        banco.query = async (sql, params) => {
            if (/INSERT INTO tokens_usuario/i.test(sql)) throw new Error('banco caiu');
            return consultar(sql, params);
        };
        const envio = criarEnvioFalso();
        const log = capturarLog();
        const res = criarRespostaFalsa();
        try {
            await criarCadastradorUsuario(banco, hasherFalso, { enviarEmail: envio.enviarEmail })(
                { body: corpoCadastro() },
                res
            );
        } finally {
            log.restaurar();
        }

        assert.equal(res.redirecionadoPara, '/login');
        assert.equal(envio.enviados.length, 0);
    });
});

// Cria uma conta pendente com um token de confirmação já gerado. Devolve { banco, token, usuario }.
const contaPendente = async ({ confirmada = false, segundos = 3600 } = {}) => {
    const banco = criarBancoFalso({
        usuarios: [{ id: 7, nome: 'Ana Souza', email: 'ana@exemplo.com', email_confirmado_em: confirmada ? 1 : null }]
    });
    const token = await criarToken(banco, 7, 'confirmar_email', segundos);
    return { banco, token };
};

describe('GET /confirmar-email', () => {
    const abrir = async (banco, token) => {
        const res = criarRespostaFalsa();
        await criarConfirmadorEmail(banco)({ query: { token }, session: {} }, res);
        return res;
    };

    test('token válido: confirma o e-mail e gasta o token (os dois juntos)', async () => {
        const { banco, token } = await contaPendente();
        const res = await abrir(banco, token);

        assert.equal(res.statusCode, 200);
        assert.equal(res.view, 'confirmarEmail');
        assert.equal(res.dados.estado, 'confirmado');
        assert.notEqual(banco.usuarios[0].email_confirmado_em, null);
        assert.notEqual(banco.linhas[0].usado_em, null);
    });

    test('abrir o mesmo link duas vezes: "e-mail já confirmado", sem erro', async () => {
        const { banco, token } = await contaPendente();
        await abrir(banco, token);
        const segunda = await abrir(banco, token);

        assert.equal(segunda.statusCode, 200);
        assert.equal(segunda.dados.estado, 'ja_confirmado');
    });

    test('token vencido (relógio do banco): avisa e não confirma', async () => {
        const { banco, token } = await contaPendente({ segundos: 60 });
        banco.agora += 61 * 1000;
        const res = await abrir(banco, token);

        assert.equal(res.statusCode, 400);
        assert.equal(res.dados.estado, 'vencido');
        assert.equal(banco.usuarios[0].email_confirmado_em, null);
    });

    test('token inválido, ausente ou de outro tipo: mensagem clara, nada muda', async () => {
        const { banco } = await contaPendente();
        const deSenha = await criarToken(banco, 7, 'redefinir_senha', 3600);

        for (const token of [undefined, '', 'lixo', 'f'.repeat(64), ['a', 'b'], { a: 1 }, deSenha]) {
            const res = await abrir(banco, token);
            assert.equal(res.statusCode, 400, JSON.stringify(token));
            assert.equal(res.dados.estado, 'invalido');
        }
        assert.equal(banco.usuarios[0].email_confirmado_em, null);
        assert.equal(
            (await consumirToken(banco, deSenha, 'redefinir_senha')).ok,
            true,
            'o token de senha segue valendo'
        );
    });

    test('falha ao gravar a conta: tudo desfeito, o link continua valendo', async () => {
        const { banco, token } = await contaPendente();
        banco.falharAoConfirmarUsuario = true;
        const log = capturarLog();
        let res;
        try {
            res = await abrir(banco, token);
        } finally {
            log.restaurar();
        }

        assert.equal(res.statusCode, 500);
        assert.equal(res.dados.estado, 'erro');
        assert.equal(banco.usuarios[0].email_confirmado_em, null);
        assert.equal(banco.linhas[0].usado_em, null, 'sem token usado com conta não confirmada');
        assert.ok(!log.linhas.some((l) => l.includes(token)));
    });
});

describe('POST /reenviar-confirmacao', () => {
    const reenviar = async (banco, envio, session = { usuario: { id: 7 } }) => {
        const res = criarRespostaFalsa();
        await criarReenviadorConfirmacao(banco, { enviarEmail: envio.enviarEmail })(
            { session, get: () => undefined },
            res
        );
        return res;
    };

    test('sem login: manda para o /login e não grava nem envia nada', async () => {
        const { banco } = await contaPendente();
        const envio = criarEnvioFalso();
        const antes = banco.linhas.length;
        const res = await reenviar(banco, envio, {});

        assert.equal(res.redirecionadoPara, '/login');
        assert.equal(banco.linhas.length, antes);
        assert.equal(envio.enviados.length, 0);
    });

    test('invalida o link anterior e manda um novo', async () => {
        const { banco, token: antigo } = await contaPendente();
        const envio = criarEnvioFalso();
        const res = await reenviar(banco, envio);

        assert.equal(res.statusCode, 200);
        assert.equal(res.dados.estado, 'reenviado');
        assert.equal(envio.enviados.length, 1);
        assert.equal(envio.enviados[0].para, 'ana@exemplo.com');

        const novo = tokenDoLink(envio.enviados[0].texto);
        assert.ok(novo && novo !== antigo);
        assert.equal((await consumirToken(banco, antigo, 'confirmar_email')).motivo, 'usado', 'o antigo morreu');
        assert.equal((await consumirToken(banco, novo, 'confirmar_email')).ok, true);
    });

    test('conta já confirmada: não cria token nem envia', async () => {
        const { banco } = await contaPendente({ confirmada: true });
        const envio = criarEnvioFalso();
        const antes = banco.linhas.length;
        const res = await reenviar(banco, envio);

        assert.equal(res.dados.estado, 'ja_confirmado');
        assert.equal(banco.linhas.length, antes);
        assert.equal(envio.enviados.length, 0);
    });

    test('falha no envio: aviso claro, o erro é registrado sem o token', async () => {
        const { banco } = await contaPendente();
        const envio = criarEnvioFalso({
            falhar: (mensagem) => Object.assign(new Error(`falhou: ${mensagem.texto}`), { code: 'ECONNECTION' })
        });
        const log = capturarLog();
        let res;
        try {
            res = await reenviar(banco, envio);
        } finally {
            log.restaurar();
        }

        assert.equal(res.statusCode, 503);
        assert.equal(res.dados.estado, 'envio_falhou');
        assert.ok(log.linhas.some((l) => l.includes('ECONNECTION')));
        assert.ok(!log.linhas.some((l) => /[0-9a-f]{64}/.test(l)));
    });

    test('a rota exige login e passa pelo limite de reenvio', () => {
        const camada = authRoutes.stack.find((c) => c.route?.path === '/reenviar-confirmacao' && c.route.methods.post);
        assert.ok(camada, 'POST /reenviar-confirmacao existe');
        const passos = camada.route.stack.map((c) => c.handle);
        assert.ok(passos.includes(limitarReenvio), 'limitarReenvio');
        assert.ok(passos.includes(requireAuth), 'requireAuth');
        assert.ok(authRoutes.stack.some((c) => c.route?.path === '/confirmar-email' && c.route.methods.get));
    });
});

describe('aviso de e-mail pendente (res.locals.emailPendente)', () => {
    const rodar = async (linha) => {
        const banco = { query: async () => [{ saldo_simulado: '10.00', senha: 'x', ...linha }] };
        const session = { usuario: { id: 7, saldo_simulado: 10 }, versaoSenha: undefined };
        const res = { locals: {} };
        const { versaoDaSenha } = await import('../../services/sessaoService.js');
        session.versaoSenha = versaoDaSenha('x');
        await criarCarregadorDadosDaSessao(banco)({ method: 'GET', path: '/x', headers: {}, session }, res, () => {});
        return res.locals;
    };

    test('aparece só quando email_confirmado_em é NULL', async () => {
        assert.equal((await rodar({ email_confirmado_em: null })).emailPendente, true);
        assert.equal((await rodar({ email_confirmado_em: new Date() })).emailPendente, false);
    });

    test('sem a coluna na consulta, não incomoda ninguém', async () => {
        assert.equal((await rodar({})).emailPendente, false);
    });
});
