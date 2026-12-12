/**
 * proximo.js — Página "¿Cuándo sale el próximo capítulo?".
 *
 * El contenido lo arma el servidor (netlify/edge-functions/proximo-capitulo.js)
 * para que Google y las vistas previas lo lean sin JavaScript. Acá solo se
 * mejora lo que ya está: la cuenta regresiva se actualiza sola y, si quien
 * visita está en otra zona horaria que Argentina, se le muestra su hora.
 */
(function () {
    'use strict';

    var ZONA_AR = 'America/Argentina/Buenos_Aires';

    function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }

    function cuantoFalta(airingSec) {
        var min = Math.floor((airingSec * 1000 - Date.now()) / 60000);
        if (min <= 0) return 'Ya salió';
        var d = Math.floor(min / 1440);
        var h = Math.floor((min % 1440) / 60);
        var m = min % 60;
        if (d > 0) return 'Faltan ' + plural(d, 'día', 'días') + (h ? ' y ' + plural(h, 'hora', 'horas') : '');
        if (h > 0) return 'Faltan ' + plural(h, 'hora', 'horas') + (m ? ' y ' + plural(m, 'minuto', 'minutos') : '');
        return 'Faltan ' + plural(m, 'minuto', 'minutos');
    }

    function actualizarCuentas() {
        var els = document.querySelectorAll('[data-airing-at]');
        for (var i = 0; i < els.length; i++) {
            var t = Number(els[i].getAttribute('data-airing-at'));
            if (t) els[i].textContent = cuantoFalta(t);
        }
    }

    function zonaLocal() {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { return ''; }
    }

    function mostrarHoraLocal() {
        var zona = zonaLocal();
        if (!zona) return;
        var els = document.querySelectorAll('[data-airing-local]');
        for (var i = 0; i < els.length; i++) {
            var t = Number(els[i].getAttribute('data-airing-local'));
            if (!t) continue;
            var fecha = new Date(t * 1000);
            var opts = { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
            var local;
            var ar;
            try {
                local = new Intl.DateTimeFormat('es-AR', Object.assign({ timeZone: zona }, opts)).format(fecha);
                ar = new Intl.DateTimeFormat('es-AR', Object.assign({ timeZone: ZONA_AR }, opts)).format(fecha);
            } catch (_) {
                continue;
            }
            if (local === ar) continue; // misma hora que Argentina: no repetir
            els[i].textContent = 'En tu zona horaria: ' + local + '.';
            els[i].hidden = false;
        }
    }

    actualizarCuentas();
    mostrarHoraLocal();
    if (document.querySelector('[data-airing-at]')) setInterval(actualizarCuentas, 30000);
})();
