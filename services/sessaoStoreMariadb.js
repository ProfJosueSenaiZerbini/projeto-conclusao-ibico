// Store das sessões do Express no MariaDB (spec 001, D3). Usa a pool que o resto do app já usa e a tabela
// `sessoes` (migração 006), então o login sobrevive a um reinício do servidor. Evita o express-mysql-session,
// que traria o driver mysql2 junto do `mariadb`.
import session from 'express-session';

export const TTL_PADRAO_MS = 24 * 60 * 60 * 1000;
export const INTERVALO_LIMPEZA_MS = 60 * 60 * 1000;

export class SessaoStoreMariadb extends session.Store {
    // `agora` e `intervaloLimpezaMs` existem para os testes (relógio controlado, sem timer). Com
    // intervaloLimpezaMs = 0 a limpeza periódica não é agendada.
    constructor(
        banco,
        { agora = () => new Date(), ttlPadraoMs = TTL_PADRAO_MS, intervaloLimpezaMs = INTERVALO_LIMPEZA_MS } = {}
    ) {
        super();
        this.banco = banco;
        this.agora = agora;
        this.ttlPadraoMs = ttlPadraoMs;
        if (intervaloLimpezaMs > 0) {
            this.timerLimpeza = setInterval(() => this.limparAoIniciar(), intervaloLimpezaMs);
            // O timer não pode segurar o processo aberto.
            this.timerLimpeza.unref();
        }
    }

    // Validade: a do cookie, quando ele tem `expires`; senão 24 h a partir de agora.
    validade(sessao) {
        const expires = sessao?.cookie?.expires;
        const data = expires ? new Date(expires) : null;
        if (data && !Number.isNaN(data.getTime())) return data;
        return new Date(this.agora().getTime() + this.ttlPadraoMs);
    }

    get(sid, callback) {
        this.banco
            .query('SELECT dados FROM sessoes WHERE sid = ? AND expira_em > ?', [sid, this.agora()])
            .then((linhas) => {
                if (!linhas || linhas.length === 0) return callback(null, null);
                try {
                    return callback(null, JSON.parse(linhas[0].dados));
                } catch {
                    // Linha corrompida: trata como sem sessão (a pessoa só precisa entrar de novo).
                    return callback(null, null);
                }
            })
            .catch((erro) => callback(erro));
    }

    set(sid, sessao, callback = () => {}) {
        let dados;
        try {
            dados = JSON.stringify(sessao);
        } catch (erro) {
            return callback(erro);
        }
        return this.banco
            .query(
                `INSERT INTO sessoes (sid, dados, expira_em) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE dados = VALUES(dados), expira_em = VALUES(expira_em)`,
                [sid, dados, this.validade(sessao)]
            )
            .then(() => callback(null))
            .catch((erro) => callback(erro));
    }

    touch(sid, sessao, callback = () => {}) {
        this.banco
            .query('UPDATE sessoes SET expira_em = ? WHERE sid = ?', [this.validade(sessao), sid])
            .then(() => callback(null))
            .catch((erro) => callback(erro));
    }

    destroy(sid, callback = () => {}) {
        this.banco
            .query('DELETE FROM sessoes WHERE sid = ?', [sid])
            .then(() => callback(null))
            .catch((erro) => callback(erro));
    }

    // Limpeza que não derruba o processo: se o banco falhar, só registra o erro. Usada pelo timer e, uma vez, quando
    // o servidor sobe (app.js), para não esperar 1 h para apagar o que venceu enquanto ele estava parado.
    async limparAoIniciar() {
        try {
            await this.limparVencidas();
        } catch (erro) {
            console.error('Erro ao limpar sessões vencidas:', erro?.code || 'erro inesperado');
        }
    }

    async limparVencidas() {
        await this.banco.query('DELETE FROM sessoes WHERE expira_em <= ?', [this.agora()]);
    }
}
