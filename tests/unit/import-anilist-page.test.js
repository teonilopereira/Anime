/**
 * tests/unit/import-anilist-page.test.js
 * La página importar.html con js/pages/import-anilist.js, en jsdom.
 *
 * AniList se reemplaza con un fetch falso y Supabase con un cliente falso:
 *  - Sin cuenta: se ve la vista previa y el botón lleva a crear cuenta
 *    volviendo a importar.html?u=<usuario>.
 *  - Con cuenta: la vista previa separa nuevos / iguales / distintos, la
 *    elección cambia cuántos títulos se escriben y el botón importa.
 *  - Usuario inexistente: aviso claro, sin vista previa.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const HTML = fs.readFileSync(path.resolve(__dirname, '../../importar.html'), 'utf8');
const MAIN = HTML.match(/<main[\s\S]*<\/main>/)[0];

function media(id, extra = {}) {
  return {
    id, idMal: id, type: 'ANIME', format: 'TV', episodes: 12, chapters: null, volumes: null,
    title: { userPreferred: 'Obra ' + id }, coverImage: { medium: 'https://s4.anilist.co/' + id + '.jpg' }, genres: ['Action'], ...extra
  };
}

function anilistFetch({ existe = true } = {}) {
  return vi.fn((url, init) => {
    const { type } = JSON.parse(init.body).variables;
    if (!existe) {
      return Promise.resolve({ ok: false, status: 404, headers: { get: () => null }, json: () => Promise.resolve({ errors: [{ message: 'User not found', status: 404 }] }) });
    }
    const entries = type === 'ANIME'
      ? [
        { status: 'CURRENT', progress: 3, progressVolumes: 0, media: media(1) },
        { status: 'COMPLETED', progress: 12, progressVolumes: 0, media: media(2) },
        { status: 'PLANNING', progress: 0, progressVolumes: 0, media: media(4) }
      ]
      : [{ status: 'PLANNING', progress: 0, progressVolumes: 0, media: media(3, { type: 'MANGA', format: 'NOVEL' }) }];
    const body = { data: { MediaListCollection: { hasNextChunk: false, user: { name: 'Kenji_22' }, lists: [{ isCustomList: false, entries }] } } };
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve(body) });
  });
}

async function mountPage(search = '') {
  document.body.innerHTML = MAIN;
  window.history.replaceState(null, '', '/importar.html' + search);
  vi.resetModules();
  await import('../../js/pages/import-anilist.js?t=' + Math.random());
}

const flush = () => new Promise((r) => setTimeout(r, 0));
async function until(fn) {
  for (let i = 0; i < 50; i++) {
    if (fn()) return;
    await flush();
  }
  throw new Error('timeout');
}

afterEach(() => {
  delete window.getCurrentUser;
  delete window.waitForSupabase;
  vi.unstubAllGlobals();
});

describe('importar.html', () => {
  it('sin cuenta: vista previa y botón para crear cuenta que vuelve con el usuario', async () => {
    vi.stubGlobal('fetch', anilistFetch());
    window.getCurrentUser = () => Promise.resolve(null);
    await mountPage();

    document.getElementById('alUser').value = '@kenji_22';
    document.getElementById('alForm').dispatchEvent(new Event('submit', { cancelable: true }));
    const preview = document.getElementById('alPreview');
    await until(() => !preview.hidden);

    expect(preview.querySelector('.imp-card-title').textContent).toContain('Kenji_22');
    expect([...preview.querySelectorAll('.imp-stat-num')].map((n) => n.textContent)).toEqual(['3', '0', '1']);
    const crear = preview.querySelector('a.imp-btn--primary');
    expect(crear.getAttribute('href')).toBe('Login.html?modo=registro&return=' + encodeURIComponent('importar.html?u=Kenji_22'));
    expect(preview.querySelector('#alImportar')).toBeNull();
    expect(window.location.search).toBe('?u=Kenji_22');
  });

  it('usuario inexistente: aviso y sin vista previa', async () => {
    vi.stubGlobal('fetch', anilistFetch({ existe: false }));
    window.getCurrentUser = () => Promise.resolve(null);
    await mountPage('?u=nadie_xyz');

    const status = document.getElementById('alStatus');
    await until(() => /No encontramos/.test(status.textContent));
    expect(status.textContent).toContain('nadie_xyz');
    expect(status.className).toContain('imp-status--error');
    expect(document.getElementById('alPreview').hidden).toBe(true);
  });

  it('texto que no es un usuario: pide el usuario sin llamar a AniList', async () => {
    const fetchMock = anilistFetch();
    vi.stubGlobal('fetch', fetchMock);
    window.getCurrentUser = () => Promise.resolve(null);
    await mountPage();

    document.getElementById('alUser').value = 'hola mundo';
    document.getElementById('alForm').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.getElementById('alStatus').textContent).toMatch(/usuario de AniList/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con cuenta: compara con la biblioteca, respeta la elección e importa', async () => {
    vi.stubGlobal('fetch', anilistFetch());
    const client = {
      saveItemState: vi.fn(() => Promise.resolve()),
      setProgressBulk: vi.fn(() => Promise.resolve()),
      setProgress: vi.fn(() => Promise.resolve()),
      // Obra 1: igual (viendo, ep 3). Obra 2: viendo ep 5 → distinta. Obras 3 y 4: nuevas.
      loadItemStates: vi.fn(() => Promise.resolve([
        { item_id: '1', fav: 0, viewed: 0, watch_status: 'viendo' },
        { item_id: '2', fav: 1, viewed: 0, watch_status: 'viendo' }
      ])),
      loadAllProgress: vi.fn(() => Promise.resolve([
        ...[1, 2, 3].map((n) => ({ item_id: '1', pkey: 's:0|ep:' + n })),
        ...[1, 2, 3, 4, 5].map((n) => ({ item_id: '2', pkey: 's:0|ep:' + n }))
      ])),
      getCurrentUserSync: () => ({ id: 'u1' })
    };
    window.getCurrentUser = () => Promise.resolve({ id: 'u1' });
    window.waitForSupabase = () => Promise.resolve(client);
    await mountPage('?u=Kenji_22');

    const preview = document.getElementById('alPreview');
    await until(() => !preview.hidden);
    const summary = preview.querySelector('.imp-summary').textContent;
    expect(summary).toMatch(/2\s+nuevos/);
    expect(summary).toMatch(/1\s+ya están igual/);
    expect(summary).toMatch(/1\s+están distinto/);
    expect(preview.querySelector('.imp-diff-title').textContent).toBe('Obra 2');

    const btn = preview.querySelector('#alImportar');
    expect(btn.textContent).toBe('Importar 2 títulos');
    const anilist = preview.querySelector('input[value="anilist"]');
    anilist.checked = true;
    anilist.dispatchEvent(new Event('change'));
    expect(btn.textContent).toBe('Importar 3 títulos');

    btn.click();
    const result = document.getElementById('alResult');
    await until(() => !result.hidden);
    expect(result.textContent).toContain('Listo: 3 títulos en tu biblioteca');
    expect(client.saveItemState).toHaveBeenCalledTimes(3);
    // La obra 2 conserva su favorito y suma del episodio 6 al 12.
    expect(client.saveItemState).toHaveBeenCalledWith(expect.objectContaining({ itemId: '2', fav: true, viewed: true, watchStatus: '' }));
    const bulk2 = client.setProgressBulk.mock.calls.find(([a]) => a.itemId === '2')[0];
    expect(bulk2.keys[0]).toBe('s:0|ep:6');
    expect(bulk2.keys).toHaveLength(7);
    expect(client.saveItemState.mock.calls.some(([a]) => a.itemId === '1')).toBe(false);
  });
});
