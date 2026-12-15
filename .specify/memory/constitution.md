<!--
Relatório de sincronização
- Versão: (modelo) → 1.0.0 (aprovada pelo BH em 2026-12-15)
- Origem: princípios do plano "iBico para uso real" (dez/2026) + workflow base com IA (segundo cérebro, 2026-12-11)
- Modelos conferidos: plan-template.md (Constitution Check usa os princípios abaixo), spec-template.md, tasks-template.md: sem mudança necessária
- Pendências: nenhuma
-->

# Constituição do iBico

O iBico conecta quem precisa de um serviço rápido e presencial a quem busca renda extra.
Ele só está pronto para gente de verdade quando nenhum dos dois lados consegue ficar com o que é do outro:
o trabalhador sempre recebe pelo que fez, o contratante só paga pelo que recebeu, e quem age de má-fé
é barrado antes de machucar alguém.

## Princípios

### I. Regra no servidor, não na tela
Toda proibição (cancelar, candidatar, liberar pagamento, denunciar, moderar) MUST ser checada no
controller e, quando der, também no banco (CHECK, UNIQUE, FK, transação com `FOR UPDATE`).
Esconder um botão MUST NOT ser a única proteção.
**Por quê:** qualquer pessoa consegue mandar um POST sem passar pela tela.

### II. O dinheiro nunca fica sem dono
Todo estado do bico que segura dinheiro (reservado, em andamento, concluído, em disputa) MUST ter uma
saída com prazo: alguém age ou o sistema age sozinho. Toda movimentação MUST ficar em
`movimentacoes_carteira`, dentro de transação, sem saldo negativo e sem pagamento duplicado.
Os valores continuam simulados até haver decisão registrada em contrário.
**Por quê:** os calotes mais graves da revisão vêm de dinheiro parado ou de um lado só decidir.

### III. Os dois lados têm voz
Toda ação que tira algo de alguém (cancelar, reprovar, denunciar, avaliar mal, suspender) MUST poder
ser contestada, e a regra MUST valer igual para contratante e trabalhador.
**Por quê:** justiça para os dois lados é a promessa do produto.

### IV. Punir o comportamento, não a pessoa
Filtros, moderação e recomendação MUST olhar só para o que foi feito na plataforma.
MUST NOT usar gênero, idade, cor, bairro ou aparência para punir ou rebaixar alguém.
**Por quê:** evitar discriminação e cumprir a lei.

### V. Novato não é suspeito
Quem acabou de chegar MUST ter um caminho para conseguir o primeiro bico; regras antifraude
MUST NOT bloquear contas novas só por serem novas.
**Por quê:** a plataforma existe para quem precisa de renda, muitas vezes pela primeira vez.

### VI. Guardar só o necessário (LGPD)
Cada dado pessoal novo (documento, selfie, localização, CPF) MUST entrar com motivo, prazo de guarda e
acesso restrito, e MUST aparecer mascarado sempre que possível. Fotos MUST ter os metadados (GPS) removidos.
**Por quê:** vazamento de dado de gente real é dano real.

### VII. Tudo fica registrado
Mudança de status de bico, decisão de moderação e de disputa MUST ir para tabela de histórico,
com quem fez, quando e por quê.
**Por quê:** sem registro não dá para resolver disputa nem provar nada.

### VIII. Segurança técnica como base
Todo formulário e `fetch` que muda estado MUST ter proteção CSRF; consultas MUST ser parametrizadas;
senhas MUST usar bcrypt; dependências MUST passar no `npm audit` sem falha crítica ou alta antes do merge.
**Por quê:** é a Fase 0 do plano; sem ela, nenhuma outra proteção se sustenta.

## Restrições técnicas
- Stack: Node.js + Express 5 + EJS (renderizado no servidor) + MariaDB. Sem SPA e sem trocar de stack sem decisão registrada.
- Banco: toda mudança de schema MUST ser uma migração nova e numerada em `migrations/`; MUST NOT editar migração já aplicada. `schema.sql` acompanha o estado final.
- Regra de idade: 18 a 90 anos, igual no controller e no CHECK do banco.
- Interface em português do Brasil; cores só pela paleta oficial (`public/css/paleta.css`).
- Ferramentas pagas só com decisão do BH; preferir opções gratuitas.

## Fluxo de trabalho e portões de qualidade
- Nada de código sem spec aprovada pelo BH. Fases: Entender → Especificar (portão 1) → Fatiar (portão 2) → Implementar → Revisar (portão 3) → Retro.
- Uma spec aberta por vez; uma fatia vertical por sessão (banco, lógica, tela e teste juntos).
- Teste primeiro. Toda fatia termina com `npm run test:unit`, `npm test` (Playwright), `npm run lint`, `npm run lint:css` e `npm run format:check` passando.
- Uma branch por spec; um PR por história de usuário, com **Resumo**, **Como testei**, **O que você deve conferir** e **Risco**. Commits `feat:`, `fix:`, `chore:`, `docs:`, `test:`.
- A IA MUST NOT fazer commit na `main`, merge, nem mexer no banco de desenvolvimento sem autorização do BH.
- Mexer só no repositório do iBico; nunca nos projetos de outros grupos na conta do professor.

## Governança
Esta constituição vale acima de qualquer outra prática do projeto. Só o BH aprova mudanças.
Toda mudança MUST atualizar a versão (MAJOR: princípio removido ou redefinido; MINOR: princípio ou seção nova;
PATCH: redação) e as datas abaixo, e ser registrada em `decisoes.md` do segundo cérebro.
Todo plano (`/speckit-plan`) MUST passar pelo Constitution Check antes de virar tarefas.

**Versão**: 1.0.0 | **Ratificada**: 2026-12-15 | **Última alteração**: 2026-12-15
