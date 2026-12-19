/**
 * tests/unit/supabase-load-progress.test.js
 * Contrato de AppSupabase.loadAllProgress (api/supabase-client.js).
 *
 * inicio.js ("seguir viendo") y mis-listas.js (orden por actividad) usan
 * row.updated_at si llega; este test fija que la consulta lo pida, que lea
 * por páginas de 1000 (PostgREST corta ahí y una lista importada tiene miles
 * de marcas) y que la función degrade a [] sin sesión o ante error.
 * También cubre setProgressBulk, la escritura en bloque de la importación.
 *
 * El SDK real se reemplaza con vi.mock: no hay red.
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

const calls = { select: [], eq: [], range: [], upsert: [] };
let currentUser = { id: 'user-1' };
let nextResult = { data: [], error: null };
let resultQueue = [];

function makeQuery() {
  const q = {
    select(cols) { calls.select.push(cols); return q; },
    eq(col, val) { calls.eq.push([col, val]); return q; },
    order() { return q; },
    upsert(rows, opts) { calls.upsert.push([rows, opts]); return q; },
    range(from, to) { calls.range.push([from, to]); return q; },
    update() { return q; },
    insert() { return q; },
    maybeSingle() { return q; },
    single() { return q; },
    limit() { return q; },
    then(res, rej) { return Promise.resolve(resultQueue.length ? resultQueue.shift() : nextResult).then(res, rej); },
  };
  return q;
}

vi.mock('../../js/vendor/supabase.esm.js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getUser: () => Promise.resolve({ data: { user: currentUser } }),
      updateUser: () => Promise.resolve({ data: {}, error: null }),
    },
    from: () => makeQuery(),
    rpc: () => Promise.resolve({ data: null, error: null }),
  }),
}));

beforeAll(async () => {
  window.AppConfig = { supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'anon' };
  await import('../../api/supabase-client.js');
  await window.AppSupabaseReady;
});

beforeEach(() => {
  calls.select.length = 0;
  calls.eq.length = 0;
  calls.range.length = 0;
  calls.upsert.length = 0;
  nextResult = { data: [], error: null };
  resultQueue = [];
});

describe('loadAllProgress', () => {
  it('pide updated_at junto con las columnas de progreso', async () => {
    nextResult = {
      data: [{ category: 'anime', item_id: '1', pkey: 's:1|ep:3', value: true, updated_at: '2026-11-01T10:00:00Z' }],
      error: null,
    };
    const rows = await window.AppSupabase.loadAllProgress();
    expect(calls.select[0]).toMatch(/\bupdated_at\b/);
    expect(calls.select[0]).toMatch(/category, item_id, pkey, value/);
    expect(calls.eq).toContainEqual(['user_id', 'user-1']);
    expect(calls.eq).toContainEqual(['value', true]);
    expect(rows[0].updated_at).toBe('2026-11-01T10:00:00Z');
  });

  it('devuelve [] si Supabase responde con error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    nextResult = { data: null, error: { message: 'boom' } };
    await expect(window.AppSupabase.loadAllProgress()).resolves.toEqual([]);
    warn.mockRestore();
  });

  it('lee por páginas de 1000 hasta que una viene incompleta', async () => {
    const page = (n, start) => Array.from({ length: n }, (_, i) => ({ category: 'anime', item_id: String(start + i), pkey: 's:0|ep:1', value: true }));
    resultQueue = [
      { data: page(1000, 0), error: null },
      { data: page(1000, 1000), error: null },
      { data: page(3, 2000), error: null },
    ];
    const rows = await window.AppSupabase.loadAllProgress();
    expect(rows).toHaveLength(2003);
    expect(calls.range).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
});

describe('setProgressBulk', () => {
  it('escribe todas las marcas de un título en tandas de 500', async () => {
    const keys = Array.from({ length: 1200 }, (_, i) => 'ch:' + (i + 1));
    await window.AppSupabase.setProgressBulk({ category: 'manga', itemId: 42, keys });
    expect(calls.upsert).toHaveLength(3);
    expect(calls.upsert.map(([rows]) => rows.length)).toEqual([500, 500, 200]);
    const [rows, opts] = calls.upsert[0];
    expect(opts).toEqual({ onConflict: 'user_id,category,item_id,pkey' });
    expect(rows[0]).toMatchObject({ user_id: 'user-1', category: 'manga', item_id: '42', pkey: 'ch:1', value: true });
  });

  it('propaga el error de Supabase', async () => {
    nextResult = { data: null, error: { message: 'boom' } };
    await expect(window.AppSupabase.setProgressBulk({ category: 'anime', itemId: '1', keys: ['s:0|ep:1'] })).rejects.toMatchObject({ message: 'boom' });
  });
});
