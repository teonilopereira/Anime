/**
 * tests/unit/supabase-report-comment.test.js
 * api/supabase-client.js → reportComment (migración 021):
 *   - inserta en comment_reports con el usuario y el motivo
 *   - un motivo desconocido se guarda como 'otro'
 *   - si ya lo había reportado (23505) no es error
 *   - cualquier otro error avisa "No se pudo enviar el reporte"
 * El SDK real se reemplaza con vi.mock: no hay red.
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

let insertImpl;
const insert = vi.fn((row) => insertImpl(row));
const from = vi.fn(() => ({ insert, upsert: () => Promise.resolve({ data: null, error: null }) }));

vi.mock('../../js/vendor/supabase.esm.js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }),
      updateUser: () => Promise.resolve({ data: {}, error: null }),
    },
    from: (...a) => from(...a),
    rpc: () => Promise.resolve({ data: null, error: null }),
  }),
}));

let sb;
beforeAll(async () => {
  vi.resetModules();
  window.AppConfig = { supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'anon' };
  await import('../../api/supabase-client.js?t=' + Math.random());
  sb = await window.AppSupabaseReady;
});

beforeEach(() => {
  insert.mockClear();
  from.mockClear();
  insertImpl = () => Promise.resolve({ data: null, error: null });
});

describe('reportComment', () => {
  it('inserta el reporte con el usuario y el motivo', async () => {
    const res = await sb.reportComment('c-1', 'spoiler');
    expect(from).toHaveBeenCalledWith('comment_reports');
    expect(insert).toHaveBeenCalledWith({ comment_id: 'c-1', reporter_id: 'user-1', reason: 'spoiler' });
    expect(res).toEqual({ already: false });
  });

  it('un motivo desconocido se guarda como otro', async () => {
    await sb.reportComment('c-1', 'cualquiera');
    expect(insert.mock.calls[0][0].reason).toBe('otro');
  });

  it('si ya lo había reportado, se toma como enviado', async () => {
    insertImpl = () => Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } });
    await expect(sb.reportComment('c-1', 'spam')).resolves.toEqual({ already: true });
  });

  it('otro error avisa que no se pudo enviar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    insertImpl = () => Promise.resolve({ data: null, error: { code: '42P01', message: 'no existe' } });
    await expect(sb.reportComment('c-1', 'spam')).rejects.toThrow('No se pudo enviar el reporte');
  });
});
