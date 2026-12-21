import { defineConfig, devices } from '@playwright/test';
import { LIMITES_ALTOS } from './scripts/lib/limites-altos.js';

export default defineConfig({
    testDir: './tests/e2e',

    // Com o paralelismo padrão o Firefox cai e há timeouts por sobrecarga. No CI, 2 workers rodam a suíte estável.
    // No PC de desenvolvimento, a medição da T039 (spec 001, fatia 4b) mostrou 7,8 min com 2 workers e 3 testes
    // falhando por tempo, contra 8,1 min com 1 worker e 112 de 112 passando: o segundo worker quase não ganha tempo
    // e causa as falhas por sobrecarga. Por isso 1 worker fora do CI.
    workers: process.env.CI ? 2 : 1,

    // No GitHub Actions também gera o relatório HTML (playwright-report/), publicado como artifact se falhar.
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',

    // Diagnóstico de falhas: guarda trace e screenshot só dos testes que falham (vão para test-results/,
    // que o workflow publica como artifact).
    use: {
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure'
    },

    // O próprio Playwright sobe o servidor com o CEP falso (CEP_FAKE=1): a publicação de bicos verifica o
    // endereço pelo CEP e, assim, os testes não dependem da ViaCEP/BrasilAPI nem de internet.
    // reuseExistingServer: false garante esse modo — se já houver um servidor na porta 3000 (ex.: npm run dev),
    // pare-o antes de rodar `npm test`. NODE_ENV=development é exigido pelo cadastro dos testes (CPFs fictícios).
    webServer: {
        command: 'node app.js',
        url: 'http://localhost:3000',
        reuseExistingServer: false,
        timeout: 30_000,
        stdout: 'ignore',
        stderr: 'pipe',
        env: {
            PORT: '3000',
            NODE_ENV: 'development',
            CEP_FAKE: '1',
            // E-mails em memória (nada sai da máquina); os testes leem o link de confirmação em /_teste/emails.
            EMAIL_FAKE: '1',
            // A suíte cria dezenas de contas e bicos do mesmo IP: sem isso o limite de pedidos barraria os testes.
            ...LIMITES_ALTOS
        }
    },

    projects: [
        {
            name: 'firefox',
            use: {
                ...devices['Desktop Firefox'],
                browserName: 'firefox',
                headless: true
            }
        }
    ]
});
