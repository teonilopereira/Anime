// El escenario "Seguí donde lo dejaste" y las recomendaciones de la portada se
// arman en js/pages/inicio.js (necesitan datos de Supabase). Aquí solo queda la
// tira pública de "Más populares".


/* ──────────────────────────────────────────────────────────────
   Tira de "Más populares" (solo en index.html)

   Cartelera con pestañas Anime / Manga / Novelas: el puesto 1 ocupa el cartel
   grande y del 2 al 5 van en la lista del costado. Cada categoría se pide recién cuando
   se elige su pestaña y queda en memoria, así cambiar de pestaña no vuelve a
   llamar a la API (AniList/MangaDex limitan con HTTP 429).
────────────────────────────────────────────────────────────── */
(function () {
    const tira = document.getElementById('homeTopStrip');
    if (!tira) return; // Este script tambien corre en otras paginas.

    const POR_TIRA = 5;

    const CATEGORIAS = {
        anime:   { href: 'anime.html',   api: 'getTopAnimes',  verTodo: 'Ver todo el anime' },
        manga:   { href: 'manga.html',   api: 'getTopMangas',  verTodo: 'Ver todo el manga' },
        novelas: { href: 'novelas.html', api: 'getTopNovelas', verTodo: 'Ver todas las novelas' }
    };

    const tabs = Array.from(document.querySelectorAll('.home-top-tab'));
    const verTodo = document.getElementById('homeTopMore');
    const cache = {};
    let actual = 'anime';

    function esc(s) {
        return window.escapeHtml ? window.escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s);
    }

    function esqueleto() {
        let html = '<li class="home-top-item is-feature"><span class="home-top-slat home-carousel-skeleton"></span></li>';
        for (let i = 1; i < POR_TIRA; i++) {
            html += '<li class="home-top-item"><span class="home-top-slat home-carousel-skeleton"></span></li>';
        }
        return html;
    }

    const ESTADOS = {
        FINISHED: 'Terminado',
        RELEASING: 'En emisión',
        NOT_YET_RELEASED: 'Próximamente',
        HIATUS: 'En pausa'
    };

    function detalle(cat, item) {
        const partes = [];
        if (cat === 'anime') {
            if (item.episodes) partes.push(item.episodes + ' episodios');
        } else if (item.volumes) {
            partes.push(item.volumes + ' volúmenes');
        } else if (item.chapters) {
            partes.push(item.chapters + ' capítulos');
        }
        const estado = ESTADOS[String(item.status || '').toUpperCase()];
        if (estado) partes.push(cat !== 'anime' && estado === 'En emisión' ? 'En publicación' : estado);
        return partes.join(' · ');
    }

    // Puesto 1: la cartelera grande. De fondo va la imagen ancha de AniList
    // (banner) y, si no hay, la portada. Si la imagen no carga, quitarSiFalla
    // la saca y queda el degradé de la marca con el título encima: nunca un
    // recuadro vacío.
    function carteleraHtml(cat, item, href) {
        const title = item.title || 'Sin título';
        const banner = item.banner || item.bannerImage || '';
        const img = banner || (window.getApiPoster ? window.getApiPoster(item) : '');
        const extra = detalle(cat, item);
        const media = img
            ? '<img class="home-top-img' + (banner ? ' is-banner' : '') + '" src="' + esc(img) + '" alt="" loading="eager" fetchpriority="high">'
            : '';
        return '<li class="home-top-item is-feature">' +
                    '<a class="home-top-slat" href="' + esc(href) + '">' +
                        media +
                        '<span class="home-top-copy">' +
                            '<span class="home-top-kicker"><span class="home-top-rank">#1</span> más popular hoy</span>' +
                            '<span class="home-top-title">' + esc(title) + '</span>' +
                            (extra ? '<span class="home-top-meta">' + esc(extra) + '</span>' : '') +
                            '<span class="home-top-cta" aria-hidden="true">Ver ficha</span>' +
                        '</span>' +
                    '</a>' +
                '</li>';
    }

    function itemHtml(cat, item, i) {
        const id = item.id != null ? item.id : item.mal_id;
        const href = 'detalle.html?cat=' + encodeURIComponent(cat) + '&id=' + encodeURIComponent(id);
        if (i === 0) return carteleraHtml(cat, item, href);

        const title = item.title || 'Sin título';
        const img = window.getApiPoster ? window.getApiPoster(item) : '';
        const media = img
            ? '<img class="home-top-img" src="' + esc(img) + '" alt="" loading="eager">'
            : '';

        return '<li class="home-top-item">' +
                    '<a class="home-top-slat" href="' + esc(href) + '">' +
                        '<span class="home-top-thumb">' + media + '</span>' +
                        '<span class="home-top-rank"><span class="home-sr">Puesto </span>' + (i + 1) + '</span>' +
                        '<span class="home-top-copy">' +
                            '<span class="home-top-title">' + esc(title) + '</span>' +
                        '</span>' +
                    '</a>' +
                '</li>';
    }

    function vacio(mensaje) {
        return '<li class="home-top-empty">' + esc(mensaje) + '</li>';
    }

    // Mismo aviso que el catálogo (q-banner), con "Reintentar". Antes era una
    // línea de texto suelta y había que recargar toda la página.
    function fallo(mensaje) {
        return '<li class="home-top-empty home-top-error">' +
                    '<section class="q-banner q-banner--negative" role="alert">' +
                        '<div class="q-banner__content"><p>' + esc(mensaje) + '</p></div>' +
                        '<div class="q-banner__actions">' +
                            '<button type="button" class="q-btn q-btn--unelevated" data-home-top-retry>Reintentar</button>' +
                        '</div>' +
                    '</section>' +
                '</li>';
    }

    // Una imagen que no carga se saca: el cartel queda con el degradé de la
    // marca y la miniatura con su color de fondo, en vez del ícono roto.
    function quitarSiFalla(img) {
        img.addEventListener('error', function () { img.remove(); }, { once: true });
    }

    function pintar(cat, html) {
        if (cat !== actual) return; // el usuario ya cambió de pestaña
        tira.innerHTML = html;
        tira.querySelectorAll('img').forEach(quitarSiFalla);
        tira.setAttribute('aria-busy', 'false');
        tira.scrollLeft = 0;
    }

    // En GitHub Pages no hay funciones de Netlify: ahí se va directo a AniList.
    const HAY_SERVIDOR = !/github\.io$/.test(location.hostname) && location.protocol !== 'file:';

    async function desdeServidor(cat) {
        if (!HAY_SERVIDOR || typeof fetch !== 'function') return null;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 5000) : null;
        try {
            const res = await fetch('/api/populares?cat=' + encodeURIComponent(cat), {
                headers: { Accept: 'application/json' },
                signal: ctrl ? ctrl.signal : undefined
            });
            if (!res.ok) return null;
            const json = await res.json();
            return json && Array.isArray(json.items) && json.items.length ? json.items : null;
        } catch (e) {
            return null;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function cargar(cat) {
        if (cache[cat]) { pintar(cat, cache[cat]); return; }
        tira.setAttribute('aria-busy', 'true');
        tira.innerHTML = esqueleto();

        // Primero la copia guardada en la CDN de Netlify (netlify/functions/
        // populares.mjs): no depende de que AniList atienda a este visitante.
        // Si falla, se pide a AniList directo como antes.
        let lista = await desdeServidor(cat);
        const fn = window[CATEGORIAS[cat].api];
        if (!lista && typeof fn !== 'function') {
            pintar(cat, fallo('No se pudo cargar el catálogo.'));
            return;
        }
        try {
            if (!lista) lista = await fn(1, {});
            const items = (Array.isArray(lista) ? lista : []).slice(0, POR_TIRA);
            if (!items.length) {
                pintar(cat, vacio('Sin resultados por ahora.'));
                return;
            }
            cache[cat] = items.map(function (item, i) { return itemHtml(cat, item, i); }).join('');
            pintar(cat, cache[cat]);
        } catch (e) {
            console.warn('[inicio] Error cargando populares de ' + cat + ':', e);
            pintar(cat, fallo('No se pudo cargar. Revisá tu conexión y tocá Reintentar.'));
        }
    }

    function elegir(cat) {
        if (!CATEGORIAS[cat]) return;
        actual = cat;
        tabs.forEach(function (t) { t.classList.toggle('is-active', t.dataset.cat === cat); });
        if (verTodo) {
            verTodo.href = CATEGORIAS[cat].href;
            verTodo.textContent = CATEGORIAS[cat].verTodo;
        }
        cargar(cat);
    }

    tabs.forEach(function (t) {
        t.addEventListener('click', function () { elegir(t.dataset.cat); });
    });

    tira.addEventListener('click', function (e) {
        const retry = e.target.closest('[data-home-top-retry]');
        if (!retry) return;
        retry.disabled = true;
        retry.textContent = 'Cargando…';
        cargar(actual);
    });

    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
    }

    elegir('anime');
})();
