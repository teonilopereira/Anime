// Lo más popular de AniList, guardado en la CDN de Netlify.
//
// La portada pedía la tira de "Lo más popular" directo a AniList desde el
// navegador de cada visitante. Cuando AniList fallaba, limitaba o bloqueaba la
// red del visitante, la portada quedaba en un cartel de error, y la caché del
// navegador no ayudaba a quien entraba por primera vez.
//
// Ahora la portada pide /api/populares?cat=anime|manga|novelas. Netlify guarda
// la respuesta en su CDN 6 horas y, si AniList falla al renovarla, sigue
// sirviendo la copia anterior hasta una semana (stale-while-revalidate). Con eso
// AniList recibe unos pocos pedidos por día en vez de uno por visitante.
// Si esta función falla, la portada vuelve a pedirle a AniList directo
// (js/pages/script.js).

export const ANILIST_URL = 'https://graphql.anilist.co';
export const POR_CATEGORIA = 12;

const FILTROS = {
    anime: 'type: ANIME, format_in: [TV, TV_SHORT, MOVIE, ONA]',
    manga: 'type: MANGA, format_in: [MANGA, ONE_SHOT]',
    novelas: 'type: MANGA, format_in: [NOVEL]'
};

export function queryPara(cat) {
    return `query ($perPage: Int) {
        Page(page: 1, perPage: $perPage) {
            media(${FILTROS[cat]}, sort: [POPULARITY_DESC], isAdult: false) {
                id title { romaji english } coverImage { extraLarge large } bannerImage
                episodes chapters volumes status format countryOfOrigin
            }
        }
    }`;
}

// Mismo formato que anilistItemToLocal (js/core/api.js) en los campos que usa
// la tira de la portada: id, title, episodes/chapters/volumes, images y banner
// (la imagen ancha de AniList, de fondo en la cartelera del puesto 1).
export function aItem(m, cat) {
    if (!m || m.id == null) return null;
    const image = (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '';
    const esAnime = cat === 'anime';
    return {
        id: m.id,
        title: (m.title && (m.title.english || m.title.romaji)) || 'Sin título',
        status: m.status || 'UNKNOWN',
        format: m.format || null,
        episodes: esAnime ? (m.episodes || 0) : 0,
        chapters: esAnime ? 0 : (m.chapters || 0),
        volumes: esAnime ? 0 : (m.volumes || 0),
        images: { jpg: { large_image_url: image, image_url: image } },
        banner: m.bannerImage || ''
    };
}

function originOf(value) {
    try { return value ? new URL(value).origin : ''; } catch (e) { return ''; }
}

// Igual que mdapi-cors: una página de otro dominio no puede usar la función
// desde el navegador (gastaría pedidos de Mirudoku).
export function esOtroSitio(req) {
    if ((req.headers.get('sec-fetch-site') || '') !== 'cross-site') return false;
    const self = new URL(req.url).origin;
    const from = originOf(req.headers.get('origin')) || originOf(req.headers.get('referer'));
    if (!from) return false;
    return from !== self;
}

const NO_CACHE = { 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': 'no-store' };

export async function pedirPopulares(cat, { fetchImpl = fetch, timeoutMs = 6000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(ANILIST_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ query: queryPara(cat), variables: { perPage: POR_CATEGORIA } }),
            signal: ctrl.signal
        });
        if (!res.ok) return null;
        const json = await res.json();
        const media = json && json.data && json.data.Page && json.data.Page.media;
        if (!Array.isArray(media)) return null;
        const items = media.map((m) => aItem(m, cat)).filter(Boolean);
        return items.length ? items : null;
    } catch (e) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export default async (req, _context, deps = {}) => {
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: NO_CACHE });
    if (esOtroSitio(req)) return new Response('Origen no permitido', { status: 403, headers: NO_CACHE });

    const cat = new URL(req.url).searchParams.get('cat') || 'anime';
    if (!FILTROS[cat]) return new Response('Categoría no válida', { status: 400, headers: NO_CACHE });

    const items = await pedirPopulares(cat, deps);
    if (!items) {
        // Sin no-store en el navegador no quedaría pegado el error; la CDN, con
        // stale-while-revalidate, sigue sirviendo la última copia buena.
        return Response.json({ error: 'AniList no respondió' }, { status: 502, headers: NO_CACHE });
    }
    return Response.json({ cat, items, at: new Date().toISOString() }, {
        headers: {
            'Cache-Control': 'public, max-age=900',
            'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=21600, stale-while-revalidate=604800',
            'Netlify-Vary': 'query=cat'
        }
    });
};

export const config = { path: '/api/populares' };
