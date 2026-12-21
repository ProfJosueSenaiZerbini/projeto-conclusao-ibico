// Limite de pedidos por IP (spec 001, US4 e decisão D6). Em memória, porque o servidor é único (no PC):
// reiniciar zera os contadores. Só o limite de tentativas de login fica no banco (services/limiteTentativas.js).
//
// Cada limite tem um nome e se ajusta no .env: LIMITE_<NOME>_MAX (pedidos) e LIMITE_<NOME>_JANELA_MIN (minutos).
// Valor vazio ou inválido volta ao padrão da spec. Passou do limite: 429 e a rota nem roda (nada é gravado).
import 'dotenv/config';
import { rateLimit } from 'express-rate-limit';

export const MENSAGEM_LIMITE = 'Muitas tentativas. Tente de novo em alguns minutos.';

export const LIMITES_PADRAO = {
    cadastro: { max: 5, janelaMin: 60 },
    publicacao: { max: 10, janelaMin: 60 },
    chat: { max: 30, janelaMin: 1 },
    cep: { max: 30, janelaMin: 1 },
    reenvio: { max: 3, janelaMin: 15 },
    esqueci: { max: 3, janelaMin: 15 }
};

const inteiroPositivo = (texto, padrao) => {
    const valor = Number(texto);
    return typeof texto === 'string' && /^\d+$/.test(texto.trim()) && valor > 0 ? valor : padrao;
};

export const lerLimite = (nome, env = process.env) => {
    const padrao = LIMITES_PADRAO[nome];
    const sufixo = nome.toUpperCase();
    return {
        max: inteiroPositivo(env[`LIMITE_${sufixo}_MAX`], padrao.max),
        janelaMs: inteiroPositivo(env[`LIMITE_${sufixo}_JANELA_MIN`], padrao.janelaMin) * 60 * 1000
    };
};

const esperaJson = (req) =>
    req.originalUrl.startsWith('/api/') ||
    String(req.headers.accept || '').includes('application/json') ||
    String(req.headers['content-type'] || '').includes('application/json');

// Para onde o link "Voltar" da página de limite leva: o caminho do Referer, só se for do próprio site; senão a
// página inicial. Nunca devolve endereço de outro site nem "//outro-site".
export const destinoDeVolta = (req) => {
    try {
        const url = new URL(req.get('referer'));
        const destino = `${url.pathname}${url.search}`;
        const mesmoSite = (url.protocol === 'http:' || url.protocol === 'https:') && url.host === req.get('host');
        return mesmoSite && destino.startsWith('/') && !destino.startsWith('//') ? destino : '/';
    } catch {
        return '/';
    }
};

// `janelaMs` só existe para os testes (janela de milissegundos); o `env` também.
export const criarLimitador = (nome, { env = process.env, janelaMs } = {}) => {
    const limite = lerLimite(nome, env);
    return rateLimit({
        windowMs: janelaMs ?? limite.janelaMs,
        limit: limite.max,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        handler: (req, res) => {
            if (esperaJson(req)) {
                return res.status(429).json({ sucesso: false, erro: MENSAGEM_LIMITE });
            }
            // Pode ser gente de verdade: página do iBico com a mensagem e um caminho de volta, não texto puro.
            return res.status(429).render('429', { mensagem: MENSAGEM_LIMITE, voltar: destinoDeVolta(req) });
        }
    });
};

export const limitarCadastro = criarLimitador('cadastro');
export const limitarPublicacao = criarLimitador('publicacao');
export const limitarChat = criarLimitador('chat');
export const limitarCep = criarLimitador('cep');
// Prontos para as fatias 7 e 8 (reenvio da confirmação e "esqueci minha senha"); ainda sem rota.
export const limitarReenvio = criarLimitador('reenvio');
export const limitarEsqueciSenha = criarLimitador('esqueci');
