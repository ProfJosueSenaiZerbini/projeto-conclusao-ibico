// Token CSRF para os fetch que mudam dados (spec 001, D2). O servidor põe o token da sessão em
// <meta name="csrf-token">; cada fetch POST manda de volta no cabeçalho X-CSRF-Token.
// Carregado sem defer, no <head> (partial csrfMeta), para existir antes dos outros scripts.
(function () {
    'use strict';

    // Lido na hora do uso: o <meta> pode ainda não existir quando este arquivo é carregado.
    function token() {
        const meta = document.querySelector('meta[name="csrf-token"]');
        return meta ? meta.content : '';
    }

    // Devolve os cabeçalhos pedidos mais o X-CSRF-Token: headers: window.ibicoCsrf.cabecalhos({ Accept: '...' }).
    function cabecalhos(extra) {
        const resultado = {};
        Object.keys(extra || {}).forEach(function (chave) {
            resultado[chave] = extra[chave];
        });
        resultado['X-CSRF-Token'] = token();
        return resultado;
    }

    window.ibicoCsrf = { token: token, cabecalhos: cabecalhos };
})();
