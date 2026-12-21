import express from 'express';
import session from 'express-session';
import morgan from 'morgan';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// 1. IMPORTANTE: Importando o seu arquivo de rotas
import authRoutes from './routes/authRoutes.js';
import bicoRoutes from './routes/bicoRoutes.js';
import carteiraRoutes from './routes/carteiraRoutes.js';
import perfilRoutes from './routes/perfilRoutes.js';
import cepRoutes from './routes/cepRoutes.js';
import notificacaoRoutes from './routes/notificacaoRoutes.js';
import conversaRoutes from './routes/conversaRoutes.js';
import paginasRoutes from './routes/paginasRoutes.js';
import testeRoutes from './routes/testeRoutes.js';
import { modoCepFalso } from './services/cepService.js';
import { modoEmailFalso } from './services/email.js';
import { carregarDadosDaSessao } from './middleware/sessaoMiddleware.js';
import { paginaNaoEncontrada, tratarErro } from './middleware/erroMiddleware.js';
import { iniciaisDoNome } from './services/iniciais.js';
import { criarCabecalhosSeguranca } from './middleware/segurancaMiddleware.js';
import { csrfMiddleware } from './middleware/csrfMiddleware.js';
import pool from './config/database.js';
import { SessaoStoreMariadb } from './services/sessaoStoreMariadb.js';
dotenv.config();

const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error('Configure SESSION_SECRET com pelo menos 32 caracteres antes de iniciar o servidor.');
}

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && process.env.TRUST_PROXY === '1') {
    app.set('trust proxy', 1);
}

// Configuração do express e EJS (Views)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.locals.formatarMoedaBRL = (valor) => {
    const numero = Number(valor);
    return new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    }).format(Number.isFinite(numero) ? numero : 0);
};
// Iniciais do avatar de quem não tem foto ("Gabriel Santos" -> "GS").
app.locals.iniciaisDoNome = iniciaisDoNome;

// Middlewares
// Cabeçalhos de segurança antes de tudo, inclusive dos arquivos estáticos.
app.use(criarCabecalhosSeguranca());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const sessaoStore = new SessaoStoreMariadb(pool);
sessaoStore.limparAoIniciar();

// Fluxo de login/configuração de sessão. As sessões ficam no MariaDB (tabela sessoes), para sobreviver a reinícios.
app.use(
    session({
        store: sessaoStore,
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: isProduction
        }
    })
);

// Disponibiliza as informações da sessão para todas as views (.ejs)
app.use((req, res, next) => {
    res.locals.usuario = req.session.usuario || null;
    // Disponibiliza a rota atual para destacar o item correto no menu.
    res.locals.rotaAtual = req.path;
    next();
});

// CSRF: token da sessão para as views e conferência de todo pedido que muda dados (spec 001, D2).
app.use(csrfMiddleware);

// Saldo sempre atual (lido do banco) e alerta de uma só exibição para as views.
app.use(carregarDadosDaSessao);

// 2. CONECTANDO AS SUAS ROTAS:
// Isso faz o Express ler o authRoutes.js para responder por /login e /cadastrar
app.use('/', authRoutes);
app.use('/bicos', bicoRoutes);
app.use('/carteira', carteiraRoutes);
app.use('/perfil', perfilRoutes);
app.use('/api/cep', cepRoutes);
app.use('/notificacoes', notificacaoRoutes);
app.use('/conversas', conversaRoutes);
app.use('/', paginasRoutes);
// Só com EMAIL_FAKE=1 fora de produção (a rota confere a cada pedido); nos outros casos cai no 404.
app.use('/', testeRoutes);

// Página inicial do iBico
app.get('/', (req, res) => {
    if (req.session?.usuario) {
        const tipoPerfil = req.session.usuario.tipo_perfil?.trim().toLowerCase();

        if (tipoPerfil === 'contratante') {
            return res.redirect('/homeContratante');
        }

        if (tipoPerfil === 'trabalhador') {
            return res.redirect('/hometrabalhador');
        }
    }

    return res.render('landing');
});

// Nenhuma rota respondeu: página 404 do iBico (ou JSON, para fetch e /api/).
app.use(paginaNaoEncontrada);

// Depois de todas as rotas: erros não tratados viram uma resposta genérica.
app.use(tratarErro);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`iBico rodando em http://localhost:${PORT}`);
    if (!process.env.NODE_ENV) {
        console.warn('⚠️  NODE_ENV não está definido: rodando em modo de desenvolvimento.');
    }
    if (modoCepFalso()) {
        console.warn('⚠️  CEP_FAKE=1: os CEPs são consultados num provedor falso em memória (modo de teste).');
    }
    if (modoEmailFalso()) {
        console.warn(
            '⚠️  EMAIL_FAKE=1: os e-mails não saem da máquina; os links ficam em /_teste/emails (modo de teste).'
        );
    }
});
