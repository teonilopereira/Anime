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

// Formatos de id aceptados. Se validan con lista blanca (no sanitizando) porque
// el id sale del query string y termina en URLs de API y en el DOM.
const ID_NUMERICO = /^[a-z]?\d+$/i;                                                    // AniList / MAL
const ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;     // MangaDex

function getParams() {
    const params = new URLSearchParams(window.location.search);
    const rawCat = (params.get('cat') || params.get('categoria') || '').toLowerCase();
    const VALID_CATS = new Set(['anime', 'manga', 'novelas', 'detalle']);
    const rawId = params.get('id') || '';
    // El UUID hacia falta agregarlo: solo se aceptaba el id numerico de AniList,
    // asi que toda card servida por MangaDex perdia el id aca y la ficha moria en
    // "Faltan parametros" aunque la Fase 2 de interactions.js supiera resolverla.
    const idValido = ID_NUMERICO.test(rawId) || ID_UUID.test(rawId);
    return {
        id: idValido ? rawId : '',
        nombre: params.get('nombre') || '',
        cat: VALID_CATS.has(rawCat) ? rawCat : 'manga'
    };
}

function normalizeDetailItem(item) {
    if (!item || typeof item !== 'object') return null;
    const normalized = { ...item };
    normalized.id = normalized.id ?? normalized.mal_id ?? normalized.item_id ?? normalized.itemId ?? null;
    normalized.titulo = normalized.titulo || normalized.title || normalized.name || normalized.nombre || '';
    // `banner` NO va en esta cadena: es la imagen ancha de AniList (~1721x391) y
    // la portada se pinta en un hueco de 2:3, asi que entraba recortada a una
    // tira. Por eso api.js hoy la expone como `bannerImage`, fuera de esta
    // cadena — pero un item viejo del cache (TTL 1 h) todavia puede traer
    // `banner`, y ahi la portada volvia a romperse. Sin este campo, ese caso
    // cae solo en images.webp, que es el poster de verdad.
    normalized.img = normalized.img || normalized.image || normalized.cover_image || normalized.portada || (normalized.images?.webp?.large_image_url) || (normalized.images?.jpg?.large_image_url) || '';
    normalized.info = normalized.info || normalized.synopsis || normalized.descripcion || normalized.resumen || normalized.summary || '';
    normalized.status = normalized.status || normalized.estado || '';
    normalized.demografia = normalized.demografia || normalized.demography || normalized.demographic || '';
    normalized.volumenes = normalized.volumenes ?? normalized.volumes ?? normalized.chapters ?? normalized.capitulos ?? null;
    normalized.anio = normalized.anio ?? normalized.year ?? normalized.año ?? null;
    return normalized;
}

function getAnimeStructure(item) {
    if (!item) return { temporadas: [], temporadasCount: 0, ovas: 0, peliculas: 0, capitulos: 0 };
    const temporadas = parseTemporadas(item);
    const totalEps = temporadas.reduce((acc, t) => acc + Number(t.episodios || t.episodes || 0), 0);
    return {
        temporadas: temporadas,
        temporadasCount: temporadas.length,
        ovas: Number(item.ovas || 0),
        peliculas: Number(item.peliculas || item.movies || 0),
        capitulos: totalEps || Number(item.episodios || item.episodes || item.capitulos || 0)
    };
}

function parseTemporadas(item) {
    if (!item) return [];
    if (Array.isArray(item.temporadas) && item.temporadas.length > 0) return item.temporadas;
    const eps = Number(item.episodios || item.episodes || item.capitulos || 0);
    if (eps > 0) {
        return [{ nombre: 'Temporada 1', episodios: eps }];
    }
    return [];
}

// Los "Volver al catálogo" fijos de detalle.html vienen con manga.html: se
// apuntan al catálogo de la ficha (?cat=anime|manga|novelas). Sin esto, el
// error de una ficha de anime mandaba al catálogo de manga.
function syncDetailBackLinks() {
    var cat = '';
    try { cat = new URLSearchParams(window.location.search).get('cat') || ''; } catch (_) {}
    var href = { anime: 'anime.html', manga: 'manga.html', novelas: 'novelas.html' }[cat];
    if (!href) return;
    ['detail-error-back', 'detail-back-link'].forEach(function (id) {
        var a = document.getElementById(id);
        if (a && a.getAttribute('href') === 'manga.html') a.setAttribute('href', href);
    });
}

function setDetailViewState(state, title, msg) {
    syncDetailBackLinks();
    var loading = document.getElementById('detail-loading');
    var error = document.getElementById('detail-error');
    var apiLayout = document.getElementById('detail-api-layout');
    var localLayout = document.getElementById('detail-local-layout');
    if (state === 'loading') {
        if (loading) loading.hidden = false;
        if (error) error.hidden = true;
        if (apiLayout) apiLayout.hidden = true;
        if (localLayout) localLayout.hidden = true;
    } else if (state === 'error') {
        if (loading) loading.hidden = true;
        if (error) {
            error.hidden = false;
            var kicker = document.getElementById('detail-error-kicker');
            var titleEl = document.getElementById('detail-error-title');
            var msgEl = document.getElementById('detail-error-msg');
            if (kicker) kicker.textContent = title || 'No encontrado';
            if (titleEl) titleEl.textContent = title || 'No se encontr\u00F3 este t\u00EDtulo.';
            if (msgEl) msgEl.textContent = msg || '';
        }
        if (apiLayout) apiLayout.hidden = true;
        if (localLayout) localLayout.hidden = true;
    } else if (state === 'local') {
        if (loading) loading.hidden = true;
        if (error) error.hidden = true;
        if (apiLayout) apiLayout.hidden = true;
        if (localLayout) localLayout.hidden = false;
    } else {
        if (loading) loading.hidden = true;
        if (error) error.hidden = true;
        if (apiLayout) apiLayout.hidden = false;
        if (localLayout) localLayout.hidden = true;
    }
}

function replaceChildrenWithTextElement(parent, tag, text) {
    if (!parent) return;
    parent.innerHTML = '';
    var el = document.createElement(tag || 'p');
    el.textContent = text || '';
    parent.appendChild(el);
}

function saveDetailStateToSupabase(category, item, fav, viewed) {
    if (!window.AppSupabase?.saveItemState) return;
    var genreStr = '';
    if (Array.isArray(item.genres)) {
        genreStr = item.genres.map(function (g) {
            return typeof g === 'object' && g !== null ? (g.name || '') : g;
        }).filter(Boolean).join('|');
    } else if (Array.isArray(item.generos)) {
        genreStr = item.generos.map(function (g) {
            return typeof g === 'object' && g !== null ? (g.name || '') : g;
        }).filter(Boolean).join('|');
    } else if (typeof item.genres === 'string') {
        genreStr = item.genres;
    } else if (typeof item.generos === 'string') {
        genreStr = item.generos;
    }
    var itemId = String(item.id || item.mal_id || '');
    // Mandar el estado de seguimiento actual: sin él, quitar fav/visto hacía
    // que el servidor borrara la fila (y con ella "Viendo"). undefined = no se
    // conoce (states.js no cargó) y se usa la RPC vieja como antes.
    var watchStatus;
    if (typeof window.getWatchStatus === 'function' && typeof getCurrentUserIdSafe === 'function') {
        watchStatus = window.getWatchStatus(getCurrentUserIdSafe(), itemId) || '';
    }
    window.AppSupabase.saveItemState({
        category: category,
        itemId: itemId,
        fav: !!fav,
        viewed: !!viewed,
        watchStatus: watchStatus,
        meta: {
            titulo: item.titulo || item.title || '',
            img: item.img || item.image || '',
            info: genreStr || item.info || item.synopsis || ''
        }
    }).catch(function (err) {
        console.warn('saveDetailStateToSupabase error:', err);
    });
}

function parseGeneros(item) {
    if (!item) return [];
    if (Array.isArray(item.generos)) {
        return item.generos.map(function (g) {
            return typeof g === 'object' && g !== null ? (g.name || '') : g;
        }).filter(Boolean);
    }
    if (Array.isArray(item.genres)) {
        return item.genres.map(function (g) {
            return typeof g === 'object' && g !== null ? (g.name || '') : g;
        }).filter(Boolean);
    }
    if (typeof item.generos === 'string') return item.generos.split(',').map(function (g) { return g.trim(); }).filter(Boolean);
    if (typeof item.genres === 'string') return item.genres.split(',').map(function (g) { return g.trim(); }).filter(Boolean);
    if (typeof item.info === 'string') {
        var parts = item.info.split('/').map(function (g) { return g.trim(); }).filter(Boolean);
        if (parts.length > 1) return parts;
    }
    return [];
}

function parseVolumenes(volumenes) {
    if (volumenes === null || volumenes === undefined) return 0;
    var n = Number(volumenes);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

// Expuesto para tests (tests/unit/detalle-progress.test.js).
window.DetalleData = Object.assign(window.DetalleData || {}, {
    saveDetailStateToSupabase: saveDetailStateToSupabase,
    setDetailViewState: setDetailViewState
});
