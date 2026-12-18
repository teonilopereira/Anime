/**
 * tests/unit/progreso.test.js
 * js/core/progreso.js: la regla única de progreso que comparten la portada y
 * Mis listas (resumen con la misma unidad que el siguiente paso, índice de
 * UserStore, claves locales y el "+1" con cola de reintentos).
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

const P = () => window.AppProgreso;

beforeAll(async () => {
  await import('../../js/core/progreso.js');
});

describe('resumen', () => {
  it('anime: cuenta episodios y calcula el porcentaje con el total', () => {
    expect(P().resumen('anime', ['s:0|ep:1', 's:0|ep:2', 's:0|ep:3'], 12))
      .toMatchObject({ unit: 'ep', count: 3, total: 12, pct: 25, texto: '3 de 12 episodios marcados' });
  });

  it('manga con capítulos y volúmenes: cuentan los capítulos y no usa el total', () => {
    expect(P().resumen('manga', ['vol:1', 'ch:1', 'ch:2'], 20))
      .toMatchObject({ unit: 'cap', count: 2, total: 0, pct: 0, texto: '2 capítulos marcados' });
  });

  it('novela por volúmenes', () => {
    expect(P().resumen('novelas', ['vol:1', 'vol:2'], 4)).toMatchObject({ unit: 'vol', count: 2, pct: 50 });
  });

  it('sin progreso', () => {
    expect(P().resumen('anime', [], 12)).toMatchObject({ count: 0, pct: 0, texto: 'Sin progreso marcado' });
  });

  it('coincide con nextStep: el siguiente paso es el contado + 1 (sin huecos)', () => {
    const keys = ['s:0|ep:1', 's:0|ep:2'];
    expect(P().nextStep('anime', keys, 12).number).toBe(P().resumen('anime', keys, 12).count + 1);
  });
});

describe('stepText y textos del +1', () => {
  it('mismo texto en todas las pantallas', () => {
    expect(P().stepText(P().nextStep('anime', ['s:0|ep:3'], 12))).toBe('Sigue: Ep. 4 de 12');
    expect(P().stepText(P().nextStep('anime', [], 12))).toBe('Empezar');
    expect(P().stepText(P().nextStep('anime', ['s:0|ep:12'], 12))).toBe('Al día');
    expect(P().plusText('anime')).toBe('+1 visto');
    expect(P().plusText('manga')).toBe('+1 leído');
    expect(P().plusAria('manga', 'Berserk', P().nextStep('manga', [], 0))).toBe('Marcar Vol. 1 de Berserk como leído');
  });
});

describe('claves locales', () => {
  it('localKey sigue el formato de la ficha', () => {
    expect(P().localKey('u1', 'anime', 5, { season: 1, number: 3, unit: 'ep' })).toBe('u:u1|anime:5|s:1|ep:3');
    expect(P().localKey('u1', 'novelas', 7, { unit: 'vol', number: 2 })).toBe('u:u1|novela:7|vol:2');
    expect(P().localKey('u1', 'manga', 9, { unit: 'cap', number: 40 })).toBe('u:u1|manga:9|ch:40');
  });

  it('storeIndex junta las claves de UserStore por obra, sin otras cuentas ni valores vacíos', () => {
    const data = {
      'u:u1|anime:5|s:0|ep:1': '1',
      'u:u1|anime:5|s:0|ep:2': '1',
      'u:u1|novela:7|vol:1': '1',
      'u:u1|manga:9|ch:3': '',
      'u:otro|anime:5|s:0|ep:9': '1',
      'u:u1|item:5|wstatus': 'viendo',
    };
    window.UserStore = { keys: () => Object.keys(data), getItem: (k) => data[k] };
    const idx = P().storeIndex('u1');
    expect(idx.get('anime:5')).toEqual(['s:0|ep:1', 's:0|ep:2']);
    expect(idx.get('novelas:7')).toEqual(['vol:1']);
    expect(idx.has('manga:9')).toBe(false);
    delete window.UserStore;
  });
});

describe('marcar (+1)', () => {
  let store;
  const client = {
    isSignedIn: () => true,
    getCurrentUserSync: () => ({ id: 'acc-1' }),
    setProgress: vi.fn(() => Promise.resolve()),
  };

  beforeEach(() => {
    store = {};
    window.UserStore = { setItem: (k, v) => { store[k] = v; }, getItem: (k) => store[k], keys: () => Object.keys(store) };
    window.getCurrentUserIdSafe = () => 'u1';
    window.addUserPoints = vi.fn();
    window.AppMissions = { track: vi.fn() };
    window.Toast = { success: vi.fn(), warning: vi.fn() };
    window.AppSupabase = client;
    client.setProgress.mockClear();
    localStorage.removeItem('progressSyncQueue');
  });

  it('guarda local, da XP, manda a Supabase y avisa', async () => {
    const step = P().nextStep('anime', ['s:0|ep:1'], 12);
    const res = await P().marcar({ category: 'anime', id: '5' }, step);
    expect(res.synced).toBe(true);
    expect(store['u:u1|anime:5|s:0|ep:2']).toBe('1');
    expect(store['u:u1|item:5|progressTs']).toBeTruthy();
    expect(window.addUserPoints).toHaveBeenCalledWith('u1', 2);
    expect(client.setProgress).toHaveBeenCalledWith({ category: 'anime', itemId: '5', key: 's:0|ep:2', value: true });
    expect(window.Toast.success).toHaveBeenCalledWith('Episodio 2 marcado');
  });

  it('si Supabase falla, queda en la cola con el dueño de la cuenta', async () => {
    client.setProgress.mockImplementationOnce(() => Promise.reject(new Error('red')));
    const step = P().nextStep('manga', ['vol:2'], 10);
    const res = await P().marcar({ category: 'manga', id: '9' }, step);
    expect(res.synced).toBe(false);
    const q = JSON.parse(localStorage.getItem('progressSyncQueue'));
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ category: 'manga', itemId: '9', key: 'vol:3', value: true, owner: 'acc-1' });
    expect(window.Toast.warning).toHaveBeenCalled();
    expect(P().pendingFor(client)).toHaveLength(1);
  });

  it('un paso sin pkey ("Al día") no hace nada', async () => {
    const res = await P().marcar({ category: 'anime', id: '5' }, P().nextStep('anime', ['s:0|ep:12'], 12));
    expect(res.synced).toBe(false);
    expect(client.setProgress).not.toHaveBeenCalled();
    expect(window.addUserPoints).not.toHaveBeenCalled();
  });
});
