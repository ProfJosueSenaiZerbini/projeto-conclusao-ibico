// Monta e envia o e-mail de confirmação do cadastro (spec 001, US5a). Usado pelo cadastro e pelo "reenviar".
// O link usa APP_URL (services/email.js urlDoApp), nunca o cabeçalho Host do pedido. O token só existe aqui, no
// texto do e-mail: quem chama NUNCA deve registrar o erro por inteiro, só o código (o texto leva o link).
import { criarToken, DURACAO_CONFIRMAR_EMAIL_SEGUNDOS, invalidarTokens } from './tokens.js';
import { enviarEmail as enviarEmailPadrao, urlDoApp as urlDoAppPadrao } from './email.js';

export const ASSUNTO_CONFIRMACAO = 'Confirme seu e-mail no iBico';

export const textoDaConfirmacao = ({ nome, link }) => {
    const primeiroNome =
        String(nome || '')
            .trim()
            .split(/\s+/)[0] || 'tudo bem';
    return [
        `Olá, ${primeiroNome}!`,
        '',
        'Para ativar sua conta no iBico, confirme seu e-mail abrindo este link (vale por 24 horas):',
        link,
        '',
        'Se não foi você que se cadastrou, ignore esta mensagem.'
    ].join('\n');
};

// Gera um token novo (invalidando os anteriores, se `trocarAnteriores`) e manda o link.
// Lança se o token não puder ser criado ou o e-mail não puder ser enviado.
export async function enviarConfirmacaoDeEmail(
    banco,
    { usuarioId, nome, email, trocarAnteriores = false },
    { enviarEmail = enviarEmailPadrao, urlDoApp = urlDoAppPadrao } = {}
) {
    if (trocarAnteriores) await invalidarTokens(banco, usuarioId, 'confirmar_email');
    const token = await criarToken(banco, usuarioId, 'confirmar_email', DURACAO_CONFIRMAR_EMAIL_SEGUNDOS);
    const link = urlDoApp(`/confirmar-email?token=${token}`);
    await enviarEmail({ para: email, assunto: ASSUNTO_CONFIRMACAO, texto: textoDaConfirmacao({ nome, link }) });
}
