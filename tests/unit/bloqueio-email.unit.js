// Sem e-mail confirmado não publica bico nem se candidata (spec 001, T029, princípio I: a regra vale no controller,
// não só na tela). Sem banco real: o banco e a consulta de CEP são falsos. Executar com: npm run test:unit
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ejs from 'ejs';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { criarCadastradorBico, criarCandidatadorAoBico } = await import('../../controllers/bicoController.js');
const { emailConfirmado, MENSAGEM_PUBLICAR_SEM_EMAIL, MENSAGEM_CANDIDATAR_SEM_EMAIL } =
    await import('../../services/emailConfirmado.js');
const { default: pool } = await import('../../config/database.js');

after(async () => {
    await pool.end().catch(() => {});
});

const ENDERECO = {
    cep: '01310100',
    logradouro: 'Avenida Paulista',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    uf: 'SP'
};
const AGORA = new Date('2026-11-18T02:30:00Z');
const corpoBico = () => ({
    titulo: 'Montagem de móveis',
    descricao: 'Montar dois armários e uma cama.',
    valor: '150.00',
    data_servico: '2026-11-20',
    horario: '09:00',
    cep: '01310-100',
    numero: '1578'
});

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
    send(texto) {
        this.corpo = texto;
        return this;
    },
    redirect(url) {
        this.redirecionadoPara = url;
        return this;
    }
});

// Banco falso: responde à consulta de e-mail e guarda o resto. `confirmado` vale para o usuário 1.
const criarBanco = ({ confirmado, falharNaConsulta = false }) => {
    const executadas = [];
    const banco = {
        executadas,
        conexoesPedidas: 0,
        query: async (sql, params = []) => {
            executadas.push({ sql, params });
            if (/FROM usuarios WHERE id/i.test(sql)) {
                if (falharNaConsulta) throw new Error('banco fora do ar');
                return [{ email_confirmado_em: confirmado ? new Date() : null }];
            }
            return { affectedRows: 1 };
        },
        getConnection: async () => {
            banco.conexoesPedidas += 1;
            return {
                query: async (sql, params = []) => {
                    executadas.push({ sql, params });
                    if (/FROM bicos/i.test(sql)) return [{ id: 5 }];
                    return { insertId: 9, affectedRows: 1 };
                },
                beginTransaction: async () => {},
                commit: async () => {},
                rollback: async () => {},
                release: () => {}
            };
        }
    };
    return banco;
};

const insercoesDeBico = (banco) => banco.executadas.filter((c) => /INSERT INTO bicos/i.test(c.sql));
const insercoesDeCandidatura = (banco) => banco.executadas.filter((c) => /INSERT INTO candidaturas/i.test(c.sql));

describe('emailConfirmado', () => {
    test('lê do banco: confirmado, pendente e conta que não existe', async () => {
        assert.equal(await emailConfirmado(criarBanco({ confirmado: true }), 1), true);
        assert.equal(await emailConfirmado(criarBanco({ confirmado: false }), 1), false);
        assert.equal(await emailConfirmado({ query: async () => [] }, 1), false);
    });
});

describe('publicar bico', () => {
    const publicar = async (banco, sessao = { usuario: { id: 1, tipo_perfil: 'contratante' } }) => {
        const chamadasCep = [];
        const res = criarRespostaFalsa();
        await criarCadastradorBico(
            banco,
            async (cep) => {
                chamadasCep.push(cep);
                return ENDERECO;
            },
            () => AGORA
        )({ body: corpoBico(), session: sessao }, res);
        return { res, chamadasCep };
    };

    test('e-mail não confirmado: 403 com mensagem em português e botão "reenviar", nada é gravado', async () => {
        const banco = criarBanco({ confirmado: false });
        const { res, chamadasCep } = await publicar(banco);

        assert.equal(res.statusCode, 403);
        assert.equal(res.view, 'contratante/publicarBico');
        assert.equal(res.dados.erro, MENSAGEM_PUBLICAR_SEM_EMAIL);
        assert.match(res.dados.erro, /e-mail/);
        assert.equal(res.dados.reenviarEmail, true);
        assert.equal(insercoesDeBico(banco).length, 0);
        assert.equal(chamadasCep.length, 0, 'nem consulta o CEP');
    });

    test('vale mesmo que a sessão diga outra coisa: a regra olha o banco', async () => {
        const banco = criarBanco({ confirmado: false });
        const { res } = await publicar(banco, {
            usuario: { id: 1, tipo_perfil: 'contratante', email_confirmado_em: '2026-01-01' }
        });
        assert.equal(res.statusCode, 403);
        assert.equal(insercoesDeBico(banco).length, 0);
    });

    test('e-mail confirmado: publica normalmente', async () => {
        const banco = criarBanco({ confirmado: true });
        const { res } = await publicar(banco);

        assert.equal(res.redirecionadoPara, '/homeContratante');
        assert.equal(insercoesDeBico(banco).length, 1);
    });

    test('falha ao conferir o e-mail: 500 e nada é gravado (na dúvida, não publica)', async () => {
        const banco = criarBanco({ confirmado: true, falharNaConsulta: true });
        const { res } = await publicar(banco);

        assert.equal(res.statusCode, 500);
        assert.equal(insercoesDeBico(banco).length, 0);
    });
});

describe('candidatar-se', () => {
    const candidatar = async (banco) => {
        const res = criarRespostaFalsa();
        await criarCandidatadorAoBico(banco)(
            { body: { bico_id: '5', mensagem: 'Tenho interesse.' }, session: { usuario: { id: 1 } } },
            res
        );
        return res;
    };

    test('e-mail não confirmado: 403 com mensagem em português e botão "reenviar", nada é gravado', async () => {
        const banco = criarBanco({ confirmado: false });
        const res = await candidatar(banco);

        assert.equal(res.statusCode, 403);
        assert.equal(res.view, 'confirmarEmail');
        assert.equal(res.dados.estado, 'bloqueado');
        assert.equal(res.dados.mensagem, MENSAGEM_CANDIDATAR_SEM_EMAIL);
        assert.equal(banco.conexoesPedidas, 0, 'nem abre transação');
        assert.equal(insercoesDeCandidatura(banco).length, 0);
    });

    test('e-mail confirmado: candidata normalmente', async () => {
        const banco = criarBanco({ confirmado: true });
        const res = await candidatar(banco);

        assert.equal(res.redirecionadoPara, '/hometrabalhador');
        assert.equal(insercoesDeCandidatura(banco).length, 1);
    });

    test('falha ao conferir o e-mail: 500 e nada é gravado', async () => {
        const banco = criarBanco({ confirmado: true, falharNaConsulta: true });
        const res = await candidatar(banco);

        assert.equal(res.statusCode, 500);
        assert.equal(insercoesDeCandidatura(banco).length, 0);
    });

    test('sem login continua indo para o /login, sem consultar o banco', async () => {
        const banco = criarBanco({ confirmado: true });
        const res = criarRespostaFalsa();
        await criarCandidatadorAoBico(banco)({ body: { bico_id: '5' }, session: {} }, res);

        assert.equal(res.redirecionadoPara, '/login');
        assert.equal(banco.executadas.length, 0);
    });
});

describe('telas com o botão "reenviar"', () => {
    const renderizar = (arquivo, dados) =>
        ejs.renderFile(path.join(RAIZ, 'views', arquivo), { csrfToken: 'token-de-teste', ...dados });

    test('o alerta com reenviar traz o formulário POST /reenviar-confirmacao com o token CSRF', async () => {
        const html = await renderizar('Partials/alerta.ejs', {
            alerta: { tipo: 'erro', mensagem: MENSAGEM_PUBLICAR_SEM_EMAIL, reenviar: true },
            area: 'contratante'
        });
        assert.match(html, /action="\/reenviar-confirmacao"/);
        assert.match(html, /method="POST"/i);
        assert.match(html, /name="_csrf" value="token-de-teste"/);
        assert.match(html, /Reenviar e-mail de confirmação/);
    });

    test('o alerta comum não tem o botão', async () => {
        const html = await renderizar('Partials/alerta.ejs', {
            alerta: { mensagem: 'Erro qualquer' },
            area: 'contratante'
        });
        assert.ok(!html.includes('reenviar-confirmacao'));
    });

    test('a faixa de aviso tem uma variante por área e o botão é um form POST com CSRF', async () => {
        for (const area of ['contratante', 'trabalhador']) {
            const html = await renderizar('Partials/avisoEmail.ejs', { emailPendente: true, area });
            assert.match(html, new RegExp(`class="aviso-email aviso-email--${area}"`));
            assert.match(html, /action="\/reenviar-confirmacao"/);
            assert.match(html, /method="POST"/i);
            assert.match(html, /name="_csrf" value="token-de-teste"/);
            assert.match(html, /Reenviar e-mail de confirmação/);
        }
    });

    test('a faixa de aviso não aparece para quem já confirmou (nem sem a variável)', async () => {
        for (const dados of [{ emailPendente: false, area: 'contratante' }, { area: 'trabalhador' }]) {
            const html = await renderizar('Partials/avisoEmail.ejs', dados);
            assert.ok(!html.includes('aviso-email'), JSON.stringify(dados));
        }
    });

    test('a página do bloqueio mostra a mensagem e o botão', async () => {
        const html = await renderizar('confirmarEmail.ejs', {
            estado: 'bloqueado',
            mensagem: MENSAGEM_CANDIDATAR_SEM_EMAIL,
            voltar: '/hometrabalhador',
            usuario: { id: 1, tipo_perfil: 'trabalhador' }
        });
        assert.ok(html.includes(MENSAGEM_CANDIDATAR_SEM_EMAIL));
        assert.match(html, /action="\/reenviar-confirmacao"/);
        assert.match(html, /href="\/hometrabalhador"/);
    });
});
