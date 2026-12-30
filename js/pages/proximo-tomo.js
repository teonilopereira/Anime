/**
 * proximo-tomo.js — Página "¿Cuándo sale el próximo tomo?".
 *
 * El contenido lo arma el servidor (netlify/edge-functions/proximo-tomo.js).
 * La sinopsis viene de AniList en inglés y el servidor la deja así (marcada
 * con lang="en") para no sumar una consulta a cada página. Acá se cambia por
 * la traducción con translateText, la misma de la ficha (va en el bundle).
 */
(function () {
    'use strict';

    function idioma() {
        var i18n = window.AppI18n;
        return (i18n && typeof i18n.getLang === 'function') ? i18n.getLang() : 'es';
    }

    function traducirSinopsis() {
        if (idioma() !== 'es' || typeof window.translateText !== 'function') return;
        var p = document.querySelector('.proximo-sinopsis');
        if (!p) return;
        var original = p.textContent;
        Promise.resolve(window.translateText(original, 'es')).then(function (traducida) {
            if (!traducida || traducida === original) return;
            p.textContent = traducida;
            p.setAttribute('lang', 'es');
        }).catch(function () { /* queda en inglés */ });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', traducirSinopsis);
    else traducirSinopsis();
})();
