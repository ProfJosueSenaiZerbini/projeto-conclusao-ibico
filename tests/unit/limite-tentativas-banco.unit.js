// Testes do limite de tentativas de login guardado no banco (spec 001, T019). Banco simulado em memória.
// Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { criarLimitadorTentativasBanco, MAXIMO_TENTATIVAS_LOGIN, JANELA_TENTATIVAS_LOGIN_MS } =
    await import('../../services/limiteTentativas.js');

// Banco falso com a tabela `tentativas_login`. Devolve `inicio` como BigInt, como o driver mariadb faz com BIGINT.
const criarBancoFalso = () => {
    const tabela = new Map(); // chave -> { falhas, inicio }
    const banco = {
        tabela,
        query: async (sql, params = []) => {
            const comando = sql.trim().split(/\s+/)[0].toUpperCase();
            if (comando === 'SELECT') {
                const linha = tabela.get(params[0]);
                return linha ? [{ falhas: linha.falhas, inicio: BigInt(linha.inicio) }] : [];
            }
            if (comando === 'INSERT') {
                const [chave, instante, janela] = params;
                const linha = tabela.get(chave);
                if (!linha) tabela.set(chave, { falhas: 1, inicio: instante });
                else if (instante - linha.inicio >= janela) tabela.set(chave, { falhas: 1, inicio: instante });
                else linha.falhas += 1;
                return { affectedRows: 1 };
            }
            if (comando === 'DELETE' && /WHERE chave/i.test(sql)) {
                tabela.delete(params[0]);
                return { affectedRows: 1 };
            }
            if (comando === 'DELETE') {
                const [limite] = params; // apaga as que começaram em `limite` ou antes
                for (const [chave, linha] of tabela) if (linha.inicio <= limite) tabela.delete(chave);
                return { affectedRows: 1 };
            }
            throw new Error(`consulta inesperada: ${sql}`);
        }
    };
    return banco;
};

const criarRelogio = () => {
    let instante = 1_000_000;
    return { agora: () => instante, avancar: (ms) => (instante += ms) };
};

const falhar = async (limitador, chave, vezes) => {
    for (let i = 0; i < vezes; i++) await limitador.registrarFalha(chave);
};

describe('limite de tentativas de login no banco', () => {
    test('sem falhas, não bloqueia', async () => {
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso());
        assert.equal(await limitador.bloqueado('1.1.1.1|ana@exemplo.com'), false);
    });

    test(`bloqueia a partir da ${MAXIMO_TENTATIVAS_LOGIN}ª falha, não antes`, async () => {
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso());
        await falhar(limitador, 'k', MAXIMO_TENTATIVAS_LOGIN - 1);
        assert.equal(await limitador.bloqueado('k'), false);

        await limitador.registrarFalha('k');
        assert.equal(await limitador.bloqueado('k'), true);
    });

    test('o bloqueio sobrevive a um reinício: outro limitador sobre o mesmo banco continua bloqueando', async () => {
        const banco = criarBancoFalso();
        await falhar(criarLimitadorTentativasBanco(banco), 'k', MAXIMO_TENTATIVAS_LOGIN);

        const depoisDoReinicio = criarLimitadorTentativasBanco(banco);

        assert.equal(await depoisDoReinicio.bloqueado('k'), true);
    });

    test('chaves diferentes (outro IP ou outro e-mail) são independentes', async () => {
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso());
        await falhar(limitador, '1.1.1.1|ana@exemplo.com', MAXIMO_TENTATIVAS_LOGIN);

        assert.equal(await limitador.bloqueado('1.1.1.1|ana@exemplo.com'), true);
        assert.equal(await limitador.bloqueado('2.2.2.2|ana@exemplo.com'), false);
        assert.equal(await limitador.bloqueado('1.1.1.1|bia@exemplo.com'), false);
    });

    test('o bloqueio acaba quando a janela de 15 minutos da primeira falha vence', async () => {
        const relogio = criarRelogio();
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso(), { agora: relogio.agora });
        await falhar(limitador, 'k', MAXIMO_TENTATIVAS_LOGIN);

        relogio.avancar(JANELA_TENTATIVAS_LOGIN_MS - 1);
        assert.equal(await limitador.bloqueado('k'), true);

        relogio.avancar(1);
        assert.equal(await limitador.bloqueado('k'), false);
    });

    test('falha depois de a janela vencer começa uma janela nova (conta 1, não 6)', async () => {
        const relogio = criarRelogio();
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso(), { agora: relogio.agora });
        await falhar(limitador, 'k', MAXIMO_TENTATIVAS_LOGIN - 1);

        relogio.avancar(JANELA_TENTATIVAS_LOGIN_MS);
        await limitador.registrarFalha('k');

        assert.equal(await limitador.bloqueado('k'), false);
        await falhar(limitador, 'k', MAXIMO_TENTATIVAS_LOGIN - 2);
        assert.equal(await limitador.bloqueado('k'), false, '4 falhas na janela nova ainda não bloqueiam');
        await limitador.registrarFalha('k');
        assert.equal(await limitador.bloqueado('k'), true);
    });

    test('limpar zera o contador', async () => {
        const limitador = criarLimitadorTentativasBanco(criarBancoFalso());
        await falhar(limitador, 'k', MAXIMO_TENTATIVAS_LOGIN);

        await limitador.limpar('k');

        assert.equal(await limitador.bloqueado('k'), false);
    });

    test('registrar uma falha apaga do banco as chaves de janelas já vencidas', async () => {
        const relogio = criarRelogio();
        const banco = criarBancoFalso();
        const limitador = criarLimitadorTentativasBanco(banco, { agora: relogio.agora });
        await limitador.registrarFalha('antiga');

        relogio.avancar(JANELA_TENTATIVAS_LOGIN_MS);
        await limitador.registrarFalha('nova');

        assert.deepEqual([...banco.tabela.keys()], ['nova']);
    });
});

// ---------------------------------------------------------------- chave com hash (LGPD, princípio VI)
const { chaveTentativaLogin } = await import('../../services/limiteTentativas.js');

describe('chaveTentativaLogin: o banco não guarda IP nem e-mail em texto puro', () => {
    test('64 caracteres hexadecimais (sha256)', () => {
        assert.match(chaveTentativaLogin('203.0.113.7', 'ana@exemplo.com'), /^[0-9a-f]{64}$/);
    });

    test('igual para o mesmo IP e e-mail; diferente para outro e-mail ou outro IP', () => {
        const base = chaveTentativaLogin('203.0.113.7', 'ana@exemplo.com');
        assert.equal(chaveTentativaLogin('203.0.113.7', 'ana@exemplo.com'), base);
        assert.notEqual(chaveTentativaLogin('203.0.113.7', 'bia@exemplo.com'), base);
        assert.notEqual(chaveTentativaLogin('203.0.113.8', 'ana@exemplo.com'), base);
    });

    test('não contém o e-mail nem o IP', () => {
        const chave = chaveTentativaLogin('203.0.113.7', 'ana@exemplo.com');
        assert.ok(!chave.includes('ana'));
        assert.ok(!chave.includes('exemplo'));
        assert.ok(!chave.includes('203.0.113.7'));
    });

    test('IP ausente não quebra e continua em hexadecimal', () => {
        assert.match(chaveTentativaLogin(undefined, 'ana@exemplo.com'), /^[0-9a-f]{64}$/);
    });
});
