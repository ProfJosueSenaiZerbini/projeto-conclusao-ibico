// US5a (spec 001, T028/T029/T030): confirmação de e-mail. A conta nasce sem confirmar, vê o aviso com o botão
// "reenviar", não publica nem se candidata até confirmar, e o link do e-mail (lido em /_teste/emails, com EMAIL_FAKE=1)
// confirma. Reenviar troca o link; abrir o link de novo mostra "já confirmado".
import { test, expect } from '@playwright/test';
import {
    BASE,
    criarConta,
    candidatar,
    dataFutura,
    enderecoBico,
    formulario,
    postar,
    publicarBico,
    statusDaMinhaCandidatura,
    sufixoUnico
} from '../support/cenario.js';
import { ultimoLinkDeConfirmacao } from '../../../scripts/lib/confirmar-email.js';

const dadosDoBico = (titulo) =>
    formulario({
        titulo,
        descricao: 'Bico criado pelo teste de confirmação de e-mail.',
        valor: '100.00',
        ...enderecoBico(),
        data_servico: dataFutura(),
        horario: '10:00'
    });

test.describe('Confirmação de e-mail', () => {
    test('sem confirmar: aviso com "reenviar" e publicar é recusado no servidor', async ({ browser }) => {
        const { ctx } = await criarConta(browser, 'contratante', 'confpub', { confirmar: false });
        const page = await ctx.newPage();

        await page.goto(`${BASE}/homeContratante`);
        const aviso = page.locator('#aviso-email');
        await expect(aviso).toBeVisible();
        await expect(aviso.getByRole('button', { name: 'Reenviar e-mail de confirmação' })).toBeVisible();

        const titulo = `Bico sem confirmar ${sufixoUnico()}`;
        const resposta = await postar(ctx.request, `${BASE}/bicos/novo`, dadosDoBico(titulo));
        expect(resposta.status()).toBe(403);
        expect(await resposta.text()).toContain('Confirme seu e-mail para publicar bicos.');

        const ativos = await (await ctx.request.get(`${BASE}/bicos/ativos`)).text();
        expect(ativos).not.toContain(titulo);
        await ctx.close();
    });

    test('o link do e-mail confirma, libera a publicação e abrir de novo mostra "já confirmado"', async ({
        browser
    }) => {
        const { ctx, email } = await criarConta(browser, 'contratante', 'confok', { confirmar: false });
        const link = await ultimoLinkDeConfirmacao(ctx.request, BASE, email);
        expect(link, 'e-mail de confirmação em /_teste/emails').toBeTruthy();

        const page = await ctx.newPage();
        await page.goto(`${BASE}${link}`);
        await expect(page.getByRole('heading', { name: 'E-mail confirmado!' })).toBeVisible();

        await page.goto(`${BASE}${link}`);
        await expect(page.getByRole('heading', { name: 'E-mail já confirmado' })).toBeVisible();

        await page.goto(`${BASE}/homeContratante`);
        await expect(page.locator('#aviso-email')).toHaveCount(0);

        await publicarBico(ctx, `Bico confirmado ${sufixoUnico()}`);
        await ctx.close();
    });

    test('reenviar troca o link: o antigo deixa de valer e o novo confirma', async ({ browser }) => {
        const { ctx, email } = await criarConta(browser, 'trabalhador', 'confreenv', { confirmar: false });
        const antigo = await ultimoLinkDeConfirmacao(ctx.request, BASE, email);

        const page = await ctx.newPage();
        await page.goto(`${BASE}/hometrabalhador`);
        await page.getByRole('button', { name: 'Reenviar e-mail de confirmação' }).click();
        await expect(page.getByRole('heading', { name: 'Enviamos um novo link' })).toBeVisible();

        const novo = await ultimoLinkDeConfirmacao(ctx.request, BASE, email);
        expect(novo).not.toBe(antigo);

        await page.goto(`${BASE}${antigo}`);
        await expect(page.getByRole('heading', { name: 'Link inválido' })).toBeVisible();

        await page.goto(`${BASE}${novo}`);
        await expect(page.getByRole('heading', { name: 'E-mail confirmado!' })).toBeVisible();
        await ctx.close();
    });

    test('sem confirmar não se candidata: 403 com a mensagem e nada é gravado', async ({ browser }) => {
        const { ctx: contratante } = await criarConta(browser, 'contratante', 'confcont');
        const bicoId = await publicarBico(contratante, `Bico para candidatar ${sufixoUnico()}`);

        const { ctx: trabalhador } = await criarConta(browser, 'trabalhador', 'conftrab', { confirmar: false });
        const resposta = await candidatar(trabalhador, bicoId);
        expect(resposta.status()).toBe(403);
        const html = await resposta.text();
        expect(html).toContain('Confirme seu e-mail para se candidatar a bicos.');
        expect(html).toContain('Reenviar e-mail de confirmação');
        expect(await statusDaMinhaCandidatura(trabalhador, bicoId)).toBeNull();

        await contratante.close();
        await trabalhador.close();
    });

    test('link com token inválido mostra a mensagem em português', async ({ page }) => {
        await page.goto(`${BASE}/confirmar-email?token=${'0'.repeat(64)}`);
        await expect(page.getByRole('heading', { name: 'Link inválido' })).toBeVisible();
    });
});
