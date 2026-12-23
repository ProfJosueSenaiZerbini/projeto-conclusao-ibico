// "Esqueci minha senha" e redefinição (spec 001, T033): token de 1 h e uso único, mesma resposta exista a conta ou
// não, envio em segundo plano, senha nova com 8+, página sem cache e sem token em log. Sem banco nem e-mail reais.
// Executar com: npm run test:unit
import { test, describe, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const { criarEsqueciSenha, criarFormularioRedefinicao, criarRedefinidorSenha } =
    await import('../../controllers/senhaController.js');
const { criarToken, hashDoToken } = await import('../../services/tokens.js');
const { default: authRoutes } = await import('../../routes/authRoutes.js');
const { limitarEsqueciSenha } = await import('../../middleware/limitesMiddleware.js');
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

const USUARIO = { id: 7, nome: 'Ana Souza', email: 'ana@exemplo.com', senha: 'hash-antigo' };
const UMA_HORA = 60 * 60;
const hasherFalso = { hash: async (senha) => `hash:${senha}` };

const criarRespostaFalsa = () => ({
    statusCode: 200,
    cabecalhos: {},
    status(codigo) {
        this.statusCode = codigo;
        return this;
    },
    set(nome, valor) {
        this.cabecalhos[nome.toLowerCase()] = valor;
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

const criarSessaoFalsa = () => ({
    regeneracoes: 0,
    regenerate(cb) {
        this.regeneracoes += 1;
        cb();
    }
});

// Envio falso que só termina quando o teste manda (para provar que a resposta não espera o e-mail).
const criarEnvioFalso = ({ falhar, segurar = false } = {}) => {
    const enviados = [];
    let liberar;
    const liberado = new Promise((resolve) => (liberar = resolve));
    return {
        enviados,
        liberar,
        iniciados: 0,
        enviarEmail: async function (mensagem) {
            envio.iniciados += 1;
            if (segurar) await liberado;
            if (falhar) throw falhar(mensagem);
            enviados.push(mensagem);
        }
    };
};
let envio;

const capturarLog = () => {
    const linhas = [];
    const originais = { error: console.error, warn: console.warn, log: console.log };
    for (const nivel of Object.keys(originais)) console[nivel] = (...args) => linhas.push(args.map(String).join(' '));
    return { linhas, restaurar: () => Object.assign(console, originais) };
};

const proximosTicks = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

const tokenDoLink = (texto) => /redefinir-senha\?token=([0-9a-f]{64})/.exec(texto)?.[1];

const pedirRedefinicao = async (banco, email, extra = {}) => {
    const res = criarRespostaFalsa();
    await criarEsqueciSenha(banco, { enviarEmail: envio.enviarEmail, ...extra })({ body: { email } }, res);
    await proximosTicks();
    return res;
};

describe('POST /esqueci-senha', () => {
    beforeEach(() => {
        envio = criarEnvioFalso();
    });

    test('conta existente: manda link com token de 1 h (só o hash no banco) para o APP_URL', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const res = await pedirRedefinicao(banco, 'Ana@Exemplo.com');

        assert.equal(res.statusCode, 200);
        assert.equal(res.view, 'esqueciSenha');
        assert.equal(res.dados.estado, 'enviado');
        assert.equal(envio.enviados.length, 1);
        assert.equal(envio.enviados[0].para, 'ana@exemplo.com');

        const token = tokenDoLink(envio.enviados[0].texto);
        assert.ok(token, 'o e-mail tem o link com o token');
        assert.match(envio.enviados[0].texto, /^.*https:\/\/ibico\.exemplo\.com\/redefinir-senha\?token=/m);
        assert.doesNotMatch(envio.enviados[0].texto, /ibico\.exemplo\.com\/confirmar-email/);

        const [linha] = banco.linhas;
        assert.equal(linha.tipo, 'redefinir_senha');
        assert.equal(linha.usuario_id, USUARIO.id);
        assert.equal(linha.hash_token, hashDoToken(token));
        assert.notEqual(linha.hash_token, token);
        assert.equal(linha.expira_em, banco.agora + UMA_HORA * 1000);
    });

    test('mesma resposta para e-mail sem conta, e nada é enviado nem gravado', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const existente = await pedirRedefinicao(banco, 'ana@exemplo.com');
        const inexistente = await pedirRedefinicao(banco, 'ninguem@exemplo.com');

        assert.equal(inexistente.statusCode, existente.statusCode);
        assert.equal(inexistente.view, existente.view);
        assert.deepEqual(inexistente.dados, existente.dados);
        assert.equal(envio.enviados.length, 1, 'só a conta real recebe e-mail');
        assert.equal(banco.linhas.length, 1);
    });

    test('falha no envio: mesma resposta e só o código no log (nunca o link)', async () => {
        envio = criarEnvioFalso({
            falhar: (mensagem) => Object.assign(new Error(`SMTP caiu: ${mensagem.texto}`), { code: 'ECONNREFUSED' })
        });
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const log = capturarLog();
        let res;
        try {
            res = await pedirRedefinicao(banco, 'ana@exemplo.com');
        } finally {
            log.restaurar();
        }
        assert.equal(res.statusCode, 200);
        assert.equal(res.dados.estado, 'enviado');
        const tudo = log.linhas.join('\n');
        assert.match(tudo, /ECONNREFUSED/);
        assert.doesNotMatch(tudo, /[0-9a-f]{64}/);
        assert.doesNotMatch(tudo, /redefinir-senha/);
    });

    test('responde ANTES de o envio terminar, igual para conta existente e inexistente', async () => {
        envio = criarEnvioFalso({ segurar: true });
        const banco = criarBancoFalso({ usuarios: [USUARIO] });

        const res = criarRespostaFalsa();
        const tratador = criarEsqueciSenha(banco, { enviarEmail: envio.enviarEmail });
        await tratador({ body: { email: 'ana@exemplo.com' } }, res);
        assert.equal(res.dados.estado, 'enviado', 'respondeu com o envio ainda parado');

        const outra = criarRespostaFalsa();
        await tratador({ body: { email: 'ninguem@exemplo.com' } }, outra);
        assert.deepEqual(outra.dados, res.dados);

        await proximosTicks();
        assert.equal(envio.iniciados, 1, 'o envio começou em segundo plano');
        assert.equal(envio.enviados.length, 0, 'e ainda não terminou');
        envio.liberar();
        await proximosTicks();
        assert.equal(envio.enviados.length, 1);
    });

    test('pedir de novo troca o link anterior', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        await pedirRedefinicao(banco, 'ana@exemplo.com');
        await pedirRedefinicao(banco, 'ana@exemplo.com');
        const [primeiro, segundo] = banco.linhas;
        assert.notEqual(primeiro.usado_em, null, 'o primeiro link deixou de valer');
        assert.equal(segundo.usado_em, null);
    });

    test('e-mail com formato inválido: pede um e-mail válido, sem consultar o banco', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const res = await pedirRedefinicao(banco, 'isto-nao-e-email');
        assert.equal(res.statusCode, 400);
        assert.match(res.dados.erro, /e-mail válido/);
        assert.equal(banco.consultas.length, 0);
    });

    test('a rota tem o limitador de pedidos (3 a cada 15 min)', () => {
        const camada = authRoutes.stack.find((l) => l.route?.path === '/esqueci-senha' && l.route.methods.post);
        assert.ok(camada, 'POST /esqueci-senha existe');
        assert.ok(camada.route.stack.some((l) => l.handle === limitarEsqueciSenha));
    });
});

describe('GET /redefinir-senha', () => {
    const abrir = async (banco, token) => {
        const res = criarRespostaFalsa();
        await criarFormularioRedefinicao(banco)({ query: { token } }, res);
        return res;
    };

    test('token válido: mostra o formulário (sem gastar o token) e a página não vai para o cache', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        const res = await abrir(banco, token);

        assert.equal(res.view, 'redefinirSenha');
        assert.equal(res.dados.estado, 'formulario');
        assert.equal(res.dados.token, token);
        assert.equal(res.cabecalhos['cache-control'], 'no-store');
        assert.equal(banco.linhas[0].usado_em, null, 'abrir a página não gasta o token');
    });

    test('token inventado, de outro tipo, vencido ou usado: 400 sem formulário e sem eco do token', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const confirmacao = await criarToken(banco, USUARIO.id, 'confirmar_email', UMA_HORA);
        const vencido = await criarToken(banco, USUARIO.id, 'redefinir_senha', 60);
        banco.agora += 2 * 60 * 1000;
        const usado = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        banco.linhas.find((l) => l.hash_token === hashDoToken(usado)).usado_em = banco.agora;

        const casos = [
            ['a'.repeat(64), 'invalido'],
            ['curto', 'invalido'],
            [undefined, 'invalido'],
            [confirmacao, 'invalido'],
            [vencido, 'vencido'],
            [usado, 'usado']
        ];
        for (const [token, motivo] of casos) {
            const res = await abrir(banco, token);
            assert.equal(res.statusCode, 400, `${motivo}`);
            assert.equal(res.dados.estado, motivo);
            assert.equal(res.dados.token, undefined, 'a página de erro não devolve o token');
            assert.equal(res.cabecalhos['cache-control'], 'no-store');
        }
    });
});

describe('POST /redefinir-senha', () => {
    beforeEach(() => {
        envio = criarEnvioFalso();
    });

    const redefinir = async (banco, corpo, { limitador, sessao = criarSessaoFalsa(), ip = '1.1.1.1' } = {}) => {
        const res = criarRespostaFalsa();
        await criarRedefinidorSenha(banco, hasherFalso, {
            limitador: limitador || { limpar: async () => {} },
            enviarEmail: envio.enviarEmail
        })({ body: corpo, session: sessao, ip }, res);
        await proximosTicks();
        return res;
    };
    const corpo = (token, senha = 'senhaNova1') => ({ token, senha, confirmarSenha: senha });

    test('grava o hash da senha nova, gasta o token e mostra "senha alterada"', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        const res = await redefinir(banco, corpo(token));

        assert.equal(res.statusCode, 200);
        assert.equal(res.dados.estado, 'redefinida');
        assert.equal(res.cabecalhos['cache-control'], 'no-store');
        assert.equal(banco.usuarios[0].senha, 'hash:senhaNova1');
        assert.notEqual(banco.linhas[0].usado_em, null);
    });

    test('uso único: o mesmo link não vale duas vezes', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        await redefinir(banco, corpo(token, 'primeiraNova1'));
        const segunda = await redefinir(banco, corpo(token, 'segundaNova22'));

        assert.equal(segunda.statusCode, 400);
        assert.equal(segunda.dados.estado, 'usado');
        assert.equal(banco.usuarios[0].senha, 'hash:primeiraNova1');
    });

    test('token vencido (1 h) é recusado e a senha não muda', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        banco.agora += UMA_HORA * 1000 + 1000;
        const res = await redefinir(banco, corpo(token));

        assert.equal(res.statusCode, 400);
        assert.equal(res.dados.estado, 'vencido');
        assert.equal(banco.usuarios[0].senha, 'hash-antigo');
    });

    test('token de confirmação de e-mail não redefine senha', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'confirmar_email', 24 * UMA_HORA);
        const res = await redefinir(banco, corpo(token));
        assert.equal(res.statusCode, 400);
        assert.equal(banco.usuarios[0].senha, 'hash-antigo');
    });

    test('senha com menos de 8 ou confirmação diferente: 400 no formulário e o token continua valendo', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);

        const curta = await redefinir(banco, corpo(token, 'abcdefg'));
        assert.equal(curta.statusCode, 400);
        assert.equal(curta.dados.estado, 'formulario');
        assert.match(curta.dados.erro, /ao menos 8 caracteres/);

        const diferente = await redefinir(banco, { token, senha: 'senhaNova1', confirmarSenha: 'senhaNova2' });
        assert.equal(diferente.statusCode, 400);
        assert.match(diferente.dados.erro, /não coincidem/);

        assert.equal(banco.linhas[0].usado_em, null, 'o token não foi gasto');
        assert.equal(banco.usuarios[0].senha, 'hash-antigo');

        const certa = await redefinir(banco, corpo(token));
        assert.equal(certa.dados.estado, 'redefinida', 'depois de corrigir, o mesmo link funciona');
    });

    test('falha ao gravar: nada muda e o token não é gasto', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        banco.falharNoCommit = true;
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        const log = capturarLog();
        let res;
        try {
            res = await redefinir(banco, corpo(token));
        } finally {
            log.restaurar();
        }
        assert.equal(res.statusCode, 500);
        assert.equal(banco.usuarios[0].senha, 'hash-antigo');
        assert.equal(banco.linhas[0].usado_em, null);
        assert.equal(res.cabecalhos['cache-control'], 'no-store');
    });

    test('conta que nunca confirmou o e-mail passa a ficar confirmada (recebeu o link)', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        await redefinir(banco, corpo(token));
        assert.equal(banco.usuarios[0].email_confirmado_em, banco.agora);
    });

    test('limpa o bloqueio de login da conta no IP atual', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        const limpas = [];
        const { chaveTentativaLogin } = await import('../../services/limiteTentativas.js');
        await redefinir(banco, corpo(token), {
            limitador: { limpar: async (chave) => limpas.push(chave) },
            ip: '9.8.7.6'
        });
        assert.deepEqual(limpas, [chaveTentativaLogin('9.8.7.6', USUARIO.email)]);
    });

    test('avisa por e-mail que a senha mudou, sem link e sem a senha; falha no aviso só vai ao log', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        await redefinir(banco, corpo(token));

        assert.equal(envio.enviados.length, 1);
        const [aviso] = envio.enviados;
        assert.equal(aviso.para, USUARIO.email);
        assert.equal(aviso.assunto, 'Sua senha do iBico foi alterada');
        assert.doesNotMatch(aviso.texto, /https?:\/\//);
        assert.doesNotMatch(aviso.texto, /senhaNova1/);
        assert.doesNotMatch(aviso.texto, /redefinir/i);

        envio = criarEnvioFalso({ falhar: () => Object.assign(new Error('SMTP fora'), { code: 'ETIMEDOUT' }) });
        const outro = criarBancoFalso({ usuarios: [USUARIO] });
        const novo = await criarToken(outro, USUARIO.id, 'redefinir_senha', UMA_HORA);
        const log = capturarLog();
        let res;
        try {
            res = await redefinir(outro, corpo(novo));
        } finally {
            log.restaurar();
        }
        assert.equal(res.dados.estado, 'redefinida', 'a troca vale mesmo sem o aviso');
        assert.match(log.linhas.join('\n'), /ETIMEDOUT/);
    });

    test('o token nunca aparece em log nem em mensagem de erro', async () => {
        const banco = criarBancoFalso({ usuarios: [USUARIO] });
        const token = await criarToken(banco, USUARIO.id, 'redefinir_senha', UMA_HORA);
        banco.falharNoCommit = true;
        const log = capturarLog();
        let res;
        try {
            res = await redefinir(banco, corpo(token));
        } finally {
            log.restaurar();
        }
        assert.doesNotMatch(log.linhas.join('\n'), new RegExp(token));
        assert.doesNotMatch(JSON.stringify(res.dados), new RegExp(token));
    });
});
