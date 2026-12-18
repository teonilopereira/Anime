/**
 * tests/unit/mis-listas-continuar.test.js
 * "Continuar" en Mis listas con la regla de js/core/progreso.js: el mismo
 * siguiente paso que la portada ("Sigue: Ep. 4 de 12"), enlace a la grilla
 * (#epGrid) y "+1" sin abrir la ficha.
 *
 * mis-listas.js es un script clásico (no módulo): se evalúa en el ámbito
 * global, como en el navegador, para que sus funciones queden accesibles.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const flush = () => new Promise((r) => setTimeout(r, 0));
const store = {};

beforeAll(async () => {
  document.body.innerHTML =
    '<section id="continueSection" hidden><div class="ml-section-head"></div>' +
    '<span id="continueCount"></span><div id="continueRail"></div></section>' +
    '<div id="listsGrid"></div>';
  Object.assign(store, {
    'u:u1|itemMeta:10': JSON.stringify({ id: '10', __category: 'anime', titulo: 'Serie A', img: '', total: 12 }),
    'u:u1|item:10|wstatus': 'viendo',
    'u:u1|anime:10|s:0|ep:1': '1',
    'u:u1|anime:10|s:0|ep:2': '1',
    'u:u1|anime:10|s:0|ep:3': '1',
    // Con progreso y sin estado: también está "en curso", como en la portada.
    'u:u1|itemMeta:20': JSON.stringify({ id: '20', __category: 'manga', titulo: 'Manga B', img: '' }),
    'u:u1|manga:20|vol:1': '1',
    // Visto: no está en curso aunque tenga progreso.
    'u:u1|itemMeta:30': JSON.stringify({ id: '30', __category: 'anime', titulo: 'Terminada', img: '', total: 2 }),
    'u:u1|item:30|viewed': '1',
    'u:u1|anime:30|s:0|ep:1': '1',
  });
  window.UserStore = {
    keys: () => Object.keys(store),
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  window.getCurrentUserId = () => 'u1';
  window.escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.safeUrl = (u) => u || '';
  window.anilistCover = (u) => u || '';
  window.coverSrcsetAttrs = () => '';
  window.AnimeDestiny = { ...(window.AnimeDestiny || {}), Genres: { OFICIALES: [] } };
  window.addUserPoints = vi.fn();
  window.Toast = { success: vi.fn(), warning: vi.fn() };
  window.AppSupabase = {
    isSignedIn: () => true,
    getCurrentUserSync: () => ({ id: 'acc-1' }),
    setProgress: vi.fn(() => Promise.resolve()),
  };
  await import('../../js/core/progreso.js');
  const src = fs.readFileSync(path.resolve(__dirname, '../../js/pages/mis-listas.js'), 'utf8');
  (0, eval)(src);
  globalThis.renderContinue();
});

describe('Mis listas: Continuar', () => {
  it('muestra lo que está en curso con la misma regla que la portada', () => {
    const titles = Array.from(document.querySelectorAll('.ml-cont-title')).map((n) => n.textContent);
    expect(titles.sort()).toEqual(['Manga B', 'Serie A']);
    expect(document.getElementById('continueCount').textContent).toBe('2 en curso');
  });

  it('el siguiente paso y el resumen coinciden con la portada', () => {
    const card = Array.from(document.querySelectorAll('.ml-cont-card'))
      .find((c) => c.querySelector('.ml-cont-title').textContent === 'Serie A');
    expect(card.querySelector('.ml-cont-step').textContent).toBe('Sigue: Ep. 4 de 12');
    expect(card.querySelector('.ml-cont-progress').textContent).toContain('3 de 12 episodios marcados');
    expect(card.querySelector('a.ml-cont-cta').getAttribute('href')).toMatch(/#epGrid$/);
  });

  it('+1 marca el siguiente episodio sin abrir la ficha', async () => {
    const btn = document.querySelector('button.ml-cont-plus[data-plus-id="10"]');
    expect(btn.getAttribute('aria-label')).toBe('Marcar Ep. 4 de 12 de Serie A como visto');
    btn.click();
    await flush();
    expect(store['u:u1|anime:10|s:0|ep:4']).toBe('1');
    expect(window.AppSupabase.setProgress).toHaveBeenCalledWith({ category: 'anime', itemId: '10', key: 's:0|ep:4', value: true });
    const card = document.querySelector('button.ml-cont-plus[data-plus-id="10"]').closest('.ml-cont-card');
    expect(card.querySelector('.ml-cont-step').textContent).toBe('Sigue: Ep. 5 de 12');
  });
});
