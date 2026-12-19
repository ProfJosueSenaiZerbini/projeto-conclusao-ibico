// Cabeçalhos de segurança (spec 001, US2 cenário 4): CSP sem scripts inline, proteção contra iframe e nosniff.
// Sobe um Express mínimo com o middleware real e faz requisições de verdade; não usa banco.
// Executar com: npm run test:unit
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { criarCabecalhosSeguranca } = await import('../../middleware/segurancaMiddleware.js');

function diretivas(csp) {
    const mapa = new Map();
    for (const parte of csp.split(';')) {
        const [nome, ...valores] = parte.trim().split(/\s+/);
        if (nome) mapa.set(nome, valores);
    }
    return mapa;
}

describe('cabeçalhos de segurança', () => {
    let servidor;
    let resposta;

    before(async () => {
        const app = express();
        app.use(criarCabecalhosSeguranca());
        app.get('/', (req, res) => res.send('ok'));
        await new Promise((resolver) => {
            servidor = app.listen(0, '127.0.0.1', resolver);
        });
        resposta = await fetch(`http://127.0.0.1:${servidor.address().port}/`);
    });

    after(() => servidor.close());

    test('CSP com script-src só do próprio site, sem unsafe-inline', () => {
        const csp = diretivas(resposta.headers.get('content-security-policy'));
        assert.deepEqual(csp.get('script-src'), ["'self'"]);
        assert.ok(!csp.get('script-src').includes("'unsafe-inline'"));
    });

    test('CSP libera só o que o iBico usa (estilos, fontes, imagens, conexões)', () => {
        const csp = diretivas(resposta.headers.get('content-security-policy'));
        assert.deepEqual(csp.get('style-src'), [
            "'self'",
            "'unsafe-inline'",
            'https://fonts.googleapis.com',
            'https://cdn.jsdelivr.net'
        ]);
        assert.deepEqual(csp.get('font-src'), ["'self'", 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net']);
        assert.deepEqual(csp.get('img-src'), ["'self'", 'data:']);
        assert.deepEqual(csp.get('connect-src'), ["'self'"]);
    });

    test('proíbe iframe de outro site e adivinhação de tipo', () => {
        const csp = diretivas(resposta.headers.get('content-security-policy'));
        assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
        assert.equal(resposta.headers.get('x-content-type-options'), 'nosniff');
    });

    test('Referrer-Policy same-origin: com no-referrer o navegador manda "Origin: null" em todo POST e o CSRF recusaria', () => {
        assert.equal(resposta.headers.get('referrer-policy'), 'same-origin');
    });

    test('sem HSTS e sem upgrade-insecure-requests (o iBico roda em http://localhost)', () => {
        const csp = diretivas(resposta.headers.get('content-security-policy'));
        assert.equal(resposta.headers.get('strict-transport-security'), null);
        assert.ok(!csp.has('upgrade-insecure-requests'));
    });
});

test('app.js usa o middleware de cabeçalhos antes dos arquivos estáticos', () => {
    const codigo = readFileSync(path.join(RAIZ, 'app.js'), 'utf8');
    const usa = codigo.indexOf('criarCabecalhosSeguranca()');
    assert.ok(usa > -1, 'app.js precisa chamar criarCabecalhosSeguranca()');
    assert.ok(usa < codigo.indexOf('express.static'), 'os cabeçalhos devem vir antes do express.static');
});

describe('views sem JavaScript inline (a CSP bloquearia)', () => {
    function listarViews(pasta) {
        return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
            const caminho = path.join(pasta, item.name);
            if (item.isDirectory()) return listarViews(caminho);
            return item.name.endsWith('.ejs') ? [caminho] : [];
        });
    }
    const views = listarViews(path.join(RAIZ, 'views'));

    test('nenhum <script> sem src (exceto JSON de dados)', () => {
        const achados = [];
        for (const arquivo of views) {
            const codigo = readFileSync(arquivo, 'utf8');
            for (const [tag] of codigo.matchAll(/<script\b[^>]*>/gi)) {
                if (!/\bsrc\s*=/.test(tag) && !/type\s*=\s*["']application\/json["']/i.test(tag)) {
                    achados.push(`${path.relative(RAIZ, arquivo)}: ${tag}`);
                }
            }
        }
        assert.deepEqual(achados, []);
    });

    test('nenhum atributo on*= (onclick etc.) nem javascript: em href', () => {
        const achados = [];
        for (const arquivo of views) {
            const codigo = readFileSync(arquivo, 'utf8');
            for (const [trecho] of codigo.matchAll(/<[a-z][^>]*\s(on[a-z]+\s*=|href\s*=\s*["']javascript:)[^>]*>/gi)) {
                achados.push(`${path.relative(RAIZ, arquivo)}: ${trecho.slice(0, 80)}`);
            }
        }
        assert.deepEqual(achados, []);
    });
});
