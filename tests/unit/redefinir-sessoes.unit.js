// Redefinir a senha encerra as sessões da conta (spec 001, T034): apaga as linhas da conta em `sessoes` na mesma
// transação que grava a senha e que gasta o token, e renova a sessão atual. Sem banco real.
// Executar com: npm run test:unit
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_NAME = 'banco_inexistente_testes_unitarios';

const { criarRedefinidorSenha } = await import('../../controllers/senhaController.js');
const { criarToken } = await import('../../services/tokens.js');
const { default: pool } = await import('../../config/database.js');
const { criarBancoFalso } = await import('./suporte/bancoTokensFalso.js');

after(async () => {
    await pool.end().catch(() => {});
});

const ANA = { id: 7, nome: 'Ana Souza', email: 'ana@exemplo.com', senha: 'hash-antigo' };
const BIA = { id: 8, nome: 'Bia Lima', email: 'bia@exemplo.com', senha: 'hash-da-bia' };

const criarResposta = () => ({
    statusCode: 200,
    status(codigo) {
        this.statusCode = codigo;
        return this;
    },
    set() {
        return this;
    },
    render(view, dados) {
        this.dados = dados;
        return this;
    }
});

const redefinir = async (banco, token, sessao) => {
    const res = criarResposta();
    await criarRedefinidorSenha(
        banco,
        { hash: async (s) => `hash:${s}` },
        { limitador: { limpar: async () => {} }, enviarEmail: async () => {} }
    )({ body: { token, senha: 'senhaNova1', confirmarSenha: 'senhaNova1' }, session: sessao, ip: '1.1.1.1' }, res);
    return res;
};

const criarSessaoFalsa = () => ({
    regeneracoes: 0,
    regenerate(cb) {
        this.regeneracoes += 1;
        cb();
    }
});

describe('redefinir senha encerra as sessões da conta', () => {
    test('apaga todas as sessões da conta (inclusive a deste aparelho) e deixa as de outras contas', async () => {
        const banco = criarBancoFalso({ usuarios: [ANA, BIA] });
        banco.abrirSessao('ana-celular', ANA.id);
        banco.abrirSessao('ana-notebook', ANA.id);
        banco.abrirSessao('bia-celular', BIA.id);
        const token = await criarToken(banco, ANA.id, 'redefinir_senha', 3600);

        const res = await redefinir(banco, token, criarSessaoFalsa());

        assert.equal(res.dados.estado, 'redefinida');
        assert.deepEqual(
            banco.sessoes.map((s) => s.sid),
            ['bia-celular']
        );
    });

    test('procura as sessões pelo usuário dentro do JSON da sessão (JSON_VALUE)', async () => {
        const banco = criarBancoFalso({ usuarios: [ANA] });
        const token = await criarToken(banco, ANA.id, 'redefinir_senha', 3600);
        await redefinir(banco, token, criarSessaoFalsa());

        const apagar = banco.consultas.find((c) => /DELETE FROM sessoes/i.test(c.sql));
        assert.ok(apagar, 'apagou em sessoes');
        assert.match(apagar.sql, /JSON_VALUE\(dados, '\$\.usuario\.id'\)/);
        assert.deepEqual(apagar.params, [String(ANA.id)]);
    });

    test('renova a sessão atual (id novo, sem dados da anterior)', async () => {
        const banco = criarBancoFalso({ usuarios: [ANA] });
        const token = await criarToken(banco, ANA.id, 'redefinir_senha', 3600);
        const sessao = criarSessaoFalsa();
        await redefinir(banco, token, sessao);
        assert.equal(sessao.regeneracoes, 1);
    });

    test('se apagar as sessões falhar: senha e token ficam como estavam (tudo ou nada)', async () => {
        const banco = criarBancoFalso({ usuarios: [ANA] });
        banco.abrirSessao('ana-celular', ANA.id);
        banco.falharAoApagarSessoes = true;
        const token = await criarToken(banco, ANA.id, 'redefinir_senha', 3600);

        const erro = console.error;
        console.error = () => {};
        let res;
        try {
            res = await redefinir(banco, token, criarSessaoFalsa());
        } finally {
            console.error = erro;
        }

        assert.equal(res.statusCode, 500);
        assert.equal(banco.usuarios[0].senha, 'hash-antigo');
        assert.equal(banco.linhas[0].usado_em, null);
        assert.equal(banco.sessoes.length, 1);
    });
});
