/**
 * tests/unit/supabase-username-unique.test.js
 * api/supabase-client.js (BACKLOG #5, migración 018):
 *   - isUsernameAvailable(nombre) → rpc username_disponible; null si no se sabe
 *   - signUpWithEmail no crea la cuenta si el nombre ya está tomado
 *   - "Database error saving new user" se traduce a un mensaje claro
 * El SDK real se reemplaza con vi.mock: no hay red.
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

let rpcResult = { data: true, error: null };
let signUpResult = { data: { user: null, session: null }, error: null };
const rpc = vi.fn(() => Promise.resolve(rpcResult));
const signUp = vi.fn(() => Promise.resolve(signUpResult));

function makeQuery() {
  const q = {
    select() { return q; },
    eq() { return q; },
    upsert() { return q; },
    update() { return q; },
    maybeSingle() { return q; },
    then(res, rej) { return Promise.resolve({ data: null, error: null }).then(res, rej); },
  };
  return q;
}

vi.mock('../../js/vendor/supabase.esm.js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getUser: () => Promise.resolve({ data: { user: null } }),
      signUp: (...a) => signUp(...a),
      updateUser: () => Promise.resolve({ data: {}, error: null }),
    },
    from: () => makeQuery(),
    rpc: (...a) => rpc(...a),
  }),
}));

beforeAll(async () => {
  window.AppConfig = { supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'anon' };
  await import('../../api/supabase-client.js');
  await window.AppSupabaseReady;
});

beforeEach(() => {
  rpc.mockClear();
  signUp.mockClear();
  rpcResult = { data: true, error: null };
  signUpResult = { data: { user: null, session: null }, error: null };
});

describe('isUsernameAvailable', () => {
  it('pregunta a username_disponible con el nombre limpio', async () => {
    rpcResult = { data: false, error: null };
    await expect(window.AppSupabase.isUsernameAvailable('  Foo ')).resolves.toBe(false);
    expect(rpc).toHaveBeenCalledWith('username_disponible', { p_username: 'Foo' });
  });

  it('devuelve null si la RPC falla (por ejemplo, migración sin aplicar)', async () => {
    rpcResult = { data: null, error: { message: 'function does not exist' } };
    await expect(window.AppSupabase.isUsernameAvailable('foo')).resolves.toBeNull();
  });

  it('sin nombre no llama a Supabase', async () => {
    await expect(window.AppSupabase.isUsernameAvailable('  ')).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('signUpWithEmail y nombres repetidos', () => {
  it('con el nombre tomado no crea la cuenta y lo dice', async () => {
    rpcResult = { data: false, error: null };
    await expect(window.AppSupabase.signUpWithEmail('ana@example.com', 'secreta1', 'foo'))
      .rejects.toThrow('ya está en uso');
    expect(signUp).not.toHaveBeenCalled();
  });

  it('con el nombre libre crea la cuenta', async () => {
    await window.AppSupabase.signUpWithEmail('ana@example.com', 'secreta1', 'Ana');
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it('si no se pudo saber, igual intenta crear la cuenta', async () => {
    rpcResult = { data: null, error: { message: 'offline' } };
    await window.AppSupabase.signUpWithEmail('ana@example.com', 'secreta1', 'Ana');
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it('traduce "Database error saving new user" a un mensaje claro', async () => {
    signUpResult = { data: null, error: new Error('Database error saving new user') };
    await expect(window.AppSupabase.signUpWithEmail('ana@example.com', 'secreta1', 'Ana'))
      .rejects.toThrow('probá con otro');
  });
});
