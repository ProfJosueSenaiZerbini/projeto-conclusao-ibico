# Tarefas: Fase 0, base de segurança técnica

**Spec**: [spec.md](spec.md) · **Plano**: [plan.md](plan.md)
Regra: teste primeiro em toda tarefa de código. Cada fatia termina com `npm run test:unit`, `npm test`, `npm run lint`, `npm run lint:css` e `npm run format:check` passando.
`[P]` = pode ser feita em paralelo com a anterior. Cada fatia cabe numa sessão e vira um PR.

## Fatia 1 · US1a: dependências sem falhas (PR 1)

- [x] T001 Rodar `npm audit` e anotar no PR as vulnerabilidades encontradas
- [x] T002 `npm audit fix` (sem `--force`); se sobrar crítica/alta, atualizar o pacote à mão e explicar no PR
- [x] T003 Rodar todos os testes e corrigir o que a atualização quebrou

## Fatia 2 · US1b: migrações com controle de versão (PR 2)

- [x] T004 Testes unitários de `migrar`: ordena arquivos, ignora `USE db_bico;`, pula as já aplicadas, para na falha sem registrar, segunda execução não faz nada, baseline 001-005 conferindo o schema
- [x] T005 `scripts/migrar.js` + `npm run migrar`, tabela `versao_banco`
- [x] T006 `schema.sql` cria `versao_banco` com 001-005 registradas; atualizar o README (como rodar migrações)
- [x] T007 CI: rodar `npm run migrar` depois de importar o `schema.sql` (deve ser no-op)

## Fatia 3 · US2a: cabeçalhos de segurança (PR 3)

- [x] T008 Mover os `<script>` inline de `chat.ejs`, `detalhesBico.ejs` e `contratante/bicosAtivos.ejs` para `public/js/`, passando dados por `data-*`; E2E dessas telas continuam passando
- [x] T009 Teste: toda resposta tem CSP sem `unsafe-inline` em `script-src`, `X-Frame-Options`/`frame-ancestors` e `nosniff`
- [x] T010 `helmet` no `app.js` com a CSP do plano (D5); aviso no console quando `NODE_ENV` está vazio

## Fatia 4 · US2b: CSRF e Origin (PR 4)

- [x] T011 Teste: percorre todas as rotas POST registradas e espera 403 sem token; 403 com `Origin` de outro host; 200/302 com token certo
- [x] T012 `middleware/csrfMiddleware.js` (D2) + mensagem de página desatualizada
- [x] T013 Campo `_csrf` nas 12 views com `method="post"`; `<meta name="csrf-token">` no layout
- [x] T014 `public/js/csrf.js` e cabeçalho `X-CSRF-Token` nos 5 arquivos com `fetch`
- [x] T015 Upload de foto: checagem depois do multer; rodar todos os E2E

## Fatia 4b · E2E estáveis e mais rápidos (PR 4b)

- [x] T039 Medir: rodar `npm test` uma vez e registrar o tempo total, os 10 testes mais lentos (duração) e quais falharam por tempo
  - Medição (antes): 2 workers = 7,8 min, 3 falhas (mascote da landing, `fluxo-por-cliques` 164 e 213, estas por tempo); 1 worker = 8,1 min, 112 de 112.
  - Mais lentos com 1 worker: `fluxo-por-cliques:37` 28,9 s; `notificacoes:70` 14,5 s; `fluxo-por-cliques:213` 13,8 s; `:472` 11,0 s; `avaliacao-bidirecional:231` 10,2 s; `:164` 9,7 s; `conversas:25` 8,6 s; `avaliacao-bidirecional:121` 8,3 s; `finalizacao-chat-avaliacao:200` 8,2 s; `fluxo-contratante:224` 8,0 s.
- [x] T040 Trocar as esperas fixas (`waitForTimeout`, há 7 em `tests/e2e`) por esperas por estado (`expect(...).toBeVisible()`, `toHaveURL`, `waitForResponse`)
- [x] T041 Nos roteiros longos, criar contas e bicos pelo `request`/`postar` em vez de cliques sempre que o teste não for sobre aquela tela; manter pelo clique só o que o teste quer provar
- [x] T042 Mascote e animações: emular `reducedMotion: 'reduce'` (ou esperar o fim da animação), sem sleep
- [x] T043 Testes que continuam longos por natureza ganham `test.slow()` com comentário do porquê; NÃO aumentar o timeout global, NÃO ligar `retries` e NÃO pular teste
- [x] T044 Rodar a suíte completa 3 vezes seguidas sem nenhuma falha e registrar o tempo total antes e depois
  - Depois, com 1 worker (`workers: process.env.CI ? 2 : 1`): 4,2, 3,5 e 3,4 min, as três com 112 de 112. Antes: 8,1 min com 1 worker e 7,8 min com 2 workers (3 falhas).
  - Com 2 workers, após as trocas: uma rodada de 3,2 min passou e outra de 3,1 min teve 1 falha (`fluxo-por-cliques:44`, espera de 5 s pelo "Finalizado" depois do reload de 1,2 s). Por isso 1 worker fora do CI.

## Fatia 5 · US3: sessão e limite de login no banco, CPF fora da sessão (PR 5)

- [x] T016 Migração 006: tabelas `sessoes` e `tentativas_login` (+ `schema.sql`)
- [x] T017 Testes do store: get/set/destroy/touch/expiração, com o banco simulado
- [x] T018 `services/sessaoStoreMariadb.js` e troca no `app.js`; limpeza de vencidas a cada hora
- [x] T019 [P] Testes + versão assíncrona do `limiteTentativas.js` com a tabela; `authController` usa a nova versão
- [x] T020 [P] Testes + `services/cpf.js` (`mascararCpf`); tirar `cpf` de `session.usuario` (auth e perfil); perfis mostram mascarado e perdem o botão "mostrar"
- [x] T021 E2E: logar, reiniciar o servidor, continuar logado

## Fatia 6 · US4: limite de pedidos (PR 6)

- [x] T022 Testes: passar do limite dá 429 com a mensagem em português e nada é gravado; janela vencida volta a funcionar
- [x] T023 `middleware/limitesMiddleware.js` com `express-rate-limit`, valores no `.env.example`; aplicar em cadastro, publicar, chat, CEP (e deixar pronto para reenvio e "esqueci")
- [x] T024 `playwright.config.js` com limites altos para os E2E

## Fatia 7 · US5a: envio de e-mail e confirmação de cadastro (PR 7)

- [ ] T025 Migração 007: `tokens_usuario` e `usuarios.email_confirmado_em` (contas existentes = `NOW()`)
- [ ] T026 Testes + `services/tokens.js` (gera, guarda sha256, valida validade/uso único/tipo)
- [ ] T027 Testes + `services/email.js` (`nodemailer`; `EMAIL_FAKE` em memória; ignorado em produção); rota `GET /_teste/emails` só com `EMAIL_FAKE=1`
- [ ] T028 Cadastro gera token de 24 h e manda o link; rota `/confirmar-email`; aviso + botão "reenviar" (com limite)
- [ ] T029 Testes + bloqueio de publicar bico e de se candidatar sem e-mail confirmado (controller)
- [ ] T030 `tests/e2e/support/cenario.js` e `scripts/preparar-demo.js` confirmam o e-mail pelo `/_teste/emails`; `playwright.config.js` com `EMAIL_FAKE=1`; rodar todos os E2E e a demo
- [ ] T031 `.env.example` com as variáveis de SMTP explicadas

## Fatia 8 · US5b: esqueci minha senha e senha de 8+ (PR 8)

- [ ] T032 Testes + senha nova com mínimo de 8 em cadastro, troca e redefinição (`usuarioValidation.js`); login com senha antiga continua
- [ ] T033 Telas "esqueci minha senha" e "nova senha"; mesma mensagem exista ou não o e-mail; token de 1 h, uso único
- [ ] T034 Redefinir encerra as outras sessões da conta (apaga em `sessoes`) e renova a atual
- [ ] T035 E2E: esqueci → link → senha nova → entrar

## Fatia 9 · US6: troca de e-mail com senha e fotos sem GPS (PR 9)

- [ ] T036 Testes + trocar e-mail exige senha atual, avisa o antigo e manda confirmação para o novo
- [ ] T037 Testes (com uma foto de exemplo com GPS) + `sharp` regrava sem metadados em `fotoPerfil.js`/`perfilController.js`

## Fechamento

- [ ] T038 Rodar a suíte inteira, `npm audit` e a demo; atualizar a nota do iBico no segundo cérebro; retro de 5 minutos
