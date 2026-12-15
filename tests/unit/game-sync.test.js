/**
 * tests/unit/game-sync.test.js
 * Tests para js/core/game-sync.js → window.AppGameSync
 *
 * Cubre:
 *  - merge: racha (día más nuevo gana, mismo día gana la cuenta más alta,
 *           récord = máximo), misiones (máximo y unión), estadísticas e
 *           historial del reto, progreso de personajes, mejores rachas,
 *           días viejos de misiones que no vuelven, claves ajenas fuera
 *  - collect: solo las claves de juego de ese usuario
 *  - forUpload: recorta el historial del reto
 *  - restore: trae de la cuenta, escribe en el aparato y sube lo combinado;
 *             ante error de red no toca nada
 */

import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';

beforeAll(async () => {
  await import('../../js/core/game-sync.js');
});

const GS = () => window.AppGameSync;
const UID = 'u-1';
const NOW = new Date('2026-12-15T12:00:00');

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  delete window.AppSupabase;
  vi.restoreAllMocks();
});

describe('merge', () => {
  it('racha: gana la copia con el día más nuevo y el récord es el máximo', () => {
    const local = { 'ad:streak:count:u-1': '1', 'ad:streak:day:u-1': '2026-12-15', 'ad:streak:best:u-1': '3' };
    const remote = { 'ad:streak:count:u-1': '9', 'ad:streak:day:u-1': '2026-12-14', 'ad:streak:best:u-1': '12' };
    const out = GS()._merge(local, remote, UID, NOW);
    expect(out['ad:streak:day:u-1']).toBe('2026-12-15');
    expect(out['ad:streak:count:u-1']).toBe('1');
    expect(out['ad:streak:best:u-1']).toBe('12');
  });

  it('racha: un aparato nuevo (sin racha) toma la de la cuenta', () => {
    const remote = { 'ad:streak:count:u-1': '9', 'ad:streak:day:u-1': '2026-12-14', 'ad:streak:best:u-1': '9' };
    const out = GS()._merge({}, remote, UID, NOW);
    expect(out['ad:streak:count:u-1']).toBe('9');
    expect(out['ad:streak:day:u-1']).toBe('2026-12-14');
  });

  it('racha: mismo día gana la cuenta más alta', () => {
    const local = { 'ad:streak:count:u-1': '4', 'ad:streak:day:u-1': '2026-12-15' };
    const remote = { 'ad:streak:count:u-1': '6', 'ad:streak:day:u-1': '2026-12-15' };
    expect(GS()._merge(local, remote, UID, NOW)['ad:streak:count:u-1']).toBe('6');
  });

  it('misiones: máximo de cada contador y unión de las cumplidas', () => {
    const k = 'ad:mis:u-1:d:2026-12-15';
    const local = { [k]: JSON.stringify({ counts: { viewed: 1, quiz_play: 0 }, done: { d_viewed: true } }) };
    const remote = { [k]: JSON.stringify({ counts: { viewed: 0, quiz_play: 1 }, done: { d_quiz: true } }) };
    const out = JSON.parse(GS()._merge(local, remote, UID, NOW)[k]);
    expect(out.counts).toEqual({ viewed: 1, quiz_play: 1 });
    expect(out.done).toEqual({ d_viewed: true, d_quiz: true });
  });

  it('misiones: no vuelven los días que missions.js ya borró', () => {
    const viejo = 'ad:mis:u-1:d:2026-12-01';
    const out = GS()._merge({}, { [viejo]: JSON.stringify({ counts: { viewed: 1 } }) }, UID, NOW);
    expect(out[viejo]).toBeUndefined();
  });

  it('reto: estadísticas de quien jugó más e historial unido', () => {
    const local = {
      'ad:quiz:stats': JSON.stringify({ played: 3, won: 2 }),
      'ad:quiz:hist': JSON.stringify({ '2026-12-14': { status: 'playing', guesses: [1] } })
    };
    const remote = {
      'ad:quiz:stats': JSON.stringify({ played: 5, won: 1 }),
      'ad:quiz:hist': JSON.stringify({
        '2026-12-13': { status: 'won', guesses: [2] },
        '2026-12-14': { status: 'lost', guesses: [1, 2, 3, 4, 5] }
      })
    };
    const out = GS()._merge(local, remote, UID, NOW);
    expect(JSON.parse(out['ad:quiz:stats']).played).toBe(5);
    const h = JSON.parse(out['ad:quiz:hist']);
    expect(Object.keys(h).sort()).toEqual(['2026-12-13', '2026-12-14']);
    expect(h['2026-12-14'].status).toBe('lost');
  });

  it('personajes y mejores rachas de juegos: unión y máximo', () => {
    const local = {
      'ad:charquiz:prog': JSON.stringify({ 5: { got: [1, 2], best: 2 } }),
      'ad:versus:best:normal': '4'
    };
    const remote = {
      'ad:charquiz:prog': JSON.stringify({ 5: { got: [2, 3], best: 5 }, 7: { got: [9], best: 1 } }),
      'ad:versus:best:normal': '7'
    };
    const out = GS()._merge(local, remote, UID, NOW);
    const prog = JSON.parse(out['ad:charquiz:prog']);
    expect(prog[5]).toEqual({ got: [1, 2, 3], best: 5 });
    expect(prog[7]).toEqual({ got: [9], best: 1 });
    expect(out['ad:versus:best:normal']).toBe('7');
  });

  it('descarta claves que no son progreso de juego de este usuario', () => {
    const remote = { 'ad:mis:otro:d:2026-12-15': '{}', 'ad:versus:best:level': 'dificil', theme: 'dark' };
    expect(GS()._merge({}, remote, UID, NOW)).toEqual({});
  });
});

describe('collect y forUpload', () => {
  it('solo junta las claves de juego del usuario', () => {
    localStorage.setItem('ad:streak:count:u-1', '2');
    localStorage.setItem('ad:streak:count:otro', '5');
    localStorage.setItem('ad:mis:u-1:w:2026-12-14', '{}');
    localStorage.setItem('ad:quiz:stats', '{}');
    localStorage.setItem('ad:retos:tab', 'anime');
    expect(Object.keys(GS()._collect(UID)).sort()).toEqual([
      'ad:mis:u-1:w:2026-12-14', 'ad:quiz:stats', 'ad:streak:count:u-1'
    ]);
  });

  it('recorta el historial del reto a los últimos meses', () => {
    const hist = { '2025-01-01': { status: 'won' }, '2026-12-10': { status: 'won' } };
    const out = GS()._forUpload({ 'ad:quiz:hist': JSON.stringify(hist) }, NOW);
    expect(Object.keys(JSON.parse(out['ad:quiz:hist']))).toEqual(['2026-12-10']);
  });
});

function fakeClient({ remote, fail } = {}) {
  const upsert = vi.fn(async () => ({ error: null }));
  const maybeSingle = vi.fn(async () => (fail ? { data: null, error: new Error('red') } : { data: remote ? { data: remote } : null, error: null }));
  const from = vi.fn(() => ({
    select: () => ({ eq: () => ({ maybeSingle }) }),
    upsert
  }));
  window.AppSupabase = { client: { from }, getCurrentUserSync: () => ({ id: UID }) };
  return { from, upsert };
}

describe('restore', () => {
  it('trae la racha de la cuenta y sube lo combinado', async () => {
    localStorage.setItem('ad:quiz:stats', JSON.stringify({ played: 1, won: 1 }));
    const { upsert } = fakeClient({
      remote: { v: 1, keys: { 'ad:streak:count:u-1': '8', 'ad:streak:day:u-1': '2026-12-14', 'ad:streak:best:u-1': '8' } }
    });
    const ok = await GS().restore(UID);
    expect(ok).toBe(true);
    expect(localStorage.getItem('ad:streak:count:u-1')).toBe('8');
    expect(upsert).toHaveBeenCalledTimes(1);
    const fila = upsert.mock.calls[0][0];
    expect(fila.user_id).toBe(UID);
    expect(fila.data.keys['ad:quiz:stats']).toBeDefined();
    expect(fila.data.keys['ad:streak:count:u-1']).toBe('8');
  });

  it('ante un error de red no toca el aparato', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('ad:streak:count:u-2', '3');
    const { upsert } = fakeClient({ fail: true });
    const ok = await GS().restore('u-2');
    expect(ok).toBe(false);
    expect(localStorage.getItem('ad:streak:count:u-2')).toBe('3');
    expect(upsert).not.toHaveBeenCalled();
  });
});
