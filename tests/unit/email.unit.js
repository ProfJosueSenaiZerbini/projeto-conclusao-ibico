// Envio de e-mail (spec 001, T027): SMTP genérico do .env, modo falso em memória (EMAIL_FAKE) e a rota de teste
// GET /_teste/emails. Nada sai da máquina: o transporte do nodemailer é trocado por um falso.
// Executar com: npm run test:unit
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const {
    enviarEmail,
    modoEmailFalso,
    emailsFalsos,
    limparEmailsFalsos,
    urlDoApp,
    EmailNaoConfiguradoError,
    LIMITE_EMAILS_FALSOS
} = await import('../../services/email.js');
const { criarRotasTeste } = await import('../../routes/testeRoutes.js');

const MENSAGEM = { para: 'ana@exemplo.com', assunto: 'Confirme seu e-mail', texto: 'Abra: http://localhost:3000/x' };

const SMTP = {
    SMTP_HOST: 'smtp.exemplo.com',
    SMTP_PORT: '587',
    SMTP_USER: 'usuario',
    SMTP_PASS: 'segredo',
    SMTP_FROM: 'iBico <nao-responda@exemplo.com>'
};

// Transporte falso: guarda o que o nodemailer receberia.
const criarTransporteFalso = ({ falhar = false } = {}) => {
    const registro = { configuracoes: [], enviados: [] };
    const criar = (configuracao) => {
        registro.configuracoes.push(configuracao);
        return {
            sendMail: async (mensagem) => {
                if (falhar) throw Object.assign(new Error('conexão recusada'), { code: 'ECONNECTION' });
                registro.enviados.push(mensagem);
                return { messageId: 'x' };
            }
        };
    };
    return { registro, criar };
};

beforeEach(() => limparEmailsFalsos());

describe('modoEmailFalso', () => {
    test('só com EMAIL_FAKE=1 e fora de produção', () => {
        assert.equal(modoEmailFalso({ EMAIL_FAKE: '1', NODE_ENV: 'development' }), true);
        assert.equal(modoEmailFalso({ EMAIL_FAKE: '1' }), true);
        assert.equal(modoEmailFalso({ EMAIL_FAKE: '1', NODE_ENV: 'production' }), false);
        assert.equal(modoEmailFalso({ EMAIL_FAKE: '0' }), false);
        assert.equal(modoEmailFalso({ EMAIL_FAKE: '' }), false);
        assert.equal(modoEmailFalso({}), false);
    });
});

describe('enviarEmail no modo falso', () => {
    test('guarda em memória e não abre conexão nenhuma', async () => {
        const transporte = criarTransporteFalso();
        await enviarEmail(MENSAGEM, { env: { EMAIL_FAKE: '1', ...SMTP }, criarTransporte: transporte.criar });

        assert.equal(transporte.registro.configuracoes.length, 0);
        const [guardado] = emailsFalsos();
        assert.equal(guardado.para, MENSAGEM.para);
        assert.equal(guardado.assunto, MENSAGEM.assunto);
        assert.equal(guardado.texto, MENSAGEM.texto);
    });

    test('guarda no máximo LIMITE_EMAILS_FALSOS, descartando os mais antigos', async () => {
        const env = { EMAIL_FAKE: '1' };
        for (let i = 0; i < LIMITE_EMAILS_FALSOS + 5; i++) {
            await enviarEmail({ ...MENSAGEM, assunto: `n${i}` }, { env });
        }
        const guardados = emailsFalsos();
        assert.equal(guardados.length, LIMITE_EMAILS_FALSOS);
        assert.equal(guardados.at(-1).assunto, `n${LIMITE_EMAILS_FALSOS + 4}`);
        assert.equal(guardados[0].assunto, 'n5');
    });

    test('com NODE_ENV=production o modo falso é ignorado: sem SMTP, falha e nada é guardado', async () => {
        const transporte = criarTransporteFalso();
        await assert.rejects(
            () =>
                enviarEmail(MENSAGEM, {
                    env: { EMAIL_FAKE: '1', NODE_ENV: 'production' },
                    criarTransporte: transporte.criar
                }),
            EmailNaoConfiguradoError
        );
        assert.equal(emailsFalsos().length, 0);
    });
});

describe('enviarEmail com SMTP', () => {
    test('usa só as variáveis SMTP_* do .env (qualquer provedor)', async () => {
        const transporte = criarTransporteFalso();
        await enviarEmail(MENSAGEM, { env: SMTP, criarTransporte: transporte.criar });

        const [configuracao] = transporte.registro.configuracoes;
        assert.equal(configuracao.host, 'smtp.exemplo.com');
        assert.equal(configuracao.port, 587);
        assert.equal(configuracao.secure, false);
        assert.deepEqual(configuracao.auth, { user: 'usuario', pass: 'segredo' });
        assert.ok(configuracao.connectionTimeout > 0, 'tempo limite: o cadastro não pode travar');

        assert.deepEqual(transporte.registro.enviados, [
            { from: SMTP.SMTP_FROM, to: MENSAGEM.para, subject: MENSAGEM.assunto, text: MENSAGEM.texto }
        ]);
        assert.equal(emailsFalsos().length, 0, 'e-mail de verdade não vai para a caixa falsa');
    });

    test('porta 465 usa TLS direto; sem usuário não manda auth', async () => {
        const transporte = criarTransporteFalso();
        const { SMTP_USER, SMTP_PASS, ...semLogin } = { ...SMTP, SMTP_PORT: '465' };
        void SMTP_USER;
        void SMTP_PASS;
        await enviarEmail(MENSAGEM, { env: semLogin, criarTransporte: transporte.criar });

        const [configuracao] = transporte.registro.configuracoes;
        assert.equal(configuracao.secure, true);
        assert.equal('auth' in configuracao, false);
    });

    test('sem SMTP e sem EMAIL_FAKE: erro claro, sem criar transporte (o chamador decide o que fazer)', async () => {
        const transporte = criarTransporteFalso();
        for (const env of [
            {},
            { SMTP_HOST: 'smtp.exemplo.com' },
            { ...SMTP, SMTP_FROM: '' },
            { ...SMTP, SMTP_PORT: 'abc' }
        ]) {
            await assert.rejects(
                () => enviarEmail(MENSAGEM, { env, criarTransporte: transporte.criar }),
                (erro) => {
                    assert.ok(erro instanceof EmailNaoConfiguradoError);
                    assert.equal(erro.code, 'EMAIL_NAO_CONFIGURADO');
                    return true;
                }
            );
        }
        assert.equal(transporte.registro.configuracoes.length, 0);
    });

    test('falha do provedor sobe como erro (o cadastro trata e registra sem o token)', async () => {
        const transporte = criarTransporteFalso({ falhar: true });
        await assert.rejects(
            () => enviarEmail(MENSAGEM, { env: SMTP, criarTransporte: transporte.criar }),
            (erro) => erro.code === 'ECONNECTION'
        );
    });
});

describe('urlDoApp', () => {
    test('padrão http://localhost:3000', () => {
        assert.equal(urlDoApp('/confirmar-email?token=abc', {}), 'http://localhost:3000/confirmar-email?token=abc');
    });

    test('usa APP_URL do .env, com ou sem barra no final', () => {
        assert.equal(urlDoApp('/x', { APP_URL: 'https://ibico.exemplo.com' }), 'https://ibico.exemplo.com/x');
        assert.equal(urlDoApp('/x', { APP_URL: 'https://ibico.exemplo.com/' }), 'https://ibico.exemplo.com/x');
    });

    test('APP_URL que não é http(s) é ignorada', () => {
        for (const APP_URL of ['javascript:alert(1)', 'ibico.com', '//outro.site', '   ']) {
            assert.equal(urlDoApp('/x', { APP_URL }), 'http://localhost:3000/x', APP_URL);
        }
    });
});

describe('GET /_teste/emails', () => {
    const ambienteAntes = { EMAIL_FAKE: process.env.EMAIL_FAKE, NODE_ENV: process.env.NODE_ENV };
    let servidor;
    let base;

    const mudarAmbiente = (EMAIL_FAKE, NODE_ENV) => {
        for (const [chave, valor] of Object.entries({ EMAIL_FAKE, NODE_ENV })) {
            if (valor === undefined) delete process.env[chave];
            else process.env[chave] = valor;
        }
    };

    beforeEach(async () => {
        const app = express();
        app.use(criarRotasTeste());
        // O 404 do app (paginaNaoEncontrada) faz o papel deste.
        app.use((_req, res) => res.status(404).json({ erro: 'Página não encontrada.' }));
        servidor = await new Promise((resolver) => {
            const s = app.listen(0, '127.0.0.1', () => resolver(s));
        });
        base = `http://127.0.0.1:${servidor.address().port}`;
    });

    afterEach(async () => {
        mudarAmbiente(ambienteAntes.EMAIL_FAKE, ambienteAntes.NODE_ENV);
        await new Promise((resolver) => servidor.close(resolver));
    });

    test('EMAIL_FAKE=1 fora de produção: 200 com os e-mails (e filtra por destinatário)', async () => {
        mudarAmbiente('1', 'development');
        await enviarEmail(MENSAGEM);
        await enviarEmail({ ...MENSAGEM, para: 'bia@exemplo.com' });

        const todos = await (await fetch(`${base}/_teste/emails`)).json();
        assert.equal(todos.emails.length, 2);

        const resposta = await fetch(`${base}/_teste/emails?para=BIA@exemplo.com`);
        assert.equal(resposta.status, 200);
        const { emails } = await resposta.json();
        assert.deepEqual(
            emails.map((e) => e.para),
            ['bia@exemplo.com']
        );
    });

    test('sem EMAIL_FAKE: 404', async () => {
        mudarAmbiente(undefined, 'development');
        assert.equal((await fetch(`${base}/_teste/emails`)).status, 404);
        mudarAmbiente('0', 'development');
        assert.equal((await fetch(`${base}/_teste/emails`)).status, 404);
    });

    test('EMAIL_FAKE=1 com NODE_ENV=production: 404', async () => {
        mudarAmbiente('1', 'production');
        assert.equal((await fetch(`${base}/_teste/emails`)).status, 404);
    });
});
