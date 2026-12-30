/**
 * tests/unit/guest-store.test.js
 * Tests para js/core/guest-store.js → window.GuestStore
 *
 * Cubre:
 *  - lo que marca el invitado se guarda en el navegador y vuelve al recargar
 *  - las claves de una cuenta nunca se guardan en el navegador
 *  - items(): agrupa estado, ficha y episodios/tomos por título
 *  - migrate(): fusiona con lo que la cuenta ya tenía, sube las marcas y
 *    borra del navegador solo lo que subió bien
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

const LS_KEY = 'mirudoku:invitado:v1';
let uid = 'Invitado';

beforeAll(async () => {
  localStorage.clear();
  localStorage.setItem(LS_KEY, JSON.stringify({
    'u:Invitado|item:7|fav': '1',
    'u:otro|item:9|fav': '1'
  }));
  window.getCurrentUserId = () => uid;
  await import('../../js/core/user-store.js');
  await import('../../js/core/guest-store.js');
});

beforeEach(() => {
  uid = 'Invitado';
  window.Toast = undefined;
});

const G = () => window.GuestStore;
const S = () => window.UserStore;

describe('guardar en el navegador', () => {
  it('al cargar devuelve a UserStore solo las claves del invitado', () => {
    expect(S().getItem('u:Invitado|item:7|fav')).toBe('1');
    expect(S().getItem('u:otro|item:9|fav')).toBeNull();
  });

  it('lo que marca el invitado queda en localStorage', () => {
    S().setItem('u:Invitado|item:42|viewed', '1');
    S().setItem('u:Invitado|anime:42|s:0|ep:3', '1');
    G()._flush();
    const data = JSON.parse(localStorage.getItem(LS_KEY));
    expect(data['u:Invitado|item:42|viewed']).toBe('1');
    expect(data['u:Invitado|anime:42|s:0|ep:3']).toBe('1');
  });

  it('desmarcar lo saca del navegador', () => {
    S().removeItem('u:Invitado|anime:42|s:0|ep:3');
    G()._flush();
    expect(JSON.parse(localStorage.getItem(LS_KEY))['u:Invitado|anime:42|s:0|ep:3']).toBeUndefined();
  });

  it('las claves de una cuenta no se guardan', () => {
    S().setItem('u:abc|item:1|fav', '1');
    G()._flush();
    expect(JSON.parse(localStorage.getItem(LS_KEY))['u:abc|item:1|fav']).toBeUndefined();
  });
});

describe('items()', () => {
  it('agrupa estado, ficha y progreso por título', () => {
    S().setItem('u:Invitado|item:42|wstatus', 'viendo');
    S().setItem('u:Invitado|itemMeta:42', JSON.stringify({ id: '42', titulo: 'Frieren', __category: 'anime', total: 28 }));
    S().setItem('u:Invitado|novela:99|vol:2', '1');
    G()._flush();
    const porId = Object.fromEntries(G().items().map((it) => [it.itemId, it]));
    expect(porId['42']).toMatchObject({ category: 'anime', viewed: true, watchStatus: 'viendo' });
    expect(porId['42'].meta.titulo).toBe('Frieren');
    expect(porId['99']).toMatchObject({ category: 'novelas', progressKeys: ['vol:2'] });
    expect(G().hasData()).toBe(true);
  });
});

describe('migrate()', () => {
  it('fusiona con la cuenta, sube las marcas y limpia lo subido', async () => {
    uid = 'cuenta-1';
    S().setItem('u:Invitado|anime:42|s:0|ep:1', '1');
    G()._flush();
    const client = {
      isSignedIn: () => true,
      loadItemStates: vi.fn(async () => [{ item_id: '42', fav: true, viewed: false, watch_status: 'pausado' }]),
      saveItemState: vi.fn(async (args) => {
        if (args.itemId === '7') throw new Error('falla de red');
      }),
      setProgressBulk: vi.fn(async () => {})
    };
    const res = await G().migrate(client);

    const save42 = client.saveItemState.mock.calls.find((c) => c[0].itemId === '42')[0];
    // fav de la cuenta se conserva, viewed del invitado se suma y el estado
    // de la cuenta gana sobre el del invitado.
    expect(save42).toMatchObject({ category: 'anime', fav: true, viewed: true, watchStatus: 'pausado' });
    expect(client.setProgressBulk).toHaveBeenCalledWith({ category: 'anime', itemId: '42', keys: ['s:0|ep:1'] });
    expect(client.setProgressBulk).toHaveBeenCalledWith({ category: 'novelas', itemId: '99', keys: ['vol:2'] });

    expect(res.ok).toEqual(expect.arrayContaining(['42', '99']));
    expect(res.failed).toEqual(['7']);

    // Lo que subió sale del navegador; lo que falló queda para reintentar.
    G()._flush();
    const data = JSON.parse(localStorage.getItem(LS_KEY));
    expect(data['u:Invitado|item:42|viewed']).toBeUndefined();
    expect(data['u:Invitado|item:7|fav']).toBe('1');
    // Y se ve enseguida con la clave de la cuenta.
    expect(S().getItem('u:cuenta-1|item:42|viewed')).toBe('1');
  });

  it('sin sesión no intenta nada', async () => {
    const client = { isSignedIn: () => false, saveItemState: vi.fn() };
    expect(await G().migrate(client)).toBeNull();
    expect(client.saveItemState).not.toHaveBeenCalled();
  });
});
