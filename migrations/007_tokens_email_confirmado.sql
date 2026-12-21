-- Migração 007: tokens de e-mail e confirmação de cadastro (spec 001, US5a).
-- Para bancos db_bico já criados com um schema.sql anterior. Quem criar o banco do zero
-- com o schema.sql atual NÃO precisa executar este script.
--
-- tokens_usuario: um token por linha, de uso único. Só o sha256 do token fica no banco (o token puro vai
--   apenas no link do e-mail). `tipo` diz para que serve (confirmar_email agora; redefinir_senha e
--   confirmar_novo_email nas próximas fatias). `expira_em` é calculado pelo próprio banco (NOW()).
-- usuarios.email_confirmado_em: quando a pessoa confirmou o e-mail. NULL = ainda não confirmou.
--   As contas que já existem hoje contam como confirmadas (recebem NOW()), então ninguém é bloqueado.
--
-- Executar uma única vez, com o banco selecionado (USE db_bico). O `npm run migrar` faz isso.

USE db_bico;

CREATE TABLE IF NOT EXISTS tokens_usuario (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NOT NULL,
    tipo ENUM('confirmar_email', 'redefinir_senha', 'confirmar_novo_email') NOT NULL,
    hash_token CHAR(64) NOT NULL,
    expira_em DATETIME NOT NULL,
    usado_em DATETIME NULL,
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_tokens_usuario_hash (hash_token),
    INDEX idx_tokens_usuario_usuario_tipo (usuario_id, tipo),
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS email_confirmado_em DATETIME NULL;

UPDATE usuarios
SET email_confirmado_em = NOW()
WHERE email_confirmado_em IS NULL;
