// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { applyHeadMeta, escapeHtml, setMeta } from '../../netlify/edge-lib/html.js';
import { leerParams, descripcionDe, cuerpoDeFicha, metaDeMedia, metaDeMangaDex, metaDeFicha, numeroDeReto, hoyEnArgentina, metaDeReto } from '../../netlify/edge-lib/vista-previa.js';
import vistaPrevia from '../../netlify/edge-functions/vista-previa.js';

const MEDIA = {
    id: 16498, type: 'ANIME', format: 'TV',
    title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan' },
    coverImage: { extraLarge: 'https://s4.anilist.co/cover.jpg' },
    bannerImage: 'https://s4.anilist.co/banner.jpg',
    seasonYear: 2013, episodes: 25, genres: ['Action', 'Drama', 'Fantasy', 'Mystery'], status: 'FINISHED',
};

function jsonResponse(body, ok = true) {
    return { ok, json: async () => body };
}

afterEach(() => vi.unstubAllGlobals());

describe('html helpers', () => {
    it('escapa todo lo que llega de la API', () => {
        expect(escapeHtml('<b>"x" & \'y\'</b>')).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
    });

    it('reemplaza una meta existente y agrega la que falta', () => {
        const html = '<head>\n    <meta property="og:title" content="viejo">\n</head>';
        let out = setMeta(html, 'og:title', 'nuevo "titulo"', 'property');
        expect(out).toContain('<meta property="og:title" content="nuevo &quot;titulo&quot;">');
        expect(out).not.toContain('viejo');
        out = setMeta(out, 'twitter:image', 'https://x/y.png');
        expect(out).toMatch(/<meta name="twitter:image" content="https:\/\/x\/y.png">\s*<\/head>/);
    });

    it('un titulo con $& no rompe el reemplazo', () => {
        const out = applyHeadMeta('<head><title>a</title></head>', { title: 'Precio $& $1' });
        expect(out).toContain('<title>Precio $&amp; $1</title>');
    });
});

describe('leerParams', () => {
    it('acepta id numerico o UUID y descarta el resto', () => {
        expect(leerParams(new URLSearchParams('cat=anime&id=123'))).toEqual({ cat: 'anime', id: '123', nombre: '' });
        expect(leerParams(new URLSearchParams('cat=x&id=1;drop')).id).toBe('');
        expect(leerParams(new URLSearchParams('cat=x')).cat).toBe('manga');
        const uuid = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
        expect(leerParams(new URLSearchParams(`cat=manga&id=${uuid}`)).id).toBe(uuid);
    });
});

describe('metaDeMedia', () => {
    it('arma titulo, descripcion en castellano e imagen ancha', () => {
        const meta = metaDeMedia(MEDIA, 'anime', 'https://mirudoku.netlify.app/detalle?cat=anime&id=16498');
        expect(meta.title).toBe('Attack on Titan | Mirudoku');
        expect(meta.description).toContain('Anime · 2013 · 25 episodios · Finalizado. Acción, Drama, Fantasía');
        expect(meta.image).toBe(MEDIA.bannerImage);
        expect(meta.card).toBe('summary_large_image');
        expect(meta.type).toBe('video.tv_show');
    });

    it('sin banner usa la portada y la tarjeta chica', () => {
        const meta = metaDeMedia({ ...MEDIA, bannerImage: null }, 'anime', 'u');
        expect(meta.image).toBe(MEDIA.coverImage.extraLarge);
        expect(meta.card).toBe('summary');
    });

    it('novela con capitulos', () => {
        const d = descripcionDe({ format: 'NOVEL', startDate: { year: 2010 }, chapters: 1, status: 'RELEASING', genres: [] }, 'novelas');
        expect(d).toMatch(/^Novela ligera · 2010 · 1 capítulo · En publicación\. Seguí tu lectura/);
    });
});

describe('cuerpoDeFicha', () => {
    it('manga con capitulos y tomos, sin datos vacios', () => {
        const html = cuerpoDeFicha({ format: 'MANGA', title: { romaji: 'Berserk' }, startDate: { year: 1989 }, chapters: 380, volumes: 42, status: 'RELEASING', genres: [] }, 'manga');
        expect(html).toContain('<span class="empty-state-kicker">Manga · 1989</span>');
        expect(html).toContain('<li><strong>Capítulos:</strong> 380</li><li><strong>Tomos:</strong> 42</li><li><strong>Estado:</strong> En publicación</li>');
        expect(html).not.toContain('Géneros');
        expect(html).not.toContain('ficha-ssr-alt');
    });

    it('sin titulo no arma nada', () => {
        expect(cuerpoDeFicha({ title: {} }, 'anime')).toBe('');
    });
});

describe('metaDeMangaDex', () => {
    it('toma el titulo y arma la portada por el proxy propio', () => {
        const meta = metaDeMangaDex({
            id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
            attributes: { title: { en: 'Some Manga' }, year: 2020 },
            relationships: [{ type: 'cover_art', attributes: { fileName: 'abc.jpg' } }],
        }, 'manga', 'u', 'https://mirudoku.netlify.app');
        expect(meta.title).toBe('Some Manga | Mirudoku');
        expect(meta.image).toBe('https://mirudoku.netlify.app/mdcovers/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d/abc.jpg.512.jpg');
    });
});

describe('metaDeFicha', () => {
    it('por id consulta AniList con ese id', async () => {
        const fetchImpl = vi.fn(async () => jsonResponse({ data: { Media: MEDIA } }));
        const meta = await metaDeFicha(new URL('https://mirudoku.netlify.app/detalle?cat=anime&id=16498&nombre=Otro'), { fetchImpl });
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body).variables).toEqual({ id: 16498 });
        expect(meta.title).toBe('Attack on Titan | Mirudoku');
        expect(meta.url).toBe('https://mirudoku.netlify.app/detalle?cat=anime&id=16498');
    });

    it('por nombre busca, pero lo que se muestra sale de la API', async () => {
        const fetchImpl = vi.fn(async () => jsonResponse({ data: { Media: MEDIA } }));
        const meta = await metaDeFicha(new URL('https://mirudoku.netlify.app/detalle.html?cat=anime&nombre=Titulo%20falso'), { fetchImpl });
        expect(JSON.parse(fetchImpl.mock.calls[0][1].body).variables).toEqual({ q: 'Titulo falso', type: 'ANIME' });
        expect(meta.title).not.toContain('falso');
        expect(meta.url).toContain('id=16498');
    });

    it('si AniList falla devuelve null', async () => {
        const fetchImpl = vi.fn(async () => { throw new Error('caido'); });
        expect(await metaDeFicha(new URL('https://x/detalle?cat=anime&id=1'), { fetchImpl })).toBeNull();
        expect(await metaDeFicha(new URL('https://x/detalle?cat=anime'), { fetchImpl })).toBeNull();
    });
});

describe('reto diario', () => {
    it('numera igual que retos.js (29/09/2026 es el #1)', () => {
        expect(numeroDeReto('2026-09-29')).toBe(1);
        expect(numeroDeReto('2026-12-12')).toBe(75);
    });

    it('usa el dia de Argentina', () => {
        // 02:00 UTC del 13 = 23:00 del 12 en Argentina
        expect(hoyEnArgentina(new Date('2026-12-13T02:00:00Z'))).toBe('2026-12-12');
        expect(metaDeReto('https://m', new Date('2026-12-13T02:00:00Z')).title).toBe('Adiviná el anime #75 | Mirudoku');
    });
});

describe('edge function', () => {
    const detalle = fs.readFileSync('detalle.html', 'utf8');
    const ctx = (html, init = {}) => ({
        next: async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' }, ...init }),
    });

    it('reescribe el head de la ficha y lo deja cacheable', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: { Media: MEDIA } })));
        const res = await vistaPrevia(new Request('https://mirudoku.netlify.app/detalle?cat=anime&id=16498'), ctx(detalle));
        const html = await res.text();
        expect(res.status).toBe(200);
        expect(html).toContain('<title>Attack on Titan | Mirudoku</title>');
        expect(html).toContain('<meta property="og:image" content="https://s4.anilist.co/banner.jpg">');
        expect(html).toContain('<link rel="canonical" href="https://mirudoku.netlify.app/detalle?cat=anime&amp;id=16498">');
        expect(html.match(/property="og:title"/g)).toHaveLength(1);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toContain('durable');
        // El cuerpo de la pagina no se toca.
        expect(html).toContain('<body data-page="detalle">');
    });

    it('pone el titulo y los datos de la obra en el cuerpo, escapados', async () => {
        const media = { ...MEDIA, title: { english: 'Titan <b>x</b>', romaji: 'Shingeki no Kyojin' } };
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: { Media: media } })));
        const res = await vistaPrevia(new Request('https://mirudoku.netlify.app/detalle.html?cat=anime&id=16498'), ctx(detalle));
        const html = await res.text();
        expect(html).toContain('<h1 class="ficha-ssr-titulo">Titan &lt;b&gt;x&lt;/b&gt;</h1>');
        expect(html).toContain('<li><strong>Episodios:</strong> 25</li>');
        expect(html).toContain('<li><strong>Géneros:</strong> Acción, Drama, Fantasía, Misterio</li>');
        expect(html).not.toContain('Buscando detalle en la API...');
        // El bloque queda dentro del estado de carga, que el JS esconde al cargar.
        expect(html.indexOf('ficha-ssr-titulo')).toBeGreaterThan(html.indexOf('id="detail-loading"'));
        expect(html.indexOf('ficha-ssr-titulo')).toBeLessThan(html.indexOf('id="detail-error"'));
    });

    it('si AniList falla sirve la pagina tal cual', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(null, false)));
        const res = await vistaPrevia(new Request('https://mirudoku.netlify.app/detalle?cat=anime&id=1'), ctx(detalle));
        expect(await res.text()).toBe(detalle);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
    });

    it('deja pasar redirecciones sin tocarlas', async () => {
        const redir = { next: async () => new Response(null, { status: 301, headers: { location: '/detalle' } }) };
        const res = await vistaPrevia(new Request('https://mirudoku.netlify.app/detalle.html?id=1'), redir);
        expect(res.status).toBe(301);
    });

    it('el reto lleva el numero del dia y la imagen grande', async () => {
        const retos = fs.readFileSync('retos.html', 'utf8');
        const res = await vistaPrevia(new Request('https://mirudoku.netlify.app/retos'), ctx(retos));
        const html = await res.text();
        expect(html).toMatch(/<title>Adiviná el anime #\d+ \| Mirudoku<\/title>/);
        expect(html).toContain('og-card.png');
        expect(html).toContain('<link rel="canonical" href="https://mirudoku.netlify.app/retos.html">');
    });
});

describe('medidas de la imagen', () => {
    const base = '<head>\n<meta property="og:image" content="x/images/brand/og-card.png">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n</head>';
    it('las saca si la imagen es otra', () => {
        const out = applyHeadMeta(base, { image: 'https://s4.anilist.co/banner.jpg' });
        expect(out).not.toContain('og:image:width');
        expect(out).not.toContain('og:image:height');
    });
    it('las deja con la imagen de marca', () => {
        const out = applyHeadMeta(base, { image: 'https://mirudoku.netlify.app/images/brand/og-card.png' });
        expect(out).toContain('og:image:width');
    });
});
