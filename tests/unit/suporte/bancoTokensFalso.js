// Banco falso dos testes de e-mail e tokens (spec 001, fatia 7): tabelas `tokens_usuario` e `usuarios` em memória e
// um RELÓGIO PRÓPRIO (`banco.agora` = NOW() do banco, em ms), controlado pelo teste. Não é um teste: fica fora do
// glob `tests/unit/*.unit.js`.
//
// Entende as consultas de services/tokens.js e as de usuarios usadas pelo cadastro, pela confirmação e pelo reenvio.
// `banco.consultas` guarda tudo o que foi executado; `getConnection()` dá uma conexão com transação (rollback volta
// as duas tabelas ao estado do beginTransaction).
export const criarBancoFalso = ({ usuarios = [] } = {}) => {
    let tokens = [];
    let tabelaUsuarios = usuarios.map((u) => ({ email_confirmado_em: null, ...u }));
    let sessoes = [];
    let proximoToken = 1;
    let proximoUsuario = 100;

    const banco = {
        agora: Date.UTC(2026, 11, 21, 12, 0, 0),
        consultas: [],
        falharNoCommit: false,
        falharAoConfirmarUsuario: false,
        get linhas() {
            return tokens;
        },
        get usuarios() {
            return tabelaUsuarios;
        },
        // Sessões do Express na tabela `sessoes`: { sid, usuarioId } (o SQL real acha o usuário em dados.usuario.id).
        get sessoes() {
            return sessoes;
        },
        abrirSessao(sid, usuarioId) {
            sessoes.push({ sid, usuarioId });
        },
        falharAoApagarSessoes: false,
        query: async (sql, params = []) => {
            banco.consultas.push({ sql, params });
            const comando = sql.trim().split(/\s+/)[0].toUpperCase();
            const emUsuarios = /\busuarios\b/i.test(sql);

            if (comando === 'INSERT' && emUsuarios) {
                const [nome, email, cpf, idade, senha, tipoPerfil] = params;
                const id = proximoUsuario++;
                tabelaUsuarios.push({
                    id,
                    nome,
                    email,
                    cpf,
                    idade,
                    senha,
                    tipo_perfil: tipoPerfil,
                    email_confirmado_em: null
                });
                return { affectedRows: 1, insertId: BigInt(id) };
            }
            if (comando === 'DELETE' && /\bsessoes\b/i.test(sql)) {
                if (banco.falharAoApagarSessoes) throw new Error('falha ao apagar as sessões');
                const [usuarioId] = params;
                const antes = sessoes.length;
                sessoes = sessoes.filter((s) => s.usuarioId !== Number(usuarioId));
                return { affectedRows: antes - sessoes.length };
            }
            if (comando === 'UPDATE' && emUsuarios && /SET senha/i.test(sql)) {
                // SET senha = ?, email_confirmado_em = COALESCE(email_confirmado_em, NOW()) WHERE id = ?
                const [hash, id] = params;
                const usuario = tabelaUsuarios.find((u) => u.id === id);
                if (!usuario) return { affectedRows: 0 };
                usuario.senha = hash;
                if (usuario.email_confirmado_em === null) usuario.email_confirmado_em = banco.agora;
                return { affectedRows: 1 };
            }
            if (comando === 'UPDATE' && emUsuarios) {
                if (banco.falharAoConfirmarUsuario) throw new Error('falha ao gravar o usuário');
                const [id] = params;
                const usuario = tabelaUsuarios.find((u) => u.id === id);
                if (!usuario || usuario.email_confirmado_em !== null) return { affectedRows: 0 };
                usuario.email_confirmado_em = banco.agora;
                return { affectedRows: 1 };
            }
            if (comando === 'SELECT' && emUsuarios) {
                // Duplicidade no cadastro (e-mail ou CPF) ou leitura por id.
                if (/WHERE email = \? OR cpf/i.test(sql)) {
                    const [email, cpf] = params;
                    return tabelaUsuarios.filter((u) => u.email === email || u.cpf === cpf).map((u) => ({ id: u.id }));
                }
                if (/WHERE email = \?/i.test(sql)) {
                    return tabelaUsuarios.filter((u) => u.email === params[0]).map((u) => ({ ...u }));
                }
                return tabelaUsuarios.filter((u) => u.id === params[0]).map((u) => ({ ...u }));
            }

            if (comando === 'INSERT') {
                // INSERT ... VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))
                const [usuarioId, tipo, hash, segundos] = params;
                tokens.push({
                    id: proximoToken++,
                    usuario_id: usuarioId,
                    tipo,
                    hash_token: hash,
                    expira_em: banco.agora + segundos * 1000,
                    usado_em: null
                });
                return { affectedRows: 1 };
            }
            if (comando === 'UPDATE' && /WHERE usuario_id/i.test(sql)) {
                const [usuarioId, tipo] = params;
                let alteradas = 0;
                for (const l of tokens) {
                    if (l.usuario_id === usuarioId && l.tipo === tipo && l.usado_em === null) {
                        l.usado_em = banco.agora;
                        alteradas += 1;
                    }
                }
                return { affectedRows: alteradas };
            }
            if (comando === 'UPDATE') {
                const [hash, tipo] = params;
                const l = tokens.find(
                    (x) => x.hash_token === hash && x.tipo === tipo && x.usado_em === null && x.expira_em > banco.agora
                );
                if (!l) return { affectedRows: 0 };
                l.usado_em = banco.agora;
                return { affectedRows: 1 };
            }
            if (comando === 'SELECT') {
                const [hash] = params;
                const l = tokens.find((x) => x.hash_token === hash);
                if (!l) return [];
                return [
                    {
                        usuario_id: l.usuario_id,
                        tipo: l.tipo,
                        usado: l.usado_em !== null ? 1 : 0,
                        vencido: l.expira_em <= banco.agora ? 1 : 0
                    }
                ];
            }
            throw new Error(`consulta inesperada: ${sql}`);
        },
        getConnection: async () => {
            let copia = null;
            return {
                query: banco.query,
                beginTransaction: async () => {
                    copia = {
                        tokens: tokens.map((l) => ({ ...l })),
                        usuarios: tabelaUsuarios.map((u) => ({ ...u })),
                        sessoes: sessoes.map((s) => ({ ...s }))
                    };
                },
                commit: async () => {
                    if (banco.falharNoCommit) throw new Error('commit falhou');
                    copia = null;
                },
                rollback: async () => {
                    if (copia) {
                        tokens = copia.tokens;
                        tabelaUsuarios = copia.usuarios;
                        sessoes = copia.sessoes;
                    }
                    copia = null;
                },
                release: () => {}
            };
        }
    };
    return banco;
};
