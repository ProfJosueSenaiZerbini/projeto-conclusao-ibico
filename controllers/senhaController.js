// Recuperação de senha (spec 001, US5b): GET/POST /esqueci-senha e GET/POST /redefinir-senha.
// - "Esqueci" responde na hora, igual exista a conta ou não; a busca, o token e o envio rodam em segundo plano.
// - O token de 1 h e uso único é gasto na MESMA transação que grava a senha nova.
// - As páginas de redefinição nunca vão para o cache (Cache-Control: no-store) e o token nunca vai para o log.
import bcrypt from 'bcrypt';
import pool from '../config/database.js';
import { consumirTokenEmTransacao, verificarToken } from '../services/tokens.js';
import { enviarAvisoSenhaAlterada, enviarRedefinicaoDeSenha } from '../services/redefinicaoSenha.js';
import { renovarSessao } from '../services/sessaoService.js';
import { chaveTentativaLogin, criarLimitadorTentativasBanco } from '../services/limiteTentativas.js';
import { validarConfirmacaoSenha, validarEmail, validarSenha } from '../validations/usuarioValidation.js';

const textoDe = (valor) => (typeof valor === 'string' ? valor : '');
const semCache = (res) => res.set('Cache-Control', 'no-store');
// Só o código do erro: a mensagem pode trazer o texto do e-mail, que leva o link com o token.
const registrarErro = (contexto, erro) => console.error(contexto, erro?.code || 'erro inesperado');

export const MENSAGEM_SENHA_CURTA = 'A senha deve ter ao menos 8 caracteres e no máximo 72 bytes.';

export const criarFormularioEsqueciSenha = () => (_req, res) => res.render('esqueciSenha', { estado: 'formulario' });
export const formularioEsqueciSenha = criarFormularioEsqueciSenha();

export const criarEsqueciSenha =
    (banco, servicos = {}) =>
    async (req, res) => {
        const email = textoDe(req.body?.email).trim().toLowerCase();
        if (!validarEmail(email)) {
            return res.status(400).render('esqueciSenha', { estado: 'formulario', erro: 'Digite um e-mail válido.' });
        }

        // Não espera: conta existente e inexistente levam o mesmo tempo para a pessoa (nada de enumerar e-mails).
        enviarRedefinicaoDeSenha(banco, email, servicos).catch((erro) =>
            registrarErro('Erro ao enviar o e-mail de redefinição de senha:', erro)
        );
        return res.render('esqueciSenha', { estado: 'enviado' });
    };
export const esqueciSenha = criarEsqueciSenha(pool);

export const criarFormularioRedefinicao = (banco) => async (req, res) => {
    semCache(res);
    const token = textoDe(req.query?.token);
    try {
        const resultado = await verificarToken(banco, token, 'redefinir_senha');
        if (resultado.ok) return res.render('redefinirSenha', { estado: 'formulario', token });
        return res.status(400).render('redefinirSenha', { estado: resultado.motivo });
    } catch (erro) {
        registrarErro('Erro ao abrir a redefinição de senha:', erro);
        return res.status(500).render('redefinirSenha', { estado: 'erro' });
    }
};
export const formularioRedefinicao = criarFormularioRedefinicao(pool);

const limitadorLogin = criarLimitadorTentativasBanco(pool);

export const criarRedefinidorSenha =
    (banco, hasher = bcrypt, { limitador = limitadorLogin, ...servicos } = {}) =>
    async (req, res) => {
        semCache(res);
        const token = textoDe(req.body?.token);
        const senha = req.body?.senha;
        const confirmarSenha = req.body?.confirmarSenha;

        const recusar = (erro) => res.status(400).render('redefinirSenha', { estado: 'formulario', token, erro });
        if (!validarSenha(senha)) return recusar(MENSAGEM_SENHA_CURTA);
        if (!validarConfirmacaoSenha(senha, confirmarSenha)) return recusar('As senhas não coincidem.');

        try {
            const hash = await hasher.hash(senha, 10);
            let usuario = null;

            const resultado = await consumirTokenEmTransacao(
                banco,
                token,
                'redefinir_senha',
                async (conexao, usuarioId) => {
                    [usuario] = await conexao.query('SELECT id, nome, email FROM usuarios WHERE id = ?', [usuarioId]);
                    if (!usuario) throw new Error('Conta do token não existe mais.');
                    // Quem recebeu o link no e-mail provou que ele é seu: conta ainda não confirmada passa a confirmada.
                    await conexao.query(
                        'UPDATE usuarios SET senha = ?, email_confirmado_em = COALESCE(email_confirmado_em, NOW()) WHERE id = ?',
                        [hash, usuarioId]
                    );
                    // Encerra todas as sessões da conta (o login fica em dados.usuario.id, em JSON). Na mesma
                    // transação: se falhar, a senha e o token ficam como estavam.
                    await conexao.query("DELETE FROM sessoes WHERE JSON_VALUE(dados, '$.usuario.id') = ?", [
                        String(usuarioId)
                    ]);
                }
            );

            if (!resultado.ok) return res.status(400).render('redefinirSenha', { estado: resultado.motivo });

            // Depois do commit: o que falhar daqui para a frente não desfaz a troca.
            await limitador
                .limpar(chaveTentativaLogin(req.ip, usuario.email))
                .catch((erro) => registrarErro('Erro ao limpar o bloqueio de login:', erro));
            await renovarSessao(req).catch((erro) => registrarErro('Erro ao renovar a sessão:', erro));
            enviarAvisoSenhaAlterada(usuario, servicos).catch((erro) =>
                registrarErro('Erro ao avisar da troca de senha:', erro)
            );

            return res.render('redefinirSenha', { estado: 'redefinida' });
        } catch (erro) {
            registrarErro('Erro ao redefinir a senha:', erro);
            return res.status(500).render('redefinirSenha', { estado: 'erro' });
        }
    };
export const redefinirSenha = criarRedefinidorSenha(pool, bcrypt);
