-- iBico - schema do banco (MariaDB 10.11+). Todos os valores financeiros são simulados.
-- Importar somente em um banco novo e vazio (CREATE TABLE IF NOT EXISTS não altera tabelas já existentes).
CREATE DATABASE IF NOT EXISTS db_bico
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_general_ci;
USE db_bico;

-- Tabela de Usuários
CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    cpf VARCHAR(14) UNIQUE NOT NULL,
    idade INT NOT NULL,
    senha VARCHAR(255) NOT NULL,
    tipo_perfil VARCHAR(50) NOT NULL,
    saldo_simulado DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    email_confirmado_em DATETIME NULL,
    CONSTRAINT chk_usuarios_saldo CHECK (saldo_simulado >= 0),
    CONSTRAINT chk_usuarios_idade CHECK (idade BETWEEN 18 AND 90)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Tabela de Bicos (Vagas)
CREATE TABLE IF NOT EXISTS bicos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    contratante_id INT NOT NULL,
    trabalhador_id INT DEFAULT NULL,
    titulo VARCHAR(100) NOT NULL,
    descricao TEXT NOT NULL,
    valor DECIMAL(10, 2) NOT NULL,
    data_servico DATE NOT NULL,
    horario VARCHAR(20) NOT NULL,
    bairro VARCHAR(100) NOT NULL,
    -- Endereço verificado pelo CEP (NULL nos bicos publicados antes da verificação).
    -- O CEP é gravado só com os 8 dígitos; logradouro, bairro, cidade e UF vêm da consulta do CEP.
    cep CHAR(8) DEFAULT NULL,
    logradouro VARCHAR(150) DEFAULT NULL,
    numero VARCHAR(10) DEFAULT NULL,
    complemento VARCHAR(60) DEFAULT NULL,
    cidade VARCHAR(100) DEFAULT NULL,
    uf CHAR(2) DEFAULT NULL,
    status ENUM('Aberto', 'Em andamento', 'Finalizado', 'Cancelado') DEFAULT 'Aberto',
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, -- Data/hora em que o bico foi publicado
    CONSTRAINT fk_bicos_contratante FOREIGN KEY (contratante_id) REFERENCES usuarios(id),
    CONSTRAINT fk_bicos_trabalhador FOREIGN KEY (trabalhador_id) REFERENCES usuarios(id),
    CONSTRAINT chk_bicos_valor CHECK (valor > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Tabela de Avaliações
CREATE TABLE IF NOT EXISTS avaliacoes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    bico_id INT NOT NULL,
    avaliador_id INT NOT NULL,
    avaliado_id INT NOT NULL,
    nota TINYINT NOT NULL,
    comentario VARCHAR(500) DEFAULT NULL,
    criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    data_atualizacao TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    -- Cada participante avalia o bico uma vez (contratante -> trabalhador e trabalhador -> contratante).
    CONSTRAINT uk_avaliacoes_bico_avaliador UNIQUE (bico_id, avaliador_id),
    CONSTRAINT chk_avaliacoes_nota CHECK (nota BETWEEN 1 AND 5),
    CONSTRAINT chk_avaliacoes_participantes CHECK (avaliador_id <> avaliado_id),
    CONSTRAINT fk_avaliacoes_bico
        FOREIGN KEY (bico_id) REFERENCES bicos(id),
    CONSTRAINT fk_avaliacoes_avaliador
        FOREIGN KEY (avaliador_id) REFERENCES usuarios(id),
    CONSTRAINT fk_avaliacoes_avaliado
        FOREIGN KEY (avaliado_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Eventos de status e outras ações relacionadas aos bicos
CREATE TABLE IF NOT EXISTS historico_eventos_bicos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    bico_id INT NOT NULL,
    usuario_id INT NOT NULL,
    tipo_evento VARCHAR(50) NOT NULL,
    status_anterior ENUM('Aberto', 'Em andamento', 'Finalizado', 'Cancelado') DEFAULT NULL,
    status_novo ENUM('Aberto', 'Em andamento', 'Finalizado', 'Cancelado') DEFAULT NULL,
    observacao VARCHAR(255) DEFAULT NULL,
    data_evento TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_eventos_bico FOREIGN KEY (bico_id)
        REFERENCES bicos(id) ON DELETE RESTRICT,
    CONSTRAINT fk_eventos_usuario FOREIGN KEY (usuario_id)
        REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Tabela de Candidaturas
-- Relaciona o trabalhador ao bico e armazena o status atual da candidatura
CREATE TABLE IF NOT EXISTS candidaturas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    bico_id INT NOT NULL,
    trabalhador_id INT NOT NULL,
    status ENUM('Pendente', 'Aceito', 'Recusado', 'Cancelado') DEFAULT 'Pendente',
    mensagem TEXT DEFAULT NULL, -- Mensagem opcional do trabalhador ao se candidatar
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    -- Restrições de Chave Estrangeira
    CONSTRAINT fk_candidaturas_bico FOREIGN KEY (bico_id) 
	REFERENCES bicos(id) ON DELETE CASCADE,
    CONSTRAINT fk_candidaturas_trabalhador FOREIGN KEY (trabalhador_id) 
	REFERENCES usuarios(id) ON DELETE CASCADE,
    CONSTRAINT uk_bico_trabalhador UNIQUE (bico_id, trabalhador_id)
      -- Impede que o mesmo trabalhador se candidate mais de uma vez ao mesmo bico
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Mensagens vinculadas à candidatura aceita que representa a conversa
CREATE TABLE IF NOT EXISTS mensagens_chat (
    id INT AUTO_INCREMENT PRIMARY KEY,
    candidatura_id INT NOT NULL,
    remetente_id INT NOT NULL,
    texto TEXT NOT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_mensagens_chat_candidatura FOREIGN KEY (candidatura_id)
        REFERENCES candidaturas(id) ON DELETE CASCADE,
    CONSTRAINT fk_mensagens_chat_remetente FOREIGN KEY (remetente_id)
        REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Tabela de Histórico de Status da Candidatura
CREATE TABLE IF NOT EXISTS historico_candidaturas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    candidatura_id INT NOT NULL,
    status_anterior ENUM('Pendente', 'Aceito', 'Recusado', 'Cancelado') DEFAULT NULL,
    status_novo ENUM('Pendente', 'Aceito', 'Recusado', 'Cancelado') NOT NULL,
    alterado_por INT NOT NULL, -- ID do usuário (Contratante ou Trabalhador) que fez a alteração
    observacao VARCHAR(255) DEFAULT NULL,
    data_alteracao TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_historico_candidatura FOREIGN KEY (candidatura_id) 
	REFERENCES candidaturas(id) ON DELETE CASCADE,
    CONSTRAINT fk_historico_alterado_por FOREIGN KEY (alterado_por) 
	REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- Tabela de Movimentações da Carteira
CREATE TABLE IF NOT EXISTS movimentacoes_carteira (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NOT NULL,
    bico_id INT DEFAULT NULL,
    tipo_movimentacao ENUM('ADICAO', 'RESERVA', 'CREDITO', 'ESTORNO') NOT NULL,
    valor DECIMAL(10, 2) NOT NULL,
    descricao VARCHAR(255) DEFAULT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_movimentacoes_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id),

    CONSTRAINT fk_movimentacoes_bico
        FOREIGN KEY (bico_id) REFERENCES bicos(id),

    CONSTRAINT uk_movimentacao_bico_tipo
        UNIQUE (bico_id, tipo_movimentacao),

    CONSTRAINT chk_movimentacao_valor
        CHECK (valor > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- Tabela de Fotos de Perfil (uma por usuário; quem não tem foto aparece com as iniciais)
-- Fica separada de usuarios para a imagem nunca vir junto nas consultas da conta.
-- tipo é o Content-Type detectado pelos bytes do arquivo (image/jpeg, image/png ou image/webp).
CREATE TABLE IF NOT EXISTS fotos_perfil (
    usuario_id INT PRIMARY KEY,
    tipo VARCHAR(20) NOT NULL,
    dados MEDIUMBLOB NOT NULL,
    atualizado_em TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    CONSTRAINT fk_fotos_perfil_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- Leitura das notificações (uma linha por usuário).
-- As notificações do trabalhador vêm de historico_candidaturas (aceite e recusas feitas por outra pessoa);
-- aqui fica só até qual registro do histórico ele já viu.
CREATE TABLE IF NOT EXISTS notificacoes_leitura (
    usuario_id INT PRIMARY KEY,
    ultimo_lido_id INT NOT NULL DEFAULT 0,
    atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_notificacoes_leitura_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- Sessões do Express e limite de tentativas de login (migração 006).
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


-- Tokens de e-mail (confirmar cadastro etc.) e usuarios.email_confirmado_em (migração 007).
-- Só o sha256 do token fica no banco; `expira_em` é calculado pelo próprio banco (NOW()).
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


-- Controle de versão do banco (usado por `npm run migrar`).
-- O schema.sql já traz tudo das migrações 001 a 007, então elas entram como aplicadas.
-- Migrações novas (008 em diante) são aplicadas pelo `npm run migrar`.
CREATE TABLE IF NOT EXISTS versao_banco (
    nome VARCHAR(100) PRIMARY KEY,
    aplicada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT IGNORE INTO versao_banco (nome) VALUES
    ('001_estorno.sql'),
    ('002_avaliacao_bidirecional.sql'),
    ('003_endereco_bico.sql'),
    ('004_foto_perfil.sql'),
    ('005_notificacoes.sql'),
    ('006_sessoes_tentativas_login.sql'),
    ('007_tokens_email_confirmado.sql');
