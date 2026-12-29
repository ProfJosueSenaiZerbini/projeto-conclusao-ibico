// Tokens de e-mail (spec 001, D8): confirmar cadastro agora; redefinir senha e confirmar novo e-mail nas próximas fatias.
//
// - O token puro (64 caracteres hexadecimais) só existe no link do e-mail. No banco fica o sha256 dele.
// - Uso único: consumir marca `usado_em`. Validade de 24 h/1 h: `expira_em` é calculado PELO BANCO
//   (DATE_ADD(NOW(), INTERVAL ? SECOND)) e comparado com o NOW() do banco, então o fuso do Node e o do MariaDB nunca divergem.
// - O `banco` é qualquer objeto com `query` (a pool). Para a transação, `getConnection()`.
import { createHash, randomBytes } from 'node:crypto';

export const TIPOS_TOKEN = Object.freeze(['confirmar_email', 'redefinir_senha', 'confirmar_novo_email']);

export const DURACAO_CONFIRMAR_EMAIL_SEGUNDOS = 24 * 60 * 60;
export const DURACAO_REDEFINIR_SENHA_SEGUNDOS = 60 * 60;

const FORMATO_TOKEN = /^[0-9a-f]{64}$/;

export const hashDoToken = (token) => createHash('sha256').update(token).digest('hex');

// Cria o token e devolve o valor puro (para o link). Só o sha256 é gravado.
export async function criarToken(banco, usuarioId, tipo, duracaoSegundos) {
    if (!TIPOS_TOKEN.includes(tipo)) throw new Error('Tipo de token desconhecido.');
    if (!Number.isInteger(duracaoSegundos) || duracaoSegundos <= 0) throw new Error('Duração do token inválida.');

    const token = randomBytes(32).toString('hex');
    await banco.query(
        `INSERT INTO tokens_usuario (usuario_id, tipo, hash_token, expira_em)
         VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))`,
        [usuarioId, tipo, hashDoToken(token), duracaoSegundos]
    );
    return token;
}

// Invalida os tokens ainda não usados do usuário e do tipo (o reenvio troca o link anterior).
export async function invalidarTokens(banco, usuarioId, tipo) {
    await banco.query(
        'UPDATE tokens_usuario SET usado_em = NOW() WHERE usuario_id = ? AND tipo = ? AND usado_em IS NULL',
        [usuarioId, tipo]
    );
}

// Gasta o token se ele existe, é do tipo certo, não foi usado e não venceu (tudo pelo relógio do banco).
// Devolve { ok: true, usuarioId } ou { ok: false, motivo: 'invalido' | 'usado' | 'vencido', usuarioId? }.
// `conexao` pode ser uma conexão com transação aberta (ver consumirTokenEmTransacao).
export async function consumirToken(conexao, token, tipo) {
    if (typeof token !== 'string' || !FORMATO_TOKEN.test(token)) return { ok: false, motivo: 'invalido' };
    const hash = hashDoToken(token);

    // Uma só instrução: duas pessoas com o mesmo link não conseguem gastar o token as duas.
    const gasto = await conexao.query(
        `UPDATE tokens_usuario SET usado_em = NOW()
         WHERE hash_token = ? AND tipo = ? AND usado_em IS NULL AND expira_em > NOW()`,
        [hash, tipo]
    );

    const [linha] = await conexao.query(
        `SELECT usuario_id, tipo, usado_em IS NOT NULL AS usado, expira_em <= NOW() AS vencido
         FROM tokens_usuario WHERE hash_token = ?`,
        [hash]
    );
    if (!linha || linha.tipo !== tipo) return { ok: false, motivo: 'invalido' };

    const usuarioId = Number(linha.usuario_id);
    if (Number(gasto?.affectedRows) === 1) return { ok: true, usuarioId };
    return { ok: false, motivo: Number(linha.usado) ? 'usado' : 'vencido', usuarioId };
}

// Gasta o token e roda `acao(conexao, usuarioId)` NA MESMA TRANSAÇÃO: ou os dois ficam gravados, ou nenhum.
// Assim nunca sobra token usado com a conta sem a mudança (ex.: confirmar o e-mail). Erro da ação ou do
// commit desfaz tudo e sobe para quem chamou.
export async function consumirTokenEmTransacao(banco, token, tipo, acao) {
    const conexao = await banco.getConnection();
    try {
        await conexao.beginTransaction();
        const resultado = await consumirToken(conexao, token, tipo);
        if (resultado.ok) await acao(conexao, resultado.usuarioId);
        await conexao.commit();
        return resultado;
    } catch (erro) {
        await conexao.rollback().catch(() => {});
        throw erro;
    } finally {
        conexao.release();
    }
}

// Só confere o token, sem gastar (para mostrar o formulário de "nova senha"). Mesmas respostas de consumirToken.
export async function verificarToken(banco, token, tipo) {
    if (typeof token !== 'string' || !FORMATO_TOKEN.test(token)) return { ok: false, motivo: 'invalido' };

    const [linha] = await banco.query(
        `SELECT usuario_id, tipo, usado_em IS NOT NULL AS usado, expira_em <= NOW() AS vencido
         FROM tokens_usuario WHERE hash_token = ?`,
        [hashDoToken(token)]
    );
    if (!linha || linha.tipo !== tipo) return { ok: false, motivo: 'invalido' };

    const usuarioId = Number(linha.usuario_id);
    if (Number(linha.usado)) return { ok: false, motivo: 'usado', usuarioId };
    if (Number(linha.vencido)) return { ok: false, motivo: 'vencido', usuarioId };
    return { ok: true, usuarioId };
}
