// Quem ainda não confirmou o e-mail não publica bico nem se candidata (spec 001, FR-009, princípio I).
// A conferência lê o BANCO, nunca a sessão: confirmar vale na hora e uma sessão adulterada não libera nada.

export const MENSAGEM_PUBLICAR_SEM_EMAIL =
    'Confirme seu e-mail para publicar bicos. Enviamos um link para a sua caixa de entrada; se não chegou, peça outro.';
export const MENSAGEM_CANDIDATAR_SEM_EMAIL =
    'Confirme seu e-mail para se candidatar a bicos. Enviamos um link para a sua caixa de entrada; se não chegou, peça outro.';

export async function emailConfirmado(banco, usuarioId) {
    const linhas = await banco.query('SELECT email_confirmado_em FROM usuarios WHERE id = ?', [usuarioId]);
    return Boolean(Array.isArray(linhas) && linhas[0]?.email_confirmado_em);
}
