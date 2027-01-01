// Mismos formatos de id que acepta detalle/data.js: el numerico de AniList y el
// UUID de MangaDex. Sin el UUID, cualquier titulo servido por MangaDex perdia el
// id al validarse y no se podia comparar.
const CMP_ID_NUMERICO = /^[a-z]?\d+$/i;
const CMP_ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Traducción con fallback: si i18n aún no cargó, devolvemos el texto en español.
function cmpTr(key, fallback, args) {
    if (window.AppI18n && typeof window.AppI18n.t === 'function') {
        const out = window.AppI18n.t(key, args);
        if (out && out.charAt(0) !== '[') return out;
    }
    return fallback;
}

function esIdValido(id) {
    return CMP_ID_NUMERICO.test(id) || CMP_ID_UUID.test(id);
}

function parseParams() {
    const p = new URLSearchParams(window.location.search);
    const VALID_CATS = new Set(['anime', 'manga', 'novelas']);
    const cat1 = (p.get('cat1') || 'anime').toLowerCase();
    const cat2 = (p.get('cat2') || 'anime').toLowerCase();
    const id1 = p.get('id1') || '';
    const id2 = p.get('id2') || '';
    return {
        cat1: VALID_CATS.has(cat1) ? cat1 : 'anime',
        id1: esIdValido(id1) ? id1 : '',
        cat2: VALID_CATS.has(cat2) ? cat2 : 'anime',
        id2: esIdValido(id2) ? id2 : ''
    };
}

// Detalle por id, directo a la API que corresponde. No se usa obtenerDetalleItem
// porque arma el nombre del global por categoria ('get' + Cat + 'ById') y para
// 'novelas' eso da getNovelasById, que no existe: las novelas son MANGA en
// AniList y se piden con getMangaById.
async function getDetallesFor(cat, id) {
    if (CMP_ID_UUID.test(String(id))) {
        return (typeof window.getMangaDexById === 'function') ? window.getMangaDexById(id) : null;
    }
    const porId = cat === 'anime' ? window.getAnimeById : window.getMangaById;
    return (typeof porId === 'function') ? porId(id) : null;
}

// Resuelve el id que llega por URL (links compartidos). Va por id y no por el
// listado del catalogo: el top-40 no alcanza para un titulo que salio de una
// busqueda, y los UUID de MangaDex directamente no figuran ahi.
async function getItem(cat, id) {
    if (!id) return null;
    return getDetallesFor(cat, id);
}

// Los items pueden venir del catálogo local ({titulo, img, info}) o de la
// API AniList/MangaDex ({title, images, ...}) — normalizamos los campos acá.
function compareItemTitle(item) {
    return item?.titulo || item?.title || cmpTr('compare.sin_titulo', 'Sin título');
}

function compareItemImage(item) {
    return item?.img || item?.imagen || item?.image
        || (typeof getApiPoster === 'function' ? getApiPoster(item) : '')
        || '';
}

function compareItemInfo(cat, item) {
    if (typeof item?.info === 'string' && item.info) return item.info;
    return (typeof getApiCatalogInfo === 'function') ? getApiCatalogInfo(cat, item) : '';
}

function detailLink(cat, item) {
    return `detalle.html?cat=${encodeURIComponent(cat)}&id=${encodeURIComponent(item.id)}&nombre=${encodeURIComponent(compareItemTitle(item))}`;
}

const SIN_DATO = '—';

// AniList manda los generos en ingles; se muestran con el nombre del catalogo
// (Genres.etiqueta, en el bundle), igual que en los chips de los filtros.
function etiquetaGenero(g) {
    const G = window.AnimeDestiny && window.AnimeDestiny.Genres;
    try { return (G && typeof G.etiqueta === 'function' && G.etiqueta(g)) || g; } catch { return g; }
}

// Cuentas grandes a algo legible de un vistazo: 1200000 -> "1.2M".
function formatCompactNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return SIN_DATO;
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
}

// AniList da la duracion por episodio, en minutos.
function formatMinutes(mins) {
    const n = Number(mins);
    if (!Number.isFinite(n) || n <= 0) return SIN_DATO;
    if (n < 60) return `${n} min`;
    const h = Math.floor(n / 60);
    const m = n % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}

function formatScore(score) {
    const n = Number(score);
    if (!Number.isFinite(n) || n <= 0) return SIN_DATO;
    return `${n.toFixed(1)}/10`;
}

function formatCount(value) {
    const n = Number(value);
    return (Number.isFinite(n) && n > 0) ? String(n) : SIN_DATO;
}

/**
 * Las tres metricas que se muestran dependen del catalogo: un anime se compara
 * por episodios y duracion, un manga o una novela por volumenes y capitulos.
 * La cuarta (usuarios) es comun y sirve para medir cuan conocido es cada uno.
 *
 * Siempre son cuatro casillas, aunque falte el dato: las dos cards quedan
 * alineadas fila a fila, que es lo unico que hace comparable una comparacion.
 */
function compareStatsFor(cat, item) {
    // `raw` es el numero puro detras del texto: lo usa la comparacion para
    // resaltar cual de las dos cards gana en cada metrica.
    const puntaje = { icon: 'star', value: formatScore(item?.score), label: cmpTr('compare.stat.puntaje', 'Puntaje'), raw: Number(item?.score) };
    const usuarios = { icon: 'trending-up', value: formatCompactNumber(item?.popularity), label: cmpTr('compare.stat.usuarios', 'Usuarios'), raw: Number(item?.popularity) };

    if (cat === 'anime') {
        const episodios = Number(item?.episodes) || 0;
        return [
            puntaje,
            { icon: 'play', value: formatCount(episodios), label: cmpTr('compare.stat.episodios', 'Episodios'), raw: episodios },
            {
                icon: 'clock',
                value: formatMinutes(item?.duration),
                // Con un solo episodio (peliculas, especiales) el numero ya es la
                // duracion total; con varios es lo que dura cada uno.
                label: episodios > 1 ? cmpTr('compare.stat.por_ep', 'Por episodio') : cmpTr('compare.stat.duracion', 'Duración'),
                raw: Number(item?.duration)
            },
            usuarios
        ];
    }

    return [
        puntaje,
        { icon: 'book', value: formatCount(item?.volumes), label: cmpTr('compare.stat.volumenes', 'Volúmenes'), raw: Number(item?.volumes) },
        { icon: 'book-open', value: formatCount(item?.chapters), label: cmpTr('compare.stat.capitulos', 'Capítulos'), raw: Number(item?.chapters) },
        usuarios
    ];
}

// Los valores de formato/fuente/pais/estado son datos crudos de la API (enums),
// no texto de UI: se traducen con mapas bilingues que viven al lado del dato, en
// vez de meter ~50 claves en el diccionario i18n. cmpLang elige la columna.
function cmpLang() {
    return (window.AppI18n && typeof window.AppI18n.getLang === 'function' && window.AppI18n.getLang() === 'en') ? 'en' : 'es';
}
function cmpEnum(map, key) {
    const e = map[String(key || '').toUpperCase()];
    return e ? (e[cmpLang()] || e.es) : null;
}

// Los formatos de anime llegan como el enum crudo de AniList (MOVIE, TV_SHORT).
// Los de manga y novela ya vienen legibles (en español) desde anilistItemToLocal,
// asi que tambien se contemplan Manhwa/Manhua/Novela/etc.
const FORMATOS = {
    TV: { es: 'Serie', en: 'Series' },
    TV_SHORT: { es: 'Serie corta', en: 'Short series' },
    MOVIE: { es: 'Película', en: 'Movie' },
    SPECIAL: { es: 'Especial', en: 'Special' },
    OVA: { es: 'OVA', en: 'OVA' },
    ONA: { es: 'ONA', en: 'ONA' },
    MUSIC: { es: 'Musical', en: 'Music' },
    MANGA: { es: 'Manga', en: 'Manga' },
    NOVEL: { es: 'Novela', en: 'Novel' },
    NOVELA: { es: 'Novela', en: 'Novel' },
    ONE_SHOT: { es: 'One-shot', en: 'One-shot' },
    MANHWA: { es: 'Manhwa', en: 'Manhwa' },
    MANHUA: { es: 'Manhua', en: 'Manhua' },
    DOUJINSHI: { es: 'Doujinshi', en: 'Doujinshi' }
};

function formatMediaFormat(tipo) {
    const clave = String(tipo || '').toUpperCase().replace(/[\s-]/g, '_');
    return cmpEnum(FORMATOS, clave) || tipo;
}

// De que material salio la obra (enum `source` de AniList).
const FUENTES = {
    ORIGINAL: { es: 'Original', en: 'Original' },
    MANGA: { es: 'Manga', en: 'Manga' },
    LIGHT_NOVEL: { es: 'Novela ligera', en: 'Light novel' },
    VISUAL_NOVEL: { es: 'Novela visual', en: 'Visual novel' },
    VIDEO_GAME: { es: 'Videojuego', en: 'Video game' },
    NOVEL: { es: 'Novela', en: 'Novel' },
    WEB_NOVEL: { es: 'Novela web', en: 'Web novel' },
    DOUJINSHI: { es: 'Doujinshi', en: 'Doujinshi' },
    ANIME: { es: 'Anime', en: 'Anime' },
    GAME: { es: 'Juego', en: 'Game' },
    COMIC: { es: 'Cómic', en: 'Comic' },
    MULTIMEDIA_PROJECT: { es: 'Proyecto multimedia', en: 'Multimedia project' },
    PICTURE_BOOK: { es: 'Libro ilustrado', en: 'Picture book' },
    LIVE_ACTION: { es: 'Live action', en: 'Live action' },
    OTHER: { es: 'Otro', en: 'Other' }
};

// countryOfOrigin llega como codigo de pais en AniList y como codigo de idioma
// en MangaDex; se contemplan ambos.
const PAISES = {
    JP: { es: 'Japón', en: 'Japan' }, JA: { es: 'Japón', en: 'Japan' },
    KR: { es: 'Corea del Sur', en: 'South Korea' }, KO: { es: 'Corea del Sur', en: 'South Korea' },
    CN: { es: 'China', en: 'China' }, ZH: { es: 'China', en: 'China' }, 'ZH-HK': { es: 'China', en: 'China' },
    TW: { es: 'Taiwán', en: 'Taiwan' }
};

// El estado tambien es un enum. No se reusa el formatMediaStatus del core porque
// ese es solo en español y lo comparten otras paginas: se traduce local acá.
const ESTADOS = {
    FINISHED: { es: 'Finalizado', en: 'Finished' },
    NOT_YET_RELEASED: { es: 'Próximamente', en: 'Upcoming' },
    HIATUS: { es: 'En pausa', en: 'On hiatus' },
    CANCELLED: { es: 'Cancelado', en: 'Cancelled' }
};
const ESTADO_RELEASING = {
    emision: { es: 'En emisión', en: 'Airing' },
    publicacion: { es: 'En publicación', en: 'Publishing' }
};
function estadoDe(status, cat) {
    const clave = String(status || '').toUpperCase();
    if (clave === 'RELEASING') {
        const e = ESTADO_RELEASING[(cat === 'manga' || cat === 'novelas') ? 'publicacion' : 'emision'];
        return e[cmpLang()] || e.es;
    }
    return cmpEnum(ESTADOS, clave) || (status || '');
}

function autorDe(item) {
    const staff = Array.isArray(item?.staff) ? item.staff : [];
    const porRol = (frag) => staff.find((s) => String(s.role || '').toLowerCase().includes(frag));
    // "Story & Art" / "Story" es el autor; "Original Creator" cubre spin-offs.
    const elegido = porRol('story') || porRol('original creator') || staff[0];
    return elegido?.name || SIN_DATO;
}

// "1989 – hoy", "2016 – 2019", o el año solo si empezo y termino en el mismo.
function periodoDe(item) {
    const desde = item?.startYear || item?.seasonYear || item?.anio || null;
    if (!desde) return SIN_DATO;
    const hasta = item?.endYear || null;
    if (hasta) return hasta === desde ? String(desde) : `${desde} – ${hasta}`;
    const hoy = cmpLang() === 'en' ? 'today' : 'hoy';
    return String(item?.status || '').toUpperCase() === 'RELEASING' ? `${desde} – ${hoy}` : String(desde);
}

// Cuanto falta para el proximo episodio, en el mayor par de unidades util.
function formatoRestante(ms) {
    const totalMin = Math.max(0, Math.floor(ms / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

/**
 * Fila de fichas bajo la sinopsis. Igual que con las metricas: siempre son
 * cuatro, con "—" si falta el dato, para que las dos cards queden alineadas.
 */
function detallesPara(cat, item) {
    const favoritos = { label: cmpTr('compare.det.favoritos', 'Favoritos'), value: formatCompactNumber(item?.favourites) };
    if (cat === 'anime') {
        return [
            { label: cmpTr('compare.det.estudio', 'Estudio'), value: (Array.isArray(item?.studios) && item.studios.filter(Boolean)[0]) || SIN_DATO },
            { label: cmpTr('compare.det.basado', 'Basado en'), value: cmpEnum(FUENTES, item?.source) || SIN_DATO },
            { label: cmpTr('compare.det.emision', 'Emisión'), value: periodoDe(item) },
            favoritos
        ];
    }
    return [
        { label: cmpTr('compare.det.autor', 'Autor'), value: autorDe(item) },
        { label: cmpTr('compare.det.origen', 'Origen'), value: cmpEnum(PAISES, item?.countryOfOrigin) || SIN_DATO },
        { label: cmpTr('compare.det.publicacion', 'Publicación'), value: periodoDe(item) },
        favoritos
    ];
}

function categoryIcon(cat) {
    if (cat === 'anime') return 'clapperboard';
    if (cat === 'novelas') return 'book-open';
    return 'book';
}

function categoryLabel(cat) {
    if (cat === 'anime') return cmpTr('compare.kind.anime', 'Anime');
    if (cat === 'novelas') return cmpTr('compare.kind.novela', 'Novela');
    return cmpTr('compare.kind.manga', 'Manga');
}

async function renderCompareCard(host, cat, item) {
    if (!host) return;
    if (!item) {
        host.innerHTML = `<div class="cmp-empty">${escapeHtml(cmpTr('compare.vacio', 'Seleccioná un ítem para comparar'))}</div>`;
        return;
    }

    // El item del listado trae lo justo para la card del catalogo; el detalle por
    // id es el que tiene puntaje, duracion, capitulos y popularidad. Se combinan
    // con el detalle arriba, y si la llamada falla igual se pinta con lo que hay.
    const det = (await getDetallesFor(cat, item.id)) || {};
    const full = Object.assign({}, item, det);

    const titulo = compareItemTitle(full);
    const img = compareItemImage(full);
    const generos = (typeof getApiGenresList === 'function' ? getApiGenresList(full) : [])
        .filter((g) => g && g !== full.type)
        .slice(0, 3)
        .map(etiquetaGenero);
    const anio = full.startYear || full.seasonYear || full.anio || null;
    const tipo = formatMediaFormat(full.type) || categoryLabel(cat);
    const estado = estadoDe(full.status, cat);
    const sinopsis = String(full.synopsis || full.sinopsis || '').trim();

    const metaParts = [tipo, anio, generos.join(', ')].filter(Boolean);
    const stats = compareStatsFor(cat, full);
    const detalles = detallesPara(cat, full);

    // Si esta al aire, cuanto falta para el proximo episodio (dato de AniList,
    // solo anime). airingAt es absoluto, asi que el calculo aguanta el cache.
    let proximoEp = '';
    const nextEp = full.nextAiringEpisode;
    if (cat === 'anime' && nextEp?.airingAt) {
        const ms = nextEp.airingAt * 1000 - Date.now();
        if (ms > 0) proximoEp = `Ep. ${Number(nextEp.episode) || '?'} en ${formatoRestante(ms)}`;
    }

    const coverHtml = img
        ? `<img src="${safeUrl(img)}" alt="${escapeHtml(titulo)}" width="460" height="290" decoding="async" loading="lazy">`
        : `<span class="cmp-cover-empty">${escapeHtml(cmpTr('compare.sin_portada', 'Sin portada'))}</span>`;

    host.innerHTML = `
        <article class="cmp-card cmp-card--${escapeHtml(cat)}">
            <div class="cmp-cover">
                ${coverHtml}
                <span class="cmp-badge cmp-badge--score">
                    <i data-lucide="star"></i>${escapeHtml(formatScore(full.score))}
                </span>
                <span class="cmp-badge cmp-badge--kind">
                    <i data-lucide="${escapeHtml(categoryIcon(cat))}"></i>${escapeHtml(categoryLabel(cat))}
                </span>
            </div>
            <div class="cmp-body">
                <h3 class="cmp-title" title="${escapeHtml(titulo)}">${escapeHtml(titulo)}</h3>
                <p class="cmp-meta">${metaParts.map((p) => `<span>${escapeHtml(p)}</span>`).join('<i class="cmp-sep"></i>')}</p>
                <p class="cmp-synopsis">${escapeHtml(sinopsis || cmpTr('compare.sin_sinopsis', 'Sin sinopsis disponible.'))}</p>
                <div class="cmp-details">
                    ${detalles.map((d) => `
                        <div class="cmp-detail">
                            <span class="cmp-detail-label">${escapeHtml(d.label)}</span>
                            <span class="cmp-detail-value" title="${escapeHtml(d.value)}">${escapeHtml(d.value)}</span>
                        </div>
                    `).join('')}
                </div>
                <div class="cmp-stats">
                    ${stats.map((s) => `
                        <div class="cmp-stat" data-label="${escapeHtml(s.label)}" data-raw="${Number.isFinite(s.raw) ? s.raw : ''}">
                            <i data-lucide="${escapeHtml(s.icon)}"></i>
                            <span class="cmp-stat-value">${escapeHtml(s.value)}</span>
                            <span class="cmp-stat-label">${escapeHtml(s.label)}</span>
                        </div>
                    `).join('')}
                </div>
                <div class="cmp-footer">
                    <span class="cmp-status" data-estado="${escapeHtml(String(full.status || '').toUpperCase())}">${escapeHtml(estado || SIN_DATO)}</span>
                    ${proximoEp ? `<span class="cmp-next-ep">${escapeHtml(proximoEp)}</span>` : ''}
                    <a class="cmp-open" href="${escapeHtml(detailLink(cat, full))}">${escapeHtml(cmpTr('compare.abrir', 'Abrir detalle'))}</a>
                </div>
            </div>
        </article>
    `;

    // Las cards se inyectan despues del createIcons() del arranque, asi que los
    // data-lucide recien agregados hay que resolverlos a mano.
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try { window.lucide.createIcons(); } catch (e) { /* no bloquear el render */ }
    }

    traducirSinopsis(host, sinopsis);
}

// AniList manda la sinopsis en ingles. Se muestra enseguida tal cual y se
// cambia por la traduccion cuando llega (translateText, la misma de la ficha).
// Si la card ya cambio de titulo, no se pisa.
function traducirSinopsis(host, sinopsis) {
    if (!sinopsis || cmpLang() !== 'es' || typeof translateText !== 'function') return;
    const p = host.querySelector('.cmp-synopsis');
    if (!p) return;
    Promise.resolve(translateText(sinopsis, 'es')).then((traducida) => {
        if (!traducida || traducida === sinopsis || !p.isConnected) return;
        p.textContent = traducida;
    }).catch(() => { /* queda en ingles */ });
}

// El sentido de una comparacion es ver quien gana en cada fila. Se corre despues
// de que las dos cards estan en el DOM: empareja las metricas por etiqueta (asi
// funciona aunque los catalogos sean distintos y compartan solo Puntaje/Usuarios)
// y marca el mayor. Si falta un dato de un lado, esa fila no se resalta.
function resaltarGanadores(hostA, hostB) {
    const statsA = Array.from(hostA?.querySelectorAll?.('.cmp-stat') || []);
    const statsB = Array.from(hostB?.querySelectorAll?.('.cmp-stat') || []);
    [...statsA, ...statsB].forEach((s) => s.classList.remove('is-winner', 'is-tie'));
    if (!statsA.length || !statsB.length) return;

    const rawDe = (el) => {
        const v = el.getAttribute('data-raw');
        return v === '' ? NaN : Number(v);
    };
    statsA.forEach((a) => {
        const b = statsB.find((x) => x.getAttribute('data-label') === a.getAttribute('data-label'));
        if (!b) return;
        const ra = rawDe(a);
        const rb = rawDe(b);
        if (!Number.isFinite(ra) || !Number.isFinite(rb)) return;
        if (ra > rb) a.classList.add('is-winner');
        else if (rb > ra) b.classList.add('is-winner');
        else { a.classList.add('is-tie'); b.classList.add('is-tie'); }
    });
}

// En el celular las cards se apilan y no se ven los números a la vez. Esta
// tabla los pone lado a lado, con las métricas y fichas que comparten las dos
// cards (se leen del DOM ya pintado, así coincide con lo que se ve). El ganador
// de cada métrica sale de resaltarGanadores (is-winner).
function pintarCaraACara(hostA, hostB) {
    const host = document.getElementById('cmpCaraACara');
    if (!host) return;
    const cardA = hostA?.querySelector?.('.cmp-card');
    const cardB = hostB?.querySelector?.('.cmp-card');
    if (!cardA || !cardB) {
        host.hidden = true;
        host.innerHTML = '';
        return;
    }
    const titulo = (card) => card.querySelector('.cmp-title')?.textContent.trim() || '';
    const filas = [];
    const stats = (card) => Array.from(card.querySelectorAll('.cmp-stat'));
    stats(cardA).forEach((a) => {
        const label = a.getAttribute('data-label');
        const b = stats(cardB).find((x) => x.getAttribute('data-label') === label);
        if (!b) return;
        filas.push({
            label,
            a: a.querySelector('.cmp-stat-value')?.textContent || '',
            b: b.querySelector('.cmp-stat-value')?.textContent || '',
            ganaA: a.classList.contains('is-winner'),
            ganaB: b.classList.contains('is-winner')
        });
    });
    const detalles = (card) => Array.from(card.querySelectorAll('.cmp-detail'));
    detalles(cardA).forEach((a) => {
        const label = a.querySelector('.cmp-detail-label')?.textContent || '';
        const b = detalles(cardB).find((x) => (x.querySelector('.cmp-detail-label')?.textContent || '') === label);
        if (!b) return;
        filas.push({
            label,
            a: a.querySelector('.cmp-detail-value')?.textContent || '',
            b: b.querySelector('.cmp-detail-value')?.textContent || ''
        });
    });
    if (!filas.length) { host.hidden = true; host.innerHTML = ''; return; }
    const gana = cmpTr('compare.cara.gana', 'gana');
    const celda = (valor, ganador) => `<td${ganador ? ' class="is-winner"' : ''}>${escapeHtml(valor)}${ganador ? ` <span class="sr-only">(${escapeHtml(gana)})</span>` : ''}</td>`;
    host.innerHTML = `
        <h2 class="cmp-cara-titulo" id="cmpCaraTitulo">${escapeHtml(cmpTr('compare.cara.titulo', 'Cara a cara'))}</h2>
        <table class="cmp-cara-tabla">
            <thead><tr><th scope="col"><span class="sr-only">—</span></th><th scope="col">${escapeHtml(titulo(cardA))}</th><th scope="col">${escapeHtml(titulo(cardB))}</th></tr></thead>
            <tbody>${filas.map((f) => `<tr><th scope="row">${escapeHtml(f.label)}</th>${celda(f.a, f.ganaA)}${celda(f.b, f.ganaB)}</tr>`).join('')}</tbody>
        </table>`;
    host.hidden = false;
}

// Expuestas para tests (tests/unit/comparar-cara.test.js).
window.AppComparar = Object.freeze({ pintarCaraACara, resaltarGanadores });

function syncUrl(cat1, id1, cat2, id2) {
    const p = new URLSearchParams();
    p.set('cat1', cat1);
    p.set('id1', id1);
    p.set('cat2', cat2);
    p.set('id2', id2);
    history.replaceState({}, '', `comparar.html?${p.toString()}`);
}

// ── Buscadores con sugerencias ──────────────────────────────────────────
// Antes cada lado era un <select> con los 40 titulos del top del catalogo:
// no se podia comparar nada que no estuviera en esa primera pagina. Ahora es
// un buscador como el de los catalogos (AniList + MangaDex, con debounce),
// y el <select> queda solo para elegir el catalogo.

document.addEventListener('DOMContentLoaded', () => {
    const params = parseParams();
    const doCompare = document.getElementById('doCompare');
    const lados = [
        { cat: document.getElementById('cat1'), input: document.getElementById('search1'), sug: document.getElementById('sug1'), host: document.getElementById('compareA'), catInicial: params.cat1, idInicial: params.id1, elegido: null, resultados: [], timer: null, activo: -1 },
        { cat: document.getElementById('cat2'), input: document.getElementById('search2'), sug: document.getElementById('sug2'), host: document.getElementById('compareB'), catInicial: params.cat2, idInicial: params.id2, elegido: null, resultados: [], timer: null, activo: -1 }
    ];

    if (!doCompare || lados.some((l) => !l.cat || !l.input || !l.sug || !l.host)) return;

    // Tras cualquier render, reevaluar quien gana cada metrica. Un solo punto:
    // renderCompareCard pinta un lado, pero el resaltado necesita los dos.
    function refrescarComparacion() {
        resaltarGanadores(lados[0].host, lados[1].host);
        pintarCaraACara(lados[0].host, lados[1].host);
    }

    function actualizarUrl() {
        syncUrl(
            lados[0].cat.value, lados[0].elegido?.id ?? '',
            lados[1].cat.value, lados[1].elegido?.id ?? ''
        );
        actualizarRapidas();
    }

    // "Comparaciones listas": para que la pagina no arranque vacia. Se
    // esconden en cuanto los dos lados tienen titulo.
    const rapidas = document.getElementById('cmpRapidas');
    function actualizarRapidas() {
        if (rapidas) rapidas.hidden = !!(lados[0].elegido && lados[1].elegido);
    }
    if (rapidas && params.id1 && params.id2) rapidas.hidden = true;

    function cerrarSugerencias(lado) {
        lado.sug.classList.remove('is-open');
        lado.sug.innerHTML = '';
        lado.activo = -1;
        lado.input.setAttribute('aria-expanded', 'false');
        lado.input.removeAttribute('aria-activedescendant');
    }

    async function elegir(lado, item) {
        lado.elegido = item;
        lado.input.value = compareItemTitle(item);
        cerrarSugerencias(lado);
        await renderCompareCard(lado.host, lado.cat.value, item);
        refrescarComparacion();
        actualizarUrl();
    }

    // Loading / sin resultados / error: sin esto el desplegable se cerraba en
    // silencio y en una red lenta parecia que el buscador no funcionaba.
    function mostrarEstado(lado, tipo) {
        const textos = {
            loading: cmpTr('compare.buscando', 'Buscando…'),
            empty: cmpTr('compare.sin_resultados', 'Sin resultados'),
            error: cmpTr('compare.error_busqueda', 'No se pudo buscar. Probá de nuevo.')
        };
        lado.sug.innerHTML = `<div class="cmp-suggestion-msg cmp-suggestion-msg--${tipo}" role="status">${escapeHtml(textos[tipo] || '')}</div>`;
        lado.sug.classList.add('is-open');
        lado.activo = -1;
        lado.input.setAttribute('aria-expanded', 'true');
        lado.input.removeAttribute('aria-activedescendant');
    }

    function pintarSugerencias(lado) {
        if (!lado.resultados.length) { mostrarEstado(lado, 'empty'); return; }
        lado.sug.innerHTML = lado.resultados.map((it, i) => {
            const img = compareItemImage(it);
            const meta = compareItemInfo(lado.cat.value, it);
            return `<button type="button" class="cmp-suggestion" role="option" aria-selected="false" id="${lado.sug.id}-opt-${i}" data-idx="${i}">
                ${img ? `<img src="${safeUrl(img)}" alt="" width="34" height="48" loading="lazy" decoding="async">` : ''}
                <span class="cmp-suggestion-body">
                    <span class="cmp-suggestion-title">${escapeHtml(compareItemTitle(it))}</span>
                    <span class="cmp-suggestion-meta">${escapeHtml(meta || '')}</span>
                </span>
            </button>`;
        }).join('');
        lado.sug.classList.add('is-open');
        lado.activo = -1;
        lado.input.setAttribute('aria-expanded', 'true');
        lado.input.removeAttribute('aria-activedescendant');
    }

    // Navegacion con teclado: mueve el resaltado por las sugerencias y sincroniza
    // aria-activedescendant para que un lector de pantalla anuncie la opcion.
    function marcarActivo(lado) {
        const ops = Array.from(lado.sug.querySelectorAll('.cmp-suggestion'));
        ops.forEach((o, i) => {
            const on = i === lado.activo;
            o.classList.toggle('is-active', on);
            o.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        const actual = ops[lado.activo];
        if (actual) {
            lado.input.setAttribute('aria-activedescendant', actual.id);
            if (typeof actual.scrollIntoView === 'function') actual.scrollIntoView({ block: 'nearest' });
        } else {
            lado.input.removeAttribute('aria-activedescendant');
        }
    }

    function moverActivo(lado, delta) {
        const n = lado.resultados.length;
        if (!n) return;
        if (lado.activo < 0) lado.activo = delta > 0 ? 0 : n - 1;
        else lado.activo = (lado.activo + delta + n) % n;
        marcarActivo(lado);
    }

    async function buscar(lado) {
        const query = lado.input.value.trim();
        // Con una sola letra la busqueda quema cuota de AniList para devolver
        // cualquier cosa; desde dos ya es una consulta con intencion.
        if (query.length < 2) { cerrarSugerencias(lado); return; }
        mostrarEstado(lado, 'loading');
        const cat = lado.cat.value;
        let resultados = [];
        let huboError = false;
        try {
            if (cat === 'novelas' && typeof window.buscarNovelasEnApi === 'function') {
                resultados = await window.buscarNovelasEnApi(query);
            } else if (typeof window.buscarEnApi === 'function') {
                resultados = await window.buscarEnApi(query, cat);
            }
            // Solo manga: MangaDex no tiene novelas ligeras.
            if (cat === 'manga' && typeof window.fetchMangaDexPage === 'function') {
                try {
                    const md = await window.fetchMangaDexPage(1, 5, [], query);
                    if (md.length) resultados = window.mergeAnilistAndMd(Array.isArray(resultados) ? resultados : [], md);
                } catch (_) { /* MangaDex caido: con AniList alcanza */ }
            }
        } catch (_) { huboError = true; }

        // Si mientras respondia la API el usuario siguio tipeando, esto quedo viejo.
        if (lado.input.value.trim() !== query) return;
        if (huboError) { lado.resultados = []; mostrarEstado(lado, 'error'); return; }
        lado.resultados = (Array.isArray(resultados) ? resultados : []).slice(0, AnimeDestiny.Constants.API_SUGGESTION_LIMIT || 8);
        pintarSugerencias(lado);
    }

    lados.forEach((lado) => {
        lado.cat.value = lado.catInicial;

        lado.input.addEventListener('input', () => {
            lado.elegido = null;
            if (lado.timer) clearTimeout(lado.timer);
            lado.timer = setTimeout(() => buscar(lado), AnimeDestiny.Constants.SEARCH_DEBOUNCE_MS || 400);
        });

        lado.input.addEventListener('keydown', (e) => {
            const abierto = lado.sug.classList.contains('is-open') && lado.resultados.length > 0;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (abierto) moverActivo(lado, 1);
                else buscar(lado);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (abierto) moverActivo(lado, -1);
            } else if (e.key === 'Escape') {
                cerrarSugerencias(lado);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (lado.activo >= 0 && lado.resultados[lado.activo]) elegir(lado, lado.resultados[lado.activo]);
                else if (lado.resultados.length) elegir(lado, lado.resultados[0]);
                else buscar(lado);
            }
        });

        lado.input.addEventListener('blur', () => {
            window.setTimeout(() => cerrarSugerencias(lado), 180);
        });

        // mousedown y no click: corre antes que el blur del input, que si no
        // cierra el desplegable justo antes de que el click llegue al boton.
        lado.sug.addEventListener('mousedown', (e) => {
            const btn = e.target.closest('.cmp-suggestion');
            if (!btn) return;
            e.preventDefault();
            const it = lado.resultados[Number(btn.getAttribute('data-idx'))];
            if (it) elegir(lado, it);
        });

        lado.cat.addEventListener('change', () => {
            lado.elegido = null;
            lado.input.value = '';
            lado.resultados = [];
            cerrarSugerencias(lado);
            renderCompareCard(lado.host, lado.cat.value, null);
            refrescarComparacion();
            actualizarUrl();
        });
    });

    doCompare.addEventListener('click', async () => {
        // Si hay texto sin elegir, comparar toma el primer resultado: apretar
        // el boton con "berserk" tipeado tiene que comparar Berserk, no exigir
        // que ademas hayas clickeado la sugerencia.
        for (const lado of lados) {
            if (!lado.elegido && lado.input.value.trim().length >= 2) {
                await buscar(lado);
                if (lado.resultados.length) { await elegir(lado, lado.resultados[0]); continue; }
            }
            await renderCompareCard(lado.host, lado.cat.value, lado.elegido);
        }
        refrescarComparacion();
        actualizarUrl();
    });

    // Intercambiar los dos lados sin volver a buscar: cambia catalogo, texto y
    // seleccion de uno por el otro y repinta. Util para invertir el "quien gana".
    const swapBtn = document.getElementById('swapSides');
    if (swapBtn) {
        swapBtn.addEventListener('click', async () => {
            const a = lados[0];
            const b = lados[1];
            [a.cat.value, b.cat.value] = [b.cat.value, a.cat.value];
            [a.input.value, b.input.value] = [b.input.value, a.input.value];
            [a.elegido, b.elegido] = [b.elegido, a.elegido];
            a.resultados = [];
            b.resultados = [];
            cerrarSugerencias(a);
            cerrarSugerencias(b);
            await Promise.all([
                renderCompareCard(a.host, a.cat.value, a.elegido),
                renderCompareCard(b.host, b.cat.value, b.elegido)
            ]);
            refrescarComparacion();
            actualizarUrl();
        });
    }

    // Copiar el enlace de la comparacion (la URL ya lleva los ids sincronizados).
    const copyBtn = document.getElementById('copyLink');
    if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(window.location.href);
                if (window.Toast && typeof window.Toast.success === 'function') {
                    window.Toast.success(cmpTr('compare.link_copiado', 'Enlace copiado'));
                }
            } catch (_) { /* clipboard bloqueado (permiso / contexto no seguro) */ }
        });
    }

    // Al cambiar el idioma, las cards (que se pintan por JS, no via data-i18n)
    // no se re-traducen solas: se repintan con la seleccion actual en el nuevo
    // idioma. Si un lado esta vacio, renderCompareCard repinta el estado vacio.
    window.addEventListener('i18n:changed', async () => {
        await Promise.all(lados.map((lado) => renderCompareCard(lado.host, lado.cat.value, lado.elegido)));
        refrescarComparacion();
    });

    // Estado inicial: ids de la URL (links compartidos) o cards vacias.
    lados.forEach(async (lado) => {
        if (!lado.idInicial) { renderCompareCard(lado.host, lado.cat.value, null); return; }
        const item = await getItem(lado.cat.value, lado.idInicial);
        if (item) elegir(lado, item);
        else renderCompareCard(lado.host, lado.cat.value, null);
    });
});
