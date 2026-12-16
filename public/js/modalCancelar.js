// Melhoria progressiva: foco, Escape, Tab preso no modal e retorno do foco ao botão que abriu.
(function () {
    const modal = document.getElementById('modal-cancelar');
    const abrir = document.getElementById('abrir-modal-cancelar');
    if (!modal || !abrir) return;
    const voltar = modal.querySelector('[data-fechar]');
    const caixa = modal.querySelector('.modal-cancelar__caixa');
    const form = modal.querySelector('form');
    const confirmar = modal.querySelector('.modal-cancelar__confirmar');
    const textoConfirmar = confirmar.textContent;
    let enviando = false;
    abrir.setAttribute('role', 'button');
    abrir.setAttribute('aria-expanded', 'false');

    function estaAberto() {
        return modal.classList.contains('is-open');
    }

    function abrirModal() {
        if (estaAberto()) return; // nunca mais de um modal aberto
        modal.classList.add('is-open');
        document.body.classList.add('modal-aberto');
        abrir.setAttribute('aria-expanded', 'true');
        voltar.focus(); // foco inicial na opção segura
    }

    function fecharModal() {
        if (!estaAberto() || enviando) return; // enviando: o pedido já saiu, não faz sentido fechar
        modal.classList.remove('is-open');
        document.body.classList.remove('modal-aberto');
        abrir.setAttribute('aria-expanded', 'false');
        if (location.hash === '#modal-cancelar') {
            location.replace('#cancelar-candidatura'); // tira o modal do :target (sem criar entrada no histórico)
        }
        abrir.focus();
    }

    // Proteção contra envio duplicado: só o primeiro "submit" passa; os demais (clique duplo, Enter, Espaço) são bloqueados.
    function restaurarEnvio() {
        enviando = false;
        confirmar.disabled = false;
        confirmar.textContent = textoConfirmar;
        modal.classList.remove('is-enviando');
        form.removeAttribute('aria-busy');
    }

    form.addEventListener('submit', function (e) {
        if (enviando) {
            e.preventDefault();
            return;
        }
        enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Cancelando...';
        modal.classList.add('is-enviando');
        form.setAttribute('aria-busy', 'true');
        caixa.focus(); // o botão desabilitado perde o foco: mantém o foco dentro do modal
        // Se algum outro script impedir o envio, o botão não pode ficar desabilitado para sempre.
        setTimeout(function () {
            if (e.defaultPrevented) restaurarEnvio();
        }, 0);
    });

    // Voltar para esta página pelo histórico (cache de navegação): libera o botão de novo.
    window.addEventListener('pageshow', function (e) {
        if (e.persisted) restaurarEnvio();
    });

    abrir.addEventListener('click', function (e) {
        e.preventDefault();
        abrirModal();
    });
    abrir.addEventListener('keydown', function (e) {
        if (e.key === ' ') {
            e.preventDefault();
            abrirModal();
        } // Espaço também ativa o botão
    });
    modal.querySelectorAll('.modal-cancelar__fundo, .modal-cancelar__fechar, [data-fechar]').forEach(function (el) {
        el.addEventListener('click', function (e) {
            e.preventDefault();
            fecharModal();
        }); // fechar nunca envia o formulário
    });
    document.addEventListener('keydown', function (e) {
        if (!estaAberto()) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            fecharModal();
            return;
        }
        if (e.key !== 'Tab') return;
        const itens = modal.querySelectorAll(
            '.modal-cancelar__fechar, .modal-cancelar__voltar, .modal-cancelar__confirmar'
        );
        const primeiro = itens[0];
        const ultimo = itens[itens.length - 1];
        if (!modal.contains(document.activeElement)) {
            e.preventDefault();
            voltar.focus();
        } else if (e.shiftKey && document.activeElement === primeiro) {
            e.preventDefault();
            ultimo.focus();
        } else if (!e.shiftKey && document.activeElement === ultimo) {
            e.preventDefault();
            primeiro.focus();
        }
    });
    if (location.hash === '#modal-cancelar') {
        // Abertura por link direto: o navegador tira o foco ao processar o fragmento, então foca depois do load.
        window.addEventListener('load', function () {
            setTimeout(abrirModal, 0);
        });
    }
})();
