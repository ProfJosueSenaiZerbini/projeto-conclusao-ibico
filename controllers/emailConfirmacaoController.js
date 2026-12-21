// Confirmação de e-mail (spec 001, US5a): GET /confirmar-email (o link do e-mail) e POST /reenviar-confirmacao.
import pool from '../config/database.js';
import { consumirTokenEmTransacao } from '../services/tokens.js';
import { enviarConfirmacaoDeEmail } from '../services/confirmacaoEmail.js';
import { destinoDeVolta } from '../middleware/limitesMiddleware.js';

const textoDoToken = (valor) => (typeof valor === 'string' ? valor : '');

// O link do e-mail. Gasta o token e grava `usuarios.email_confirmado_em` na MESMA transação (nunca sobra token
// usado com a conta sem confirmar). Abrir de novo mostra "já confirmado", não um erro.
export const criarConfirmadorEmail = (banco) => async (req, res) => {
    const token = textoDoToken(req.query?.token);
    try {
        const resultado = await consumirTokenEmTransacao(banco, token, 'confirmar_email', (conexao, usuarioId) =>
            conexao.query(
                'UPDATE usuarios SET email_confirmado_em = NOW() WHERE id = ? AND email_confirmado_em IS NULL',
                [usuarioId]
            )
        );

        if (resultado.ok) return res.render('confirmarEmail', { estado: 'confirmado', voltar: '/login' });

        if (resultado.motivo === 'usado') {
            const [usuario] = await banco.query('SELECT email_confirmado_em FROM usuarios WHERE id = ?', [
                resultado.usuarioId
            ]);
            // Token usado e conta confirmada: a pessoa só abriu o link duas vezes. Usado por reenvio: link antigo.
            if (usuario?.email_confirmado_em) {
                return res.render('confirmarEmail', { estado: 'ja_confirmado', voltar: '/login' });
            }
        }

        return res.status(400).render('confirmarEmail', {
            estado: resultado.motivo === 'vencido' ? 'vencido' : 'invalido',
            voltar: '/login'
        });
    } catch (erro) {
        console.error('Erro ao confirmar o e-mail:', erro?.code || 'erro inesperado');
        return res.status(500).render('confirmarEmail', { estado: 'erro', voltar: '/login' });
    }
};

export const confirmarEmail = criarConfirmadorEmail(pool);

// "Reenviar e-mail de confirmação": exige estar logado (e o limite de reenvio, na rota). Troca o link anterior.
export const criarReenviadorConfirmacao =
    (banco, servicos = {}) =>
    async (req, res) => {
        const usuarioId = req.session?.usuario?.id;
        if (!usuarioId) return res.redirect('/login');

        const voltar = destinoDeVolta(req);
        try {
            const [usuario] = await banco.query(
                'SELECT id, nome, email, email_confirmado_em FROM usuarios WHERE id = ?',
                [usuarioId]
            );
            if (!usuario) return res.redirect('/login');

            if (usuario.email_confirmado_em) return res.render('confirmarEmail', { estado: 'ja_confirmado', voltar });

            await enviarConfirmacaoDeEmail(
                banco,
                { usuarioId: usuario.id, nome: usuario.nome, email: usuario.email, trocarAnteriores: true },
                servicos
            );
            return res.render('confirmarEmail', { estado: 'reenviado', voltar });
        } catch (erro) {
            // Só o código: a mensagem do erro pode trazer o texto do e-mail, que leva o token.
            console.error('Erro ao reenviar a confirmação de e-mail:', erro?.code || 'erro inesperado');
            return res.status(503).render('confirmarEmail', { estado: 'envio_falhou', voltar });
        }
    };

export const reenviarConfirmacao = criarReenviadorConfirmacao(pool);
