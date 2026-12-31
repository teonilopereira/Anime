/**
 * tests/unit/resumen-anual.test.js
 * Tests para js/pages/resumen.js (resumen.html) y js/pages/home-resumen.js.
 *
 * Cubre:
 *  - qué año se resume (enero muestra el que terminó, ?anio= elige otro)
 *  - solo cuentan las marcas del año, separadas en episodios, capítulos y tomos
 *  - lo importado con Traé tu lista (marcas con el mismo instante) no cuenta,
 *    ni el estado guardado en esa importación
 *  - título del año, género del año (sin "TV / 12 eps") y mes más activo
 *  - la página pide cuenta sin sesión y pinta el resumen con sesión
 *  - el aviso de la portada solo aparece con sesión y en temporada
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.resolve(__dirname, '../../resumen.html'), 'utf8');
const mainHtml = html.slice(html.indexOf('<header class="page-header"'), html.indexOf('</main>') + 7);

async function cargar(client) {
  vi.resetModules();
  document.body.innerHTML = mainHtml;
  window.history.replaceState({}, '', '/resumen.html?anio=2026');
  window.AppSupabase = client || null;
  window.AppSupabaseReady = Promise.resolve(client || null);
  window.getCurrentUserIdSafe = () => (client ? 'teo' : 'Invitado');
  window.AppStreak = { getStreak: () => ({ best: 12 }) };
  if (!(window.AnimeDestiny && window.AnimeDestiny.Genres)) await import('../../js/core/genres.js');
  await import('../../js/pages/resumen.js');
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  return window.ResumenAnual;
}

const ep = (id, n, at) => ({ category: 'anime', item_id: id, pkey: `s:0|ep:${n}`, updated_at: at });

describe('anioDelResumen', () => {
  let R;
  beforeEach(async () => { R = await cargar(null); });

  it('en enero es el año que terminó y en diciembre el actual', () => {
    expect(R.anioDelResumen(new Date(2027, 0, 3), '')).toBe(2026);
    expect(R.anioDelResumen(new Date(2026, 11, 31), '')).toBe(2026);
    expect(R.anioDelResumen(new Date(2026, 5, 1), '')).toBe(2026);
  });

  it('?anio= elige otro año solo si es válido', () => {
    expect(R.anioDelResumen(new Date(2027, 0, 3), '?anio=2025')).toBe(2025);
    expect(R.anioDelResumen(new Date(2027, 0, 3), '?anio=2030')).toBe(2026);
    expect(R.anioDelResumen(new Date(2027, 0, 3), '?anio=1999')).toBe(2026);
  });
});

describe('calcular', () => {
  let R;
  beforeEach(async () => { R = await cargar(null); });

  it('cuenta solo las marcas del año, por tipo', () => {
    const r = R.calcular({
      year: 2026,
      progress: [
        ep('1', 1, '2026-03-02T22:00:00.100Z'),
        ep('1', 2, '2026-03-03T22:00:00.200Z'),
        ep('1', 3, '2025-12-20T22:00:00.000Z'),
        { category: 'manga', item_id: '9', pkey: 'ch:10', updated_at: '2026-07-10T12:00:00.000Z' },
        { category: 'novelas', item_id: '7', pkey: 'vol:2', updated_at: '2026-07-11T12:00:00.000Z' }
      ],
      states: [],
      streakBest: 5
    });
    expect(r.episodios).toBe(2);
    expect(r.capitulos).toBe(1);
    expect(r.tomos).toBe(1);
    expect(r.horas).toBe(1); // 2 × 24 min
    expect(r.titulos).toBe(3);
    expect(r.rachaRecord).toBe(5);
    expect(r.vacio).toBe(false);
  });

  it('no cuenta lo importado ni el estado guardado al importar', () => {
    const imp = '2026-05-01T10:00:00.000Z';
    const r = R.calcular({
      year: 2026,
      progress: [ep('5', 1, imp), ep('5', 2, imp), ep('5', 3, imp), ep('6', 1, '2026-05-02T10:00:00.000Z')],
      states: [
        { item_id: '5', category: 'anime', viewed: 1, meta: { titulo: 'Importado' }, updated_at: '2026-05-01T10:00:02.000Z' },
        { item_id: '6', category: 'anime', viewed: 1, meta: { titulo: 'Visto a mano' }, updated_at: '2026-05-02T10:00:05.000Z' }
      ]
    });
    expect(r.episodios).toBe(1);
    expect(r.terminados).toBe(1);
    expect(r.titulos).toBe(1);
    expect(r.importadosOmitidos).toBe(1);
    expect(r.tituloAnio.titulo).toBe('Visto a mano');
  });

  it('elige título, género y mes del año', () => {
    const r = R.calcular({
      year: 2026,
      progress: [
        ep('1', 1, '2026-08-01T10:00:00.000Z'), ep('1', 2, '2026-08-02T10:00:00.000Z'), ep('1', 3, '2026-08-03T10:00:00.000Z'),
        ep('2', 1, '2026-02-01T10:00:00.000Z')
      ],
      states: [
        { item_id: '1', category: 'anime', meta: { titulo: 'Frieren', img: 'https://s4.anilist.co/a.jpg', info: 'Adventure|Fantasy' }, updated_at: '2025-01-01T00:00:00Z' },
        { item_id: '2', category: 'anime', meta: { titulo: 'Otro', info: 'Fantasy, Action' }, updated_at: '2025-01-01T00:00:00Z' },
        { item_id: '3', category: 'anime', meta: { titulo: 'Fuera', info: 'TV / 12 eps' }, updated_at: '2026-09-01T00:00:00Z' }
      ]
    });
    expect(r.tituloAnio).toMatchObject({ id: '1', titulo: 'Frieren', marcas: 3 });
    expect(r.genero).toBe('Fantasía');
    expect(r.mesTop).toBe('agosto');
  });

  it('sin nada en el año queda vacío', () => {
    const r = R.calcular({ year: 2026, progress: [ep('1', 1, '2025-02-01T00:00:00Z')], states: [] });
    expect(r.vacio).toBe(true);
  });
});

describe('página', () => {
  it('sin sesión ofrece entrar o crear cuenta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await cargar(null);
    vi.advanceTimersByTime(3000);
    vi.useRealTimers();
    const body = document.getElementById('resumenBody').textContent;
    expect(body).toMatch(/Iniciar sesión/);
    expect(document.getElementById('resumenAnio').textContent).toBe('2026');
  });

  it('con sesión pinta los números y el título del año', async () => {
    const client = {
      isSignedIn: () => true,
      loadAllProgress: async () => [ep('1', 1, '2026-08-01T10:00:00.000Z'), ep('1', 2, '2026-08-02T10:00:00.000Z')],
      loadItemStates: async () => [{ item_id: '1', category: 'anime', meta: { titulo: 'Frieren <b>', img: '' }, updated_at: '2025-01-01T00:00:00Z' }]
    };
    await cargar(client);
    const body = document.getElementById('resumenBody');
    expect(body.querySelector('.resumen-lead').textContent).toContain('@teo');
    expect(body.textContent).toContain('Frieren <b>'); // escapado, no es HTML
    expect(body.querySelector('b')).toBeNull();
    expect(body.textContent).toMatch(/12\s*días de racha récord/);
    expect(body.querySelector('#resumenImagen')).not.toBeNull();
  });
});

describe('aviso en la portada', () => {
  async function portada(client) {
    vi.resetModules();
    document.body.innerHTML = '<a id="homeResumen" hidden><span id="homeResumenAnio"></span></a>';
    window.AppSupabase = client;
    window.AppSupabaseReady = Promise.resolve(client);
    await import('../../js/pages/home-resumen.js');
    return window.HomeResumen;
  }

  it('temporada: diciembre y hasta el 15 de enero', async () => {
    const H = await portada(null);
    expect(H.enTemporada(new Date(2026, 11, 5))).toBe(true);
    expect(H.enTemporada(new Date(2027, 0, 15))).toBe(true);
    expect(H.enTemporada(new Date(2027, 0, 16))).toBe(false);
    expect(H.enTemporada(new Date(2026, 6, 1))).toBe(false);
    expect(H.anio(new Date(2027, 0, 2))).toBe(2026);
  });

  it('sin sesión queda oculto', async () => {
    const H = await portada({ isSignedIn: () => false });
    H.actualizar();
    expect(document.getElementById('homeResumen').hidden).toBe(true);
  });
});

describe('no es un catálogo', () => {
  it('pagination.js no pinta el catálogo en resumen.html', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../js/catalog/pagination.js'), 'utf8');
    const lista = src.match(/if \(\[([^\]]+)\]\.indexOf\(categoria\)/);
    expect(lista && lista[1]).toContain('"resumen"');
    expect(html).toContain('data-page="resumen"');
  });
});
