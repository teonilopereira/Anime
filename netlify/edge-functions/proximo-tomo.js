/**
 * Edge function: paginas "¿Cuándo sale el próximo tomo?" de novelas ligeras.
 *
 * - /proximo-tomo.html          → las novelas en curso mas seguidas.
 * - /proximo-tomo.html?id=<id>  → una novela (id de AniList): cuando sale el
 *                                 proximo tomo en Japon, ingles y español.
 * - /sitemap-novelas.xml        → las fichas de las 200 novelas mas seguidas y
 *                                 el proximo tomo de las que siguen en curso.
 *
 * Mismo esquema que proximo-capitulo.js: toma la pagina estatica con
 * context.next() y le llena el <main> y el <head>. Los datos de la novela
 * salen de AniList y las fechas de los tomos de RanobeDB (ver edge-lib).
 *
 * Si una API no responde, la pagina sale con un aviso y codigo 503 (sin cache),
 * para que Google la tome como una falla pasajera y no como contenido vacio.
 */
import { anilistQuery } from '../edge-lib/anilist.js';
import { applyHeadMeta, fillSlot, setRobots } from '../edge-lib/html.js';
import { buscarSeriePorAnilist } from '../edge-lib/ranobedb.js';
import { QUERY_EN_CURSO, QUERY_NOVELA, QUERY_SITEMAP, paginaListaTomos, paginaNovela, sitemapNovelas, titulosParaBuscar } from '../edge-lib/proximo-tomo.js';

const AVISO_FALLA = '<p class="proximo-vacio">No pudimos traer las fechas en este momento. Probá en un rato o mirá el <a href="novelas.html">catálogo de novelas</a>.</p>';

function conCache(headers, segundos) {
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('Netlify-CDN-Cache-Control', `public, s-maxage=${segundos}, stale-while-revalidate=3600, durable`);
}

async function proximoTomo(request, context) {
    const url = new URL(request.url);

    if (url.pathname === '/sitemap-novelas.xml') {
        const data = await anilistQuery(QUERY_SITEMAP, {}, { timeoutMs: 6000 });
        if (!data) return new Response('AniList no respondio', { status: 503, headers: { 'Retry-After': '600' } });
        const headers = new Headers({ 'Content-Type': 'application/xml; charset=utf-8' });
        conCache(headers, 86400);
        return new Response(sitemapNovelas(data), { status: 200, headers });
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

    const falla = () => {
        headers.set('Retry-After', '600');
        return new Response(setRobots(fillSlot(html, 'proximo', AVISO_FALLA), 'noindex,follow'), { status: 503, headers });
    };

    if (rawId && !id) {
        html = setRobots(fillSlot(html, 'proximo', '<p class="proximo-vacio">Esa novela no existe. Mirá <a href="proximo-tomo.html">las novelas en curso</a>.</p>'), 'noindex,follow');
        return new Response(html, { status: 404, headers });
    }

    if (id) {
        const data = await anilistQuery(QUERY_NOVELA, { id }, { timeoutMs: 4000 });
        const media = data && data.Media;
        // Media null: id que no existe, que no es novela o AniList caido. No se
        // puede distinguir (ver proximo-capitulo.js): se trata como falla pasajera.
        if (!media) return falla();
        const encontrada = await buscarSeriePorAnilist(media.id, titulosParaBuscar(media));
        if (!encontrada) return falla();
        const pagina = paginaNovela(media, encontrada.series);
        html = fillSlot(fillSlot(html, 'proximo', pagina.html), 'proximo-cabecera', '');
        html = applyHeadMeta(html, pagina.meta);
        html = setRobots(html, pagina.robots);
        // 12 horas: RanobeDB pide pocas consultas y las fechas cambian poco.
        conCache(headers, 43200);
        return new Response(html, { status: pagina.status, headers });
    }

    const data = await anilistQuery(QUERY_EN_CURSO, {}, { timeoutMs: 4000 });
    if (!data) return falla();
    const lista = paginaListaTomos(data);
    html = fillSlot(html, 'proximo', lista.html);
    conCache(headers, 21600);
    return new Response(html, { status: lista.status, headers });
}

export default proximoTomo;

export const config = {
    path: ['/proximo-tomo', '/proximo-tomo.html', '/sitemap-novelas.xml'],
    cache: 'manual',
    onError: 'bypass',
};
