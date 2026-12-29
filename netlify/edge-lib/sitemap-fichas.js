/**
 * sitemap-fichas.js — Sitemap de las fichas de anime y manga mas populares.
 *
 * Las fichas (detalle.html) fijan su canonical con el id de AniList
 * (?cat=<cat>&id=<id>, ver vista-previa.js). Antes el sitemap las listaba por
 * nombre (?nombre=), asi que cada URL enviada a Google apuntaba a otra como
 * canonica. Aca se listan ya por id, con la misma forma que la canonical.
 * Las novelas no van: ya estan en /sitemap-novelas.xml (proximo-tomo.js).
 */
import { escapeHtml } from './html.js';
import { SITE_URL } from './proximo-tomo.js';

export const CANTIDAD = { anime: 100, manga: 50 };

const PAGE = (alias, type, page, extra = '') =>
    `${alias}: Page(page: ${page}, perPage: 50) { media(type: ${type}${extra}, sort: POPULARITY_DESC, isAdult: false) { id } }`;

export const QUERY_FICHAS = `query {
  ${PAGE('a1', 'ANIME', 1)}
  ${PAGE('a2', 'ANIME', 2)}
  ${PAGE('m1', 'MANGA', 1, ', format_in: [MANGA, ONE_SHOT]')}
}`;

export function urlFicha(cat, id, base = SITE_URL) {
    return `${base}/detalle.html?cat=${cat}&id=${encodeURIComponent(String(id))}`;
}

function ids(...paginas) {
    const out = [];
    for (const p of paginas) {
        for (const m of (p && p.media) || []) {
            const id = Number(m && m.id);
            if (Number.isInteger(id) && id > 0 && !out.includes(id)) out.push(id);
        }
    }
    return out;
}

export function sitemapFichas(data, { base = SITE_URL } = {}) {
    const d = data || {};
    const urls = []
        .concat(ids(d.a1, d.a2).slice(0, CANTIDAD.anime).map((id) => urlFicha('anime', id, base)))
        .concat(ids(d.m1).slice(0, CANTIDAD.manga).map((id) => urlFicha('manga', id, base)));
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        urls.map((u) => `  <url>\n    <loc>${escapeHtml(u)}</loc>\n    <changefreq>weekly</changefreq>\n  </url>`).join('\n') +
        '\n</urlset>\n';
}
