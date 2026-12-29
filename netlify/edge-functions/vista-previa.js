/**
 * Edge function: vista previa al compartir.
 *
 * Corre delante de la ficha (detalle.html) y del reto (retos.html), pide la
 * pagina estatica con context.next() y le reescribe el <head> con el titulo,
 * la descripcion y la imagen de lo que se esta compartiendo. En la ficha ademas
 * llena el bloque de carga con el titulo y los datos de la obra, para que el
 * HTML no llegue vacio. El JS de la pagina sigue haciendo todo como antes.
 *
 * Si algo falla (API caida, timeout, respuesta que no es HTML) la pagina sale
 * tal cual: es un agregado, nunca un punto de falla (onError: "bypass").
 *
 * Cache: la respuesta queda en la CDN de Netlify por URL (solo cat, id y
 * nombre cuentan para la clave), asi AniList recibe una consulta por obra cada
 * tantas horas y no una por visita. Cada deploy la invalida.
 */
import { applyHeadMeta, fillSlot } from '../edge-lib/html.js';
import { metaDeFicha, metaDeReto } from '../edge-lib/vista-previa.js';

async function vistaPrevia(request, context) {
    const response = await context.next();
    const type = response.headers.get('content-type') || '';
    if (response.status !== 200 || !type.includes('text/html')) return response;

    const url = new URL(request.url);
    const esReto = /^\/retos(\.html)?$/.test(url.pathname);
    const meta = esReto ? metaDeReto(url.origin) : await metaDeFicha(url);
    if (!meta) return response;

    let html = applyHeadMeta(await response.text(), meta);
    // La ficha tambien lleva su texto en el cuerpo (ver cuerpoDeFicha).
    if (meta.cuerpo) html = fillSlot(html, 'ficha-ssr', meta.cuerpo);
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('etag');
    // El navegador revalida siempre (como el resto de los HTML); la CDN guarda
    // la ficha 6 h y el reto 10 min (el numero cambia a medianoche).
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    headers.set('Netlify-CDN-Cache-Control', esReto
        ? 'public, s-maxage=600, stale-while-revalidate=300, durable'
        : 'public, s-maxage=21600, stale-while-revalidate=86400, durable');
    headers.set('Netlify-Vary', 'query=cat|categoria|id|nombre');
    return new Response(html, { status: 200, headers });
}

export default vistaPrevia;

export const config = {
    path: ['/detalle', '/detalle.html', '/retos', '/retos.html'],
    cache: 'manual',
    onError: 'bypass',
};
