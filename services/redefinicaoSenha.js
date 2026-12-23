// E-mails da recuperação de senha (spec 001, US5b). O link usa APP_URL (services/email.js urlDoApp), nunca o
// cabeçalho Host. O token só existe no texto do e-mail: quem chama NUNCA deve registrar o erro por inteiro, só o código.
import { criarToken, DURACAO_REDEFINIR_SENHA_SEGUNDOS, invalidarTokens } from './tokens.js';
import { enviarEmail as enviarEmailPadrao, urlDoApp as urlDoAppPadrao } from './email.js';

export const ASSUNTO_REDEFINICAO = 'Redefinir sua senha no iBico';
export const ASSUNTO_SENHA_ALTERADA = 'Sua senha do iBico foi alterada';

const primeiroNomeDe = (nome) =>
    String(nome || '')
        .trim()
        .split(/\s+/)[0] || 'tudo bem';

export const textoDaRedefinicao = ({ nome, link }) =>
    [
        `Olá, ${primeiroNomeDe(nome)}!`,
        '',
        'Para criar uma senha nova no iBico, abra este link (vale por 1 hora e só pode ser usado uma vez):',
        link,
        '',
        'Se não foi você que pediu, ignore esta mensagem: sua senha continua a mesma.'
    ].join('\n');

// Aviso depois da troca. Sem link e sem a senha, de propósito.
export const textoSenhaAlterada = ({ nome }) =>
    [
        `Olá, ${primeiroNomeDe(nome)}!`,
        '',
        'A senha da sua conta no iBico foi alterada agora há pouco.',
        'Se foi você, não precisa fazer nada. Se não foi, entre em contato com o suporte do iBico.'
    ].join('\n');

// Procura a conta pelo e-mail. Sem conta, não faz nada (quem chama responde igual de qualquer jeito).
// Com conta: troca o link anterior por um novo de 1 h e envia. Lança se o envio falhar.
export async function enviarRedefinicaoDeSenha(
    banco,
    email,
    { enviarEmail = enviarEmailPadrao, urlDoApp = urlDoAppPadrao } = {}
) {
    const [usuario] = await banco.query('SELECT id, nome, email FROM usuarios WHERE email = ?', [email]);
    if (!usuario) return false;

    await invalidarTokens(banco, usuario.id, 'redefinir_senha');
    const token = await criarToken(banco, usuario.id, 'redefinir_senha', DURACAO_REDEFINIR_SENHA_SEGUNDOS);
    const link = urlDoApp(`/redefinir-senha?token=${token}`);
    await enviarEmail({
        para: usuario.email,
        assunto: ASSUNTO_REDEFINICAO,
        texto: textoDaRedefinicao({ nome: usuario.nome, link })
    });
    return true;
}

export async function enviarAvisoSenhaAlterada({ nome, email }, { enviarEmail = enviarEmailPadrao } = {}) {
    await enviarEmail({ para: email, assunto: ASSUNTO_SENHA_ALTERADA, texto: textoSenhaAlterada({ nome }) });
}
