// Testes do store de sessões no MariaDB (spec 001, T017). Sem banco real: o banco é uma tabela simulada em memória.
// Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { SessaoStoreMariadb, TTL_PADRAO_MS } = await import('../../services/sessaoStoreMariadb.js');

// Banco falso que entende as 5 consultas do store. Guarda a tabela `sessoes` num Map.
const criarBancoFalso = () => {
    const tabela = new Map(); // sid -> { dados, expira_em: Date }
    const banco = {
        tabela,
        falhar: false,
        query: async (sql, params = []) => {
            if (banco.falhar) throw new Error('banco fora do ar');
            const comando = sql.trim().split(/\s+/)[0].toUpperCase();
            if (comando === 'SELECT') {
                const [sid, agora] = params;
                const linha = tabela.get(sid);
                return linha && linha.expira_em > agora ? [{ dados: linha.dados }] : [];
            }
            if (comando === 'INSERT') {
                const [sid, dados, expira] = params;
                tabela.set(sid, { dados, expira_em: expira });
                return { affectedRows: 1 };
            }
            if (comando === 'UPDATE') {
                const [expira, sid] = params;
                if (tabela.has(sid)) tabela.get(sid).expira_em = expira;
                return { affectedRows: tabela.has(sid) ? 1 : 0 };
            }
            if (comando === 'DELETE' && /WHERE sid/i.test(sql)) {
                tabela.delete(params[0]);
                return { affectedRows: 1 };
            }
            if (comando === 'DELETE') {
                const [agora] = params;
                let apagadas = 0;
                for (const [sid, linha] of tabela) {
                    if (linha.expira_em <= agora) {
                        tabela.delete(sid);
                        apagadas += 1;
                    }
                }
                return { affectedRows: apagadas };
            }
            throw new Error(`consulta inesperada: ${sql}`);
        }
    };
    return banco;
};

const criarRelogio = () => {
    let instante = Date.UTC(2026, 11, 20, 12, 0, 0);
    return { agora: () => new Date(instante), avancar: (ms) => (instante += ms) };
};

// Chama um método com callback e devolve uma Promise.
const chamar = (store, metodo, ...args) =>
    new Promise((resolve, reject) => {
        store[metodo](...args, (erro, resultado) => (erro ? reject(erro) : resolve(resultado)));
    });

const criarStore = (opcoes = {}) => {
    const banco = criarBancoFalso();
    const relogio = criarRelogio();
    const store = new SessaoStoreMariadb(banco, { agora: relogio.agora, intervaloLimpezaMs: 0, ...opcoes });
    return { banco, relogio, store };
};

describe('store de sessões no MariaDB', () => {
    test('set grava a sessão como JSON e get devolve o mesmo objeto', async () => {
        const { store, banco } = criarStore();
        const sessao = { cookie: { originalMaxAge: null }, usuario: { id: 3, nome: 'Ana' }, versaoSenha: 'abc' };

        await chamar(store, 'set', 'sid-1', sessao);

        assert.equal(typeof banco.tabela.get('sid-1').dados, 'string');
        assert.deepEqual(await chamar(store, 'get', 'sid-1'), sessao);
    });

    test('get de sessão inexistente devolve null, sem erro', async () => {
        const { store } = criarStore();
        assert.equal(await chamar(store, 'get', 'nao-existe'), null);
    });

    test('sem cookie.expires, a sessão vale 24 h; depois disso o get devolve null', async () => {
        const { store, relogio } = criarStore();
        await chamar(store, 'set', 'sid-1', { cookie: {}, usuario: { id: 1 } });

        relogio.avancar(TTL_PADRAO_MS - 1);
        assert.notEqual(await chamar(store, 'get', 'sid-1'), null);

        relogio.avancar(1);
        assert.equal(await chamar(store, 'get', 'sid-1'), null);
    });

    test('com cookie.expires, a validade segue o cookie', async () => {
        const { store, relogio } = criarStore();
        const expires = new Date(relogio.agora().getTime() + 60_000).toISOString();
        await chamar(store, 'set', 'sid-1', { cookie: { expires }, usuario: { id: 1 } });

        relogio.avancar(59_000);
        assert.notEqual(await chamar(store, 'get', 'sid-1'), null);
        relogio.avancar(1_000);
        assert.equal(await chamar(store, 'get', 'sid-1'), null);
    });

    test('set de um sid que já existe troca os dados (não duplica)', async () => {
        const { store, banco } = criarStore();
        await chamar(store, 'set', 'sid-1', { cookie: {}, valor: 1 });
        await chamar(store, 'set', 'sid-1', { cookie: {}, valor: 2 });

        assert.equal(banco.tabela.size, 1);
        assert.equal((await chamar(store, 'get', 'sid-1')).valor, 2);
    });

    test('destroy apaga a sessão', async () => {
        const { store, banco } = criarStore();
        await chamar(store, 'set', 'sid-1', { cookie: {}, usuario: { id: 1 } });

        await chamar(store, 'destroy', 'sid-1');

        assert.equal(banco.tabela.size, 0);
        assert.equal(await chamar(store, 'get', 'sid-1'), null);
    });

    test('touch prolonga a validade da sessão', async () => {
        const { store, relogio } = criarStore();
        await chamar(store, 'set', 'sid-1', { cookie: {}, usuario: { id: 1 } });

        relogio.avancar(TTL_PADRAO_MS - 1_000);
        await chamar(store, 'touch', 'sid-1', { cookie: {} });
        relogio.avancar(2_000);

        assert.notEqual(await chamar(store, 'get', 'sid-1'), null, 'sem o touch já teria vencido');
    });

    test('limparVencidas apaga só as sessões vencidas', async () => {
        const { store, banco, relogio } = criarStore();
        await chamar(store, 'set', 'velha', { cookie: {} });
        relogio.avancar(TTL_PADRAO_MS / 2);
        await chamar(store, 'set', 'nova', { cookie: {} });
        relogio.avancar(TTL_PADRAO_MS / 2 + 1);

        await store.limparVencidas();

        assert.deepEqual([...banco.tabela.keys()], ['nova']);
    });

    test('erro do banco chega no callback (get, set, destroy, touch), sem derrubar o processo', async () => {
        const { store, banco } = criarStore();
        banco.falhar = true;
        const erroOriginal = console.error;
        console.error = () => {};
        try {
            await assert.rejects(chamar(store, 'get', 'x'), /banco fora do ar/);
            await assert.rejects(chamar(store, 'set', 'x', { cookie: {} }), /banco fora do ar/);
            await assert.rejects(chamar(store, 'destroy', 'x'), /banco fora do ar/);
            await assert.rejects(chamar(store, 'touch', 'x', { cookie: {} }), /banco fora do ar/);
        } finally {
            console.error = erroOriginal;
        }
    });

    test('dados corrompidos no banco viram "sem sessão" em vez de erro', async () => {
        const { store, banco, relogio } = criarStore();
        banco.tabela.set('ruim', { dados: '{não é json', expira_em: new Date(relogio.agora().getTime() + 1000) });

        assert.equal(await chamar(store, 'get', 'ruim'), null);
    });
});

describe('limpeza ao subir o servidor', () => {
    test('limparAoIniciar apaga as sessões vencidas na hora', async () => {
        const { store, banco, relogio } = criarStore();
        await chamar(store, 'set', 'velha', { cookie: {} });
        relogio.avancar(TTL_PADRAO_MS + 1);
        await chamar(store, 'set', 'nova', { cookie: {} });

        await store.limparAoIniciar();

        assert.deepEqual([...banco.tabela.keys()], ['nova']);
    });

    test('se o banco falhar, só registra o erro e não derruba o processo', async () => {
        const { store, banco } = criarStore();
        banco.falhar = true;
        const registrados = [];
        const erroOriginal = console.error;
        console.error = (...args) => registrados.push(args.join(' '));
        try {
            await assert.doesNotReject(store.limparAoIniciar());
        } finally {
            console.error = erroOriginal;
        }
        assert.equal(registrados.length, 1);
    });
});
