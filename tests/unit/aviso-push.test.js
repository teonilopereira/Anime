/**
 * tests/unit/aviso-push.test.js
 * Oferta de avisos de episodios en la ficha (js/detalle/aviso-push.js).
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
let estado = 'off';
const enable = vi.fn(async () => 'on');

beforeAll(async () => {
  window.PushNotifs = { isSupported: () => true, isConfigured: () => true, getState: async () => estado, enable };
  await import('../../js/detalle/aviso-push.js');
});

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<div><div id="epGrid"></div></div>';
  window.AppSupabase = { isSignedIn: () => true };
  estado = 'off';
  enable.mockClear();
  window.AvisoPushFicha._reset();
});

function marcar(detail) {
  document.dispatchEvent(new CustomEvent('detalle-episodio-marcado', { detail }));
}

describe('aviso de episodios en la ficha', () => {
  it('aparece al marcar un episodio de un anime en emisión y activa los avisos', async () => {
    marcar({ itemId: 1, activo: true, enEmision: true });
    await flush();
    const box = document.getElementById('avisoPushFicha');
    expect(box).not.toBeNull();
    box.querySelector('[data-aviso="si"]').click();
    await flush();
    expect(enable).toHaveBeenCalledTimes(1);
    expect(box.textContent).toContain('Listo');
  });

  it('no aparece si el anime terminó, al desmarcar, sin cuenta o con los avisos activos', async () => {
    marcar({ itemId: 1, activo: true, enEmision: false });
    marcar({ itemId: 1, activo: false, enEmision: true });
    await flush();
    expect(document.getElementById('avisoPushFicha')).toBeNull();
    window.AppSupabase = { isSignedIn: () => false };
    marcar({ itemId: 1, activo: true, enEmision: true });
    await flush();
    expect(document.getElementById('avisoPushFicha')).toBeNull();
    window.AppSupabase = { isSignedIn: () => true };
    estado = 'on';
    marcar({ itemId: 1, activo: true, enEmision: true });
    await flush();
    expect(document.getElementById('avisoPushFicha')).toBeNull();
  });

  it('"Ahora no" lo calla por un tiempo', async () => {
    marcar({ itemId: 1, activo: true, enEmision: true });
    await flush();
    document.querySelector('[data-aviso="no"]').click();
    expect(document.getElementById('avisoPushFicha')).toBeNull();
    window.AvisoPushFicha._reset();
    marcar({ itemId: 1, activo: true, enEmision: true });
    await flush();
    expect(document.getElementById('avisoPushFicha')).toBeNull();
  });
});
