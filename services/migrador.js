// Migrador do banco: aplica em ordem as migrações pendentes de migrations/ e registra cada uma em versao_banco.
// Só a lógica fica aqui (testável, com o banco injetado). A conexão real e a leitura dos arquivos ficam em
// scripts/migrar.js. O banco recebe dois métodos:
//   consultar(sql, params) -> linhas (ou resultado do INSERT)
//   executar(sql)          -> roda um arquivo inteiro (a conexão deve aceitar vários comandos)
//
// Atenção: o MariaDB não desfaz ALTER TABLE/CREATE TABLE (DDL confirma sozinho). Se uma migração falhar no
// meio, o banco pode ficar pela metade e é preciso corrigir à mão antes de rodar de novo.

// Migrações que já existiam antes do controle de versão (001 a 005): na primeira execução, o migrador
// confere no schema o que cada uma cria. Se já está lá, só registra; se faltar, aplica.
export const BASELINE = {
    '001_estorno.sql': {
        tipo: 'coluna',
        tabela: 'movimentacoes_carteira',
        coluna: 'tipo_movimentacao',
        contem: 'ESTORNO'
    },
    '002_avaliacao_bidirecional.sql': { tipo: 'coluna', tabela: 'avaliacoes', coluna: 'criado_em' },
    '003_endereco_bico.sql': { tipo: 'coluna', tabela: 'bicos', coluna: 'cep' },
    '004_foto_perfil.sql': { tipo: 'tabela', tabela: 'fotos_perfil' },
    '005_notificacoes.sql': { tipo: 'tabela', tabela: 'notificacoes_leitura' }
};

const CRIAR_VERSAO_BANCO = `CREATE TABLE IF NOT EXISTS versao_banco (
    nome VARCHAR(100) PRIMARY KEY,
    aplicada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`;

// Toda consulta ao information_schema filtra por DATABASE(): o banco da conexão (DB_NAME) é o único que vale,
// assim rodar no db_bico_demo nunca enxerga as tabelas do db_bico.
async function existeTabela(banco, tabela) {
    const linhas = await banco.consultar(
        'SELECT 1 AS achou FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
        [tabela]
    );
    return linhas.length > 0;
}

async function tipoDaColuna(banco, tabela, coluna) {
    const linhas = await banco.consultar(
        'SELECT COLUMN_TYPE AS tipo FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [tabela, coluna]
    );
    return linhas.length > 0 ? String(linhas[0].tipo) : null;
}

async function jaEstaNoSchema(banco, nome) {
    const regra = BASELINE[nome];
    if (!regra) return false;
    if (regra.tipo === 'tabela') return existeTabela(banco, regra.tabela);
    const tipo = await tipoDaColuna(banco, regra.tabela, regra.coluna);
    if (tipo === null) return false;
    return regra.contem ? tipo.includes(`'${regra.contem}'`) : true;
}

// Remove a linha inteira "USE nome;" (com CRLF ou LF): quem escolhe o banco é o DB_NAME da conexão.
export function semUse(sql) {
    return sql.replace(/^[ \t]*USE[ \t]+[`\w$]+[ \t]*;[ \t]*\r?$/gim, '');
}

async function registrar(banco, nome) {
    await banco.consultar('INSERT INTO versao_banco (nome) VALUES (?)', [nome]);
}

export async function migrar({ banco, arquivos, log = () => {} }) {
    const ordenados = [...arquivos].sort((a, b) => (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0));
    const resultado = { aplicadas: [], registradas: [], jaAplicadas: [] };

    // Sem versao_banco (banco antigo): cria a tabela. Com ela, só lê o que já foi registrado.
    const existia = await existeTabela(banco, 'versao_banco');
    if (!existia) await banco.executar(CRIAR_VERSAO_BANCO);

    const registradasNoBanco = new Set(
        existia ? (await banco.consultar('SELECT nome FROM versao_banco')).map((l) => l.nome) : []
    );

    for (const { nome, sql } of ordenados) {
        if (registradasNoBanco.has(nome)) {
            resultado.jaAplicadas.push(nome);
            continue;
        }
        // As migrações 001 a 005 ainda não registradas são conferidas pelo schema (não só na primeira execução):
        // se a primeira execução parou no meio, as que já estavam no banco não são aplicadas de novo.
        if (await jaEstaNoSchema(banco, nome)) {
            await registrar(banco, nome);
            resultado.registradas.push(nome);
            log(`${nome}: já estava no banco, só registrada`);
            continue;
        }
        try {
            await banco.executar(semUse(sql));
            await registrar(banco, nome);
        } catch (erro) {
            const falha = new Error(`Falha na migração ${nome}: ${erro.message}`, { cause: erro });
            falha.migracao = nome;
            throw falha;
        }
        resultado.aplicadas.push(nome);
        log(`${nome}: aplicada`);
    }

    return resultado;
}
