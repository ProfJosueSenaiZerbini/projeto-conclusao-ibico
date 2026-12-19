// Cabeçalhos de segurança (helmet) de todas as respostas. Decisão D5 do plano da spec 001.
//
// - script-src 'self': nenhum <script> inline nem on*=; todo JavaScript fica em public/js/.
// - style-src com 'unsafe-inline': ainda há atributos style="" em algumas views (tirar fica para depois).
// - Referrer-Policy same-origin: nada de endereço vai para outros sites, mas os pedidos do próprio site levam o Origin
//   verdadeiro. Com "no-referrer" (padrão do helmet) o navegador manda "Origin: null" em todo POST, e o CSRF recusaria.
// - Sem HSTS e sem upgrade-insecure-requests: o iBico roda em http://localhost, e forçar https quebraria a tela.
import helmet from 'helmet';

export function criarCabecalhosSeguranca() {
    return helmet({
        contentSecurityPolicy: {
            useDefaults: false,
            directives: {
                'default-src': ["'self'"],
                'script-src': ["'self'"],
                'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
                'font-src': ["'self'", 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
                'img-src': ["'self'", 'data:'],
                'connect-src': ["'self'"],
                'object-src': ["'none'"],
                'base-uri': ["'self'"],
                'form-action': ["'self'"],
                'frame-ancestors': ["'none'"]
            }
        },
        referrerPolicy: { policy: 'same-origin' },
        strictTransportSecurity: false
    });
}
