// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { cuantoFalta, fechaLarga, hora, paginaTitulo, paginaLista, proximosDeLista, sitemapProximos, urlTitulo } from '../../netlify/edge-lib/proximo.js';
import proximoCapitulo from '../../netlify/edge-functions/proximo-capitulo.js';

// Sabado 13/12/2026 14:00 UTC = 11:00 en Argentina, 23:00 en Japon.
const AIRING = Date.UTC(2026, 11, 13, 14, 0) / 1000;
const NOW = Date.UTC(2026, 11, 12, 13, 0); // sabado 10:00 en Argentina

const MEDIA = {
    id: 172463,
    title: { romaji: 'Jujutsu Kaisen: Shimetsu Kaiyuu', english: 'JUJUTSU KAISEN Season 3' },
    coverImage: { extraLarge: 'https://s4.anilist.co/c.jpg' },
    bannerImage: null,
    status: 'RELEASING', episodes: 12, seasonYear: 2026, genres: ['Action', 'Supernatural'],
    studios: { nodes: [{ name: 'MAPPA' }] },
    nextAiringEpisode: { airingAt: AIRING, episode: 8 },
    airingSchedule: { nodes: [{ episode: 8, airingAt: AIRING }, { episode: 9, airingAt: AIRING + 7 * 86400 }] },
    externalLinks: [
        { site: 'Crunchyroll', url: 'https://www.crunchyroll.com/series/x', type: 'STREAMING' },
        { site: 'Crunchyroll', url: 'https://www.crunchyroll.com/otra', type: 'STREAMING' },
        { site: 'Malo', url: 'javascript:alert(1)', type: 'STREAMING' },
        { site: 'Twitter', url: 'https://x.com/jjk', type: 'SOCIAL' },
    ],
};

afterEach(() => vi.unstubAllGlobals());

describe('fechas', () => {
    it('convierte a cada zona', () => {
        expect(hora(AIRING, 'America/Argentina/Buenos_Aires')).toBe('11:00');
        expect(hora(AIRING, 'America/Mexico_City')).toBe('08:00');
        expect(hora(AIRING, 'Europe/Madrid')).toBe('15:00');
        expect(fechaLarga(AIRING, 'America/Argentina/Buenos_Aires')).toBe('domingo, 13 de diciembre');
    });

    it('cuenta regresiva en castellano', () => {
        expect(cuantoFalta(AIRING, NOW)).toBe('Faltan 1 día y 1 hora');
        expect(cuantoFalta(AIRING, AIRING * 1000 - 90 * 60000)).toBe('Faltan 1 hora y 30 minutos');
        expect(cuantoFalta(AIRING, AIRING * 1000 + 1000)).toBe('Ya salió');
    });
});

describe('paginaTitulo', () => {
    it('responde la pregunta con fecha, hora, tabla por pais y donde verlo', () => {
        const p = paginaTitulo(MEDIA, { nowMs: NOW });
        expect(p.robots).toBe('index,follow');
        expect(p.meta.title).toBe('JUJUTSU KAISEN Season 3 capítulo 8: fecha y hora de estreno | Mirudoku');
        expect(p.meta.url).toBe('https://mirudoku.netlify.app/proximo-capitulo.html?id=172463');
        expect(p.html).toContain('¿Cuándo sale el capítulo 8 de JUJUTSU KAISEN Season 3?');
        expect(p.html).toContain('<strong>domingo, 13 de diciembre a las 11:00</strong>');
        expect(p.html).toContain('<th scope="row">México</th>');
        expect(p.html).toContain('data-airing-at="' + AIRING + '"');
        expect(p.html.match(/crunchyroll/g)).toHaveLength(1);
        expect(p.html).not.toContain('javascript:');
        expect(p.html).not.toContain('x.com');
        expect(p.html).toContain('<strong>Capítulo 9</strong>');
        expect(p.html).toContain('href="detalle.html?cat=anime&id=172463"');
    });

    it('episodio 1 se presenta como estreno', () => {
        const p = paginaTitulo({ ...MEDIA, nextAiringEpisode: { airingAt: AIRING, episode: 1 } }, { nowMs: NOW });
        expect(p.html).toContain('¿Cuándo se estrena JUJUTSU KAISEN Season 3?');
        expect(p.meta.title).toBe('JUJUTSU KAISEN Season 3: fecha y hora de estreno | Mirudoku');
    });

    it('un anime terminado no compite en Google', () => {
        const p = paginaTitulo({ ...MEDIA, status: 'FINISHED', nextAiringEpisode: null, airingSchedule: { nodes: [] } }, { nowMs: NOW });
        expect(p.robots).toBe('noindex,follow');
        expect(p.html).toContain('ya terminó de emitirse: tiene 12 episodios');
    });

    it('escapa titulos raros', () => {
        const p = paginaTitulo({ ...MEDIA, title: { english: '<script>x</script>' } }, { nowMs: NOW });
        expect(p.html).not.toContain('<script>x');
    });
});

const LISTA = {
    a: { media: [
        { id: 1, title: { english: 'Uno' }, coverImage: { large: 'https://s4/1.jpg' }, nextAiringEpisode: { airingAt: AIRING, episode: 8 } },
        { id: 2, title: { romaji: 'Dos' }, coverImage: { large: 'https://s4/2.jpg' }, nextAiringEpisode: { airingAt: NOW / 1000 + 3600, episode: 1 } },
        { id: 3, title: { english: 'Lejos' }, nextAiringEpisode: { airingAt: NOW / 1000 + 20 * 86400, episode: 3 } },
    ] },
    b: { media: [{ id: 1, title: { english: 'Uno' }, nextAiringEpisode: { airingAt: AIRING, episode: 8 } }, { id: 4, title: { english: 'Sin fecha' }, nextAiringEpisode: null }] },
};

describe('listado', () => {
    it('ordena por hora, une paginas, saca repetidos y lo de mas de 7 dias', () => {
        expect(proximosDeLista(LISTA, NOW).map((m) => m.id)).toEqual([2, 1]);
    });

    it('agrupa por dia con Hoy y Mañana', () => {
        const { html } = paginaLista(LISTA, { nowMs: NOW });
        expect(html).toContain('<h2>Hoy, sábado, 12 de diciembre</h2>');
        expect(html).toContain('<h2>Mañana, domingo, 13 de diciembre</h2>');
        expect(html).toContain('Estreno · 11:00 hs');
        expect(html).toContain('href="proximo-capitulo.html?id=1"');
    });

    it('sitemap con la pagina general y un anime por URL', () => {
        const xml = sitemapProximos(LISTA, { nowMs: NOW });
        expect(xml).toContain('<loc>https://mirudoku.netlify.app/proximo-capitulo.html</loc>');
        expect(xml).toContain(`<loc>${urlTitulo(3)}</loc>`);
        expect(xml).not.toContain('id=4');
        expect(xml.match(/id=1</g)).toHaveLength(1);
    });
});

describe('edge function', () => {
    const plantilla = fs.readFileSync('proximo-capitulo.html', 'utf8');
    const ctx = { next: async () => new Response(plantilla, { status: 200, headers: { 'content-type': 'text/html' } }) };
    const ok = (data) => vi.fn(async () => ({ ok: true, json: async () => ({ data }) }));

    it('pagina de un anime: contenido en el HTML, sin la cabecera del listado', async () => {
        vi.stubGlobal('fetch', ok({ Media: { ...MEDIA, nextAiringEpisode: { airingAt: Date.now() / 1000 + 86400, episode: 8 } } }));
        const res = await proximoCapitulo(new Request('https://mirudoku.netlify.app/proximo-capitulo?id=172463'), ctx);
        const html = await res.text();
        expect(res.status).toBe(200);
        expect(html).toContain('<h1 class="proximo-titulo">¿Cuándo sale el capítulo 8 de JUJUTSU KAISEN Season 3?</h1>');
        expect(html).not.toContain('page-header proximo-header');
        expect(html).toContain('data-proximo-ssr="1"');
        expect(html).toContain('<link rel="canonical" href="https://mirudoku.netlify.app/proximo-capitulo.html?id=172463">');
        expect(html.match(/<h1/g)).toHaveLength(1);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toContain('s-maxage=900');
    });

    it('si AniList falla: 503 sin cache y noindex', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('caido'); }));
        const res = await proximoCapitulo(new Request('https://mirudoku.netlify.app/proximo-capitulo?id=5'), ctx);
        expect(res.status).toBe(503);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
        expect(await res.text()).toContain('content="noindex,follow"');
    });

    it('id invalido: 404', async () => {
        const res = await proximoCapitulo(new Request('https://mirudoku.netlify.app/proximo-capitulo?id=abc'), ctx);
        expect(res.status).toBe(404);
    });

    it('listado de la semana', async () => {
        const soon = Date.now() / 1000 + 3600;
        vi.stubGlobal('fetch', ok({ a: { media: [{ id: 9, title: { english: 'Nueve' }, nextAiringEpisode: { airingAt: soon, episode: 2 } }] }, b: { media: [] } }));
        const res = await proximoCapitulo(new Request('https://mirudoku.netlify.app/proximo-capitulo'), ctx);
        const html = await res.text();
        expect(html).toContain('¿CUÁNDO SALE EL PRÓXIMO CAPÍTULO?');
        expect(html).toContain('href="proximo-capitulo.html?id=9"');
    });

    it('sitemap', async () => {
        vi.stubGlobal('fetch', ok({ a: { media: [{ id: 9, nextAiringEpisode: { airingAt: Date.now() / 1000 + 3600, episode: 2 } }] }, b: { media: [] } }));
        const res = await proximoCapitulo(new Request('https://mirudoku.netlify.app/sitemap-proximos.xml'), ctx);
        expect(res.headers.get('Content-Type')).toContain('xml');
        expect(await res.text()).toContain('proximo-capitulo.html?id=9');
    });
});
