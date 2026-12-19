// CSRF e Origin (spec 001, US2 cenários 1 a 3, tarefa T011).
// Sobe um Express com a sessão, o middleware real e os routers reais (sem banco: a pool aponta para uma porta fechada).
// Executar com: npm run test:unit
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { csrfMiddleware, MENSAGEM_CSRF, ROTAS_COM_UPLOAD } = await import('../../middleware/csrfMiddleware.js');
const { default: pool } = await import('../../config/database.js');

// Mesmos prefixos do app.js.
const MONTAGEM = [
    ['/', 'authRoutes'],
    ['/bicos', 'bicoRoutes'],
    ['/carteira', 'carteiraRoutes'],
    ['/perfil', 'perfilRoutes'],
    ['/api/cep', 'cepRoutes'],
    ['/notificacoes', 'notificacaoRoutes'],
    ['/conversas', 'conversaRoutes'],
    ['/', 'paginasRoutes']
];

const routers = [];
for (const [prefixo, arquivo] of MONTAGEM) {
    const { default: router } = await import(`../../routes/${arquivo}.js`);
    routers.push([prefixo, router]);
}

// Todas as rotas que mudam dados, com o caminho completo (":id" vira 1).
const rotasQueMudamDados = () => {
    const achadas = [];
    for (const [prefixo, router] of routers) {
        for (const camada of router.stack) {
            const rota = camada.route;
            if (!rota) continue;
            const metodos = Object.keys(rota.methods).filter((m) => m !== 'get' && m !== 'head' && m !== 'options');
            for (const metodo of metodos) {
                const caminho = path.posix.join(prefixo, rota.path).replace(/:[A-Za-z_]+/g, '1');
                achadas.push({ metodo: metodo.toUpperCase(), caminho });
            }
        }
    }
    return achadas;
};

describe('CSRF e Origin', () => {
    let servidor;
    let base;
    let host;

    before(async () => {
        const app = express();
        app.use(express.json());
        app.use(express.urlencoded({ extended: true }));
        app.use(session({ secret: 'x'.repeat(40), resave: false, saveUninitialized: false }));
        app.use(csrfMiddleware);
        // Rotas só dos testes: mostram o token da sessão e simulam o login (que renova a sessão).
        app.get('/_token', (req, res) => res.json({ token: res.locals.csrfToken }));
        app.post('/_login', (req, res) => {
            req.session.regenerate(() => {
                req.session.usuario = { id: 1 };
                res.redirect('/_token');
            });
        });
        app.post('/_mudar', (req, res) => res.json({ ok: true }));
        for (const [prefixo, router] of routers) app.use(prefixo, router);
        await new Promise((resolver) => {
            servidor = app.listen(0, '127.0.0.1', resolver);
        });
        host = `127.0.0.1:${servidor.address().port}`;
        base = `http://${host}`;
    });

    after(async () => {
        servidor.close();
        await pool.end().catch(() => {});
    });

    // Cliente mínimo com cookie, para reproduzir uma sessão de navegador.
    const criarCliente = () => {
        let cookie = '';
        const pedir = async (metodo, caminho, { corpo, cabecalhos = {} } = {}) => {
            const resposta = await fetch(`${base}${caminho}`, {
                method: metodo,
                redirect: 'manual',
                headers: {
                    ...(cookie ? { Cookie: cookie } : {}),
                    ...(corpo ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
                    ...cabecalhos
                },
                body: corpo ? new URLSearchParams(corpo).toString() : undefined
            });
            const novo = resposta.headers.getSetCookie().map((c) => c.split(';')[0]);
            if (novo.length) cookie = novo.join('; ');
            return resposta;
        };
        const token = async () => (await (await pedir('GET', '/_token')).json()).token;
        return { pedir, token, cookie: () => cookie };
    };

    test('há rotas que mudam dados para testar (guarda contra a lista ficar vazia)', () => {
        assert.ok(rotasQueMudamDados().length >= 15);
    });

    test('toda rota POST registrada recusa com 403 quando não há token', async () => {
        for (const { metodo, caminho } of rotasQueMudamDados()) {
            const cliente = criarCliente();
            await cliente.token(); // a sessão existe e tem token; o pedido é que não o manda
            const r = await cliente.pedir(metodo, caminho, { corpo: { qualquer: 'coisa' } });
            assert.equal(r.status, 403, `${metodo} ${caminho}`);
        }
    });

    test('toda rota POST registrada recusa com 403 quando o token é outro', async () => {
        for (const { metodo, caminho } of rotasQueMudamDados()) {
            const cliente = criarCliente();
            await cliente.token();
            const r = await cliente.pedir(metodo, caminho, { corpo: { _csrf: 'a'.repeat(64) } });
            assert.equal(r.status, 403, `${metodo} ${caminho}`);
        }
    });

    test('sem sessão nenhuma (sem cookie) também é 403', async () => {
        const r = await fetch(`${base}/_mudar`, { method: 'POST', body: new URLSearchParams({ _csrf: 'x' }) });
        assert.equal(r.status, 403);
    });

    test('toda rota POST registrada passa do CSRF com o token certo (corpo ou cabeçalho)', async () => {
        for (const { metodo, caminho } of rotasQueMudamDados()) {
            const cliente = criarCliente();
            const token = await cliente.token();
            const noCorpo = await cliente.pedir(metodo, caminho, { corpo: { _csrf: token } });
            assert.notEqual(noCorpo.status, 403, `${metodo} ${caminho} com _csrf`);
            // Cliente novo: algumas rotas (logout) encerram a sessão no primeiro pedido.
            const outro = criarCliente();
            const outroToken = await outro.token();
            const noCabecalho = await outro.pedir(metodo, caminho, {
                corpo: { qualquer: 'coisa' },
                cabecalhos: { 'X-CSRF-Token': outroToken }
            });
            assert.notEqual(noCabecalho.status, 403, `${metodo} ${caminho} com X-CSRF-Token`);
        }
    });

    test('a resposta 403 traz a mensagem de página desatualizada (texto ou JSON)', async () => {
        const cliente = criarCliente();
        await cliente.token();
        const texto = await cliente.pedir('POST', '/_mudar', { corpo: { a: '1' } });
        assert.equal(texto.status, 403);
        assert.match(await texto.text(), /Sua página ficou desatualizada\. Recarregue e tente de novo\./);

        const json = await cliente.pedir('POST', '/_mudar', {
            corpo: { a: '1' },
            cabecalhos: { Accept: 'application/json' }
        });
        assert.equal(json.status, 403);
        assert.deepEqual(await json.json(), { sucesso: false, erro: MENSAGEM_CSRF });
    });

    test('Origin de outro host: 403, mesmo com o token certo', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        for (const origem of ['http://site-malicioso.example', 'null', `http://${host}.outro.example`]) {
            const r = await cliente.pedir('POST', '/_mudar', {
                corpo: { _csrf: token },
                cabecalhos: { Origin: origem }
            });
            assert.equal(r.status, 403, `Origin ${origem}`);
        }
    });

    test('sem Origin, Referer de outro host: 403, mesmo com o token certo', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        const r = await cliente.pedir('POST', '/_mudar', {
            corpo: { _csrf: token },
            cabecalhos: { Referer: 'http://site-malicioso.example/pagina' }
        });
        assert.equal(r.status, 403);
    });

    test('Origin ou Referer do próprio host, com o token certo: passa', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        const comOrigin = await cliente.pedir('POST', '/_mudar', {
            corpo: { _csrf: token },
            cabecalhos: { Origin: base }
        });
        assert.equal(comOrigin.status, 200);
        const comReferer = await cliente.pedir('POST', '/_mudar', {
            corpo: { _csrf: token },
            cabecalhos: { Referer: `${base}/qualquer/pagina` }
        });
        assert.equal(comReferer.status, 200);
    });

    test('sem Origin e sem Referer: aceita só pelo token (não recusa por falta de cabeçalho)', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        const r = await cliente.pedir('POST', '/_mudar', { corpo: { _csrf: token } });
        assert.equal(r.status, 200);
    });

    test('upload multipart (foto de perfil): 403 sem o campo _csrf; com o campo certo passa do CSRF', async () => {
        const cliente = criarCliente();
        const tokenDeVisitante = await cliente.token();
        await cliente.pedir('POST', '/_login', { corpo: { _csrf: tokenDeVisitante } }); // /perfil/foto exige login
        const token = await cliente.token();
        const enviar = async (campos) => {
            const form = new FormData();
            for (const [nome, valor] of Object.entries(campos)) form.append(nome, valor);
            const r = await fetch(`${base}/perfil/foto`, {
                method: 'POST',
                redirect: 'manual',
                headers: { Cookie: cliente.cookie() },
                body: form
            });
            return r.status;
        };
        assert.equal(await enviar({ foto_nome: 'x' }), 403, 'sem token');
        assert.equal(await enviar({ _csrf: 'a'.repeat(64) }), 403, 'token errado');
        assert.notEqual(await enviar({ _csrf: token }), 403, 'token certo');
    });

    test('multipart sem token e sem Origin: 403 em qualquer rota que não seja o upload da foto', async () => {
        const cliente = criarCliente();
        await cliente.token();
        const enviar = async (caminho, campos, cabecalhos = {}) => {
            const form = new FormData();
            for (const [nome, valor] of Object.entries(campos)) form.append(nome, valor);
            const r = await fetch(`${base}${caminho}`, {
                method: 'POST',
                redirect: 'manual',
                headers: { Cookie: cliente.cookie(), ...cabecalhos },
                body: form
            });
            return r.status;
        };
        assert.equal(await enviar('/logout', { qualquer: 'coisa' }), 403, 'POST /logout');
        assert.equal(await enviar('/bicos/novo', { titulo: 'x' }), 403, 'POST /bicos/novo');
        assert.equal(await enviar('/bicos/1/cancelar', { motivo: 'x' }), 403, 'POST /bicos/1/cancelar');
        assert.equal(await enviar('/carteira/contratante/adicionar-saldo', { valor: '10' }), 403, 'adicionar saldo');
        assert.equal(await enviar('/_mudar', { qualquer: 'coisa' }), 403, 'rota qualquer');
        // O adiamento é só do upload: a mesma foto em variações de caminho não abre brecha em outras rotas.
        assert.equal(await enviar('/perfil/foto/remover', { qualquer: 'coisa' }), 403, 'POST /perfil/foto/remover');
        assert.equal(await enviar('/perfil/editar', { qualquer: 'coisa' }), 403, 'POST /perfil/editar');
    });

    test('multipart com o cabeçalho X-CSRF-Token certo passa em qualquer rota; com o errado, 403', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        const enviar = async (caminho, cabecalhos) => {
            const form = new FormData();
            form.append('qualquer', 'coisa');
            const r = await fetch(`${base}${caminho}`, {
                method: 'POST',
                headers: { Cookie: cliente.cookie(), ...cabecalhos },
                body: form
            });
            return r.status;
        };
        assert.equal(await enviar('/_mudar', { 'X-CSRF-Token': token }), 200);
        assert.equal(await enviar('/_mudar', { 'X-CSRF-Token': 'a'.repeat(64) }), 403);
    });

    test('só as rotas da lista de uploads adiam a checagem, e todas elas usam exigirCsrfDepoisDoUpload', () => {
        assert.deepEqual([...ROTAS_COM_UPLOAD], ['POST /perfil/foto']);
        const usam = [];
        for (const arquivo of readdirSync(path.join(RAIZ, 'routes'))) {
            const codigo = readFileSync(path.join(RAIZ, 'routes', arquivo), 'utf8');
            for (const [linha] of codigo.matchAll(/router\.post\([^\n]*exigirCsrfDepoisDoUpload[^\n]*/g)) {
                usam.push(linha.slice(0, 40));
            }
        }
        assert.equal(usam.length, ROTAS_COM_UPLOAD.size, 'cada rota da lista usa o middleware pós-upload, e só elas');
    });

    test('GET nunca é bloqueado, nem sem token', async () => {
        const r = await fetch(`${base}/_token`);
        assert.equal(r.status, 200);
    });

    test('o token é o mesmo durante a sessão e muda de uma sessão para outra', async () => {
        const a = criarCliente();
        const b = criarCliente();
        const tokenA = await a.token();
        assert.equal(await a.token(), tokenA);
        assert.notEqual(await b.token(), tokenA);
        assert.match(tokenA, /^[0-9a-f]{64}$/);
    });

    test('login → próxima página → POST com o token novo funciona (e o token antigo deixa de valer)', async () => {
        const cliente = criarCliente();
        const tokenDaTelaDeLogin = await cliente.token();

        const login = await cliente.pedir('POST', '/_login', { corpo: { _csrf: tokenDaTelaDeLogin } });
        assert.equal(login.status, 302, 'o login (que renova a sessão) aceita o token da tela de login');

        const tokenNovo = await cliente.token(); // a "próxima página" já recebe um token gerado sob demanda
        assert.match(tokenNovo, /^[0-9a-f]{64}$/);
        assert.notEqual(tokenNovo, tokenDaTelaDeLogin);

        const comNovo = await cliente.pedir('POST', '/_mudar', { corpo: { _csrf: tokenNovo } });
        assert.equal(comNovo.status, 200);
        const comAntigo = await cliente.pedir('POST', '/_mudar', { corpo: { _csrf: tokenDaTelaDeLogin } });
        assert.equal(comAntigo.status, 403);
    });

    test('logout → próxima página (login) já tem token e o POST dele funciona', async () => {
        const cliente = criarCliente();
        const token = await cliente.token();
        await cliente.pedir('POST', '/_login', { corpo: { _csrf: token } });
        const tokenLogado = await cliente.token();

        const saida = await cliente.pedir('POST', '/logout', { corpo: { _csrf: tokenLogado } });
        assert.equal(saida.status, 302);
        assert.equal(saida.headers.get('location'), '/login');

        const tokenDepois = await cliente.token();
        assert.match(tokenDepois, /^[0-9a-f]{64}$/);
        assert.notEqual(tokenDepois, tokenLogado);
        const r = await cliente.pedir('POST', '/_mudar', { corpo: { _csrf: tokenDepois } });
        assert.equal(r.status, 200);
    });
});

// ---- Telas: nenhum form POST e nenhum fetch que muda dados pode ficar sem o token ----

const listar = (pasta, extensao) =>
    readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
        const caminho = path.join(pasta, item.name);
        if (item.isDirectory()) return listar(caminho, extensao);
        return item.name.endsWith(extensao) ? [caminho] : [];
    });
const relativo = (arquivo) => path.relative(RAIZ, arquivo).replaceAll('\\', '/');

describe('telas com proteção CSRF', () => {
    const views = listar(path.join(RAIZ, 'views'), '.ejs');
    const scripts = listar(path.join(RAIZ, 'public', 'js'), '.js');

    test('todo <form method="post"> tem o campo _csrf (direto ou pelo partial csrfCampo)', () => {
        const sem = [];
        let total = 0;
        for (const arquivo of views) {
            const codigo = readFileSync(arquivo, 'utf8');
            for (const [, abertura, corpo] of codigo.matchAll(/(<form\b(?:<%[\s\S]*?%>|[^>])*>)([\s\S]*?)<\/form>/gi)) {
                if (!/method\s*=\s*["']post["']/i.test(abertura)) continue;
                total += 1;
                if (!/name=["']_csrf["']|csrfCampo/.test(corpo))
                    sem.push(`${relativo(arquivo)}: ${abertura.slice(0, 70)}`);
            }
        }
        assert.ok(total >= 19, `esperava ao menos 19 formulários POST, achei ${total}`);
        assert.deepEqual(sem, []);
    });

    test('os formulários de sair (POST /logout) dos dois headers têm o _csrf', () => {
        for (const nome of ['headerContratante.ejs', 'headertrabalhador.ejs']) {
            const codigo = readFileSync(path.join(RAIZ, 'views', 'Partials', nome), 'utf8');
            const form = /<form[^>]*action="\/logout"[^>]*>[\s\S]*?<\/form>/i.exec(codigo);
            assert.ok(form, `${nome} precisa ter o formulário de sair`);
            assert.match(form[0], /name=["']_csrf["']|csrfCampo/, nome);
        }
    });

    test('todo script com fetch que muda dados manda o cabeçalho X-CSRF-Token pelo csrf.js', () => {
        const mudam = scripts.filter((arquivo) =>
            /method:\s*['"](POST|PUT|PATCH|DELETE)['"]/i.test(readFileSync(arquivo, 'utf8'))
        );
        // publicarBico.js também usa fetch, mas só GET (consulta de CEP): não precisa do token.
        assert.deepEqual(mudam.map((arquivo) => path.basename(arquivo)).sort(), [
            'avaliacaoBico.js',
            'chat.js',
            'gerenciarBico.js',
            'notificacoes.js'
        ]);
        const sem = mudam.filter((arquivo) => !/ibicoCsrf/.test(readFileSync(arquivo, 'utf8')));
        assert.deepEqual(sem.map(relativo), []);
    });

    test('toda página completa (com </head>) inclui o csrfMeta: o notificacoes.js vem do header parcial', () => {
        const sem = [];
        for (const arquivo of views) {
            const codigo = readFileSync(arquivo, 'utf8');
            if (/<\/head>/i.test(codigo) && !codigo.includes('csrfMeta')) sem.push(relativo(arquivo));
        }
        assert.deepEqual(sem, []);
    });

    test('o partial csrfMeta tem a <meta name="csrf-token"> e carrega o csrf.js; o csrfCampo tem o input _csrf', () => {
        const meta = readFileSync(path.join(RAIZ, 'views', 'Partials', 'csrfMeta.ejs'), 'utf8');
        assert.ok(meta.includes(`<meta name="csrf-token" content="<%= locals.csrfToken || '' %>">`));
        assert.match(meta, /<script src="\/js\/csrf\.js"><\/script>/);
        const campo = readFileSync(path.join(RAIZ, 'views', 'Partials', 'csrfCampo.ejs'), 'utf8');
        assert.ok(campo.includes(`<input type="hidden" name="_csrf" value="<%= locals.csrfToken || '' %>">`));
    });

    test('app.js registra o csrfMiddleware depois da sessão e antes das rotas', () => {
        const codigo = readFileSync(path.join(RAIZ, 'app.js'), 'utf8');
        const sessao = codigo.indexOf('session({');
        const csrf = codigo.indexOf('app.use(csrfMiddleware)');
        assert.ok(csrf > sessao && sessao > -1, 'csrfMiddleware deve vir depois do session()');
        assert.ok(csrf < codigo.indexOf("app.use('/', authRoutes)"), 'csrfMiddleware deve vir antes das rotas');
    });

    test('a rota de upload de foto confere o token depois do multer', () => {
        const codigo = readFileSync(path.join(RAIZ, 'routes', 'perfilRoutes.js'), 'utf8');
        const linha = /router\.post\('\/foto',[^\n]*/.exec(codigo)?.[0] || '';
        assert.ok(linha.indexOf('receberFotoComAlerta') > -1, 'a rota usa o multer');
        assert.ok(linha.indexOf('exigirCsrfDepoisDoUpload') > linha.indexOf('receberFotoComAlerta'), linha);
    });
});
