# Especificação: Fase 0, base de segurança técnica

**Branch**: `001-fase0-seguranca-tecnica`
**Criada**: 2026-12-15
**Status**: Aprovada pelo BH em 2026-12-15 (portão 1)
**Origem**: Fase 0 do plano "iBico para uso real" e itens A2, A3, A4, B1, B2, B5, M1, M2, M4, M5 e M9 da revisão do código (commit a507d6b).

## Contexto e decisões do Entender (2026-12-15)

- **Hospedagem:** o iBico continua rodando só no PC por enquanto. Nada de servidor, HTTPS ou load balancer nesta spec.
- **E-mail:** envio de verdade por um serviço SMTP gratuito (Brevo ou Gmail SMTP), configurado no `.env`. Nos testes, um modo falso (`EMAIL_FAKE=1`, como o `CEP_FAKE`) guarda o e-mail em memória e nada sai da máquina.
- **CAPTCHA:** fica para depois. Nesta spec, o cadastro fica protegido só pelo limite de pedidos.
- **Senha de 8+ caracteres:** vale só para senhas novas (cadastro, troca e redefinição). Quem já tem conta continua entrando com a senha atual.

## Histórias de usuário

### US1: Atualizar dependências e organizar o banco com migrações (P1)

Como mantenedor, quero as dependências sem falhas conhecidas e um comando que aplica as mudanças de banco em ordem, para que as próximas fases criem tabelas novas sem quebrar o banco de ninguém.

**Por que P1:** todas as outras histórias criam tabelas (sessões, tokens), então o controle de migrações precisa vir antes.

**Teste independente:** rodar `npm audit` sem falha crítica ou alta, e rodar `npm run migrar` duas vezes num banco novo e num banco que já tem as migrações 001 a 005.

**Cenários de aceite:**

1. **Dado** um banco criado com o `schema.sql` atual, **quando** rodo `npm run migrar`, **então** as migrações 001 a 005 são marcadas como já aplicadas e nenhuma é executada de novo.
2. **Dado** uma migração nova em `migrations/`, **quando** rodo `npm run migrar`, **então** só ela é aplicada e fica registrada com data.
3. **Dado** que rodo `npm run migrar` duas vezes seguidas, **então** a segunda não faz nada.
4. **Dado** que uma migração falha, **então** o comando para, mostra qual falhou e não registra essa migração como aplicada.
5. **Dado** o projeto atualizado, **quando** rodo `npm audit`, **então** não há falha crítica nem alta, e todos os testes continuam passando.

### US2: Proteger formulários contra ataques de outro site (P1)

Como usuário logado, quero que outro site não consiga publicar, cancelar, aceitar ou mandar mensagem em meu nome.

**Teste independente:** um POST sem token (ou com o `Origin` de outro site) é recusado; o mesmo POST feito pela tela funciona.

**Cenários de aceite:**

1. **Dado** que estou logado, **quando** um formulário de outro site manda um POST para o iBico, **então** o pedido é recusado com 403 e nada muda.
2. **Dado** qualquer formulário ou `fetch` do iBico que muda dados, **quando** envio pela tela, **então** funciona como antes.
3. **Dado** que a sessão expirou com a página aberta, **quando** envio o formulário, **então** vejo uma mensagem clara pedindo para recarregar, não um erro genérico.
4. **Dado** qualquer página, **então** a resposta traz cabeçalhos de segurança (CSP sem scripts inline, proteção contra iframe e contra adivinhação de tipo).

### US3: Manter a sessão e o limite de login quando o servidor reinicia (P1)

Como usuário, quero continuar logado se o servidor reiniciar, e como plataforma, quero que o limite de tentativas de login não zere a cada reinício.

**Teste independente:** logar, reiniciar o servidor, recarregar a página e continuar logado; errar a senha 5 vezes, reiniciar e continuar bloqueado.

**Cenários de aceite:**

1. **Dado** que estou logado, **quando** o servidor reinicia, **então** continuo logado.
2. **Dado** 5 senhas erradas para o mesmo e-mail e IP em 15 minutos, **quando** o servidor reinicia, **então** o bloqueio continua até a janela vencer.
3. **Dado** que saio da conta, **então** a sessão é apagada do banco.
4. **Dado** que o CPF estava guardado na sessão, **então** ele deixa de ser guardado lá e aparece mascarado (ex.: `***.456.789-**`) onde for mostrado.

### US4: Limitar pedidos repetidos (P2)

Como plataforma, quero barrar robôs que criam contas, publicam bicos, mandam mensagens ou consultam CEP sem parar.

**Teste independente:** passar do limite numa rota e receber 429 com mensagem em português; esperar a janela e voltar a conseguir.

**Cenários de aceite:**

1. **Dado** o mesmo IP, **quando** passa do limite de cadastros, publicações, mensagens de chat ou consultas de CEP, **então** recebe 429 com "Muitas tentativas. Tente de novo em alguns minutos." e nada é gravado.
2. **Dado** uso normal de uma pessoa, **então** ela nunca chega ao limite.
3. **Dado** que a janela venceu, **então** o IP volta a conseguir.

### US5: Confirmar o e-mail e recuperar a senha (P2)

Como usuário, quero confirmar que o e-mail é meu e conseguir criar uma senha nova se eu esquecer a atual.

**Teste independente:** cadastrar, receber o link (no modo falso, ler da memória), confirmar; pedir "esqueci minha senha", usar o link e entrar com a senha nova.

**Cenários de aceite:**

1. **Dado** um cadastro novo, **então** recebo um e-mail com link de confirmação válido por 24 horas.
2. **Dado** que não confirmei o e-mail, **quando** entro, **então** consigo entrar, mas vejo um aviso para confirmar e um botão para reenviar; não consigo publicar bico nem me candidatar até confirmar.
3. **Dado** "esqueci minha senha", **quando** informo um e-mail, **então** vejo sempre a mesma mensagem ("se o e-mail existir, enviamos um link"), exista a conta ou não.
4. **Dado** o link de redefinição, **então** ele vale por 1 hora e uma vez só; depois de usado, as outras sessões da conta são encerradas.
5. **Dado** uma senha nova (cadastro, troca ou redefinição) com menos de 8 caracteres, **então** ela é recusada com mensagem clara.
6. **Dado** uma conta que já existia antes desta spec, **então** ela é tratada como e-mail confirmado e continua entrando com a senha atual.

### US6: Proteger a troca de e-mail e a foto de perfil (P3)

Como usuário, quero que ninguém troque meu e-mail só por ter acesso ao meu computador logado, e que minha foto não revele onde moro.

**Teste independente:** trocar o e-mail sem a senha atual é recusado; com a senha, o e-mail antigo recebe aviso. Subir uma foto com GPS e conferir que a gravada não tem mais o GPS.

**Cenários de aceite:**

1. **Dado** que quero trocar meu e-mail, **quando** não informo a senha atual certa, **então** a troca é recusada.
2. **Dado** uma troca de e-mail aceita, **então** o e-mail antigo recebe um aviso, e o novo precisa ser confirmado.
3. **Dado** uma foto de perfil com dados de localização (EXIF/GPS), **quando** envio, **então** a foto gravada não tem mais esses dados, e continua no tamanho e formato aceitos hoje.

## Casos de borda

- Migração antiga já aplicada à mão em alguns PCs da equipe: o `npm run migrar` precisa detectar as 001 a 005 pelo schema e só registrar, sem rodar de novo.
- Serviço de e-mail fora do ar: o cadastro continua; o usuário vê "não conseguimos enviar o e-mail agora" e pode reenviar depois.
- Muitos pedidos de "reenviar confirmação" ou "esqueci minha senha": entram no limite de pedidos (US4).
- Token de e-mail usado, vencido ou de outra conta: mensagem clara e link para pedir outro.
- `NODE_ENV` vazio: o app avisa no console que está em modo de desenvolvimento; `CEP_FAKE` e `EMAIL_FAKE` são ignorados com `NODE_ENV=production`.
- Testes E2E e a demo (`npm run demo:preparar`) continuam funcionando sem internet e sem e-mail de verdade.

## Requisitos funcionais

- **FR-001**: `npm audit` MUST terminar sem vulnerabilidade crítica ou alta.
- **FR-002**: MUST existir `npm run migrar`, que aplica em ordem as migrações pendentes de `migrations/` e registra cada uma numa tabela de versão do banco.
- **FR-003**: Toda requisição que muda dados (POST, PUT, PATCH, DELETE) MUST exigir um token CSRF da sessão e MUST recusar `Origin` de outro site.
- **FR-004**: Todas as respostas MUST ter cabeçalhos de segurança (via `helmet`), com CSP sem `unsafe-inline` para scripts; scripts inline das views MUST ir para arquivos `.js`.
- **FR-005**: Sessões MUST ficar no MariaDB; o limite de tentativas de login MUST ficar no banco.
- **FR-006**: O CPF MUST NOT ficar na sessão e MUST aparecer mascarado nas telas.
- **FR-007**: Cadastro, publicação de bico, mensagens de chat, consulta de CEP, reenvio de confirmação e "esqueci minha senha" MUST ter limite de pedidos por IP, com 429 e mensagem em português.
- **FR-008**: Cadastro novo MUST gerar um token de confirmação de e-mail (24 h, uso único) e enviar o link.
- **FR-009**: Conta sem e-mail confirmado MUST NOT publicar bico nem se candidatar.
- **FR-010**: "Esqueci minha senha" MUST gerar um token de redefinição (1 h, uso único), sem revelar se o e-mail existe; usar o token MUST encerrar as outras sessões da conta.
- **FR-011**: Senha nova MUST ter no mínimo 8 caracteres; senhas antigas continuam valendo.
- **FR-012**: Trocar e-mail MUST pedir a senha atual, avisar o e-mail antigo e exigir confirmação do novo.
- **FR-013**: Foto de perfil MUST ser regravada sem metadados EXIF/GPS.
- **FR-014**: Tokens MUST ser guardados só como hash no banco.
- **FR-015**: O envio de e-mail MUST usar SMTP configurado no `.env`, com `EMAIL_FAKE=1` para testes (ignorado em produção).

## Entidades

- **Versão do banco**: cada migração aplicada (nome do arquivo, data).
- **Sessão**: sessão do Express guardada no banco (id, dados, validade).
- **Tentativa de login**: chave (IP + e-mail), falhas, início da janela.
- **Token do usuário**: usuário, tipo (confirmar e-mail, redefinir senha, confirmar novo e-mail), hash do token, validade, usado em.
- **Usuário** (existente): ganha "e-mail confirmado em".

## Critérios de sucesso

- **SC-001**: `npm audit` sem crítica nem alta; os 249 testes unitários e os E2E passando, mais os testes novos de cada história.
- **SC-002**: Nenhum formulário ou `fetch` que muda dados funciona vindo de outro site (teste automático cobre todas as rotas POST).
- **SC-003**: Reiniciar o servidor não desloga ninguém nem zera o limite de login.
- **SC-004**: Um usuário consegue sair do "esqueci minha senha" e entrar com a senha nova em menos de 3 minutos.
- **SC-005**: Nenhuma foto de perfil gravada tem dados de GPS.
- **SC-006**: A demo (`npm run demo:preparar` e `npm run demo`) continua funcionando sem internet.

## Fora desta spec

- CAPTCHA, HTTPS, deploy em servidor, load balancer (ficam para quando o iBico sair do PC).
- Tudo das Fases 1 a 5 (dinheiro, denúncia, várias vagas etc.).
- Login com Google, verificação em duas etapas, verificação de documento.

## Suposições

- Cada PC da equipe tem MariaDB local com o `db_bico` criado pelo `schema.sql` atual.
- O BH cria a conta do serviço de e-mail e coloca as credenciais no `.env` (a IA não cria contas nem vê senhas).
- Limites iniciais (ajustáveis no `.env`): cadastro 5/h por IP, publicação 10/h, chat 30/min, CEP 30/min, reenvio e "esqueci minha senha" 3 a cada 15 min.
