/**
 * translate.js — Traduccion de textos de la API (sinopsis) al idioma del sitio.
 *
 * Antes vivia en js/detalle/data.js y solo la tenia la ficha; Comparar
 * mostraba la misma sinopsis en ingles. Ahora va en el bundle y la usan las dos.
 * Usa MyMemory (ya permitido en el CSP) y guarda cada traduccion 7 dias en
 * localStorage. Si algo falla devuelve el texto original.
 */
var TRANSLATION_CACHE_PREFIX = 'ad:trans:v2:';
var TRANSLATION_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;

function _translationCacheKey(text) {
    var s = String(text).trim().toLowerCase();
    if (s.length > 120) s = s.slice(0, 120);
    return TRANSLATION_CACHE_PREFIX + s;
}

async function translateText(text, targetLang) {
    targetLang = targetLang || 'es';
    if (!text || typeof text !== 'string' || text.length < 10) return text;
    var cacheKey = _translationCacheKey(text);
    try {
        var cached = localStorage.getItem(cacheKey);
        if (cached) {
            var parsed = JSON.parse(cached);
            if (Date.now() < parsed.expiry) return parsed.text;
        }
    } catch (_) {}
    try {
        var resp = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text.slice(0, 2000)) + '&langpair=en|' + targetLang + '&de=demo@example.com');
        var data = await resp.json();
        var translated = text;
        if (data && data.matches && data.matches.length) {
            var cleanInput = text.toLowerCase().trim();
            var bestMatch = null;
            for (var i = 0; i < data.matches.length; i++) {
                var m = data.matches[i];
                if (!m || !m.translation) continue;
                var segment = (m.segment || '').toLowerCase().trim();
                var isExact = segment === cleanInput;
                var isMT = m['created-by'] === 'MT!' || m.model === 'neural';
                if (isExact && isMT) { bestMatch = m; break; }
                if (isExact && !bestMatch) bestMatch = m;
                if (isMT && !bestMatch) bestMatch = m;
            }
            if (!bestMatch) bestMatch = data.matches[0];
            translated = bestMatch.translation;
            translated = translated.replace(/^\d+\s*[.)\]]?\s*/g, '').replace(/\s*\d+\s*[.)\]]?\s*$/g, '').trim();
        }
        if (translated !== text) {
            localStorage.setItem(cacheKey, JSON.stringify({ text: translated, expiry: Date.now() + TRANSLATION_CACHE_TTL }));
        }
        return translated;
    } catch (err) {
        console.warn('Translation error:', err);
        return text;
    }
}
