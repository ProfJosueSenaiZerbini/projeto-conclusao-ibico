# 🛠️ iBico

O **iBico** é uma plataforma desenvolvida para conectar **contratantes** a **prestadores de serviços rápidos (bicos)** de forma simples, direta e segura.

---

## 👥 Integrantes

- **Guilherme Iscaro** — [GitHub](https://github.com/iscaroo)
- **Pedro Henrique** — [GitHub](https://github.com/Pedrin-com)
- **Bruno Henrique** — [GitHub](https://github.com/araujonascimentobrunohentique-crypto)
- **Francisco Kaique** — [GitHub](https://github.com/francisco292)
- **Victor Barros** — [GitHub](https://github.com/Vitin-00)

---

## 🛠️ Tecnologias

- **Front-end:** HTML, CSS, JavaScript e EJS
- **Back-end:** Node.js e Express 5, express-session, bcrypt e Multer
- **Banco de dados:** MariaDB 10.11+ (compatível com MySQL)
- **Endereço:** ViaCEP, com a BrasilAPI de reserva
- **Testes e qualidade:** Playwright, node:test, GitHub Actions, ESLint, Prettier e Stylelint
- **Gestão:** Git, GitHub e GitHub Projects

---

## 🚀 Instalação

### 📋 Pré-requisitos

Antes de começar, tenha instalado:

- [Node.js](https://nodejs.org/)
- MySQL ou MariaDB
- XAMPP (opcional, caso utilize o MySQL pelo XAMPP)
- Git

### 1. 📥 Clone o projeto

```bash
git clone https://github.com/ProfJosueSenaiZerbini/projeto-conclusao-ibico.git
```

Entre na pasta do projeto:

```bash
cd projeto-conclusao-ibico
```

### 2. 📦 Instale as dependências

Execute:

```bash
npm install
```

### 3. 🗄️ Configure o banco de dados

Execute o arquivo `schema.sql`, localizado na raiz do projeto, para criar o banco de dados `db_bico` e suas tabelas.

Pelo terminal:

```bash
mysql -u seu_usuario -p < schema.sql
```

Substitua `seu_usuario` pelo usuário do seu banco de dados. O terminal solicitará a senha.

Ou, pelo **phpMyAdmin / MySQL Workbench**, abra o arquivo `schema.sql` e execute o script completo.

#### Como atualizar o banco (`npm run migrar`)

Quando o projeto ganhar uma migração nova em `migrations/` (ou se o seu banco foi criado com um `schema.sql` antigo), rode:

```bash
npm run migrar
```

O comando usa o banco do `DB_NAME` do seu `.env`, aplica em ordem só as migrações que faltam e anota cada uma na tabela `versao_banco`. Rodar de novo não faz nada. Quem criou o banco com o `schema.sql` atual não precisa de mais nada: as migrações 001 a 005 já entram como aplicadas. Em um banco antigo, sem `versao_banco`, o comando confere no próprio banco o que as migrações 001 a 005 criam: o que já existe só é registrado, e o que falta é aplicado.

> ⚠️ **O MariaDB não desfaz `ALTER TABLE`.** Se uma migração falhar no meio, o comando para e mostra qual foi, mas o banco pode ficar pela metade. Corrija à mão o que ficou pendente (ou peça ajuda a quem mantém o projeto) antes de rodar `npm run migrar` de novo. As demais migrações estão descritas em `Docs/Scripts Banco Dados/readme.md`.

### 4. 🔐 Configure as variáveis de ambiente

Crie um arquivo chamado `.env` na raiz do projeto com as seguintes variáveis:

```env
DB_HOST=localhost
DB_USER=seu_usuario
DB_PASSWORD=sua_senha
DB_NAME=db_bico
DB_PORT=3306
PORT=3000
NODE_ENV=development
SESSION_SECRET=
```

Substitua os valores do banco de dados pelas suas próprias configurações.

**Gere sua própria `SESSION_SECRET`:**

Execute o comando abaixo no terminal do VS Code:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copie a chave gerada e coloque-a na variável `SESSION_SECRET` do seu arquivo `.env`.

Cada integrante deve gerar sua própria chave e manter o arquivo `.env` privado.

> ⚠️ **Importante:** não compartilhe o arquivo `.env` nem envie credenciais ou chaves secretas para o GitHub.

#### Limite de pedidos por IP (opcional)

O servidor barra pedidos repetidos do mesmo IP com a mensagem "Muitas tentativas. Tente de novo em alguns minutos." (erro 429, e nada é gravado). Os valores padrão servem para o uso normal e podem ser ajustados no `.env` com `LIMITE_<NOME>_MAX` (pedidos) e `LIMITE_<NOME>_JANELA_MIN` (minutos). Os contadores ficam em memória: reiniciar o servidor zera.

| Nome                  | O que limita                                                                      | Padrão              |
| --------------------- | --------------------------------------------------------------------------------- | ------------------- |
| `CADASTRO`            | criar conta                                                                       | 5 por hora          |
| `PUBLICACAO`          | publicar bico                                                                     | 10 por hora         |
| `CHAT`                | enviar mensagem no chat                                                           | 30 por minuto       |
| `CEP`                 | consultar CEP                                                                     | 30 por minuto       |
| `REENVIO` e `ESQUECI` | reenviar a confirmação de e-mail e "esqueci minha senha" (esta, na próxima fatia) | 3 a cada 15 minutos |

> ⚠️ **Demonstração com várias pessoas:** na mesma rede (sala do SENAI, apresentação) todo mundo sai pelo **mesmo IP**, e o padrão de 5 cadastros por hora barra a turma no 6º cadastro. Antes de demonstrar, aumente o limite no `.env` (por exemplo `LIMITE_CADASTRO_MAX=100`) e reinicie o servidor.

#### Confirmação de e-mail (importante para uso local)

Quem se cadastra recebe um e-mail com um link (vale 24 horas) e **só publica bicos e se candidata depois de confirmar**. Contas que já existiam antes dessa regra contam como confirmadas.

Quem roda o iBico no próprio PC normalmente **não tem SMTP configurado**. Sem SMTP e sem `EMAIL_FAKE=1`, o cadastro termina mas o e-mail não sai: a conta nova fica sem poder publicar ou se candidatar. Para uso local, coloque no `.env`:

```env
EMAIL_FAKE=1
```

Reinicie o servidor, cadastre a conta e abra **http://localhost:3000/_teste/emails** (use `?para=seu@email.com` para filtrar): o link de confirmação está no texto do e-mail mais recente. Abra o link e pronto. Nada sai da máquina, e a rota só existe com `EMAIL_FAKE=1` e `NODE_ENV` diferente de `production`.

Para enviar e-mails de verdade, preencha `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `SMTP_FROM` (qualquer provedor; o `.env.example` cita o Brevo, que tem plano gratuito) e, se o iBico não roda em `http://localhost:3000`, `APP_URL`. Quem já usa um banco antigo precisa rodar `npm run migrar` (migração 007).

### 5. ▶️ Inicie o projeto

Para iniciar o servidor:

```bash
npm start
```

Ou, se o projeto possuir um script de desenvolvimento configurado:

```bash
npm run dev
```

### 6. 🌐 Acesse a aplicação

Após iniciar o servidor, abra no navegador:

http://localhost:3000

### 7. 📸 Gerar as capturas de tela (opcional)

Com o MariaDB ligado, execute `node scripts/prints-tcc.js`. O script cria dados fictícios em um banco separado (`db_bico_prints`, sem tocar no `db_bico`) e salva as imagens em `Docs/Prints/`.

---

## 🎬 Demonstração

Para testar o iBico com um cenário pronto (bicos abertos, em andamento, finalizados e cancelados, contas com e sem saldo), com o MariaDB ligado:

```bash
npm run demo:preparar   # recria o banco separado db_bico_demo (o db_bico não é tocado) e cria os dados pelas rotas reais
npm run demo            # sobe o iBico em http://localhost:3000 com o db_bico_demo
npm run demo:offline    # igual, mas com o provedor falso de CEP (plano B sem internet: só 01310-100 e 13690-000)
```

- `demo:preparar` pergunta antes de apagar um `db_bico_demo` que já exista (use `npm run demo:preparar -- --sim` para pular a pergunta) e imprime a lista de contas. Todas usam a senha `ibico123`.
- Para voltar ao estado inicial depois de testar, rode `npm run demo:preparar -- --sim` outra vez.
- Contas, o que testar em cada uma (com o caso de teste CTxx) e a ordem sugerida de ~10 minutos: [Docs/Teste/roteiro-demo.md](Docs/Teste/roteiro-demo.md).

---

## 🧹 Padrão de código

O projeto usa **Prettier** (formatação), **ESLint** (JavaScript) e **Stylelint** (CSS), todos instalados como dependências de desenvolvimento pelo `npm install`.

| Comando                | O que faz                                                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format`       | Formata o projeto com o Prettier (grava as mudanças).                                                                                    |
| `npm run format:check` | Só confere a formatação, sem alterar nada (usado no GitHub Actions).                                                                     |
| `npm run lint`         | Analisa o JavaScript com o ESLint.                                                                                                       |
| `npm run lint:css`     | Analisa o CSS de `public/css` com o Stylelint.                                                                                           |
| `npm run test:unit`    | Testes unitários.                                                                                                                        |
| `npm test`             | Testes E2E (Playwright). O próprio Playwright sobe o servidor com `CEP_FAKE=1` e `EMAIL_FAKE=1`, então a porta 3000 precisa estar livre. |

**Regras principais**

- JavaScript: 4 espaços, aspas simples, ponto e vírgula, sem vírgula final e linhas de até 120 caracteres. CSS, JSON, YAML, Markdown e HTML: 2 espaços. Views `.ejs` e scripts `.sql` não são formatados.
- Fim de linha sempre **LF**, inclusive no Windows (garantido pelo `.gitattributes` e pelo `.editorconfig`).
- CSS: classes em kebab-case ou BEM (`.wallet__card--primary`). Cores devem usar variáveis (`var(--...)`); hex e `rgba()` só na definição das variáveis. Por enquanto, cor solta gera **aviso**, não erro.

**Extensões recomendadas do VS Code** (o editor sugere ao abrir o projeto, por causa do `.vscode/extensions.json`):

- Prettier – Code formatter (`esbenp.prettier-vscode`)
- ESLint (`dbaeumer.vscode-eslint`)
- Stylelint (`stylelint.vscode-stylelint`)

Com elas, o `.vscode/settings.json` formata o arquivo ao salvar e mostra os avisos do ESLint e do Stylelint no editor.

**`git blame` sem o commit de formatação:** o commit `style: formatação inicial com Prettier` mexeu em quase todas as linhas de JS e CSS. Para o `git blame` mostrar quem escreveu cada linha de verdade, rode uma vez em cada clone:

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

O arquivo `.git-blame-ignore-revs` lista os commits só de formatação. A visualização de blame do GitHub já usa esse arquivo automaticamente. Quando houver outro commit só de formatação, acrescente o hash completo dele nesse arquivo.

**GitHub Actions:** o workflow `.github/workflows/testes.yml` roda, a cada push na `main` e a cada pull request, a conferência de formatação, os dois linters, os testes unitários e os E2E, usando um MariaDB 11 com o `schema.sql`. Se os E2E falharem, o relatório do Playwright fica disponível como artifact.

---

## 📌 Status

✅ **Versão final do TCC (entrega em 03/12/2026)**

Projeto desenvolvido para fins educacionais.
