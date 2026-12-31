/**
 * home-resumen.js — Aviso del resumen del año en la portada (index.html).
 *
 * Se muestra solo con sesión, del 1 de diciembre al 15 de enero, y lleva a
 * resumen.html. En enero el resumen es del año que terminó.
 */
(function (window, document) {
    'use strict';

    function enTemporada(d) {
        var m = d.getMonth();
        return m === 11 || (m === 0 && d.getDate() <= 15);
    }

    function anio(d) {
        return d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
    }

    function actualizar() {
        var el = document.getElementById('homeResumen');
        if (!el) return;
        var now = new Date();
        var client = window.AppSupabase;
        var conSesion = !!(client && client.isSignedIn && client.isSignedIn());
        if (!conSesion || !enTemporada(now)) { el.hidden = true; return; }
        var y = document.getElementById('homeResumenAnio');
        if (y) y.textContent = String(anio(now));
        el.hidden = false;
    }

    window.HomeResumen = Object.freeze({ enTemporada: enTemporada, anio: anio, actualizar: actualizar });

    window.addEventListener('supabase-auth-changed', actualizar);
    if (window.AppSupabaseReady && typeof window.AppSupabaseReady.then === 'function') {
        window.AppSupabaseReady.then(actualizar).catch(function () { /* sin supabase */ });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', actualizar);
    else actualizar();
})(window, document);
