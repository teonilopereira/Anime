/**
 * vista-previa.js — Arma las etiquetas de vista previa (Open Graph / Twitter)
 * de una ficha y del reto diario, del lado del servidor.
 *
 * Por que: WhatsApp, Discord, X, Telegram y Facebook leen el HTML tal como lo
 * manda el servidor y no corren JavaScript. La ficha pone su titulo y portada
 * con JS (js/detalle/render-sections.js, applyDetailSeo), asi que cualquier
 * link compartido se veia como "Mirudoku | Detalle" con el icono. Esto pone en
 * el HTML los mismos datos que despues fija el JS, asi coinciden.
 *
 * Lo que se muestra sale siempre de la API (titulo, portada, generos), nunca
 * del query string: `nombre` solo se usa para buscar. Asi nadie puede armar un
 * link de mirudoku que muestre un titulo inventado.
 */
import { anilistQuery, mediaAltTitle, mediaTitle } from './anilist.js';
import { escapeHtml, recortar } from './html.js';

export const ID_NUMERICO = /^\d{1,9}$/;
export const ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATS = new Set(['anime', 'manga', 'novelas']);

// Misma tabla que js/core/genres.js (solo los generos principales de AniList).
const GENEROS_ES = {
    Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama', Ecchi: 'Ecchi',
    Fantasy: 'Fantasía', Horror: 'Terror', 'Mahou Shoujo': 'Chicas mágicas', Mecha: 'Mecha',
    Music: 'Música', Mystery: 'Misterio', Psychological: 'Psicológico', Romance: 'Romance',
    'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Recuentos de la vida', Sports: 'Deportes',
    Supernatural: 'Sobrenatural', Thriller: 'Suspenso',
};

const ESTADOS = {
    anime: { RELEASING: 'En emisión', FINISHED: 'Finalizado', NOT_YET_RELEASED: 'Próximamente', HIATUS: 'En pausa', CANCELLED: 'Cancelado' },
    libro: { RELEASING: 'En publicación', FINISHED: 'Finalizado', NOT_YET_RELEASED: 'Próximamente', HIATUS: 'En pausa', CANCELLED: 'Cancelado' },
};

const MEDIA_FIELDS = 'id type format title { romaji english } coverImage { extraLarge large } bannerImage ' +
    'seasonYear startDate { year } episodes chapters volumes genres status';

export const QUERY_POR_ID = `query ($id: Int) { Media(id: $id) { ${MEDIA_FIELDS} } }`;
export const QUERY_POR_NOMBRE = `query ($q: String, $type: MediaType, $format: [MediaFormat]) {
  Media(search: $q, type: $type, format_in: $format, sort: SEARCH_MATCH) { ${MEDIA_FIELDS} } }`;

/** Lee cat/id/nombre del query string con la misma lista blanca que la ficha. */
export function leerParams(searchParams) {
    const rawCat = String(searchParams.get('cat') || searchParams.get('categoria') || '').toLowerCase();
    const cat = CATS.has(rawCat) ? rawCat : 'manga';
    const rawId = String(searchParams.get('id') || '').trim();
    const id = ID_NUMERICO.test(rawId) || ID_UUID.test(rawId) ? rawId : '';
    const nombre = String(searchParams.get('nombre') || '').trim().slice(0, 120);
    return { cat, id, nombre };
}

function plural(n, uno, varios) {
    return `${n} ${n === 1 ? uno : varios}`;
}

/** Descripcion en castellano armada con datos (la sinopsis de AniList viene en ingles). */
export function descripcionDe(media, cat) {
    const partes = [];
    const tipo = cat === 'anime' ? 'Anime' : (cat === 'novelas' || media.format === 'NOVEL' ? 'Novela ligera' : 'Manga');
    partes.push(tipo);
    const anio = media.seasonYear || (media.startDate && media.startDate.year);
    if (anio) partes.push(String(anio));
    if (cat === 'anime' && media.episodes) partes.push(plural(media.episodes, 'episodio', 'episodios'));
    if (cat !== 'anime' && media.chapters) partes.push(plural(media.chapters, 'capítulo', 'capítulos'));
    if (cat !== 'anime' && !media.chapters && media.volumes) partes.push(plural(media.volumes, 'tomo', 'tomos'));
    const estado = ESTADOS[cat === 'anime' ? 'anime' : 'libro'][media.status];
    if (estado) partes.push(estado);
    const generos = (media.genres || []).slice(0, 3).map((g) => GENEROS_ES[g] || g);
    let texto = partes.join(' · ');
    if (generos.length) texto += `. ${generos.join(', ')}`;
    texto += cat === 'anime'
        ? '. Seguí tus episodios y enterate cuándo sale el próximo en Mirudoku.'
        : '. Seguí tu lectura capítulo a capítulo en Mirudoku.';
    return recortar(texto, 200);
}

/** Etiquetas de una obra de AniList. `pageUrl` es la URL ya armada de la ficha. */
export function metaDeMedia(media, cat, canonicalUrl) {
    const titulo = mediaTitle(media.title);
    if (!titulo) return null;
    const cover = media.coverImage && (media.coverImage.extraLarge || media.coverImage.large);
    const image = media.bannerImage || cover || '';
    return {
        title: `${titulo} | Mirudoku`,
        description: descripcionDe(media, cat),
        url: canonicalUrl,
        image,
        imageAlt: titulo,
        type: cat === 'anime' ? 'video.tv_show' : 'book',
        card: media.bannerImage ? 'summary_large_image' : 'summary',
        cuerpo: cuerpoDeFicha(media, cat),
    };
}

/**
 * Texto de la ficha servido en el HTML (va donde decia "Buscando detalle en la
 * API..."). Google y quien entra sin JavaScript ven de que obra se trata en vez
 * de una ficha vacia; al cargar, el JS esconde este bloque y muestra la ficha
 * completa. Todo sale de la API y se escapa.
 */
export function cuerpoDeFicha(media, cat) {
    const titulo = mediaTitle(media.title);
    if (!titulo) return '';
    const alt = mediaAltTitle(media.title);
    const tipo = cat === 'anime' ? 'Anime' : (cat === 'novelas' || media.format === 'NOVEL' ? 'Novela ligera' : 'Manga');
    const anio = media.seasonYear || (media.startDate && media.startDate.year);
    const datos = [];
    if (cat === 'anime' && media.episodes) datos.push(['Episodios', media.episodes]);
    if (cat !== 'anime' && media.chapters) datos.push(['Capítulos', media.chapters]);
    if (cat !== 'anime' && media.volumes) datos.push(['Tomos', media.volumes]);
    const estado = ESTADOS[cat === 'anime' ? 'anime' : 'libro'][media.status];
    if (estado) datos.push(['Estado', estado]);
    const generos = (media.genres || []).map((g) => GENEROS_ES[g] || g);
    if (generos.length) datos.push(['Géneros', generos.join(', ')]);
    return [
        `<span class="empty-state-kicker">${escapeHtml(anio ? `${tipo} · ${anio}` : tipo)}</span>`,
        `<h1 class="ficha-ssr-titulo">${escapeHtml(titulo)}</h1>`,
        alt ? `<p class="ficha-ssr-alt">${escapeHtml(alt)}</p>` : '',
        `<p class="ficha-ssr-descripcion">${escapeHtml(descripcionDe(media, cat))}</p>`,
        datos.length
            ? `<ul class="ficha-ssr-datos">${datos.map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`).join('')}</ul>`
            : '',
        '<p class="ficha-ssr-cargando">Cargando la ficha completa…</p>',
    ].filter(Boolean).join('\n');
}

export function urlCanonica(origin, pathname, cat, id) {
    const p = new URLSearchParams();
    p.set('cat', cat);
    p.set('id', String(id));
    return `${origin}${pathname}?${p.toString()}`;
}

/** Obra de MangaDex (ids UUID): titulo y portada servida por el proxy propio. */
export function metaDeMangaDex(manga, cat, canonicalUrl, origin) {
    if (!manga || !manga.attributes) return null;
    const t = manga.attributes.title || {};
    const alt = (manga.attributes.altTitles || []).find((x) => x && (x.es || x['es-la'] || x.en)) || {};
    const titulo = t.en || t['ja-ro'] || alt['es-la'] || alt.es || alt.en || Object.values(t)[0] || '';
    if (!titulo) return null;
    const rel = (manga.relationships || []).find((r) => r.type === 'cover_art' && r.attributes && r.attributes.fileName);
    const fileName = rel ? String(rel.attributes.fileName) : '';
    const image = fileName && /^[\w.-]+$/.test(fileName)
        ? `${origin}/mdcovers/${manga.id}/${fileName}.512.jpg`
        : '';
    const anio = manga.attributes.year ? ` · ${manga.attributes.year}` : '';
    return {
        title: `${titulo} | Mirudoku`,
        description: recortar(`${cat === 'novelas' ? 'Novela ligera' : 'Manga'}${anio}. Seguí tu lectura capítulo a capítulo en Mirudoku.`, 200),
        url: canonicalUrl,
        image,
        imageAlt: titulo,
        type: 'book',
        card: 'summary',
    };
}

/**
 * Busca la obra y devuelve sus etiquetas, o null si no se pudo (la pagina se
 * sirve igual, con las etiquetas genericas).
 */
export async function metaDeFicha(url, { fetchImpl = fetch, timeoutMs = 2500 } = {}) {
    const { cat, id, nombre } = leerParams(url.searchParams);
    if (id && ID_UUID.test(id)) {
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), timeoutMs);
            const res = await fetchImpl(`https://api.mangadex.org/manga/${id}?includes[]=cover_art`, {
                headers: { Accept: 'application/json' }, signal: ctrl.signal,
            }).finally(() => clearTimeout(timer));
            if (!res.ok) return null;
            const json = await res.json();
            return metaDeMangaDex(json && json.data, cat, urlCanonica(url.origin, url.pathname, cat, id), url.origin);
        } catch (_) {
            return null;
        }
    }
    let data = null;
    if (id) {
        data = await anilistQuery(QUERY_POR_ID, { id: Number(id) }, { fetchImpl, timeoutMs });
    } else if (nombre) {
        const vars = cat === 'anime'
            ? { q: nombre, type: 'ANIME' }
            : { q: nombre, type: 'MANGA', format: cat === 'novelas' ? ['NOVEL'] : ['MANGA', 'ONE_SHOT'] };
        data = await anilistQuery(QUERY_POR_NOMBRE, vars, { fetchImpl, timeoutMs });
    }
    const media = data && data.Media;
    if (!media) return null;
    return metaDeMedia(media, cat, urlCanonica(url.origin, url.pathname, cat, media.id));
}

// ── Reto diario ──────────────────────────────────────────────────────────
// Mismo dia 1 que js/pages/retos.js (LAUNCH = 29/09/2026).
const LANZAMIENTO_UTC = Date.UTC(2026, 8, 29);

/** Fecha de hoy en Argentina como 'AAAA-MM-DD'. */
export function hoyEnArgentina(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
}

export function numeroDeReto(dia) {
    const [y, m, d] = dia.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - LANZAMIENTO_UTC) / 86400000) + 1;
}

export function metaDeReto(origin, now = new Date()) {
    const n = numeroDeReto(hoyEnArgentina(now));
    return {
        title: `Adiviná el anime #${n} | Mirudoku`,
        description: 'Un anime nuevo cada día: adivinalo por la imagen en 5 intentos. Gratis y sin cuenta. ¿Cuántos intentos te lleva?',
        image: `${origin}/images/brand/og-card.png`,
        imageAlt: 'Mirudoku, adiviná el anime del día',
        type: 'website',
        card: 'summary_large_image',
    };
}
