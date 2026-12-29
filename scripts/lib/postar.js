// POST com token CSRF para quem fala com o servidor sem passar pela tela: os testes E2E (Playwright), a demo e os prints.
// O servidor exige o token da sessão em todo pedido que muda dados (spec 001, fatia 4). Este helper lê o token
// de uma página pública (<meta name="csrf-token">) com os mesmos cookies do `request` e manda no cabeçalho X-CSRF-Token.
//
// O token fica guardado por contexto de request (e por servidor) e só é buscado de novo quando:
//  - o POST foi de login, cadastro ou logout (a sessão muda, e com ela o token);
//  - o servidor recusa o token (403 da proteção CSRF): busca outro e tenta uma única vez. Cobre a sessão trocada
//    por fora, por exemplo um login feito pela tela no mesmo contexto do navegador.

const PAGINA_COM_TOKEN = '/ajuda';
const MENSAGEM_CSRF = 'Sua página ficou desatualizada';
const ROTAS_QUE_MUDAM_A_SESSAO = /\/(login|cadastrar|logout|redefinir-senha)\/?$/i;

// request -> { origem, token }
const guardados = new WeakMap();

export const buscarTokenCsrf = async (request, origem) => {
    const resposta = await request.get(`${origem}${PAGINA_COM_TOKEN}`);
    const html = await resposta.text();
    const achado = /<meta name="csrf-token" content="([0-9a-f]+)"/.exec(html);
    if (!achado) {
        throw new Error(`Sem <meta name="csrf-token"> em ${origem}${PAGINA_COM_TOKEN} (status ${resposta.status()}).`);
    }
    return achado[1];
};

const tokenParaUsar = async (request, origem, { renovar = false } = {}) => {
    const guardado = guardados.get(request);
    if (!renovar && guardado?.origem === origem) return guardado.token;
    const token = await buscarTokenCsrf(request, origem);
    guardados.set(request, { origem, token });
    return token;
};

// Só a recusa da proteção CSRF justifica repetir; um 403 de permissão (ex.: perfil errado) é resposta do teste.
const recusadaPeloCsrf = async (resposta) =>
    resposta.status() === 403 && (await resposta.text()).includes(MENSAGEM_CSRF);

// Mesmos argumentos de `request.post(url, opcoes)`; devolve a mesma resposta.
export const postar = async (request, url, opcoes = {}) => {
    const { origin, pathname } = new URL(url);
    const enviar = (token) => request.post(url, { ...opcoes, headers: { ...opcoes.headers, 'X-CSRF-Token': token } });

    let resposta = await enviar(await tokenParaUsar(request, origin));
    if (await recusadaPeloCsrf(resposta)) {
        resposta = await enviar(await tokenParaUsar(request, origin, { renovar: true }));
    }
    if (ROTAS_QUE_MUDAM_A_SESSAO.test(pathname)) guardados.delete(request);
    return resposta;
};
