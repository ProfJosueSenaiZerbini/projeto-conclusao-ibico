(function () {
    'use strict';

    // ---------- Modais ----------
    function abrir(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.add('aberto');
        modal.setAttribute('aria-hidden', 'false');
        const primeiro = modal.querySelector('input:not([disabled])');
        if (primeiro) primeiro.focus();
    }

    function fechar(id) {
        const modal = document.getElementById(id);
        if (!modal) return;
        modal.classList.remove('aberto');
        modal.setAttribute('aria-hidden', 'true');
    }

    // Funções globais (compatibilidade com onclick antigos)
    window.abrirModal = function () {
        abrir('modalEditarPerfil');
    };
    window.fecharModal = function () {
        fechar('modalEditarPerfil');
    };
    window.abrirModalSenha = function () {
        abrir('modalAlterarSenha');
    };
    window.fecharModalSenha = function () {
        fechar('modalAlterarSenha');
    };

    // Botões que abrem modais
    const aberturas = {
        btnEditarPerfil: 'modalEditarPerfil',
        btnAlterarSenha: 'modalAlterarSenha',
        btnAddHabilidade: 'modalHabilidade'
    };
    Object.keys(aberturas).forEach(function (btnId) {
        const btn = document.getElementById(btnId);
        if (btn)
            btn.addEventListener('click', function () {
                abrir(aberturas[btnId]);
            });
    });

    // Botões de fechar / cancelar
    document.querySelectorAll('[data-fechar]').forEach(function (el) {
        el.addEventListener('click', function () {
            fechar(el.getAttribute('data-fechar'));
        });
    });

    // Clique no fundo escuro fecha o modal
    document.querySelectorAll('.modal-overlay').forEach(function (overlay) {
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) fechar(overlay.id);
        });
    });

    // ESC fecha qualquer modal aberto
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.modal-overlay.aberto').forEach(function (m) {
            fechar(m.id);
        });
    });

    // ---------- Validação: confirmar nova senha ----------
    const formSenha = document.getElementById('formSenha');
    if (formSenha) {
        formSenha.addEventListener('submit', function (e) {
            const nova = document.getElementById('novaSenha').value;
            const conf = document.getElementById('confirmarNovaSenha').value;
            const erro = document.getElementById('erroSenha');
            if (nova !== conf) {
                e.preventDefault();
                erro.hidden = false;
            } else {
                erro.hidden = true;
            }
        });
    }
})();
