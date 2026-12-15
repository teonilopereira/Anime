// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import populares, { aItem, esOtroSitio, pedirPopulares, queryPara, config } from '../../netlify/functions/populares.mjs';

const MEDIA = [
    { id: 16498, title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan' }, coverImage: { extraLarge: 'https://s4.anilist.co/a.jpg' }, episodes: 25, status: 'FINISHED', format: 'TV' },
    { id: 2, title: { romaji: 'Solo romaji', english: null }, coverImage: { large: 'https://s4.anilist.co/b.jpg' }, episodes: null, status: 'RELEASING', format: 'TV' },
    { id: null, title: { romaji: 'Sin id' } }
];

function respuesta(media, ok = true) {
    return vi.fn(async () => ({ ok, json: async () => ({ data: { Page: { media } } }) }));
}

function pedido(url, headers = {}) {
    return new Request(url, { headers });
}

describe('populares: datos', () => {
    it('arma la consulta por categoría', () => {
        expect(queryPara('anime')).toContain('type: ANIME');
        expect(queryPara('novelas')).toContain('format_in: [NOVEL]');
        expect(queryPara('manga')).toContain('format_in: [MANGA, ONE_SHOT]');
        expect(queryPara('anime')).toContain('isAdult: false');
    });

    it('convierte al formato que usa la portada', () => {
        const a = aItem(MEDIA[0], 'anime');
        expect(a).toMatchObject({ id: 16498, title: 'Attack on Titan', episodes: 25, chapters: 0 });
        expect(a.images.jpg.large_image_url).toBe('https://s4.anilist.co/a.jpg');
        expect(aItem(MEDIA[1], 'manga')).toMatchObject({ title: 'Solo romaji', episodes: 0 });
        expect(aItem(MEDIA[2], 'anime')).toBeNull();
    });

    it('suma la imagen ancha para la cartelera', () => {
        expect(queryPara('anime')).toContain('bannerImage');
        expect(aItem({ ...MEDIA[0], bannerImage: 'https://s4.anilist.co/banner.jpg' }, 'anime').banner).toBe('https://s4.anilist.co/banner.jpg');
        expect(aItem(MEDIA[1], 'anime').banner).toBe('');
    });

    it('descarta lo que no sirve y devuelve null si AniList falla', async () => {
        expect(await pedirPopulares('anime', { fetchImpl: respuesta(MEDIA) })).toHaveLength(2);
        expect(await pedirPopulares('anime', { fetchImpl: respuesta(MEDIA, false) })).toBeNull();
        expect(await pedirPopulares('anime', { fetchImpl: respuesta([]) })).toBeNull();
        expect(await pedirPopulares('anime', { fetchImpl: vi.fn(async () => { throw new Error('red'); }) })).toBeNull();
    });
});

describe('populares: respuesta', () => {
    it('sirve la ruta /api/populares', () => {
        expect(config.path).toBe('/api/populares');
    });

    it('responde con caché larga en la CDN', async () => {
        const res = await populares(pedido('https://mirudoku.netlify.app/api/populares?cat=anime'), {}, { fetchImpl: respuesta(MEDIA) });
        expect(res.status).toBe(200);
        expect(res.headers.get('netlify-cdn-cache-control')).toContain('stale-while-revalidate');
        const json = await res.json();
        expect(json.cat).toBe('anime');
        expect(json.items[0].title).toBe('Attack on Titan');
    });

    it('si AniList falla no guarda el error', async () => {
        const res = await populares(pedido('https://mirudoku.netlify.app/api/populares?cat=manga'), {}, { fetchImpl: respuesta(MEDIA, false) });
        expect(res.status).toBe(502);
        expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('rechaza categorías inventadas y otros sitios', async () => {
        const mala = await populares(pedido('https://mirudoku.netlify.app/api/populares?cat=hentai'), {}, { fetchImpl: respuesta(MEDIA) });
        expect(mala.status).toBe(400);
        const otro = pedido('https://mirudoku.netlify.app/api/populares?cat=anime', { 'sec-fetch-site': 'cross-site', origin: 'https://otro.example' });
        expect(esOtroSitio(otro)).toBe(true);
        expect((await populares(otro, {}, { fetchImpl: respuesta(MEDIA) })).status).toBe(403);
        const propio = pedido('https://mirudoku.netlify.app/api/populares', { 'sec-fetch-site': 'same-origin' });
        expect(esOtroSitio(propio)).toBe(false);
    });
});
