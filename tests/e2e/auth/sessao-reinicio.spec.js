// US3 (spec 001, T021): a sessão e o bloqueio de login ficam no banco e sobrevivem a um reinício do servidor.
// O servidor principal dos testes (porta 3000) não pode ser reiniciado no meio da suíte; por isso o teste sobe o
// próprio servidor numa porta separada (mesmo banco do .env) e é ele que reinicia. Só encerra o processo que criou.
import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { gerarCpfDeUmNove } from '../support/gerarCpf.js';
import { LIMITES_ALTOS } from '../../../scripts/lib/limites-altos.js';
import { postar, formulario, sufixoUnico, SENHA } from '../support/cenario.js';

const PORTA = 3101;
const ORIGEM = `http://localhost:${PORTA}`;

// Os dois testes sobem e reiniciam um servidor (cada subida leva alguns segundos): longos por natureza.
test.slow();

let servidor = null;

const subirServidor = async () => {
    const processo = spawn(process.execPath, ['app.js'], {
        env: { ...process.env, PORT: String(PORTA), NODE_ENV: 'development', CEP_FAKE: '1', ...LIMITES_ALTOS },
        stdio: 'ignore'
    });
    processo.once('exit', () => {
        if (servidor === processo) servidor = null;
    });
    servidor = processo;
    await expect
        .poll(async () => (await fetch(`${ORIGEM}/ajuda`).catch(() => null))?.status, { timeout: 20_000 })
        .toBe(200);
};

const pararServidor = async () => {
    const processo = servidor;
    if (!processo) return;
    const saiu = new Promise((resolve) => processo.once('exit', resolve));
    processo.kill();
    await saiu;
    servidor = null;
};

test.afterEach(async () => {
    await pararServidor();
});

const criarContaEEntrar = async (request) => {
    const email = `reinicio_${sufixoUnico()}@gmail.com`.toLowerCase();
    const cadastro = await postar(
        request,
        `${ORIGEM}/cadastrar`,
        formulario({
            nome: 'Conta Reinicio',
            email,
            cpf: gerarCpfDeUmNove(),
            idade: '30',
            senha: SENHA,
            confirmarSenha: SENHA,
            tipoPerfil: 'contratante',
            termos: 'on',
            maiorIdade: 'true'
        })
    );
    expect(cadastro.status(), 'cadastro').toBe(302);
    return email;
};

const entrar = (request, email, senha) =>
    postar(request, `${ORIGEM}/login`, formulario({ email, senha, tipoPerfil: 'contratante' }));

test.describe('US3 – sessão e limite de login sobrevivem ao reinício do servidor', () => {
    test('logar, reiniciar o servidor e continuar logado', async ({ playwright }) => {
        await subirServidor();
        const request = await playwright.request.newContext();
        const email = await criarContaEEntrar(request);
        expect((await entrar(request, email, SENHA)).status(), 'login').toBe(302);

        const antes = await request.get(`${ORIGEM}/perfil`, { maxRedirects: 0, failOnStatusCode: false });
        expect(antes.status(), 'logado antes de reiniciar').toBe(200);

        await pararServidor();
        await subirServidor();

        const depois = await request.get(`${ORIGEM}/perfil`, { maxRedirects: 0, failOnStatusCode: false });
        expect(depois.status(), 'continua logado depois de reiniciar').toBe(200);
        expect(await depois.text()).toContain(email);

        // Sair apaga a sessão: depois do logout o perfil volta a pedir login.
        expect((await postar(request, `${ORIGEM}/logout`, { maxRedirects: 0, failOnStatusCode: false })).status()).toBe(
            302
        );
        const semSessao = await request.get(`${ORIGEM}/perfil`, { maxRedirects: 0, failOnStatusCode: false });
        expect(semSessao.status()).toBe(302);
        expect(semSessao.headers().location).toBe('/login');
        await request.dispose();
    });

    test('5 senhas erradas, reiniciar o servidor e continuar bloqueado', async ({ playwright }) => {
        await subirServidor();
        const request = await playwright.request.newContext();
        const email = await criarContaEEntrar(request);
        const anonimo = await playwright.request.newContext();

        for (let i = 1; i <= 5; i++) {
            expect((await entrar(anonimo, email, 'senha-errada-1')).status(), `falha ${i}`).toBe(400);
        }
        expect((await entrar(anonimo, email, SENHA)).status(), 'bloqueado antes de reiniciar').toBe(429);

        await pararServidor();
        await subirServidor();

        const depois = await entrar(anonimo, email, SENHA);
        expect(depois.status(), 'continua bloqueado depois de reiniciar').toBe(429);
        expect(await depois.text()).toContain('Muitas tentativas de login');
        await request.dispose();
        await anonimo.dispose();
    });
});
