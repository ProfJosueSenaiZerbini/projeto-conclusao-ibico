// Rotas só para testes e demonstração. GET /_teste/emails mostra os e-mails guardados em memória pelo modo
// EMAIL_FAKE=1 (services/email.js), para os E2E e a demo lerem o link de confirmação sem e-mail de verdade.
// O modo é conferido a CADA pedido: sem EMAIL_FAKE=1, ou com NODE_ENV=production, a rota não existe (cai no 404 do app).
import express from 'express';
import { emailsFalsos, modoEmailFalso } from '../services/email.js';

export const criarRotasTeste = ({ modo = modoEmailFalso, listar = emailsFalsos } = {}) => {
    const router = express.Router();

    router.get('/_teste/emails', (req, res, next) => {
        if (!modo()) return next();

        const para = typeof req.query.para === 'string' ? req.query.para.trim().toLowerCase() : '';
        const emails = listar().filter((email) => !para || String(email.para).toLowerCase() === para);
        return res.json({ emails });
    });

    return router;
};

export default criarRotasTeste();
