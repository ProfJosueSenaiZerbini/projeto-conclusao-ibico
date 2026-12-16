document.addEventListener('DOMContentLoaded', function () {
    const filterButtons = document.querySelectorAll('.filter-btn');
    const searchInput = document.getElementById('searchBico');
    const jobCards = document.querySelectorAll('.job-card');

    // Nas abas Concluídos e Cancelados não há busca nem filtros.
    if (!searchInput) return;

    const emptyMessage = document.getElementById('emptyFilterMessage');
    const emptyTitle = document.getElementById('emptyFilterTitle');
    const emptyText = document.getElementById('emptyFilterText');

    let activeFilter = 'todos';

    // Normaliza texto para facilitar a pesquisa.
    function normalizeText(text) {
        return (text || '')
            .toString()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    // Verifica se o bico pertence ao filtro selecionado.
    function matchesFilter(status) {
        if (activeFilter === 'todos') {
            return true;
        }

        if (activeFilter === 'aberto') {
            return status === 'Aberto';
        }

        if (activeFilter === 'andamento') {
            return status === 'Em andamento';
        }

        return false;
    }

    // Aplica o filtro de status e a busca ao mesmo tempo.
    function applyFilters() {
        const searchTerm = normalizeText(searchInput.value);
        let visibleCount = 0;

        jobCards.forEach(function (card) {
            const status = card.dataset.status || '';
            const titulo = normalizeText(card.dataset.titulo);
            const bairro = normalizeText(card.dataset.bairro);

            const statusMatches = matchesFilter(status);

            const searchMatches = searchTerm === '' || titulo.includes(searchTerm) || bairro.includes(searchTerm);

            const shouldShow = statusMatches && searchMatches;

            card.hidden = !shouldShow;

            if (shouldShow) {
                visibleCount++;
            }
        });

        // Exibe uma mensagem se não houver resultados.
        if (visibleCount === 0) {
            emptyMessage.classList.add('visible');

            if (searchTerm !== '') {
                emptyTitle.textContent = 'Nenhum bico encontrado';
                emptyText.textContent = 'Tente pesquisar por outro título ou bairro.';
            } else if (activeFilter === 'andamento') {
                emptyTitle.textContent = 'Nenhum bico em andamento';
                emptyText.textContent = 'Quando houver bicos em andamento, eles aparecerão aqui.';
            } else if (activeFilter === 'aberto') {
                emptyTitle.textContent = 'Nenhum bico aberto';
                emptyText.textContent = 'Não há bicos abertos para exibir neste momento.';
            } else {
                emptyTitle.textContent = 'Nenhum bico cadastrado';
                emptyText.textContent = 'Quando você publicar um bico, ele aparecerá aqui.';
            }
        } else {
            emptyMessage.classList.remove('visible');
        }
    }

    // Altera o botão ativo e aplica o filtro correspondente.
    filterButtons.forEach(function (button) {
        button.addEventListener('click', function () {
            activeFilter = button.dataset.filter;

            filterButtons.forEach(function (item) {
                const isActive = item === button;

                item.classList.toggle('active', isActive);
                item.setAttribute('aria-pressed', String(isActive));
            });

            applyFilters();
        });
    });

    // Atualiza os resultados conforme o usuário digita.
    searchInput.addEventListener('input', applyFilters);

    // Estado inicial: Todos selecionado.
    applyFilters();
});
