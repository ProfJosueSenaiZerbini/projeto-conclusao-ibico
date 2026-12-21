// Migração 007 (tokens de e-mail e usuarios.email_confirmado_em) e o schema.sql (spec 001, T025).
// Só lê arquivos: não acessa banco. Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ler = (arquivo) => readFileSync(path.join(RAIZ, arquivo), 'utf8');

const MIGRACAO = '007_tokens_email_confirmado.sql';

describe('migração 007', () => {
    const sql = ler(`migrations/${MIGRACAO}`);

    test('traz a linha USE e é idempotente', () => {
        assert.match(sql, /^USE db_bico;/m);
        assert.match(sql, /CREATE TABLE IF NOT EXISTS tokens_usuario/);
        assert.match(sql, /ADD COLUMN IF NOT EXISTS email_confirmado_em/);
    });

    test('contas existentes ficam confirmadas', () => {
        assert.match(sql, /UPDATE usuarios\s+SET email_confirmado_em = NOW\(\)\s+WHERE email_confirmado_em IS NULL/);
    });

    test('guarda só o hash do token, com tipo, validade e uso', () => {
        for (const coluna of ['usuario_id', 'tipo', 'hash_token', 'expira_em', 'usado_em', 'criado_em']) {
            assert.match(sql, new RegExp(`\\b${coluna}\\b`), coluna);
        }
        assert.match(sql, /'confirmar_email'/);
    });
});

describe('schema.sql', () => {
    const schema = ler('schema.sql');

    test('traz a tabela e a coluna novas', () => {
        assert.match(schema, /CREATE TABLE IF NOT EXISTS tokens_usuario/);
        assert.match(schema, /email_confirmado_em/);
    });

    test('registra a 007 no INSERT IGNORE de versao_banco', () => {
        assert.ok(schema.includes(`('${MIGRACAO}')`));
    });
});
