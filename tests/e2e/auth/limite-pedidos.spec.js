// US4 (spec 001, T022/T024): passou do limite de pedidos, a pessoa vê a página do iBico com a mensagem em português
// e um link para voltar, e nada é gravado. O servidor principal dos testes (porta 3000) roda com limites altos; por
// isso este teste sobe o próprio servidor, numa porta separada e com o limite de cadastro em 1.
// (A janela vencida voltar a liberar é conferida nos testes unitários, com janela de milissegundos: as variáveis do
// .env só aceitam minutos, e esperar um minuto aqui só deixaria a suíte mais lenta.)
import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { gerarCpfDeUmNove } from '../support/gerarCpf.js';
import { SENHA, sufixoUnico } from '../support/cenario.js';
import { LIMITES_ALTOS } from '../../../scripts/lib/limites-altos.js';

const PORTA = 3102;
const ORIGEM = `http://localhost:${PORTA}`;

// Sobe e derruba um servidor: mais lento que um teste comum.
test.slow();

let servidor = null;

test.beforeEach(async () => {
    const processo = spawn(process.execPath, ['app.js'], {
        env: {
            ...process.env,
            PORT: String(PORTA),
            NODE_ENV: 'development',
            CEP_FAKE: '1',
            ...LIMITES_ALTOS,
            LIMITE_CADASTRO_MAX: '1',
            LIMITE_CADASTRO_JANELA_MIN: '60'
        },
        stdio: 'ignore'
    });
    servidor = processo;
    await expect
        .poll(async () => (await fetch(`${ORIGEM}/ajuda`).catch(() => null))?.status, { timeout: 20_000 })
        .toBe(200);
});

test.afterEach(async () => {
    const processo = servidor;
    servidor = null;
    if (!processo) return;
    const saiu = new Promise((resolver) => processo.once('exit', resolver));
    processo.kill();
    await saiu;
});

const preencherECadastrar = async (page, email) => {
    await page.goto(`${ORIGEM}/cadastrar`);
    await page.locator('#nome').fill('Pessoa Limite Teste');
    await page.locator('#cEmail').fill(email);
    await page.locator('#cpf').fill(gerarCpfDeUmNove());
    await page.locator('#cIdade').fill('30');
    await page.locator('#cSenha').fill(SENHA);
    await page.locator('#cConfirma').fill(SENHA);
    await page.locator('#termos').check();
    await page.locator('#idade').check();
    await page.locator('#btnSubmit').click();
};

test('o 2º cadastro do mesmo IP vê a página "Muitas tentativas" do iBico, com link para voltar, e nada é gravado', async ({
    page
}) => {
    const primeiro = `limite1_${sufixoUnico()}@gmail.com`.toLowerCase();
    const segundo = `limite2_${sufixoUnico()}@gmail.com`.toLowerCase();

    await preencherECadastrar(page, primeiro);
    await expect(page).toHaveURL(`${ORIGEM}/login`);

    await preencherECadastrar(page, segundo);
    await expect(page.getByRole('heading', { name: 'Muitas tentativas' })).toBeVisible();
    await expect(page.getByText('Muitas tentativas. Tente de novo em alguns minutos.')).toBeVisible();

    // Nada foi gravado: a conta do 2º cadastro não existe (o login falha com a mensagem genérica).
    const voltar = page.getByRole('link', { name: 'Voltar', exact: true });
    await expect(voltar).toHaveAttribute('href', '/cadastrar');
    await voltar.click();
    await expect(page).toHaveURL(`${ORIGEM}/cadastrar`);

    await page.goto(`${ORIGEM}/login`);
    await page.locator('input[name="email"]').fill(segundo);
    await page.locator('input[name="senha"]').fill(SENHA);
    await page.locator('#submitBtn').click();
    await expect(page.locator('#alerta-sistema')).toContainText('E-mail ou senha incorretos.');
});
