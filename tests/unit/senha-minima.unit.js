// Senha nova com no mínimo 8 caracteres (spec 001, T032): cadastro, troca e redefinição. Quem já tem conta continua
// entrando com a senha antiga (o login não usa validarSenha). Sem banco real.
// Executar com: npm run test:unit
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const { validarSenha } = await import('../../validations/usuarioValidation.js');
const { criarCadastradorUsuario } = await import('../../controllers/authController.js');
const { criarAtualizadorSenha } = await import('../../controllers/perfilController.js');
const { default: pool } = await import('../../config/database.js');

after(async () => {
    await pool.end().catch(() => {});
});

const criarRespostaFalsa = () => ({
    statusCode: 200,
    status(codigo) {
        this.statusCode = codigo;
        return this;
    },
    render(view, dados) {
        this.view = view;
        this.dados = dados;
        return this;
    },
    send(corpo) {
        this.corpo = corpo;
        return this;
    },
    redirect(url) {
        this.redirecionadoPara = url;
        return this;
    }
});

describe('validarSenha: mínimo de 8 caracteres', () => {
    test('7 recusa, 8 aceita, 72 bytes é o teto', () => {
        assert.equal(validarSenha('abcdefg'), false);
        assert.equal(validarSenha('123456'), false);
        assert.equal(validarSenha('abcdefgh'), true);
        assert.equal(validarSenha('a'.repeat(72)), true);
        assert.equal(validarSenha('a'.repeat(73)), false);
        assert.equal(validarSenha(undefined), false);
    });

    test('conta caracteres, não bytes (8 acentuadas passam)', () => {
        assert.equal(validarSenha('ááááááá'), false);
        assert.equal(validarSenha('áááááááá'), true);
    });
});

describe('cadastro com senha curta', () => {
    const corpo = (senha) => ({
        nome: 'Maria Teste',
        email: 'maria@exemplo.com',
        cpf: '52998224725',
        idade: '30',
        senha,
        confirmarSenha: senha,
        tipoPerfil: 'trabalhador',
        termos: 'on',
        maiorIdade: 'true'
    });

    test('7 caracteres: 400 com mensagem clara, nada gravado', async () => {
        const consultas = [];
        const banco = { query: async (sql) => consultas.push(sql) };
        const res = criarRespostaFalsa();
        await criarCadastradorUsuario(banco, { genSalt: async () => 's', hash: async () => 'h' })(
            { body: corpo('abcdefg') },
            res
        );
        assert.equal(res.statusCode, 400);
        assert.match(res.dados.erro, /ao menos 8 caracteres/);
        assert.equal(consultas.length, 0);
    });
});

describe('trocar a senha com senha nova curta', () => {
    const tentar = async (novaSenha) => {
        const consultas = [];
        const banco = { query: async (sql) => (consultas.push(sql), [{ senha: 'hash' }]) };
        const res = criarRespostaFalsa();
        await criarAtualizadorSenha(banco, { compare: async () => true, hash: async () => 'novo' })(
            { session: { usuario: { id: 1 } }, body: { senhaAtual: 'x', novaSenha, confirmarNovaSenha: novaSenha } },
            res
        );
        return { res, consultas };
    };

    test('7 caracteres: 400 com mensagem clara, banco intocado', async () => {
        const { res, consultas } = await tentar('abcdefg');
        assert.equal(res.statusCode, 400);
        assert.match(res.corpo, /ao menos 8 caracteres/);
        assert.equal(consultas.length, 0);
    });
});
