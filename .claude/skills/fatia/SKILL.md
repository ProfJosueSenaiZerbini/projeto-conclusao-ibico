---
name: fatia
description: Executa UMA fatia de uma spec do Spec Kit pelo workflow do BH (teste primeiro, para no fim com o texto do PR). Use quando o BH digitar /fatia N ou pedir para implementar a próxima fatia.
---

# /fatia: implementar uma fatia da spec

Argumento: o número da fatia (ex.: `/fatia 4`). Sem número, use a primeira fatia do `tasks.md` que ainda tem tarefa `[ ]`.

## 1. Ler o contexto (antes de qualquer coisa)
- `.specify/memory/constitution.md`
- A spec aberta em `specs/NNN-*/` (a de número mais alto com tarefa `[ ]` no `tasks.md`): `spec.md`, `plan.md` e `tasks.md`.
- No `tasks.md`, ache o bloco `## Fatia N · USx: ...` e as tarefas dele (ex.: T011 a T015). Leia na spec a história de usuário correspondente e, no plano, as decisões (D1, D2...) que as tarefas citam.
- Se a fatia não existir, ou se alguma tarefa da fatia anterior ainda estiver `[ ]`, pare e me avise.

## 2. Git
- `git checkout main` e `git pull`. Confira com `git log -1` que o PR da fatia anterior entrou; se não entrou, pare e me avise.
- Crie a branch `NNN-fatia-N-<nome-curto>` (ex.: `001-fatia-4-csrf`).

## 3. Plano antes do código
Entre em plan mode e me mostre: as tarefas da fatia, os arquivos que vai tocar, a ordem dos commits, os testes que vai escrever primeiro e como vai conferir à mão. Espere minha aprovação.

## 4. Implementar SÓ as tarefas da fatia, na ordem do tasks.md
- Teste primeiro: escreva o teste, rode e veja falhar, depois implemente.
- Commits pequenos com prefixo (`test:`, `feat:`, `fix:`, `refactor:`, `docs:`, `ci:`, `chore:`), citando a tarefa (ex.: `(T012)`).
- Mudança de banco só por migração nova em `migrations/` + `schema.sql` (nunca editar migração antiga).
- Se aparecer algo fora da fatia que precisa de decisão, pare e pergunte em vez de resolver sozinho.

## 5. Verificar
- `npm run test:unit`, `npm test`, `npm run lint`, `npm run lint:css` e `npm run format:check`.
- Se um teste falhar e passar ao rodar de novo, registre como instável no PR; não rode em loop até passar.
- Conferência manual das telas que a fatia afeta, de preferência no `db_bico_demo` (`npm run demo:preparar`), não no `db_bico`.
- Se a porta 3000 estiver ocupada, pergunte antes de encerrar qualquer processo.

## 6. Fechar
- Marque as tarefas da fatia como `[x]` no `tasks.md` (commit `docs:`).
- NUNCA: push, merge, `gh pr merge`, commit na `main`, rodar migração no `db_bico`/`db_bico_demo` sem perguntar, ou começar a próxima fatia.
- Pare e me mostre:
  1. Em 5 linhas: o que mudou, por quê e o que eu devo testar.
  2. `git log --oneline` da branch e `git status`.
  3. O texto do PR com **Resumo**, **Como testei**, **O que você deve conferir** e **Risco** (baixo/médio/alto e por quê).
