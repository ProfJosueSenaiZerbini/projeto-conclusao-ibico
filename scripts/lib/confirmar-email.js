// Confirma o e-mail de uma conta recém-criada para quem fala com o servidor sem e-mail de verdade: os testes E2E
// (Playwright), a demo e os prints. O servidor precisa estar com EMAIL_FAKE=1: o e-mail fica em memória e esta função
// lê o link em GET /_teste/emails (veja services/email.js e routes/testeRoutes.js) e o abre.
//
// `request` é um APIRequestContext do Playwright (não precisa estar logado: o link é público). `base` é o endereço do
// servidor que recebeu o cadastro (a porta pode não ser a 3000). Só o caminho do link é usado, nunca o endereço dele
// (que vem do APP_URL e pode apontar para outro lugar).
const LINK = /\/confirmar-email\?token=[0-9a-f]{64}/;

// O caminho (/confirmar-email?token=...) do e-mail mais recente enviado para `email`, ou null.
export const ultimoLinkDeConfirmacao = async (request, base, email) => {
    const resposta = await request.get(`${base}/_teste/emails?para=${encodeURIComponent(email)}`);
    if (resposta.status() !== 200) {
        throw new Error(
            `GET /_teste/emails respondeu ${resposta.status()}: suba o servidor com EMAIL_FAKE=1 e NODE_ENV diferente de production.`
        );
    }
    const { emails } = await resposta.json();
    for (const mensagem of [...emails].reverse()) {
        const achado = LINK.exec(mensagem.texto);
        if (achado) return achado[0];
    }
    return null;
};

// Abre o link de confirmação do e-mail mais recente e confere que deu certo.
export const confirmarEmailPeloTeste = async (request, base, email) => {
    const caminho = await ultimoLinkDeConfirmacao(request, base, email);
    if (!caminho) throw new Error(`Nenhum e-mail de confirmação para ${email} em /_teste/emails.`);
    const resposta = await request.get(`${base}${caminho}`);
    if (resposta.status() !== 200) {
        throw new Error(`Confirmar o e-mail de ${email} respondeu ${resposta.status()}.`);
    }
};

// O caminho (/redefinir-senha?token=...) do e-mail de "esqueci minha senha" mais recente enviado para `email`, ou null.
export const ultimoLinkDeRedefinicao = async (request, base, email) => {
    const resposta = await request.get(`${base}/_teste/emails?para=${encodeURIComponent(email)}`);
    if (resposta.status() !== 200) {
        throw new Error(
            `GET /_teste/emails respondeu ${resposta.status()}: suba o servidor com EMAIL_FAKE=1 e NODE_ENV diferente de production.`
        );
    }
    const { emails } = await resposta.json();
    for (const mensagem of [...emails].reverse()) {
        const achado = /\/redefinir-senha\?token=[0-9a-f]{64}/.exec(mensagem.texto);
        if (achado) return achado[0];
    }
    return null;
};
