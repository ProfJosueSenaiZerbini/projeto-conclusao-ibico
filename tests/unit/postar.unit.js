// Helper `postar` dos E2E, da demo e dos prints (scripts/lib/postar.js): guarda o token CSRF por contexto de request
// e só busca outro quando a sessão muda (login, cadastro, logout) ou quando o servidor recusa o token.
// Usa um `request` falso; não sobe servidor nem banco. Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { postar } from '../../scripts/lib/postar.js';

const BASE = 'http://localhost:3000';
const MENSAGEM_CSRF = 'Sua página ficou desatualizada. Recarregue e tente de novo.';

const resposta = (status, corpo = '') => ({ status: () => status, text: async () => corpo });

// Request falso com uma "sessão" que tem um token; `trocarSessao()` simula o servidor renovando a sessão.
const criarRequest = ({ aoPostar } = {}) => {
    let numero = 1;
    const token = () => numero.toString(16).padStart(64, '0');
    const chamadas = { gets: 0, posts: [] };
    return {
        chamadas,
        trocarSessao: () => (numero += 1),
        tokenAtual: token,
        async get() {
            chamadas.gets += 1;
            return resposta(200, `<head><meta name="csrf-token" content="${token()}"></head>`);
        },
        async post(url, opcoes) {
            chamadas.posts.push({ url, token: opcoes.headers['X-CSRF-Token'], opcoes });
            if (aoPostar) return aoPostar({ url, opcoes, token: token(), requisicao: this });
            return opcoes.headers['X-CSRF-Token'] === token() ? resposta(200) : resposta(403, MENSAGEM_CSRF);
        }
    };
};

describe('postar', () => {
    test('manda o token no cabeçalho X-CSRF-Token e mantém os outros cabeçalhos e campos', async () => {
        const request = criarRequest();
        await postar(request, `${BASE}/bicos/novo`, { form: { a: '1' }, headers: { Accept: 'application/json' } });
        const [envio] = request.chamadas.posts;
        assert.equal(envio.token, request.tokenAtual());
        assert.equal(envio.opcoes.headers.Accept, 'application/json');
        assert.deepEqual(envio.opcoes.form, { a: '1' });
    });

    test('vários POSTs seguidos buscam o token uma vez só', async () => {
        const request = criarRequest();
        for (let i = 0; i < 5; i += 1) await postar(request, `${BASE}/bicos/${i}/cancelar`);
        assert.equal(request.chamadas.gets, 1);
        assert.equal(request.chamadas.posts.length, 5);
    });

    for (const rota of ['/login', '/cadastrar', '/logout']) {
        test(`depois de POST ${rota} (a sessão muda) o próximo POST busca o token de novo`, async () => {
            const request = criarRequest({
                aoPostar: ({ url, opcoes, token, requisicao }) => {
                    if (opcoes.headers['X-CSRF-Token'] !== token) return resposta(403, MENSAGEM_CSRF);
                    if (url.endsWith(rota)) requisicao.trocarSessao(); // o servidor renova a sessão e o token
                    return resposta(302);
                }
            });
            await postar(request, `${BASE}/bicos/novo`);
            assert.equal(request.chamadas.gets, 1);
            await postar(request, `${BASE}${rota}`);
            const depois = await postar(request, `${BASE}/bicos/novo`);
            assert.equal(depois.status(), 302);
            assert.equal(request.chamadas.gets, 2, 'um GET novo, sem precisar errar antes');
            assert.equal(request.chamadas.posts.length, 3, 'nenhuma repetição');
        });
    }

    test('403 por token vencido: busca o token de novo e tenta uma única vez', async () => {
        const request = criarRequest();
        await postar(request, `${BASE}/bicos/novo`);
        request.trocarSessao(); // a sessão mudou por fora (ex.: login feito pela tela)
        const r = await postar(request, `${BASE}/bicos/novo`);
        assert.equal(r.status(), 200);
        assert.equal(request.chamadas.gets, 2);
        assert.equal(request.chamadas.posts.length, 3, '1 normal + 1 recusado + 1 repetido');
    });

    test('se a segunda tentativa também for recusada, devolve a resposta sem tentar uma terceira vez', async () => {
        const request = criarRequest({ aoPostar: () => resposta(403, MENSAGEM_CSRF) });
        const r = await postar(request, `${BASE}/bicos/novo`);
        assert.equal(r.status(), 403);
        assert.equal(request.chamadas.posts.length, 2);
        assert.equal(request.chamadas.gets, 2);
    });

    test('403 que não é do CSRF (ex.: sem permissão) é devolvido como está, sem repetir o POST', async () => {
        const request = criarRequest({ aoPostar: () => resposta(403, '{"erro":"Apenas contratantes."}') });
        const r = await postar(request, `${BASE}/bicos/novo`);
        assert.equal(r.status(), 403);
        assert.equal(request.chamadas.posts.length, 1);
        assert.equal(request.chamadas.gets, 1);
    });

    test('cada contexto de request guarda o próprio token', async () => {
        const a = criarRequest();
        const b = criarRequest();
        b.trocarSessao();
        await postar(a, `${BASE}/bicos/novo`);
        await postar(b, `${BASE}/bicos/novo`);
        await postar(a, `${BASE}/bicos/novo`);
        await postar(b, `${BASE}/bicos/novo`);
        assert.equal(a.chamadas.gets, 1);
        assert.equal(b.chamadas.gets, 1);
        assert.notEqual(a.chamadas.posts[0].token, b.chamadas.posts[0].token);
    });

    test('o mesmo request falando com outro servidor (outra porta) busca o token de lá', async () => {
        const request = criarRequest();
        await postar(request, `${BASE}/bicos/novo`);
        await postar(request, 'http://localhost:3100/bicos/novo');
        assert.equal(request.chamadas.gets, 2);
    });
});
