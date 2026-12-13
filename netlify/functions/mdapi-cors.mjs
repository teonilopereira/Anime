// Proxy de la API de MangaDex con CORS, para las copias del sitio que no están
// en Netlify (GitHub Pages: teonilopereira.github.io/Anime).
//
// En Netlify la app usa /mdapi/* (una reescritura de _redirects, mismo origen).
// Desde GitHub Pages esa ruta no existe y MangaDex no manda CORS para otros
// dominios, así que la app llama acá:
//   https://mirudoku.netlify.app/.netlify/functions/mdapi-cors?path=/manga&title=...
// `path` es la ruta de la API y el resto de la query se reenvía tal cual. La
// función hace el GET a api.mangadex.org y agrega Access-Control-Allow-Origin
// solo para los orígenes permitidos.
//
// También sirve las portadas: ?cover=/<manga>/<archivo> las trae de
// uploads.mangadex.org desde el servidor. Pedidas desde el navegador (directo
// o con la reescritura /mdcovers, que reenvía Referer y Sec-Fetch-Site),
// MangaDex responde un cartel "You can read this at MangaDex" en vez de la tapa.

const ALLOWED_ORIGINS = new Set([
    'https://teonilopereira.github.io'
]);

const COVER_RE = /^\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i;

// Solo rutas de lectura que usa la app (manga, portadas, aggregate, estadísticas).
const PATH_RE = /^\/(manga|cover|statistics)(\/[A-Za-z0-9-]+)*\/?$/;

const UA = 'Mirudoku/1.0 (+https://mirudoku.netlify.app)';

// Quién puede usar el proxy desde un navegador: el propio sitio (mismo
// origen, incluidas las vistas previas de Netlify) y las copias de
// ALLOWED_ORIGINS. Una página de otro dominio que lo use (por ejemplo para
// mostrar portadas en su propio sitio) gasta pedidos y ancho de banda de
// Mirudoku, así que se corta con 403. Los navegadores mandan Sec-Fetch-Site;
// un pedido sin navegador (curl, un bot) no lo trae y sigue pasando: eso solo
// se frena con un límite por IP de Netlify.
function originOf(value) {
    try { return value ? new URL(value).origin : ''; } catch (e) { return ''; }
}

function isForeignSite(req) {
    if ((req.headers.get('sec-fetch-site') || '') !== 'cross-site') return false;
    const self = new URL(req.url).origin;
    const from = originOf(req.headers.get('origin')) || originOf(req.headers.get('referer'));
    if (!from) return false; // sin dato para decidir: se deja pasar
    return from !== self && !ALLOWED_ORIGINS.has(from);
}

function corsHeaders(origin) {
    return ALLOWED_ORIGINS.has(origin)
        ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' }
        : { 'Vary': 'Origin' };
}

export default async (req) => {
    const origin = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { ...corsHeaders(origin), 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Accept' }
        });
    }
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: corsHeaders(origin) });
    if (isForeignSite(req)) return new Response('Origen no permitido', { status: 403, headers: { 'Cache-Control': 'no-store' } });

    const params = new URL(req.url).searchParams;

    const cover = params.get('cover');
    if (cover !== null) {
        if (!COVER_RE.test(cover)) return new Response('Portada no válida', { status: 400, headers: corsHeaders(origin) });
        const img = await fetch('https://uploads.mangadex.org/covers' + cover, { headers: { 'User-Agent': UA } });
        return new Response(img.body, {
            status: img.status,
            headers: {
                ...corsHeaders(origin),
                'Content-Type': img.headers.get('content-type') || 'image/jpeg',
                // Una portada no cambia nunca (el nombre del archivo es único).
                'Cache-Control': img.ok ? 'public, max-age=31536000, immutable' : 'no-store',
                'Netlify-CDN-Cache-Control': img.ok ? 'public, max-age=31536000, durable' : 'no-store'
            }
        });
    }

    const path = params.get('path') || '';
    if (!PATH_RE.test(path)) return new Response('Ruta no permitida', { status: 400, headers: corsHeaders(origin) });
    params.delete('path');
    const query = params.toString();

    let upstream;
    try {
        upstream = await fetch('https://api.mangadex.org' + path + (query ? '?' + query : ''), {
            headers: { 'Accept': 'application/json', 'User-Agent': UA }
        });
    } catch (e) {
        // MangaDex caído o sin red: 502 sin cachear, el cliente ya degrada.
        return new Response('MangaDex no respondió', {
            status: 502,
            headers: { ...corsHeaders(origin), 'Cache-Control': 'no-store' }
        });
    }
    return new Response(upstream.body, {
        status: upstream.status,
        headers: {
            ...corsHeaders(origin),
            'Content-Type': upstream.headers.get('content-type') || 'application/json',
            // Solo se cachea una respuesta buena: un 429 o 5xx cacheado 5 min
            // en el CDN dejaba la ficha sin datos aunque MangaDex ya respondiera.
            'Cache-Control': upstream.ok ? 'public, max-age=300' : 'no-store'
        }
    });
};
