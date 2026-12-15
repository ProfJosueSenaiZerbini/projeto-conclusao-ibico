// Aplica no banco as migrações pendentes de migrations/ (npm run migrar).
//
// Usa o banco do DB_NAME do .env (db_bico, ou db_bico_demo se for o caso). As migrações já aplicadas ficam
// registradas na tabela versao_banco, então rodar duas vezes seguidas não faz nada na segunda.
//
// Atenção: o MariaDB não desfaz ALTER TABLE. Se uma migração falhar no meio, o banco pode ficar pela metade:
// corrija à mão antes de rodar de novo.
import 'dotenv/config';
import mariadb from 'mariadb';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrar } from '../services/migrador.js';

const PASTA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

function lerMigracoes() {
    return readdirSync(PASTA)
        .filter((nome) => /^\d{3}_.+\.sql$/.test(nome))
        .map((nome) => ({ nome, sql: readFileSync(path.join(PASTA, nome), 'utf8') }));
}

async function main() {
    if (!process.env.DB_NAME) {
        console.error('DB_NAME não está definido no .env.');
        process.exitCode = 1;
        return;
    }

    // Uma conexão só (não a pool do app), com vários comandos por arquivo.
    const conexao = await mariadb.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        port: process.env.DB_PORT || 3306,
        multipleStatements: true
    });

    try {
        console.log(`Banco: ${process.env.DB_NAME}`);
        const resultado = await migrar({
            banco: {
                consultar: (sql, params) => conexao.query(sql, params),
                executar: (sql) => conexao.query(sql)
            },
            arquivos: lerMigracoes(),
            log: (mensagem) => console.log(`  ${mensagem}`)
        });
        const { aplicadas, registradas } = resultado;
        if (aplicadas.length === 0 && registradas.length === 0) {
            console.log('Nada a fazer: o banco já está atualizado.');
        } else {
            console.log(`Pronto: ${aplicadas.length} aplicada(s), ${registradas.length} só registrada(s).`);
        }
    } finally {
        await conexao.end();
    }
}

main().catch((erro) => {
    console.error(erro.message);
    process.exitCode = 1;
});
