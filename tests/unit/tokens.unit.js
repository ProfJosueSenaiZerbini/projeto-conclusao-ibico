// Tokens de e-mail (spec 001, T026): gera, guarda só o sha256, valida validade, uso único e tipo.
// Sem banco real: o banco é uma tabela simulada com RELÓGIO PRÓPRIO (NOW() do banco). A validade nunca usa o
// relógio do JavaScript, então o fuso do Node e o do MariaDB não podem divergir. Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { criarToken, invalidarTokens, consumirToken, consumirTokenEmTransacao, hashDoToken } =
    await import('../../services/tokens.js');

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

const { criarBancoFalso } = await import('./suporte/bancoTokensFalso.js');

describe('criarToken', () => {
    test('devolve o token puro e grava só o sha256', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 24 * 3600);

        assert.match(token, /^[0-9a-f]{64}$/);
        assert.equal(banco.linhas.length, 1);
        assert.equal(banco.linhas[0].hash_token, sha256(token));
        assert.equal(hashDoToken(token), sha256(token));
        assert.notEqual(banco.linhas[0].hash_token, token);
        // O token puro não aparece em nenhum parâmetro de SQL.
        assert.ok(!banco.consultas.some((c) => c.params.includes(token)));
    });

    test('dois tokens nunca se repetem', async () => {
        const banco = criarBancoFalso();
        const a = await criarToken(banco, 1, 'confirmar_email', 60);
        const b = await criarToken(banco, 1, 'confirmar_email', 60);
        assert.notEqual(a, b);
    });

    test('a validade vem do relógio do banco: DATE_ADD(NOW(), INTERVAL ? SECOND), sem data do JavaScript', async () => {
        const banco = criarBancoFalso();
        await criarToken(banco, 1, 'confirmar_email', 86400);

        const { sql, params } = banco.consultas[0];
        assert.match(sql, /DATE_ADD\(NOW\(\), INTERVAL \? SECOND\)/);
        assert.ok(!params.some((p) => p instanceof Date), 'nenhum parâmetro é Date');
        assert.deepEqual(params.slice(0, 2), [1, 'confirmar_email']);
        assert.equal(params[3], 86400);
    });

    test('recusa tipo desconhecido e duração inválida, sem gravar', async () => {
        const banco = criarBancoFalso();
        await assert.rejects(() => criarToken(banco, 1, 'qualquer', 60));
        await assert.rejects(() => criarToken(banco, 1, 'confirmar_email', 0));
        await assert.rejects(() => criarToken(banco, 1, 'confirmar_email', -5));
        await assert.rejects(() => criarToken(banco, 1, 'confirmar_email', 1.5));
        assert.equal(banco.linhas.length, 0);
    });
});

describe('consumirToken', () => {
    test('token válido: ok, devolve o usuário e marca como usado', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);

        assert.deepEqual(await consumirToken(banco, token, 'confirmar_email'), { ok: true, usuarioId: 7 });
        assert.notEqual(banco.linhas[0].usado_em, null);
    });

    test('uso único: a segunda vez diz "usado"', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);
        await consumirToken(banco, token, 'confirmar_email');

        assert.deepEqual(await consumirToken(banco, token, 'confirmar_email'), {
            ok: false,
            motivo: 'usado',
            usuarioId: 7
        });
    });

    test('vencido pelo relógio do BANCO (o JavaScript não participa)', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);

        banco.agora += 3599 * 1000; // ainda vale
        const quase = await consumirToken(banco, token, 'confirmar_email');
        assert.equal(quase.ok, true);

        const outro = await criarToken(banco, 8, 'confirmar_email', 3600);
        banco.agora += 3601 * 1000; // passou
        const resultado = await consumirToken(banco, outro, 'confirmar_email');
        assert.deepEqual(resultado, { ok: false, motivo: 'vencido', usuarioId: 8 });
        assert.equal(banco.linhas.find((l) => l.usuario_id === 8).usado_em, null, 'vencido não é marcado como usado');
    });

    test('tipo diferente conta como inválido e não gasta o token', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'redefinir_senha', 3600);

        assert.deepEqual(await consumirToken(banco, token, 'confirmar_email'), { ok: false, motivo: 'invalido' });
        assert.equal(banco.linhas[0].usado_em, null);
        assert.equal((await consumirToken(banco, token, 'redefinir_senha')).ok, true);
    });

    test('formato estranho (vazio, curto, não hexadecimal, não texto): inválido, sem consultar o banco', async () => {
        const banco = criarBancoFalso();
        for (const token of ['', 'abc', undefined, null, 123, ['x'], { a: 1 }, 'z'.repeat(64), 'F'.repeat(64)]) {
            assert.deepEqual(await consumirToken(banco, token, 'confirmar_email'), { ok: false, motivo: 'invalido' });
        }
        assert.equal(banco.consultas.length, 0);
    });

    test('token bem formado que não existe: inválido', async () => {
        const banco = criarBancoFalso();
        assert.deepEqual(await consumirToken(banco, 'f'.repeat(64), 'confirmar_email'), {
            ok: false,
            motivo: 'invalido'
        });
    });
});

describe('invalidarTokens', () => {
    test('marca como usados os pendentes do usuário e do tipo, e só eles', async () => {
        const banco = criarBancoFalso();
        const antigo = await criarToken(banco, 7, 'confirmar_email', 3600);
        const deOutro = await criarToken(banco, 8, 'confirmar_email', 3600);
        const deOutroTipo = await criarToken(banco, 7, 'redefinir_senha', 3600);

        await invalidarTokens(banco, 7, 'confirmar_email');

        assert.equal((await consumirToken(banco, antigo, 'confirmar_email')).motivo, 'usado');
        assert.equal((await consumirToken(banco, deOutro, 'confirmar_email')).ok, true);
        assert.equal((await consumirToken(banco, deOutroTipo, 'redefinir_senha')).ok, true);
    });
});

describe('consumirTokenEmTransacao', () => {
    test('roda a ação com o usuário na MESMA transação e confirma tudo junto', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);
        const chamadas = [];

        const resultado = await consumirTokenEmTransacao(
            banco,
            token,
            'confirmar_email',
            async (conexao, usuarioId) => {
                chamadas.push(usuarioId);
                assert.equal(typeof conexao.query, 'function');
            }
        );

        assert.deepEqual(resultado, { ok: true, usuarioId: 7 });
        assert.deepEqual(chamadas, [7]);
        assert.notEqual(banco.linhas[0].usado_em, null);
    });

    test('se a ação falha (ex.: gravar email_confirmado_em), o token volta a valer e o erro sobe', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);

        await assert.rejects(
            () =>
                consumirTokenEmTransacao(banco, token, 'confirmar_email', async () => {
                    throw new Error('falha ao gravar o usuário');
                }),
            /falha ao gravar o usuário/
        );

        assert.equal(banco.linhas[0].usado_em, null, 'sem token usado com conta não confirmada');
        assert.equal((await consumirToken(banco, token, 'confirmar_email')).ok, true);
    });

    test('se o commit falha, desfaz o uso do token', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 3600);
        banco.falharNoCommit = true;

        await assert.rejects(() => consumirTokenEmTransacao(banco, token, 'confirmar_email', async () => {}));
        assert.equal(banco.linhas[0].usado_em, null);
    });

    test('token inválido, usado ou vencido: não roda a ação', async () => {
        const banco = criarBancoFalso();
        const token = await criarToken(banco, 7, 'confirmar_email', 60);
        let rodou = 0;
        const acao = async () => {
            rodou += 1;
        };

        assert.equal(
            (await consumirTokenEmTransacao(banco, 'f'.repeat(64), 'confirmar_email', acao)).motivo,
            'invalido'
        );
        await consumirTokenEmTransacao(banco, token, 'confirmar_email', acao);
        assert.equal((await consumirTokenEmTransacao(banco, token, 'confirmar_email', acao)).motivo, 'usado');
        const vencendo = await criarToken(banco, 7, 'confirmar_email', 60);
        banco.agora += 61 * 1000;
        assert.equal((await consumirTokenEmTransacao(banco, vencendo, 'confirmar_email', acao)).motivo, 'vencido');

        assert.equal(rodou, 1);
    });
});
