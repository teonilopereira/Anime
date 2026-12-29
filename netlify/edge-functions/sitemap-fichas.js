/**
 * Edge function: /sitemap-fichas.xml
 *
 * Las 100 fichas de anime y las 50 de manga mas populares de AniList, por id
 * (la misma URL que la canonical de la ficha). Queda 1 dia en la CDN: el
 * ranking de popularidad cambia despacio y AniList recibe una consulta por dia.
 * Si AniList no responde, 503 sin cache para que Google reintente.
 */
import { anilistQuery } from '../edge-lib/anilist.js';
import { QUERY_FICHAS, sitemapFichas } from '../edge-lib/sitemap-fichas.js';

async function sitemap() {
    const data = await anilistQuery(QUERY_FICHAS, {}, { timeoutMs: 5000 });
    if (!data) return new Response('AniList no respondio', { status: 503, headers: { 'Retry-After': '600' } });
    const headers = new Headers({ 'Content-Type': 'application/xml; charset=utf-8' });
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('Netlify-CDN-Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=3600, durable');
    return new Response(sitemapFichas(data), { status: 200, headers });
}

export default sitemap;

export const config = {
    path: '/sitemap-fichas.xml',
    cache: 'manual',
    onError: 'bypass',
};
