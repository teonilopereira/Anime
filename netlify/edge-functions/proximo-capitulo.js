/**
 * Edge function: paginas "¿Cuándo sale el próximo capítulo?".
 *
 * - /proximo-capitulo.html          → los capitulos que salen esta semana.
 * - /proximo-capitulo.html?id=<id>  → un anime: fecha y hora por pais, donde verlo.
 * - /sitemap-proximos.xml           → una URL por anime en emision, para Google.
 *
 * Toma la pagina estatica proximo-capitulo.html (con context.next(): asi trae
 * el CSP, el navbar y las versiones que estampa `npm run build`) y le llena el
 * <main> y el <head> con los datos de AniList. El HTML que sale ya tiene todo
 * el contenido: Google y las vistas previas no dependen de JavaScript.
 *
 * Si AniList no responde, la pagina sale con un aviso y codigo 503 (sin cache),
 * para que Google la tome como una falla pasajera y no como contenido vacio.
 */
import { anilistQuery } from '../edge-lib/anilist.js';
import { applyHeadMeta, fillSlot, setRobots } from '../edge-lib/html.js';
import { QUERY_LISTA, QUERY_TITULO, paginaLista, paginaTitulo, sitemapProximos } from '../edge-lib/proximo.js';

const AVISO_FALLA = '<p class="proximo-vacio">No pudimos traer los horarios en este momento. Probá en un rato o mirá el <a href="calendario.html">calendario de estrenos</a>.</p>';

function conCache(headers, segundos) {
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('Netlify-CDN-Cache-Control', `public, s-maxage=${segundos}, stale-while-revalidate=600, durable`);
}

async function proximoCapitulo(request, context) {
    const url = new URL(request.url);

    if (url.pathname === '/sitemap-proximos.xml') {
        const data = await anilistQuery(QUERY_LISTA, {}, { timeoutMs: 5000 });
        if (!data) return new Response('AniList no respondio', { status: 503, headers: { 'Retry-After': '600' } });
        const headers = new Headers({ 'Content-Type': 'application/xml; charset=utf-8' });
        conCache(headers, 21600);
        return new Response(sitemapProximos(data), { status: 200, headers });
    }

    const response = await context.next();
    const type = response.headers.get('content-type') || '';
    if (response.status !== 200 || !type.includes('text/html')) return response;

    const rawId = url.searchParams.get('id') || '';
    const id = /^\d{1,9}$/.test(rawId) ? Number(rawId) : null;
    let html = await response.text();
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('etag');
    headers.set('Netlify-Vary', 'query=id');

    if (rawId && !id) {
        html = setRobots(fillSlot(html, 'proximo', '<p class="proximo-vacio">Ese anime no existe. Mirá <a href="proximo-capitulo.html">los capítulos de esta semana</a>.</p>'), 'noindex,follow');
        return new Response(html, { status: 404, headers });
    }

    if (id) {
        const data = await anilistQuery(QUERY_TITULO, { id }, { timeoutMs: 4000 });
        const media = data && data.Media;
        if (!media) {
            // AniList responde Media: null (con errors) para un id que no existe
            // o no es anime; anilistQuery devuelve null en ambos casos y en una
            // caida, asi que no se puede distinguir: se trata como falla pasajera.
            html = setRobots(fillSlot(html, 'proximo', AVISO_FALLA), 'noindex,follow');
            headers.set('Retry-After', '600');
            return new Response(html, { status: 503, headers });
        }
        const pagina = paginaTitulo(media);
        html = fillSlot(fillSlot(html, 'proximo', pagina.html), 'proximo-cabecera', '');
        html = applyHeadMeta(html, pagina.meta);
        html = setRobots(html, pagina.robots);
        html = html.replace('data-proximo-ssr="0"', 'data-proximo-ssr="1"');
        conCache(headers, 900);
        return new Response(html, { status: pagina.status, headers });
    }

    const data = await anilistQuery(QUERY_LISTA, {}, { timeoutMs: 4000 });
    if (!data) {
        html = fillSlot(html, 'proximo', AVISO_FALLA);
        headers.set('Retry-After', '600');
        return new Response(html, { status: 503, headers });
    }
    const lista = paginaLista(data);
    html = fillSlot(html, 'proximo', lista.html).replace('data-proximo-ssr="0"', 'data-proximo-ssr="1"');
    conCache(headers, 900);
    return new Response(html, { status: lista.status, headers });
}

export default proximoCapitulo;

export const config = {
    path: ['/proximo-capitulo', '/proximo-capitulo.html', '/sitemap-proximos.xml'],
    cache: 'manual',
    onError: 'bypass',
};
