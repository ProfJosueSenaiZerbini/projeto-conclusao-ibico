// Monta window.__CHAT__ a partir dos data-* de #chat-config. Carregado antes de chat.js.
const configuracaoChat = document.getElementById('chat-config');
window.__CHAT__ = {
    urlEnviar: configuracaoChat.dataset.urlEnviar,
    urlConsultar: configuracaoChat.dataset.urlConsultar,
    candidaturaId: configuracaoChat.dataset.candidaturaId,
    usuarioId: configuracaoChat.dataset.usuarioId
};
