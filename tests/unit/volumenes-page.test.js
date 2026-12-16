/**
 * tests/unit/volumenes-page.test.js
 * Tests para js/pages/volumenes.js (volumenes.html).
 *
 * Cubre:
 *  - el tipo no repite la categoría ("Manga · MANGA · 42 vol." → "Manga · 42 vol.")
 *  - en modo volúmenes no cuentan las claves de capítulo (y al revés)
 *  - el progreso se lee de Supabase (UserStore arranca vacío en cada página)
 *  - "Seguir con el volumen N", filtros y salto a un número
 *  - listas largas se pintan de a tandas
 *  - obras sin total en AniList: la lista sale del conteo de MangaDex
 *  - animes en emisión: se cuentan los episodios ya emitidos
 *  - tocar un ítem abre su panel y desde ahí se marca (progress_keys)
 *  - novelas sin total: nunca usa MangaDex (son tomos del manga) y la lista
 *    crece con lo marcado ("¿Por qué tomo vas?")
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.resolve(__dirname, '../../volumenes.html'), 'utf8');
const mainHtml = html.slice(html.indexOf('<main'), html.indexOf('</dialog>') + 9);

async function loadPage(query, client, mdCounts, animeById) {
  vi.resetModules();
  window.resolveMangaDexAggregateCounts = mdCounts;
  window.resolveMangaDexVolumeDetails = undefined;
  window.resolveMangaDexChapterVolumeMap = undefined;
  window.getAnimeById = animeById;
  document.body.innerHTML = mainHtml;
  window.history.replaceState({}, '', '/volumenes.html?' + query);
  window.AppSupabase = client || null;
  window.AppSupabaseReady = Promise.resolve(client || null);
  window.UserStore = { keys: () => [], getItem: () => null };
  window.getCurrentUserId = () => (client ? 'teo' : 'Invitado');
  await import('../../js/pages/volumenes.js');
  // deja correr las promesas de Supabase
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  return window.VolumenesPage;
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

describe('helpers', () => {
  beforeEach(async () => { await loadPage(''); });

  it('cleanTipo saca la categoría repetida', () => {
    const P = window.VolumenesPage;
    expect(P.cleanTipo('manga', 'MANGA · 42 vol.')).toBe('Manga · 42 vol.');
    expect(P.cleanTipo('manga', 'One shot · 1 vol.')).toBe('Manga · One shot · 1 vol.');
    expect(P.cleanTipo('novelas', 'Novela · 12 vol.')).toBe('Novela · 12 vol.');
    expect(P.cleanTipo('anime', '')).toBe('Anime');
  });

  it('doneFromKeys separa vol: de ch:', () => {
    const P = window.VolumenesPage;
    const keys = ['u:teo|manga:7|ch:5', 'u:teo|manga:7|vol:2', 'u:otro|manga:7|vol:3', 'u:teo|manga:77|vol:4'];
    const get = () => '1';
    expect([...P.doneFromKeys(keys, get, 'teo', '7', 'manga', 'vol')]).toEqual([2]);
    expect([...P.doneFromKeys(keys, get, 'teo', '7', 'manga', 'ch')]).toEqual([5]);
  });

  it('doneFromRows lee vol: en manga y s:|ep: en anime', () => {
    const P = window.VolumenesPage;
    const rows = [{ pkey: 'vol:3', value: 1 }, { pkey: 's:0|ep:4', value: 1 }, { pkey: 'vol:9', value: 0 }];
    expect([...P.doneFromRows(rows, 'manga')]).toEqual([3]);
    expect([...P.doneFromRows(rows, 'anime')]).toEqual([4]);
  });

  it('countDone ignora números fuera de rango y nextUnread da el primero libre', () => {
    const P = window.VolumenesPage;
    const done = new Set([1, 2, 50]);
    expect(P.countDone(10, done, false)).toBe(2);
    expect(P.countDone(10, done, true)).toBe(10);
    expect(P.nextUnread(10, done, false)).toBe(3);
    expect(P.nextUnread(2, new Set([1, 2]), false)).toBe(null);
    expect(P.visibleNumbers(4, new Set([2]), false, 'pendientes')).toEqual([1, 3, 4]);
    expect(P.visibleNumbers(4, new Set([2]), false, 'hechos')).toEqual([2]);
  });

  it('openTotal llega al tomo siguiente al último marcado', () => {
    const P = window.VolumenesPage;
    expect(P.openTotal(new Set())).toBe(1);
    expect(P.openTotal(new Set([1, 2, 5]))).toBe(6);
  });

  it('progressKey, pendingUpTo y modeFromCounts', () => {
    const P = window.VolumenesPage;
    expect(P.progressKey('manga', 3)).toBe('vol:3');
    expect(P.progressKey('anime', 3)).toBe('s:0|ep:3');
    expect(P.pendingUpTo(5, new Set([2, 4]))).toEqual([1, 3, 5]);
    expect(P.modeFromCounts({ volumes: 12, chapters: 110 })).toEqual({ prefix: 'VOL', total: 12 });
    expect(P.modeFromCounts({ volumes: 0, chapters: 87 })).toEqual({ prefix: 'CH', total: 87 });
    expect(P.modeFromCounts(null)).toBe(null);
    expect(P.airedFromAnime({ episodes: 24 })).toEqual({ total: 24, source: '' });
    expect(P.airedFromAnime({ episodes: null, nextAiringEpisode: { episode: 8 } })).toEqual({ total: 7, source: 'aired' });
    expect(P.airedFromAnime({ episodes: null, nextAiringEpisode: { episode: 1 } })).toBe(null);
    expect(P.airedFromAnime(null)).toBe(null);
  });

  it('cleanEpisodeTitle', () => {
    const P = window.VolumenesPage;
    expect(P.cleanEpisodeTitle('Episode 3 - El regreso')).toBe('El regreso');
    expect(P.cleanEpisodeTitle('Episode 3')).toBe('');
  });
});

describe('página', () => {
  it('muestra el progreso guardado en Supabase y el botón para seguir', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: vi.fn(async () => [{ pkey: 'vol:1', value: 1 }, { pkey: 'vol:2', value: 1 }]),
      loadItemStates: vi.fn(async () => []),
    };
    await loadPage('cat=manga&id=30002&nombre=Berserk&total=42&prefix=VOL&estado=RELEASING&tipo=MANGA%20%C2%B7%2042%20vol.', client);

    expect(client.loadProgress).toHaveBeenCalledWith('manga', '30002');
    expect($('[data-hero-tipo]').textContent).toBe('Manga · 42 vol.');
    expect($('[data-dv2]').textContent).toBe('2/42');
    expect($('[data-dv3]').textContent).toBe('5%');
    expect($('[data-next]').hidden).toBe(false);
    expect($('[data-next]').textContent).toBe('Seguir con el volumen 3');
    expect($$('.vols-tile').length).toBe(42);
    expect($$('.vols-tile.is-done').length).toBe(2);
    expect($('#vols-3 .vols-item').classList.contains('is-next')).toBe(true);
    expect($('[data-hint]').textContent).toContain('Tocá un volumen');
  });

  it('filtra pendientes y leídos', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [{ pkey: 'vol:1', value: 1 }],
      loadItemStates: async () => [],
    };
    await loadPage('cat=manga&id=1&nombre=X&total=5&prefix=VOL', client);
    $('[data-filter="hechos"]').click();
    expect($$('.vols-cell').map((li) => li.id)).toEqual(['vols-1']);
    expect($('[data-filter="hechos"]').getAttribute('aria-pressed')).toBe('true');
    $('[data-filter="pendientes"]').click();
    expect($$('.vols-item').length).toBe(4);
  });

  it('invitado: pide ingresar y no inventa progreso', async () => {
    await loadPage('cat=manga&id=1&nombre=X&total=5&prefix=VOL', null);
    expect($('[data-dv2]').textContent).toBe('0/5');
    expect($('[data-next]').textContent).toBe('Empezar por el volumen 1');
    expect($('[data-hint]').textContent).toContain('Ingresá');
  });

  it('lista larga de capítulos: de a tandas, "Mostrar más" y salto', async () => {
    await loadPage('cat=manga&id=9&nombre=Largo&total=1100&prefix=CH', null);
    expect($$('.vols-line').length).toBe(60);
    expect($('[data-more]').hidden).toBe(false);
    expect($('[data-jump]').hidden).toBe(false);
    $('[data-more]').click();
    expect($$('.vols-line').length).toBe(120);
    expect(window.VolumenesPage.goTo(900)).toBe(true);
    expect($('#vols-900')).not.toBeNull();
    expect(window.VolumenesPage.goTo(5000)).toBe(false);
  });

  it('todo marcado como visto: completado', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [],
      loadItemStates: async () => [{ item_id: '21', viewed: true }],
    };
    await loadPage('cat=anime&id=21&nombre=Y&total=12&prefix=EP', client);
    expect($('[data-dv2]').textContent).toBe('12/12');
    expect($('[data-complete]').hidden).toBe(false);
    expect($('[data-next]').hidden).toBe(true);
    expect($$('.vols-line.is-done').length).toBe(12);
  });

  it('sin total en AniList: arma la lista con el conteo de MangaDex', async () => {
    const md = vi.fn(async () => ({ volumes: 0, chapters: 87 }));
    await loadPage('cat=manga&id=55&nombre=Nuevo&total=0&prefix=CH&estado=RELEASING', null, md);
    expect(md).toHaveBeenCalled();
    expect($('[data-caps-empty]').hidden).toBe(true);
    expect($('[data-dv1]').textContent).toBe('87');
    expect($('[data-dl1]').textContent).toContain('MangaDex');
    expect($$('.vols-line').length).toBe(60);
  });

  it('sin total y MangaDex tampoco sabe: lo dice', async () => {
    await loadPage('cat=manga&id=56&nombre=Nada&total=0&prefix=CH&estado=RELEASING', null, async () => null);
    expect($('[data-caps-empty]').hidden).toBe(false);
    expect($('[data-caps-empty]').textContent).toContain('MangaDex');
    expect($$('.vols-cell').length).toBe(0);
  });

  it('anime en emisión sin total: muestra los episodios ya emitidos', async () => {
    const anime = vi.fn(async () => ({ id: 77, episodes: null, nextAiringEpisode: { episode: 9 }, streamingEpisodes: [] }));
    await loadPage('cat=anime&id=77&nombre=EnEmision&total=0&prefix=EP&estado=RELEASING', null, undefined, anime);
    expect(anime).toHaveBeenCalled();
    expect($('[data-caps-empty]').hidden).toBe(true);
    expect($('[data-dv1]').textContent).toBe('8');
    expect($('[data-dl1]').textContent).toContain('emitidos');
    expect($$('.vols-cell').length).toBe(8);
  });

  it('anime en emisión que todavía no estrenó: lo dice', async () => {
    const anime = vi.fn(async () => ({ id: 78, episodes: null, nextAiringEpisode: { episode: 1 } }));
    await loadPage('cat=anime&id=78&nombre=Estreno&total=0&prefix=EP&estado=RELEASING', null, undefined, anime);
    expect($('[data-caps-empty]').hidden).toBe(false);
    expect($('[data-caps-empty]').textContent).toContain('AniList');
    expect($$('.vols-cell').length).toBe(0);
  });

  it('tocar un volumen abre el panel y lo marca en Supabase', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [],
      loadItemStates: async () => [],
      setProgress: vi.fn(async () => {}),
    };
    await loadPage('cat=manga&id=7&nombre=X&total=5&prefix=VOL', client);
    $('#vols-2 [data-open]').click();
    const dlg = $('[data-dialog]');
    expect(dlg.hasAttribute('open')).toBe(true);
    expect(dlg.querySelector('#volsDlgTitle').textContent).toBe('Volumen 2');
    dlg.querySelector('[data-mark="one"]').click();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect(client.setProgress).toHaveBeenCalledWith({ category: 'manga', itemId: '7', key: 'vol:2', value: true });
    expect($('#vols-2 .vols-item').classList.contains('is-done')).toBe(true);
    expect($('[data-dv2]').textContent).toBe('1/5');
    expect(dlg.querySelector('[data-mark="one"]').textContent).toBe('Desmarcar');
  });

  it('"Marcar del 1 al N" guarda solo los pendientes', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [{ pkey: 's:0|ep:2', value: 1 }],
      loadItemStates: async () => [],
      setProgress: vi.fn(async () => {}),
    };
    await loadPage('cat=anime&id=21&nombre=Y&total=12&prefix=EP', client);
    window.VolumenesPage.openItem(4);
    $('[data-dialog] [data-mark="upto"]').click();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    const keys = client.setProgress.mock.calls.map((c) => c[0].key).sort();
    expect(keys).toEqual(['s:0|ep:1', 's:0|ep:3', 's:0|ep:4']);
    expect($('[data-dv2]').textContent).toBe('4/12');
  });

  it('si falla el guardado vuelve atrás la marca', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [],
      loadItemStates: async () => [],
      setProgress: vi.fn(async () => { throw new Error('offline'); }),
    };
    await loadPage('cat=manga&id=7&nombre=X&total=5&prefix=VOL', client);
    window.VolumenesPage.openItem(1);
    $('[data-dialog] [data-mark="one"]').click();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect($('#vols-1 .vols-item').classList.contains('is-done')).toBe(false);
    expect($('[data-dlg-status]').textContent).toContain('No se pudo guardar');
  });

  it('invitado: el panel pide ingresar y no ofrece marcar', async () => {
    await loadPage('cat=manga&id=1&nombre=X&total=5&prefix=VOL', null);
    window.VolumenesPage.openItem(3);
    const dlg = $('[data-dialog]');
    expect(dlg.querySelector('[data-mark]')).toBeNull();
    expect(dlg.textContent).toContain('Ingresá');
    dlg.querySelector('[data-close]').click();
    expect(dlg.hasAttribute('open')).toBe(false);
  });
});

describe('novelas sin total', () => {
  it('no usa MangaDex y arma la lista con lo marcado', async () => {
    const md = vi.fn(async () => ({ volumes: 12, chapters: 64 }));
    const client = {
      isSignedIn: () => true,
      loadProgress: vi.fn(async () => [{ pkey: 'vol:1', value: 1 }, { pkey: 'vol:2', value: 1 }]),
      loadItemStates: async () => [],
    };
    // Enlace viejo: la card mandaba prefix=CH cuando AniList no daba tomos.
    await loadPage('cat=novelas&id=85737&nombre=ReZero&total=0&prefix=CH&estado=RELEASING', client, md);
    expect(md).not.toHaveBeenCalled();
    expect($('[data-dl1]').textContent).toBe('Volúmenes');
    expect($('[data-dv1]').textContent).toBe('En emisión (sin total)');
    expect($('[data-dv2]').textContent).toBe('2');
    expect($('[data-dv3]').textContent).toBe('—');
    expect($$('.vols-tile').length).toBe(3);
    expect($('[data-next]').textContent).toBe('Seguir con el volumen 3');
    expect($('[data-open-form]').hidden).toBe(false);
    expect($('[data-caps-empty]').hidden).toBe(true);
  });

  it('"¿Por qué tomo vas?" marca del 1 al N y la lista crece', async () => {
    const client = {
      isSignedIn: () => true,
      loadProgress: async () => [{ pkey: 'vol:2', value: 1 }],
      loadItemStates: async () => [],
      setProgress: vi.fn(async () => {}),
    };
    await loadPage('cat=novelas&id=9&nombre=N&total=0&prefix=VOL', client);
    $('[data-open-input]').value = '4';
    $('[data-open-form]').dispatchEvent(new Event('submit', { cancelable: true }));
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    const keys = client.setProgress.mock.calls.map((c) => c[0].key).sort();
    expect(keys).toEqual(['vol:1', 'vol:3', 'vol:4']);
    expect(client.setProgress.mock.calls[0][0].category).toBe('novelas');
    expect($('[data-dv2]').textContent).toBe('4');
    expect($$('.vols-tile').length).toBe(5);
    expect($('[data-open-status]').textContent).toContain('del 1 al 4');
  });

  it('invitado: pide ingresar y no guarda', async () => {
    await loadPage('cat=novelas&id=10&nombre=N&total=0&prefix=VOL');
    $('[data-open-input]').value = '3';
    $('[data-open-form]').dispatchEvent(new Event('submit', { cancelable: true }));
    expect($('[data-open-status]').textContent).toContain('Ingresá');
  });

  it('novela con total: la lista normal, sin el formulario', async () => {
    await loadPage('cat=novelas&id=11&nombre=N&total=18&prefix=VOL', null);
    expect($$('.vols-tile').length).toBe(18);
    expect($('[data-open-form]').hidden).toBe(true);
  });
});
