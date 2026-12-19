// Proteção CSRF (spec 001, decisão D2). Toda requisição que muda dados (POST, PUT, PATCH, DELETE) precisa:
//  1. vir do próprio site: se o Origin (ou, na falta dele, o Referer) existir e for de outro host, é recusada.
//     Sem nenhum dos dois, vale só o token (alguns clientes e navegadores não os mandam);
//  2. trazer o token da sessão, em `_csrf` (formulários) ou no cabeçalho `X-CSRF-Token` (fetch).
// O token é gerado sob demanda, sempre que a sessão não tem um: serve para quem acabou de chegar, para depois do
// login (que renova a sessão) e depois do logout (que a destrói).
import crypto from 'node:crypto';

export const MENSAGEM_CSRF = 'Sua página ficou desatualizada. Recarregue e tente de novo.';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

const pedeJson = (req) =>
    String(req.headers.accept || '').includes('application/json') ||
    String(req.headers['content-type'] || '').includes('application/json');

// Devolve o token da sessão, criando-o se faltar. Só é chamado com `req.session` presente.
export const obterTokenCsrf = (req) => {
    if (!req.session) return '';
    if (typeof req.session.csrfToken !== 'string' || !req.session.csrfToken) {
        req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    }
    return req.session.csrfToken;
};

// Compara em tempo constante; tokens de tamanho diferente nunca batem.
const tokensIguais = (recebido, esperado) => {
    if (typeof recebido !== 'string' || typeof esperado !== 'string' || !esperado) return false;
    const a = Buffer.from(recebido);
    const b = Buffer.from(esperado);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// true quando o pedido declara vir de outro site. Origin "null" (iframe isolado, redirecionamento entre sites)
// também é recusado; ausência de Origin e de Referer não é.
export const origemEstranha = (req) => {
    const hostDoSite = req.get('host');
    const declarada = req.get('origin') ?? req.get('referer');
    if (declarada === undefined) return false;
    try {
        return new URL(declarada).host !== hostDoSite;
    } catch {
        return true;
    }
};

const recusar = (req, res) => {
    if (pedeJson(req)) return res.status(403).json({ sucesso: false, erro: MENSAGEM_CSRF });
    return res.status(403).send(MENSAGEM_CSRF);
};

// Únicas rotas que podem adiar a checagem do token para depois do multer (o corpo multipart só existe depois dele).
// Cada uma MUST usar `exigirCsrfDepoisDoUpload` na própria rota; um teste confere que a lista e as rotas batem.
// Qualquer outra rota multipart sem token válido leva 403 aqui mesmo.
export const ROTAS_COM_UPLOAD = new Set(['POST /perfil/foto']);

// O Express ignora maiúsculas e a barra final ao casar rotas, então a comparação faz o mesmo.
const ehRotaDeUpload = (req) => {
    const caminho = req.path.toLowerCase().replace(/\/+$/, '');
    return ROTAS_COM_UPLOAD.has(`${req.method} ${caminho}`);
};

const ehMultipart = (req) => String(req.headers['content-type'] || '').includes('multipart/form-data');

const tokenDoPedido = (req) => req.get('x-csrf-token') ?? req.body?._csrf;

// Global (app.js, depois da sessão). Expõe `csrfToken` às views e confere os pedidos que mudam dados.
// Multipart sem cabeçalho X-CSRF-Token ainda não tem corpo lido aqui; só as rotas de ROTAS_COM_UPLOAD adiam a
// checagem para `exigirCsrfDepoisDoUpload`, na própria rota, depois do multer. O Origin já é conferido agora.
export const csrfMiddleware = (req, res, next) => {
    // Lido na hora de desenhar a página: pega o token certo mesmo se a sessão foi renovada no meio do pedido.
    Object.defineProperty(res.locals, 'csrfToken', {
        configurable: true,
        enumerable: true,
        get: () => obterTokenCsrf(req)
    });

    if (METODOS_SEGUROS.has(req.method)) return next();
    if (origemEstranha(req)) return recusar(req, res);
    if (ehMultipart(req) && req.get('x-csrf-token') === undefined && ehRotaDeUpload(req)) return next();
    if (!tokensIguais(tokenDoPedido(req), req.session?.csrfToken)) return recusar(req, res);
    return next();
};

// Para rotas multipart: coloque DEPOIS do multer, que é quem lê o campo `_csrf` do corpo.
export const exigirCsrfDepoisDoUpload = (req, res, next) => {
    if (!tokensIguais(tokenDoPedido(req), req.session?.csrfToken)) return recusar(req, res);
    return next();
};
