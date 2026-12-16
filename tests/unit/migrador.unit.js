// Testes unitários do migrador (services/migrador.js): lógica das migrações com o banco simulado por
// injeção (nada de conexão real). Executar com: npm run test:unit
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

const { migrar, BASELINE } = await import('../../services/migrador.js');

// Banco falso em memória. Entende só as consultas que o migrador faz e guarda o que foi executado.
// Os arquivos de migração de teste declaram o efeito no schema com linhas "-- fake:tabela:X" e
// "-- fake:coluna:TABELA.COLUNA=TIPO". Um arquivo com "-- fake:falha" lança erro ao executar.
function criarBancoFalso({ tabelas = [], colunas = {}, versoes = null } = {}) {
    const estado = {
        tabelas: new Set(tabelas),
        colunas: new Map(Object.entries(colunas)),
        versoes: versoes ? new Map(versoes.map((nome) => [nome, true])) : null,
        executados: [],
        consultas: []
    };
    const banco = {
        async consultar(sql, params = []) {
            estado.consultas.push(sql);
            if (/information_schema\.TABLES/i.test(sql)) {
                const nome = params[0];
                if (nome === 'versao_banco') return estado.versoes ? [{ achou: 1 }] : [];
                return estado.tabelas.has(nome) ? [{ achou: 1 }] : [];
            }
            if (/information_schema\.COLUMNS/i.test(sql)) {
                const tipo = estado.colunas.get(`${params[0]}.${params[1]}`);
                return tipo === undefined ? [] : [{ tipo }];
            }
            if (/FROM versao_banco/i.test(sql)) {
                return [...estado.versoes.keys()].map((nome) => ({ nome }));
            }
            if (/INSERT INTO versao_banco/i.test(sql)) {
                estado.versoes.set(params[0], true);
                return { affectedRows: 1 };
            }
            throw new Error(`consulta inesperada no teste: ${sql}`);
        },
        async executar(sql) {
            estado.executados.push(sql);
            if (/CREATE TABLE IF NOT EXISTS versao_banco/i.test(sql)) {
                estado.versoes ??= new Map();
                return;
            }
            if (/-- fake:falha/.test(sql)) throw new Error('erro simulado no banco');
            for (const [, tabela] of sql.matchAll(/-- fake:tabela:(\w+)/g)) estado.tabelas.add(tabela);
            for (const [, chave, tipo] of sql.matchAll(/-- fake:coluna:([\w.]+)=(.+)/g)) {
                estado.colunas.set(chave, tipo.trim());
            }
        }
    };
    return { banco, estado };
}

const ENUM_COM_ESTORNO = "enum('ADICAO','RESERVA','CREDITO','ESTORNO')";
const ENUM_SEM_ESTORNO = "enum('ADICAO','RESERVA','CREDITO')";

// As cinco migrações que já existem, com o efeito no schema declarado.
function arquivosBase() {
    return [
        {
            nome: '001_estorno.sql',
            sql: `USE db_bico;\n-- fake:coluna:movimentacoes_carteira.tipo_movimentacao=${ENUM_COM_ESTORNO}`
        },
        { nome: '002_avaliacao_bidirecional.sql', sql: 'USE db_bico;\n-- fake:coluna:avaliacoes.criado_em=timestamp' },
        { nome: '003_endereco_bico.sql', sql: 'USE db_bico;\n-- fake:coluna:bicos.cep=char(8)' },
        { nome: '004_foto_perfil.sql', sql: 'USE db_bico;\n-- fake:tabela:fotos_perfil' },
        { nome: '005_notificacoes.sql', sql: 'USE db_bico;\n-- fake:tabela:notificacoes_leitura' }
    ];
}

// Banco antigo que já recebeu as cinco migrações à mão, mas ainda não tem versao_banco.
const SCHEMA_COMPLETO = {
    tabelas: ['fotos_perfil', 'notificacoes_leitura'],
    colunas: {
        'movimentacoes_carteira.tipo_movimentacao': ENUM_COM_ESTORNO,
        'avaliacoes.criado_em': 'timestamp',
        'bicos.cep': 'char(8)'
    }
};

const nomes = (arquivos) => arquivos.map((a) => a.nome);

describe('migrador: ordem e conteúdo do que é executado', () => {
    test('aplica as pendentes em ordem de nome, mesmo recebendo os arquivos embaralhados', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const arquivos = [
            { nome: '008_c.sql', sql: 'SELECT 8;' },
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_b.sql', sql: 'SELECT 7;' }
        ];

        const resultado = await migrar({ banco, arquivos });

        assert.deepEqual(resultado.aplicadas, ['006_a.sql', '007_b.sql', '008_c.sql']);
        assert.deepEqual(estado.executados, ['SELECT 6;', 'SELECT 7;', 'SELECT 8;']);
    });

    test('tira a linha "USE db_bico;" e nunca manda USE ao banco (vale o DB_NAME da conexão)', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const sql = '-- comentário\nUSE db_bico;\n\nALTER TABLE x ADD COLUMN y INT;\n';

        await migrar({ banco, arquivos: [{ nome: '006_x.sql', sql }] });

        assert.equal(estado.executados.length, 1);
        assert.doesNotMatch(estado.executados[0], /\bUSE\b/i);
        assert.match(estado.executados[0], /ALTER TABLE x ADD COLUMN y INT;/);
        assert.match(estado.executados[0], /-- comentário/);
    });

    test('arquivo com final de linha do Windows ("USE db_bico;\\r\\n") também perde o USE', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const sql = '-- comentário\r\nUSE db_bico;\r\nALTER TABLE x ADD COLUMN y INT;\r\n';

        await migrar({ banco, arquivos: [{ nome: '006_x.sql', sql }] });

        assert.doesNotMatch(estado.executados[0], /\bUSE\b/i);
        assert.match(estado.executados[0], /ALTER TABLE x ADD COLUMN y INT;/);
        assert.match(estado.executados[0], /-- comentário/);
    });

    test('não mexe num "USE" que não é a linha de seleção do banco (texto dentro de comentário ou de outra frase)', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const sql = "-- Executar com o banco selecionado (USE db_bico).\nINSERT INTO t VALUES ('USE x;');";

        await migrar({ banco, arquivos: [{ nome: '006_x.sql', sql }] });

        assert.equal(estado.executados[0], sql);
    });

    test('aceita USE de qualquer banco, em minúsculas e com espaços, só quando é a linha inteira', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });

        await migrar({ banco, arquivos: [{ nome: '006_x.sql', sql: '  use   db_bico_demo ;  \nSELECT 1;' }] });

        assert.doesNotMatch(estado.executados[0], /use/i);
        assert.match(estado.executados[0], /SELECT 1;/);
    });
});

describe('migrador: controle de versão', () => {
    test('pula as já registradas e aplica só a nova, registrando-a', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: ['006_a.sql'] });
        const arquivos = [
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_b.sql', sql: 'SELECT 7;' }
        ];

        const resultado = await migrar({ banco, arquivos });

        assert.deepEqual(resultado.aplicadas, ['007_b.sql']);
        assert.deepEqual(resultado.jaAplicadas, ['006_a.sql']);
        assert.deepEqual(estado.executados, ['SELECT 7;']);
        assert.deepEqual([...estado.versoes.keys()].sort(), ['006_a.sql', '007_b.sql']);
    });

    test('só registra depois que a migração deu certo', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const arquivos = [
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_b.sql', sql: '-- fake:falha' }
        ];

        await assert.rejects(() => migrar({ banco, arquivos }));

        assert.deepEqual([...estado.versoes.keys()], ['006_a.sql']);
    });

    test('para na primeira falha: informa qual arquivo falhou, não registra e não roda as seguintes', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const arquivos = [
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_quebrada.sql', sql: '-- fake:falha' },
            { nome: '008_c.sql', sql: 'SELECT 8;' }
        ];

        await assert.rejects(
            () => migrar({ banco, arquivos }),
            (erro) => {
                assert.match(erro.message, /007_quebrada\.sql/);
                assert.match(erro.message, /erro simulado no banco/);
                assert.equal(erro.migracao, '007_quebrada.sql');
                return true;
            }
        );

        assert.ok(!estado.versoes.has('007_quebrada.sql'));
        assert.ok(!estado.versoes.has('008_c.sql'));
        assert.ok(!estado.executados.includes('SELECT 8;'));
    });

    test('depois de uma falha, a segunda execução tenta de novo a que falhou (e só ela e as seguintes)', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const ruim = [
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_b.sql', sql: '-- fake:falha' }
        ];
        await assert.rejects(() => migrar({ banco, arquivos: ruim }));

        const corrigida = [ruim[0], { nome: '007_b.sql', sql: 'SELECT 7;' }];
        const resultado = await migrar({ banco, arquivos: corrigida });

        assert.deepEqual(resultado.aplicadas, ['007_b.sql']);
        assert.ok(estado.versoes.has('007_b.sql'));
    });

    test('a segunda execução seguida não faz nada', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: [] });
        const arquivos = [
            { nome: '006_a.sql', sql: 'SELECT 6;' },
            { nome: '007_b.sql', sql: 'SELECT 7;' }
        ];
        await migrar({ banco, arquivos });
        const executadosDepoisDaPrimeira = estado.executados.length;

        const segunda = await migrar({ banco, arquivos });

        assert.deepEqual(segunda.aplicadas, []);
        assert.deepEqual(segunda.registradas, []);
        assert.deepEqual(segunda.jaAplicadas, ['006_a.sql', '007_b.sql']);
        assert.equal(estado.executados.length, executadosDepoisDaPrimeira);
    });
});

describe('migrador: migrações 001 a 005 ainda não registradas são conferidas pelo schema', () => {
    test('banco antigo com tudo aplicado: cria versao_banco, só registra 001 a 005 e não executa nenhuma', async () => {
        const { banco, estado } = criarBancoFalso(SCHEMA_COMPLETO);

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.registradas, nomes(arquivosBase()));
        assert.deepEqual(resultado.aplicadas, []);
        assert.ok(estado.versoes, 'versao_banco deveria ter sido criada');
        assert.deepEqual([...estado.versoes.keys()].sort(), nomes(arquivosBase()));
        assert.deepEqual(
            estado.executados.filter((sql) => !/CREATE TABLE IF NOT EXISTS versao_banco/i.test(sql)),
            []
        );
    });

    test('versao_banco existe mas está vazia (primeira execução interrompida): confere o schema e só registra', async () => {
        const { banco, estado } = criarBancoFalso({ ...SCHEMA_COMPLETO, versoes: [] });

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.registradas, nomes(arquivosBase()));
        assert.deepEqual(resultado.aplicadas, []);
        assert.deepEqual(estado.executados, []);
        assert.deepEqual([...estado.versoes.keys()].sort(), nomes(arquivosBase()));
    });

    test('versao_banco só com 001 e 002 (execução interrompida) e schema completo: só registra 003 a 005, sem executar nada', async () => {
        const { banco, estado } = criarBancoFalso({
            ...SCHEMA_COMPLETO,
            versoes: ['001_estorno.sql', '002_avaliacao_bidirecional.sql']
        });

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.jaAplicadas, ['001_estorno.sql', '002_avaliacao_bidirecional.sql']);
        assert.deepEqual(resultado.registradas, [
            '003_endereco_bico.sql',
            '004_foto_perfil.sql',
            '005_notificacoes.sql'
        ]);
        assert.deepEqual(resultado.aplicadas, []);
        assert.deepEqual(estado.executados, []);
        assert.deepEqual([...estado.versoes.keys()].sort(), nomes(arquivosBase()));
    });

    test('banco que ficou sem a 001 (ENUM sem ESTORNO): aplica só a 001 e registra as outras', async () => {
        const { banco, estado } = criarBancoFalso({
            ...SCHEMA_COMPLETO,
            colunas: { ...SCHEMA_COMPLETO.colunas, 'movimentacoes_carteira.tipo_movimentacao': ENUM_SEM_ESTORNO }
        });

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.aplicadas, ['001_estorno.sql']);
        assert.deepEqual(resultado.registradas, nomes(arquivosBase()).slice(1));
        assert.equal(estado.versoes.size, 5);
    });

    test('banco sem a tabela da 005 e sem a coluna da 003: aplica exatamente essas duas', async () => {
        const { banco } = criarBancoFalso({
            tabelas: ['fotos_perfil'],
            colunas: {
                'movimentacoes_carteira.tipo_movimentacao': ENUM_COM_ESTORNO,
                'avaliacoes.criado_em': 'timestamp'
            }
        });

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.aplicadas, ['003_endereco_bico.sql', '005_notificacoes.sql']);
        assert.deepEqual(resultado.registradas, [
            '001_estorno.sql',
            '002_avaliacao_bidirecional.sql',
            '004_foto_perfil.sql'
        ]);
    });

    test('cada conferência olha a tabela/coluna certa de cada migração', () => {
        assert.deepEqual(BASELINE, {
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
        });
    });

    test('toda consulta ao information_schema filtra por TABLE_SCHEMA = DATABASE() (db_bico_demo não enxerga o db_bico)', async () => {
        const { banco, estado } = criarBancoFalso(SCHEMA_COMPLETO);

        await migrar({ banco, arquivos: arquivosBase() });

        const consultasAoSchema = estado.consultas.filter((sql) => /information_schema/i.test(sql));
        assert.ok(consultasAoSchema.length >= 6, 'deveria consultar versao_banco e as cinco conferências');
        for (const sql of consultasAoSchema) {
            assert.match(sql, /TABLE_SCHEMA\s*=\s*DATABASE\(\)/i, `sem filtro de schema: ${sql}`);
        }
    });

    test('migração nova (006) depois do baseline é aplicada normalmente, sem conferência de schema', async () => {
        const { banco, estado } = criarBancoFalso(SCHEMA_COMPLETO);
        const arquivos = [...arquivosBase(), { nome: '006_nova.sql', sql: 'USE db_bico;\nSELECT 6;' }];

        const resultado = await migrar({ banco, arquivos });

        assert.deepEqual(resultado.aplicadas, ['006_nova.sql']);
        assert.equal(estado.versoes.size, 6);
    });

    test('com versao_banco já existente, o schema das migrações não é conferido (confia no registro)', async () => {
        const { banco, estado } = criarBancoFalso({ versoes: nomes(arquivosBase()) });

        const resultado = await migrar({ banco, arquivos: arquivosBase() });

        assert.deepEqual(resultado.aplicadas, []);
        assert.deepEqual(resultado.registradas, []);
        assert.ok(estado.consultas.every((sql) => !/information_schema\.COLUMNS/i.test(sql)));
    });
});
