// US5b (spec 001, T035): "esqueci minha senha". Pede o link na tela de login, lê o e-mail em /_teste/emails
// (EMAIL_FAKE=1), cria a senha nova, entra com ela. O link vale uma vez, a senha antiga deixa de entrar e as
// outras sessões da conta caem.
import { test, expect } from '@playwright/test';
import { BASE, SENHA, criarConta, formulario, postar, sufixoUnico } from '../support/cenario.js';
import { ultimoLinkDeRedefinicao } from '../../../scripts/lib/confirmar-email.js';

const SENHA_NOVA = 'senhaNova#2026';

test.describe('Esqueci minha senha', () => {
    test('esqueci → link → senha nova → entrar (e o que muda depois)', async ({ browser }) => {
        const { ctx, email } = await criarConta(browser, 'contratante', 'esqueci');
        // Outro aparelho já logado na mesma conta.
        const outro = await browser.newContext();
        const entrada = await postar(
            outro.request,
            `${BASE}/login`,
            formulario({ email, senha: SENHA, tipoPerfil: 'contratante' })
        );
        expect(entrada.status()).toBe(302);
        expect((await outro.request.get(`${BASE}/perfil`, { maxRedirects: 0 })).status()).toBe(200);

        const page = await ctx.newPage();
        await ctx.clearCookies();

        // 1. Pede o link pela tela de login.
        await page.goto(`${BASE}/login`);
        await page.getByRole('link', { name: 'Esqueceu a senha?' }).click();
        await expect(page.getByRole('heading', { name: 'Esqueci minha senha' })).toBeVisible();
        await page.locator('#esqueci-email').fill(email);
        await page.locator('#esqueci-enviar').click();
        await expect(page.locator('#esqueci-mensagem')).toContainText('Se o e-mail existir');

        // 2. O envio é em segundo plano: espera o e-mail chegar na caixa falsa.
        let link = null;
        await expect
            .poll(async () => (link = await ultimoLinkDeRedefinicao(ctx.request, BASE, email)), { timeout: 10_000 })
            .toBeTruthy();

        // 3. Senha nova.
        await page.goto(`${BASE}${link}`);
        await expect(page.getByRole('heading', { name: 'Crie uma senha nova' })).toBeVisible();
        await page.locator('#redefinir-senha').fill(SENHA_NOVA);
        await page.locator('#redefinir-confirma').fill(SENHA_NOVA);
        await page.locator('#redefinir-enviar').click();
        await expect(page.getByRole('heading', { name: 'Senha alterada!' })).toBeVisible();

        // 4. O link não vale duas vezes.
        await page.goto(`${BASE}${link}`);
        await expect(page.getByRole('heading', { name: 'Este link já foi usado' })).toBeVisible();

        // 5. A sessão do outro aparelho caiu.
        const antes = await outro.request.get(`${BASE}/perfil`, { maxRedirects: 0 });
        expect(antes.status()).toBe(302);
        expect(antes.headers().location).toContain('/login');

        // 6. A senha antiga não entra mais; a nova entra.
        const velha = await postar(
            ctx.request,
            `${BASE}/login`,
            formulario({ email, senha: SENHA, tipoPerfil: 'contratante' })
        );
        expect(velha.status()).toBe(400);
        await page.goto(`${BASE}/login`);
        await page.locator('input[name="email"]').fill(email);
        await page.locator('input[name="senha"]').fill(SENHA_NOVA);
        await page.getByRole('button', { name: /Entrar na Plataforma/ }).click();
        await expect(page).toHaveURL(/homeContratante/);

        // 7. O aviso "senha alterada" chegou, sem link e sem a senha.
        const caixa = await (await ctx.request.get(`${BASE}/_teste/emails?para=${encodeURIComponent(email)}`)).json();
        const aviso = caixa.emails.find((m) => m.assunto === 'Sua senha do iBico foi alterada');
        expect(aviso, 'e-mail de aviso da troca').toBeTruthy();
        expect(aviso.texto).not.toContain('http');
        expect(aviso.texto).not.toContain(SENHA_NOVA);

        await outro.close();
        await ctx.close();
    });

    test('e-mail sem conta recebe a mesma resposta e nenhum e-mail', async ({ page, request }) => {
        const email = `ninguem_${sufixoUnico()}@gmail.com`;
        await page.goto(`${BASE}/esqueci-senha`);
        await page.locator('#esqueci-email').fill(email);
        await page.locator('#esqueci-enviar').click();
        await expect(page.locator('#esqueci-mensagem')).toContainText('Se o e-mail existir');

        await page.waitForTimeout(500);
        expect(await ultimoLinkDeRedefinicao(request, BASE, email)).toBeNull();
    });

    test('link inventado mostra a mensagem em português e a página não vai para o cache', async ({ page }) => {
        const resposta = await page.goto(`${BASE}/redefinir-senha?token=${'0'.repeat(64)}`);
        await expect(page.getByRole('heading', { name: 'Link inválido' })).toBeVisible();
        expect(resposta.headers()['cache-control']).toBe('no-store');
    });
});
