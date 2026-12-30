// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { cuandoTomo, cuantoFaltaTomo, fechaTomo, fechaValida, hoyClave, paginaListaTomos, paginaNovela, proximosTomos, resumenTomos, sitemapNovelas, titulosParaBuscar, urlTomo } from '../../netlify/edge-lib/proximo-tomo.js';
import { buscarSeriePorAnilist } from '../../netlify/edge-lib/ranobedb.js';
import proximoTomo from '../../netlify/edge-functions/proximo-tomo.js';

// Martes 16/12/2026 15:00 en Argentina.
const NOW = Date.UTC(2026, 11, 16, 18, 0);

const libro = (id, sort, ja, extra = {}) => ({
    id, sort_order: sort, book_type: 'main', title: `Re:ゼロから始める異世界生活 ${id}`, romaji: null,
    c_release_date: ja, c_release_dates: { ja, ...extra },
});

// Como la serie 3343 de RanobeDB (Re:Zero), recortada: el tomo 4 esta en
// sort_order 6, igual que el 47 real esta en el 49.
const SERIE = {
    id: 3343, anilist_id: 85737, olang: 'ja', publication_status: 'ongoing',
    books: [
        libro(1, 1, 20140124, { en: 20160422, es: 20200101 }),
        libro(2, 2, 20260325, { en: 20261201 }),
        { ...libro(90, 3, 20260601), book_type: 'sub', romaji: 'Re:Zero Ex 6' },
        libro(3, 4, 20260925),
        { ...libro(91, 5, 20270115), book_type: 'sub', romaji: 'Re:Zero Tanpenshuu 15' },
        libro(4, 6, 20261225, { en: 99999999 }),
    ],
};

const MEDIA = {
    id: 85737,
    title: { romaji: 'Re:Zero kara Hajimeru Isekai Seikatsu', english: 'Re:ZERO -Starting Life in Another World-', native: 'Re:ゼロから始める異世界生活' },
    synonyms: ['Re:Zero'],
    coverImage: { extraLarge: 'https://s4.anilist.co/c.jpg' },
    status: 'RELEASING', format: 'NOVEL', genres: ['Fantasy', 'Drama'], startDate: { year: 2014 },
    description: 'Subaru <i>vuelve</i> a morir.<br>Y otra vez.',
};

afterEach(() => vi.unstubAllGlobals());

describe('fechas de RanobeDB', () => {
    it('AAAAMMDD a castellano, con dia o mes sin precisar', () => {
        expect(fechaTomo(20261225)).toBe('25 de diciembre de 2026');
        expect(fechaTomo(20261299)).toBe('diciembre de 2026');
        expect(fechaTomo(20269999)).toBe('2026');
        expect(fechaTomo(99999999)).toBe('');
        expect(fechaValida(99999999)).toBe(false);
        expect(cuandoTomo(20261225)).toBe('el 25 de diciembre de 2026');
        expect(cuandoTomo(20261299)).toBe('en diciembre de 2026');
    });

    it('cuenta los dias en hora de Argentina', () => {
        expect(hoyClave(NOW)).toBe(20261216);
        // 16/12 01:00 UTC todavia es 15/12 en Argentina.
        expect(hoyClave(Date.UTC(2026, 11, 16, 1, 0))).toBe(20261215);
        expect(cuantoFaltaTomo(20261225, NOW)).toBe('Faltan 9 días');
        expect(cuantoFaltaTomo(20261217, NOW)).toBe('Sale mañana');
        expect(cuantoFaltaTomo(20261216, NOW)).toBe('Sale hoy');
        expect(cuantoFaltaTomo(20261299, NOW)).toBe('');
    });
});

describe('tomos', () => {
    it('numera los principales por orden aunque sort_order saltee', () => {
        const r = resumenTomos(SERIE, NOW);
        expect(r.total).toBe(4);
        expect(r.ja.ultimo).toEqual({ numero: 3, fecha: 20260925 });
        expect(r.ja.proximo).toEqual({ numero: 4, fecha: 20261225 });
        expect(r.en.ultimo).toEqual({ numero: 2, fecha: 20261201 });
        expect(r.en.proximo).toEqual({ numero: 4, fecha: null });
        expect(r.es.ultimo).toEqual({ numero: 1, fecha: 20200101 });
        expect(r.es.proximo).toBeNull();
    });

    it('lo que viene en Japon incluye los extras, en orden de fecha', () => {
        expect(proximosTomos(SERIE, NOW).map((x) => x.fecha)).toEqual([20261225, 20270115]);
        expect(proximosTomos(SERIE, NOW)[1]).toMatchObject({ titulo: 'Re:Zero Tanpenshuu 15', extra: true });
    });

    it('titulos para buscar: romaji, ingles, nativo y sinonimos', () => {
        expect(titulosParaBuscar(MEDIA)).toEqual([
            'Re:Zero kara Hajimeru Isekai Seikatsu', 'Re:ZERO -Starting Life in Another World-', 'Re:ゼロから始める異世界生活', 'Re:Zero',
        ]);
    });
});

describe('pagina de una novela', () => {
    it('con proximo tomo: titulo, fecha, tabla por edicion y fuente', () => {
        const p = paginaNovela(MEDIA, SERIE, { nowMs: NOW });
        expect(p.robots).toBe('index,follow');
        expect(p.html).toContain('<h1 class="proximo-titulo">¿Cuándo sale el tomo 4 de Re:ZERO -Starting Life in Another World-?</h1>');
        expect(p.html).toContain('sale en Japón <strong>el 25 de diciembre de 2026</strong>');
        expect(p.html).toContain('Faltan 9 días');
        expect(p.html).toContain('<th scope="row">Inglés</th><td>Tomo 2 (1 de diciembre de 2026)</td><td>Tomo 4 (sin fecha)</td>');
        expect(p.html).toContain('<th scope="row">Español</th>');
        expect(p.html).toContain('href="https://ranobedb.org/series/3343"');
        expect(p.html).toContain('Subaru vuelve a morir. Y otra vez.');
        expect(p.meta.title).toBe('Re:ZERO -Starting Life in Another World- tomo 4: fecha de salida | Mirudoku');
        expect(p.meta.url).toBe(urlTomo(85737));
    });

    it('sin edición en español lo dice, y marca la sinopsis para traducirla', () => {
        const sinEs = { ...SERIE, books: SERIE.books.map((b) => ({ ...b, c_release_dates: { ...b.c_release_dates, es: undefined } })) };
        const p = paginaNovela(MEDIA, sinEs, { nowMs: NOW });
        expect(p.html).not.toContain('<th scope="row">Español</th>');
        expect(p.html).toContain('Todavía no hay datos de una edición en español de esta novela.');
        expect(p.html).toContain('<p class="proximo-sinopsis" lang="en">Subaru vuelve a morir. Y otra vez.</p>');
        // Con edición en español no aparece el aviso.
        expect(paginaNovela(MEDIA, SERIE, { nowMs: NOW }).html).not.toContain('Todavía no hay datos de una edición en español');
    });

    it('sin serie en RanobeDB: sirve pero no se indexa', () => {
        const p = paginaNovela(MEDIA, null, { nowMs: NOW });
        expect(p.robots).toBe('noindex,follow');
        expect(p.html).toContain('¿Cuándo sale el próximo tomo de');
        expect(p.html).not.toContain('ranobedb.org');
    });

    it('sin tomo anunciado: dice cual fue el ultimo', () => {
        const sinProximo = { ...SERIE, books: SERIE.books.filter((b) => b.id !== 4) };
        const p = paginaNovela(MEDIA, sinProximo, { nowMs: NOW });
        expect(p.html).toContain('Todavía no hay fecha para el tomo 4');
        expect(p.html).toContain('es el 3 (25 de septiembre de 2026)');
    });

    it('escapa lo que viene de las APIs', () => {
        const p = paginaNovela({ ...MEDIA, title: { english: '<script>x</script>' } }, SERIE, { nowMs: NOW });
        expect(p.html).not.toContain('<script>x');
        expect(p.html).toContain('&lt;script&gt;');
    });
});

describe('busqueda en RanobeDB', () => {
    const json = (body) => ({ ok: true, json: async () => body });

    it('elige la serie por anilist_id, no por el primer resultado', async () => {
        const fetchImpl = vi.fn(async (url) => {
            if (url.includes('/series?q=')) return json({ series: [{ id: 4628 }, { id: 3343 }] });
            if (url.endsWith('/series/4628')) return json({ series: { id: 4628, anilist_id: 999 } });
            if (url.endsWith('/series/3343')) return json({ series: SERIE });
            return { ok: false };
        });
        const r = await buscarSeriePorAnilist(85737, ['Re:Zero'], { fetchImpl });
        expect(r.series.id).toBe(3343);
    });

    it('sin coincidencia: series null; con una consulta caida: null', async () => {
        const sinMatch = vi.fn(async (url) => json(url.includes('?q=') ? { series: [{ id: 1 }] } : { series: { id: 1, anilist_id: 2 } }));
        expect(await buscarSeriePorAnilist(85737, ['x'], { fetchImpl: sinMatch })).toEqual({ series: null });
        const caida = vi.fn(async () => { throw new Error('caido'); });
        expect(await buscarSeriePorAnilist(85737, ['x'], { fetchImpl: caida })).toBeNull();
    });

    it('no abre mas de 4 series', async () => {
        const fetchImpl = vi.fn(async (url) => json(url.includes('?q=')
            ? { series: [1, 2, 3, 4, 5].map((id) => ({ id })) }
            : { series: { id: 1, anilist_id: 2 } }));
        await buscarSeriePorAnilist(85737, ['a', 'b'], { fetchImpl });
        expect(fetchImpl.mock.calls.filter(([u]) => /\/series\/\d+$/.test(u))).toHaveLength(4);
    });
});

describe('listado y sitemap', () => {
    const data = {
        a: { media: [{ id: 85737, title: { english: 'Re:ZERO' }, status: 'RELEASING' }, { id: 1, title: { english: 'Uno' }, status: 'FINISHED' }] },
        e: { media: [{ id: 85737, title: { english: 'Re:ZERO' }, status: 'RELEASING' }] },
    };

    it('listado enlaza a cada novela', () => {
        expect(paginaListaTomos(data).html).toContain('href="proximo-tomo.html?id=85737"');
    });

    it('sitemap: fichas de todas y proximo tomo solo de las en curso, sin repetir', () => {
        const xml = sitemapNovelas(data);
        expect(xml).toContain('<loc>https://mirudoku.netlify.app/proximo-tomo.html?id=85737</loc>');
        expect(xml).not.toContain('proximo-tomo.html?id=1<');
        expect(xml).toContain('<loc>https://mirudoku.netlify.app/detalle.html?cat=novelas&amp;id=1</loc>');
        expect(xml.match(/detalle\.html\?cat=novelas&amp;id=85737</g)).toHaveLength(1);
    });
});

describe('edge function', () => {
    const plantilla = fs.readFileSync('proximo-tomo.html', 'utf8');
    const ctx = { next: async () => new Response(plantilla, { status: 200, headers: { 'content-type': 'text/html' } }) };
    const json = (body) => ({ ok: true, json: async () => body });

    it('pagina de una novela: AniList + RanobeDB en el HTML, cache de 12 horas', async () => {
        const futuro = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' })
            .format(new Date(Date.now() + 40 * 86400000)).replace(/-/g, ''));
        const serie = { ...SERIE, books: [libro(1, 1, 20140124), libro(2, 2, futuro)] };
        vi.stubGlobal('fetch', vi.fn(async (url) => {
            if (String(url).includes('anilist')) return json({ data: { Media: MEDIA } });
            if (String(url).includes('/series?q=')) return json({ series: [{ id: 3343 }] });
            return json({ series: serie });
        }));
        const res = await proximoTomo(new Request('https://mirudoku.netlify.app/proximo-tomo?id=85737'), ctx);
        const html = await res.text();
        expect(res.status).toBe(200);
        expect(html).toContain('¿Cuándo sale el tomo 2 de Re:ZERO -Starting Life in Another World-?');
        expect(html).not.toContain('page-header proximo-header');
        expect(html).toContain('<link rel="canonical" href="https://mirudoku.netlify.app/proximo-tomo.html?id=85737">');
        expect(html).toContain('content="index,follow"');
        expect(html.match(/<h1/g)).toHaveLength(1);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toContain('s-maxage=43200');
    });

    it('si RanobeDB falla: 503 sin cache y noindex', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url) => {
            if (String(url).includes('anilist')) return json({ data: { Media: MEDIA } });
            throw new Error('caido');
        }));
        const res = await proximoTomo(new Request('https://mirudoku.netlify.app/proximo-tomo?id=85737'), ctx);
        expect(res.status).toBe(503);
        expect(res.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
        expect(await res.text()).toContain('content="noindex,follow"');
    });

    it('id invalido: 404', async () => {
        const res = await proximoTomo(new Request('https://mirudoku.netlify.app/proximo-tomo?id=abc'), ctx);
        expect(res.status).toBe(404);
    });

    it('sitemap de novelas', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => json({ data: { a: { media: [{ id: 7, title: { english: 'Siete' }, status: 'RELEASING' }] } } })));
        const res = await proximoTomo(new Request('https://mirudoku.netlify.app/sitemap-novelas.xml'), ctx);
        expect(res.headers.get('content-type')).toContain('application/xml');
        expect(await res.text()).toContain('proximo-tomo.html?id=7');
    });
});
