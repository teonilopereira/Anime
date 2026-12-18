/**
 * tests/unit/inicio-stage-vacio.test.js
 * Con sesión y nada en curso, "Seguí donde lo dejaste" no desaparece: explica
 * qué va ahí y da el primer paso (antes la portada saltaba directo a los
 * populares y no quedaba claro qué hacer).
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';

const flush = () => new Promise((r) => setTimeout(r, 0));

const client = {
  isSignedIn: () => true,
  getCurrentUser: () => Promise.resolve({ id: 'u1' }),
  getCurrentUserSync: () => ({ id: 'u1' }),
  // Solo un favorito ya visto: nada en curso.
  loadItemStates: vi.fn(() => Promise.resolve([
    { item_id: '1', category: 'anime', fav: true, viewed: true, meta: { titulo: 'Ya vista' } },
  ])),
  loadAllProgress: vi.fn(() => Promise.resolve([])),
  setProgress: vi.fn(() => Promise.resolve()),
};

beforeAll(async () => {
  document.body.innerHTML =
    '<div id="streakWidget" hidden></div><section id="homeJoin" hidden></section>' +
    '<section id="homeStage" hidden></section><section id="homeNovedades" hidden></section>' +
    '<section id="homeReco" hidden><h2 id="homeRecoTitle"></h2><div id="homeRecoTrack"></div></section>';
  window.getCurrentUserIdSafe = () => 'u1';
  window.AppSupabase = client;
  window.AppSupabaseReady = Promise.resolve(client);
  await import('../../js/core/progreso.js');
  await import('../../js/pages/inicio.js');
  await flush(); await flush();
});

describe('home con sesión y nada en curso', () => {
  it('muestra el escenario vacío con el primer paso', () => {
    const stage = document.getElementById('homeStage');
    expect(stage.hidden).toBe(false);
    expect(stage.querySelector('.home-stage-title').textContent).toBe('No tenés nada en curso');
    expect(stage.querySelector('a.home-stage-btn').getAttribute('href')).toBe('anime.html');
    expect(stage.querySelector('a.home-stage-link').getAttribute('href')).toBe('mis-listas.html');
    expect(stage.querySelector('button.home-plus')).toBeNull();
  });
});
