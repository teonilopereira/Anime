// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { sitemapFichas, urlFicha, QUERY_FICHAS } from '../../netlify/edge-lib/sitemap-fichas.js';
import { urlCanonica } from '../../netlify/edge-lib/vista-previa.js';
import sitemap from '../../netlify/edge-functions/sitemap-fichas.js';

afterEach(() => vi.unstubAllGlobals());

const DATA = {
    a1: { media: [{ id: 20 }, { id: 16498 }] },
    a2: { media: [{ id: 16498 }, { id: 'x' }, { id: 1535 }] },
    m1: { media: [{ id: 30013 }] },
};

describe('sitemap de fichas', () => {
    it('lista anime y manga por id, sin repetidos ni ids raros', () => {
        const xml = sitemapFichas(DATA);
        const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
        expect(locs).toEqual([
            'https://mirudoku.netlify.app/detalle.html?cat=anime&amp;id=20',
            'https://mirudoku.netlify.app/detalle.html?cat=anime&amp;id=16498',
            'https://mirudoku.netlify.app/detalle.html?cat=anime&amp;id=1535',
            'https://mirudoku.netlify.app/detalle.html?cat=manga&amp;id=30013',
        ]);
        expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset /);
    });

    it('la URL es la misma que pone la ficha como canonical', () => {
        expect(urlFicha('anime', 20)).toBe(urlCanonica('https://mirudoku.netlify.app', '/detalle.html', 'anime', 20));
    });

    it('pide 100 animes y 50 mangas sin contenido adulto', () => {
        expect(QUERY_FICHAS.match(/perPage: 50/g)).toHaveLength(3);
        expect(QUERY_FICHAS.match(/isAdult: false/g)).toHaveLength(3);
    });

    it('robots.txt lo declara', () => {
        expect(fs.readFileSync('robots.txt', 'utf8')).toContain('Sitemap: https://mirudoku.netlify.app/sitemap-fichas.xml');
    });

    it('el sitemap estatico ya no lista fichas por nombre', () => {
        expect(fs.readFileSync('sitemap.xml', 'utf8')).not.toContain('nombre=');
    });
});

describe('edge function', () => {
    it('sirve XML cacheable', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: DATA }) })));
        const res = await sitemap(new Request('https://mirudoku.netlify.app/sitemap-fichas.xml'));
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toContain('xml');
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toContain('durable');
        expect(await res.text()).toContain('id=30013');
    });

    it('si AniList falla responde 503 sin cache', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('caido'); }));
        const res = await sitemap(new Request('https://mirudoku.netlify.app/sitemap-fichas.xml'));
        expect(res.status).toBe(503);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
    });
});
