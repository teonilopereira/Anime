/**
 * aviso-push.js — Ofrece los avisos de episodios nuevos en la ficha.
 *
 * Los avisos push andan (server/functions/notify-new-episodes corre cada 15
 * minutos y avisa de lo que la cuenta tiene en "Viendo"), pero solo se podían
 * activar desde Retos o Configuración. Este aviso aparece en el momento en que
 * tiene sentido: al marcar un episodio de un anime que está en emisión.
 *
 * Se muestra una vez por visita, solo con cuenta, si el navegador los soporta
 * y todavía no están activados. "Ahora no" lo calla por 30 días.
 */
(function (window, document) {
    'use strict';

    var K_NO = 'ad:push:aviso-ficha:no';
    var CALLA_MS = 30 * 24 * 60 * 60 * 1000;
    var mostrado = false;

    function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* bloqueado */ } }

    function callado(now) {
        var hasta = Number(lsGet(K_NO));
        return Number.isFinite(hasta) && hasta > now;
    }

    function conCuenta() {
        var C = window.AppSupabase;
        return !!(C && C.isSignedIn && C.isSignedIn());
    }

    async function puedeOfrecer(detail) {
        var P = window.PushNotifs;
        if (mostrado || !detail || !detail.activo || !detail.enEmision) return false;
        if (!conCuenta() || !P || !P.isSupported || !P.isSupported() || !P.isConfigured()) return false;
        if (callado(Date.now())) return false;
        var st = await P.getState();
        return st === 'off';
    }

    function pintar() {
        var grid = document.getElementById('epGrid');
        if (!grid || !grid.parentNode || document.getElementById('avisoPushFicha')) return;
        var box = document.createElement('div');
        box.id = 'avisoPushFicha';
        box.className = 'aviso-push';
        box.setAttribute('role', 'status');
        box.innerHTML =
            '<p class="aviso-push-texto">¿Te avisamos cuando salga el próximo episodio de lo que estás viendo?</p>' +
            '<div class="aviso-push-acciones">' +
                '<button type="button" class="aviso-push-btn" data-aviso="si">Activar avisos</button>' +
                '<button type="button" class="aviso-push-btn aviso-push-btn--ghost" data-aviso="no">Ahora no</button>' +
            '</div>';
        grid.parentNode.insertBefore(box, grid);
        box.addEventListener('click', async function (e) {
            var b = e.target.closest('[data-aviso]');
            if (!b) return;
            if (b.getAttribute('data-aviso') === 'no') {
                lsSet(K_NO, String(Date.now() + CALLA_MS));
                box.remove();
                return;
            }
            b.disabled = true;
            var res = await window.PushNotifs.enable();
            if (res === 'on') {
                box.innerHTML = '<p class="aviso-push-texto">Listo: te avisamos cuando salga un episodio nuevo de lo que tenés en Viendo.</p>';
                setTimeout(function () { box.remove(); }, 6000);
            } else {
                b.disabled = false;
                if (res === 'denied') box.remove();
            }
        });
    }

    async function alMarcar(e) {
        if (!(await puedeOfrecer(e && e.detail))) return;
        mostrado = true;
        pintar();
    }

    document.addEventListener('detalle-episodio-marcado', alMarcar);

    window.AvisoPushFicha = Object.freeze({ puedeOfrecer: puedeOfrecer, _reset: function () { mostrado = false; } });
})(window, document);
