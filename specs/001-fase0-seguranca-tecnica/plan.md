# Plano técnico: Fase 0, base de segurança técnica

**Spec**: [spec.md](spec.md) (aprovada em 2026-12-15) · **Branch**: `001-fase0-seguranca-tecnica` · **Data**: 2026-12-15

## Resumo

Fechar as portas técnicas básicas antes das Fases 1 e 2: dependências sem falhas, migrações com controle de versão,
CSRF + `helmet`, sessões e limite de login no MariaDB, limite de pedidos, confirmação de e-mail e "esqueci minha senha",
troca de e-mail com senha e fotos sem GPS. Tudo roda no PC (sem deploy).

## Contexto técnico

- Node 22, Express 5, EJS, MariaDB 10.11+/11 com o driver `mariadb` (pool em `config/database.js`), ES modules.
- Testes: `node --test` (unitários, 249 hoje, com o banco simulado por injeção) e Playwright (E2E, Firefox, `CEP_FAKE=1`).
- CI: GitHub Actions importa o `schema.sql` num MariaDB 11 e roda lint + unitários + E2E.
- Dependências novas: `helmet`, `express-rate-limit`, `nodemailer`, `sharp`. Sem `express-mysql-session` (ver decisão D3).

## Constitution Check (v1.0.0)

| Princípio                           | Como a spec atende                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| I. Regra no servidor                | CSRF, limites e bloqueio por e-mail não confirmado checados em middleware/controller |
| II. Dinheiro sem dono               | Não mexe em dinheiro                                                                 |
| III. Dois lados têm voz             | Regras iguais para contratante e trabalhador                                         |
| IV. Comportamento, não pessoa       | Limites por IP/ação, nunca por perfil                                                |
| V. Novato não é suspeito            | Confirmar e-mail é o único requisito novo; contas antigas contam como confirmadas    |
| VI. LGPD                            | CPF sai da sessão e é mascarado; GPS removido das fotos; tokens só como hash         |
| VII. Tudo registrado                | Migrações registradas com data; tokens com "usado em"                                |
| VIII. Segurança técnica             | É o objetivo desta spec                                                              |
| **Resultado:** passa, sem exceções. |

## Decisões técnicas

- **D1 Migrações:** `scripts/migrar.js` (`npm run migrar`) lê `migrations/NNN_*.sql` em ordem, ignora a linha `USE db_bico;` (usa o `DB_NAME` do `.env`, para funcionar também no `db_bico_demo`), roda cada arquivo numa conexão com `multipleStatements` e grava em `versao_banco (nome PK, aplicada_em)`. Na primeira execução, se `versao_banco` não existe, cria a tabela e marca 001 a 005 como aplicadas **conferindo o schema** (tabela/coluna que cada uma cria); a que faltar é aplicada. O `schema.sql` passa a criar `versao_banco` já com as migrações incluídas.
- **D2 CSRF:** token por sessão (`crypto.randomBytes`), em `res.locals.csrfToken`. Forms mandam `_csrf` oculto; `fetch` manda o cabeçalho `X-CSRF-Token` lido de `<meta name="csrf-token">` (helper em `public/js/csrf.js`). Para o upload da foto (multipart), a checagem roda depois do multer nessa rota. Além do token, recusa `Origin`/`Referer` de outro host. Resposta 403 com mensagem "Sua página ficou desatualizada. Recarregue e tente de novo."
- **D3 Sessões:** store próprio `services/sessaoStoreMariadb.js` (estende `session.Store`) usando a pool atual e a tabela `sessoes`. Evita o `express-mysql-session`, que puxa o driver `mysql2` em paralelo ao `mariadb`. Limpeza de sessões vencidas a cada hora.
- **D4 Limite de login no banco:** `limiteTentativas.js` ganha uma versão assíncrona com a tabela `tentativas_login (chave PK, falhas, inicio)`, mesma regra de hoje (5 falhas / 15 min).
- **D5 CSP:** `helmet` com `script-src 'self'`; `style-src 'self' https://fonts.googleapis.com https://cdn.jsdelivr.net 'unsafe-inline'` (há 8 `style=""` nas views; tirar fica para depois); `font-src` com `fonts.gstatic.com` e `cdn.jsdelivr.net`. Os 3 `<script>` inline (`chat.ejs`, `detalhesBico.ejs`, `contratante/bicosAtivos.ejs`) vão para `public/js/`, com dados passados por `data-*`.
- **D6 Limite de pedidos:** `express-rate-limit` em memória (servidor único no PC), valores no `.env` com os padrões da spec, mensagem em português, desligável nos testes com valores altos.
- **D7 E-mail:** `services/email.js` com `nodemailer` (SMTP do `.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_REMETENTE`). Com `EMAIL_FAKE=1` (fora de produção) guarda os e-mails em memória e expõe `GET /_teste/emails` para os E2E e a demo lerem o link. Recomendação: Brevo (BH ainda confirma).
- **D8 Tokens:** tabela `tokens_usuario (id, usuario_id FK, tipo, hash_token sha256, expira_em, usado_em, criado_em)`. Coluna nova `usuarios.email_confirmado_em`; a migração preenche com `NOW()` para as contas existentes.
- **D9 Fotos:** `sharp` regrava a foto no mesmo formato, sem metadados (`.rotate()` antes, para não perder a orientação).
- **D10 CPF:** `session.usuario` sem `cpf`; o perfil busca o CPF no banco e mostra com `mascararCpf()` (`***.456.789-**`); o botão "mostrar" deixa de existir.

## Arquivos afetados

- Novos: `scripts/migrar.js`, `middleware/csrfMiddleware.js`, `middleware/limitesMiddleware.js`, `services/sessaoStoreMariadb.js`, `services/email.js`, `services/tokens.js`, `services/cpf.js`, `public/js/csrf.js`, `public/js/chat-pagina.js` (e afins), views de "esqueci minha senha", "nova senha" e "confirme seu e-mail", `migrations/006_*.sql` a `008_*.sql`.
- Alterados: `app.js`, `package.json`, `schema.sql`, `.env.example`, `controllers/authController.js`, `controllers/perfilController.js`, `controllers/bicoController.js`, `services/limiteTentativas.js`, `services/fotoPerfil.js`, `routes/*.js`, as 12 views com `method="post"`, os 5 arquivos de `public/js` com `fetch`, `tests/e2e/support/cenario.js`, `scripts/preparar-demo.js`, `.github/workflows/*.yml`.

## Riscos

- **Alto:** os E2E e a demo criam contas pelas rotas reais; com e-mail obrigatório eles quebram. Mitigação: `cenario.js` e `preparar-demo.js` confirmam o e-mail pelo `/_teste/emails` (T0xx da US5a).
- **Médio:** CSRF quebra qualquer form ou `fetch` esquecido. Mitigação: teste unitário que percorre todas as rotas POST sem token e espera 403.
- **Médio:** `npm audit fix` pode subir versão de pacote com mudança de comportamento. Mitigação: rodar todos os testes logo depois, em fatia separada.
- **Ambiente:** o `npm install`/`npm audit` precisa rodar no Windows do BH (a VM do Claude não alcança o registro do npm). A implementação roda no Claude Code do VS Code ou numa sessão Remote Control.

## Ordem das fatias

US1 → US2 → US3 → US4 → US5 → US6. US1 primeiro (migrações). US2 antes de US5 (as telas novas já nascem com CSRF).
