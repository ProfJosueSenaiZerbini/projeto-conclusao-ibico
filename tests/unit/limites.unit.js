// Limite de pedidos por IP (spec 001, US4, T022). Sobe um Express de verdade em porta livre (sem banco: a pool aponta
// para uma porta fechada). Executar com: npm run test:unit
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';
// Limites minúsculos para os routers reais (os singletons leem o ambiente ao ser importados).
for (const nome of ['CADASTRO', 'PUBLICACAO', 'CHAT', 'CEP']) process.env[`LIMITE_${nome}_MAX`] = '2';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { criarLimitador, lerLimite, LIMITES_PADRAO, MENSAGEM_LIMITE } =
    await import('../../middleware/limitesMiddleware.js');
const { default: pool } = await import('../../config/database.js');

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

// Servidor de teste: layout das views reais (429.ejs) e os locals que o app.js define.
const subir = async (montar) => {
    const app = express();
    app.set('view engine', 'ejs');
    app.set('views', path.join(RAIZ, 'views'));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use((req, res, next) => {
        res.locals.usuario = null;
        res.locals.rotaAtual = req.path;
        res.locals.csrfToken = 'token-de-teste';
        next();
    });
    montar(app);
    const servidor = await new Promise((resolver) => {
        const s = app.listen(0, '127.0.0.1', () => resolver(s));
    });
    return { servidor, base: `http://127.0.0.1:${servidor.address().port}` };
};

describe('padrões e leitura do ambiente', () => {
    test('padrões da spec', () => {
        assert.deepEqual(LIMITES_PADRAO, {
            cadastro: { max: 5, janelaMin: 60 },
            publicacao: { max: 10, janelaMin: 60 },
            chat: { max: 30, janelaMin: 1 },
            cep: { max: 30, janelaMin: 1 },
            reenvio: { max: 3, janelaMin: 15 },
            esqueci: { max: 3, janelaMin: 15 }
        });
    });

    test('LIMITE_<NOME>_MAX e _JANELA_MIN do ambiente valem; valor inválido cai no padrão', () => {
        assert.deepEqual(lerLimite('cadastro', { LIMITE_CADASTRO_MAX: '8', LIMITE_CADASTRO_JANELA_MIN: '30' }), {
            max: 8,
            janelaMs: 30 * 60 * 1000
        });
        for (const ruim of ['', 'abc', '0', '-3', '1.5']) {
            assert.deepEqual(lerLimite('chat', { LIMITE_CHAT_MAX: ruim, LIMITE_CHAT_JANELA_MIN: ruim }), {
                max: 30,
                janelaMs: 60 * 1000
            });
        }
        assert.deepEqual(lerLimite('cep', {}), { max: 30, janelaMs: 60 * 1000 });
    });
});

describe('limitador', () => {
    let servidor;
    let base;
    let gravacoes = 0;

    before(async () => {
        const limitador = criarLimitador('cadastro', { env: { LIMITE_CADASTRO_MAX: '2' }, janelaMs: 400 });
        ({ servidor, base } = await subir((app) => {
            app.post('/gravar', limitador, (_req, res) => {
                gravacoes += 1;
                res.json({ ok: true });
            });
            app.post('/api/gravar', limitador, (_req, res) => {
                gravacoes += 1;
                res.json({ ok: true });
            });
        }));
    });

    after(() => servidor.close());

    const enviar = (caminho, { cabecalhos = {}, corpo = '{}' } = {}) =>
        fetch(`${base}${caminho}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...cabecalhos },
            body: corpo
        });

    test('passou do limite: 429 com a mensagem e a rota não grava nada; a janela vencida libera de novo', async () => {
        assert.equal((await enviar('/gravar')).status, 200);
        assert.equal((await enviar('/gravar')).status, 200);
        assert.equal(gravacoes, 2);

        const barrada = await enviar('/gravar');
        assert.equal(barrada.status, 429);
        assert.equal(gravacoes, 2, 'nada é gravado');
        assert.equal((await barrada.json()).erro, MENSAGEM_LIMITE);

        await esperar(450);
        assert.equal((await enviar('/gravar')).status, 200, 'janela vencida: volta a conseguir');
        assert.equal(gravacoes, 3);
    });

    test('pedido que espera JSON (Accept ou caminho /api/) recebe {sucesso:false, erro}', async () => {
        await esperar(450);
        await enviar('/api/gravar');
        await enviar('/api/gravar');

        const pelaApi = await enviar('/api/gravar');
        assert.equal(pelaApi.status, 429);
        assert.deepEqual(await pelaApi.json(), { sucesso: false, erro: MENSAGEM_LIMITE });
    });
});

describe('pedido de página (formulário) é barrado com a página do iBico, não com texto puro', () => {
    let servidor;
    let base;

    before(async () => {
        const limitador = criarLimitador('publicacao', { env: { LIMITE_PUBLICACAO_MAX: '1' }, janelaMs: 60_000 });
        ({ servidor, base } = await subir((app) => {
            app.post('/formulario', limitador, (_req, res) => res.send('gravado'));
        }));
        await fetch(`${base}/formulario`, { method: 'POST' }); // gasta o único pedido
    });

    after(() => servidor.close());

    const barrado = (cabecalhos = {}) =>
        fetch(`${base}/formulario`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...cabecalhos },
            body: 'a=1'
        });

    test('429 em HTML com a mensagem, o layout do iBico e um link para voltar', async () => {
        const resposta = await barrado({ Referer: `${base}/bicos/novo?x=1` });
        const html = await resposta.text();

        assert.equal(resposta.status, 429);
        assert.match(resposta.headers.get('content-type'), /text\/html/);
        assert.ok(html.includes(MENSAGEM_LIMITE));
        assert.ok(html.includes('institucional-topo'), 'usa o layout institucional do iBico');
        assert.ok(html.includes('href="/bicos/novo?x=1"'), 'Voltar leva à página de onde veio');
    });

    test('Referer de outro site nunca vira link: volta para a página inicial', async () => {
        for (const referer of ['https://site-malicioso.example/golpe', 'javascript:alert(1)', '//outro.example/x']) {
            const html = await (await barrado({ Referer: referer })).text();
            assert.ok(!html.includes('malicioso'), referer);
            assert.ok(!html.includes('javascript:'), referer);
            assert.ok(!html.includes('outro.example'), referer);
            assert.ok(html.includes('class="institucional-botao" href="/"'), referer);
        }
    });

    test('sem Referer: volta para a página inicial', async () => {
        const html = await (await barrado()).text();
        assert.ok(html.includes('class="institucional-botao" href="/"'));
    });
});

describe('fiação nas rotas reais: o limite vem antes da autenticação', () => {
    let servidor;
    let base;

    before(async () => {
        const rotas = {
            auth: (await import('../../routes/authRoutes.js')).default,
            bico: (await import('../../routes/bicoRoutes.js')).default,
            cep: (await import('../../routes/cepRoutes.js')).default
        };
        ({ servidor, base } = await subir((app) => {
            app.use('/', rotas.auth);
            app.use('/bicos', rotas.bico);
            app.use('/api/cep', rotas.cep);
        }));
    });

    after(async () => {
        servidor.close();
        await pool.end().catch(() => {});
    });

    // Sem login: os 2 primeiros pedidos chegam até a autenticação/validação (qualquer status menos 429); o 3º é barrado.
    const conferir = async (nome, metodo, caminho, corpo) => {
        for (let i = 1; i <= 2; i++) {
            const r = await fetch(`${base}${caminho}`, {
                method: metodo,
                redirect: 'manual',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: corpo
            });
            assert.notEqual(r.status, 429, `${nome}: pedido ${i} ainda passa`);
        }
        const barrado = await fetch(`${base}${caminho}`, {
            method: metodo,
            redirect: 'manual',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: corpo
        });
        assert.equal(barrado.status, 429, `${nome}: o 3º pedido é barrado`);
        assert.equal((await barrado.json()).erro, MENSAGEM_LIMITE);
    };

    test('cadastro', () => conferir('cadastro', 'POST', '/cadastrar', '{}'));
    test('publicar bico', () => conferir('publicar', 'POST', '/bicos/novo', '{}'));
    test('enviar mensagem do chat', () => conferir('chat', 'POST', '/bicos/candidaturas/1/chat/mensagens', '{}'));
    test('consulta de CEP', () => conferir('cep', 'GET', '/api/cep/01310100'));

    test('ler as mensagens do chat (polling, GET) não gasta o limite do envio', async () => {
        for (let i = 0; i < 6; i++) {
            const r = await fetch(`${base}/bicos/candidaturas/1/chat/mensagens`, {
                redirect: 'manual',
                headers: { Accept: 'application/json' }
            });
            assert.notEqual(r.status, 429, `leitura ${i + 1}`);
        }
    });
});
