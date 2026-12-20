-- Migração 006: sessões e limite de tentativas de login no banco (spec 001, US3).
-- Para bancos db_bico já criados com um schema.sql anterior. Quem criar o banco do zero
-- com o schema.sql atual NÃO precisa executar este script.
--
-- sessoes: uma linha por sessão do Express (id, dados em JSON, validade). Assim o login sobrevive
--   a um reinício do servidor. Linhas vencidas são apagadas pelo servidor a cada hora.
-- tentativas_login: falhas de login por chave (IP + e-mail). `inicio` é o instante (em milissegundos)
--   da primeira falha da janela atual; o bloqueio de 5 falhas / 15 min sobrevive ao reinício.
--
-- Executar uma única vez, com o banco selecionado (USE db_bico). O `npm run migrar` faz isso.

USE db_bico;

CREATE TABLE IF NOT EXISTS sessoes (
    sid VARCHAR(128) PRIMARY KEY,
    dados MEDIUMTEXT NOT NULL,
    expira_em DATETIME NOT NULL,

    INDEX idx_sessoes_expira_em (expira_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS tentativas_login (
    chave VARCHAR(255) PRIMARY KEY,
    falhas INT NOT NULL DEFAULT 0,
    inicio BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
