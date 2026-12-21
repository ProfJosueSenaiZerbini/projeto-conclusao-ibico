// Envio de e-mail (spec 001, D7). SMTP genérico, configurado só pelo .env (nada amarrado a um provedor):
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (opcional se o servidor não pede login) e SMTP_FROM (remetente).
// Com EMAIL_FAKE=1 (fora de produção) o e-mail NÃO sai da máquina: fica numa caixa em memória, que os E2E e a demo
// leem em GET /_teste/emails (routes/testeRoutes.js). Mesmo padrão do CEP_FAKE.
//
// Sem SMTP e sem EMAIL_FAKE, enviarEmail lança EmailNaoConfiguradoError: quem chama (cadastro, reenvio) trata o erro
// e segue em frente; o servidor nunca cai por isso. NUNCA registre o texto do e-mail em log: ele leva o token.
import 'dotenv/config';
import nodemailer from 'nodemailer';

export const LIMITE_EMAILS_FALSOS = 200;
export const APP_URL_PADRAO = 'http://localhost:3000';
const TEMPO_LIMITE_SMTP_MS = 10_000;

export class EmailNaoConfiguradoError extends Error {
    constructor(mensagem = 'O envio de e-mail não está configurado (SMTP_*) nem em modo EMAIL_FAKE=1.') {
        super(mensagem);
        this.name = 'EmailNaoConfiguradoError';
        this.code = 'EMAIL_NAO_CONFIGURADO';
    }
}

export const modoEmailFalso = (env = process.env) => env.EMAIL_FAKE === '1' && env.NODE_ENV !== 'production';

const caixaFalsa = [];

export const emailsFalsos = () => caixaFalsa.map((email) => ({ ...email }));
export const limparEmailsFalsos = () => {
    caixaFalsa.length = 0;
};

// Endereço do iBico para os links dos e-mails. Vem do .env (APP_URL), NUNCA do cabeçalho Host do pedido:
// quem controla o Host poderia mandar o link para o site de outra pessoa.
export const urlDoApp = (caminho, env = process.env) => {
    let base = APP_URL_PADRAO;
    try {
        const url = new URL(String(env.APP_URL || '').trim());
        if (url.protocol === 'http:' || url.protocol === 'https:') base = url.origin + url.pathname.replace(/\/+$/, '');
    } catch {
        // APP_URL vazia ou inválida: fica o padrão.
    }
    return `${base}${caminho}`;
};

const configuracaoSmtp = (env) => {
    const porta = Number(env.SMTP_PORT);
    if (!env.SMTP_HOST || !env.SMTP_FROM || !Number.isInteger(porta) || porta <= 0) return null;
    return {
        remetente: env.SMTP_FROM,
        transporte: {
            host: env.SMTP_HOST,
            port: porta,
            secure: porta === 465,
            ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } } : {}),
            // O cadastro espera o envio: sem tempo limite, um SMTP fora do ar travaria a resposta.
            connectionTimeout: TEMPO_LIMITE_SMTP_MS,
            greetingTimeout: TEMPO_LIMITE_SMTP_MS,
            socketTimeout: TEMPO_LIMITE_SMTP_MS
        }
    };
};

// `env` e `criarTransporte` só existem para os testes.
export async function enviarEmail(
    { para, assunto, texto },
    { env = process.env, criarTransporte = nodemailer.createTransport } = {}
) {
    if (modoEmailFalso(env)) {
        caixaFalsa.push({ para, assunto, texto, enviadoEm: new Date().toISOString() });
        if (caixaFalsa.length > LIMITE_EMAILS_FALSOS) caixaFalsa.splice(0, caixaFalsa.length - LIMITE_EMAILS_FALSOS);
        return;
    }

    const smtp = configuracaoSmtp(env);
    if (!smtp) throw new EmailNaoConfiguradoError();

    await criarTransporte(smtp.transporte).sendMail({
        from: smtp.remetente,
        to: para,
        subject: assunto,
        text: texto
    });
}
