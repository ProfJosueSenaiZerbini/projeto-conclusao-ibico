// Testes da máscara do CPF (spec 001, T020, FR-006). Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { mascararCpf, CPF_MASCARADO_VAZIO } = await import('../../services/cpf.js');

describe('mascararCpf', () => {
    test('só números: mostra os 6 dígitos do meio', () => {
        assert.equal(mascararCpf('12345678909'), '***.456.789-**');
    });

    test('já formatado: mesmo resultado', () => {
        assert.equal(mascararCpf('123.456.789-09'), '***.456.789-**');
    });

    test('nunca devolve os primeiros 3 nem os últimos 2 dígitos', () => {
        const mascarado = mascararCpf('12345678909');
        assert.ok(!mascarado.includes('123'));
        assert.ok(!mascarado.includes('09'));
    });

    for (const valor of [null, undefined, '', '123', 'abc', 12345678909, {}, ['12345678909'], '123456789012']) {
        test(`valor inesperado ${JSON.stringify(valor)}: texto todo mascarado, sem dígito nenhum`, () => {
            const resultado = mascararCpf(valor);
            assert.equal(resultado, CPF_MASCARADO_VAZIO);
            assert.ok(!/\d/.test(resultado));
        });
    }
});
