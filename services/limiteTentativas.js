import { createHash } from 'node:crypto';

// Limite simples de tentativas de login (#160), em memória (a versão no banco está mais abaixo): depois de `maximo` falhas dentro de `janelaMs`,
// a mesma chave (IP + e-mail) fica bloqueada até a janela da primeira falha vencer. Como as sessões, o
// contador zera quando o servidor reinicia.

export const MAXIMO_TENTATIVAS_LOGIN = 5;
export const JANELA_TENTATIVAS_LOGIN_MS = 15 * 60 * 1000;

export const criarLimitadorTentativas = ({
    maximo = MAXIMO_TENTATIVAS_LOGIN,
    janelaMs = JANELA_TENTATIVAS_LOGIN_MS,
    agora = Date.now
} = {}) => {
    // chave -> { falhas, inicio } (inicio = momento da primeira falha da janela atual)
    const registros = new Map();

    const vencido = (registro, instante) => instante - registro.inicio >= janelaMs;

    // Remove as entradas vencidas para o mapa não crescer sem limite.
    const limparVencidos = (instante) => {
        for (const [chave, registro] of registros) {
            if (vencido(registro, instante)) registros.delete(chave);
        }
    };

    return {
        bloqueado(chave) {
            const registro = registros.get(chave);
            if (!registro) return false;
            if (vencido(registro, agora())) {
                registros.delete(chave);
                return false;
            }
            return registro.falhas >= maximo;
        },

        registrarFalha(chave) {
            const instante = agora();
            limparVencidos(instante);
            const registro = registros.get(chave);
            if (!registro) {
                registros.set(chave, { falhas: 1, inicio: instante });
            } else {
                registro.falhas += 1;
            }
        },

        limpar(chave) {
            registros.delete(chave);
        }
    };
};

// Versão no banco (spec 001, D4), usada pelo login: mesma regra (`maximo` falhas dentro de `janelaMs`, contadas
// a partir da primeira falha), mas na tabela `tentativas_login` (migração 006), então o bloqueio sobrevive a um
// reinício do servidor. Os métodos são assíncronos. `agora` devolve milissegundos.
export const criarLimitadorTentativasBanco = (
    banco,
    { maximo = MAXIMO_TENTATIVAS_LOGIN, janelaMs = JANELA_TENTATIVAS_LOGIN_MS, agora = Date.now } = {}
) => ({
    async bloqueado(chave) {
        const linhas = await banco.query('SELECT falhas, inicio FROM tentativas_login WHERE chave = ?', [chave]);
        if (!linhas || linhas.length === 0) return false;
        // O driver devolve BIGINT como BigInt.
        if (agora() - Number(linhas[0].inicio) >= janelaMs) {
            await banco.query('DELETE FROM tentativas_login WHERE chave = ?', [chave]);
            return false;
        }
        return Number(linhas[0].falhas) >= maximo;
    },

    async registrarFalha(chave) {
        const instante = agora();
        // Mantém a tabela pequena: janelas vencidas não bloqueiam mais ninguém.
        await banco.query('DELETE FROM tentativas_login WHERE inicio <= ?', [instante - janelaMs]);
        // Numa só instrução (sem corrida entre pedidos): janela vencida recomeça em 1; senão soma 1.
        // `falhas` vem antes de `inicio` porque o MariaDB aplica as atribuições da esquerda para a direita.
        await banco.query(
            `INSERT INTO tentativas_login (chave, falhas, inicio) VALUES (?, 1, ?)
             ON DUPLICATE KEY UPDATE
                 falhas = IF(VALUES(inicio) - inicio >= ?, 1, falhas + 1),
                 inicio = IF(VALUES(inicio) - inicio >= ?, VALUES(inicio), inicio)`,
            [chave, instante, janelaMs, janelaMs]
        );
    },

    async limpar(chave) {
        await banco.query('DELETE FROM tentativas_login WHERE chave = ?', [chave]);
    }
});

// Chave do limite de login: sha256 (hexadecimal, 64 caracteres) de "ip|e-mail". A tabela tentativas_login não
// guarda IP nem e-mail em texto puro, nem de e-mails sem conta (LGPD, princípio VI). `emailLimpo` já vem em minúsculas.
export const chaveTentativaLogin = (ip, emailLimpo) => createHash('sha256').update(`${ip}|${emailLimpo}`).digest('hex');
