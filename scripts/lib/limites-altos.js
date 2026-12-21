// Variáveis de ambiente que deixam os limites de pedidos por IP (middleware/limitesMiddleware.js) tão altos que
// nunca barram. Usadas por quem sobe um servidor para criar muitas contas e bicos do mesmo IP: os testes E2E
// (playwright.config.js), a preparação da demo e os prints do TCC (scripts/lib/demo-comum.js).
const ALTO = '1000000';

export const LIMITES_ALTOS = Object.fromEntries(
    ['CADASTRO', 'PUBLICACAO', 'CHAT', 'CEP', 'REENVIO', 'ESQUECI'].map((nome) => [`LIMITE_${nome}_MAX`, ALTO])
);
