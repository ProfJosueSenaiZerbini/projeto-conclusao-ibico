// POST com token CSRF para quem fala com o servidor sem passar pela tela: os testes E2E (Playwright), a demo e os prints.
// O servidor exige o token da sessão em todo pedido que muda dados (spec 001, fatia 4). Este helper lê o token
// de uma página pública (<meta name="csrf-token">) com os mesmos cookies do `request` e manda no cabeçalho X-CSRF-Token.
// O token é lido a cada POST de propósito: o login troca a sessão, e com ela o token.

const PAGINA_COM_TOKEN = '/ajuda';

export const buscarTokenCsrf = async (request, origem) => {
    const resposta = await request.get(`${origem}${PAGINA_COM_TOKEN}`);
    const html = await resposta.text();
    const achado = /<meta name="csrf-token" content="([0-9a-f]+)"/.exec(html);
    if (!achado) {
        throw new Error(`Sem <meta name="csrf-token"> em ${origem}${PAGINA_COM_TOKEN} (status ${resposta.status()}).`);
    }
    return achado[1];
};

// Mesmos argumentos de `request.post(url, opcoes)`; devolve a mesma resposta.
export const postar = async (request, url, opcoes = {}) => {
    const token = await buscarTokenCsrf(request, new URL(url).origin);
    return request.post(url, { ...opcoes, headers: { ...opcoes.headers, 'X-CSRF-Token': token } });
};
