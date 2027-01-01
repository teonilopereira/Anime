/**
 * tests/unit/streak.test.js
 * Tests para js/core/streak.js → window.AppStreak
 *
 * Cubre:
 *  - recordActivity:  primer día, idempotencia intradía, día consecutivo,
 *                     día de gracia (faltar uno no corta), reinicio tras dos
 *                     días sin actividad, récord histórico
 *  - getStreak:       racha viva vs rota, countedToday, atRisk (segundo día
 *                     sin actividad), daysLeft
 *  - bonusForStreak:  escalado y tope
 *  - invitado:        no rompe ni persiste
 */

import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';

beforeAll(async () => {
  await import('../../js/core/streak.js');
});

const AS = () => window.AppStreak;
const UID = 'user-1';

// Fija el reloj a un día concreto (mediodía local para no rozar límites de día).
function setDay(dateStr) {
  vi.setSystemTime(new Date(dateStr + 'T12:00:00'));
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AppStreak.recordActivity', () => {
  it('arranca la racha en 1 el primer día', () => {
    setDay('2026-01-01');
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(1);
    expect(r.best).toBe(1);
    expect(r.incremented).toBe(true);
    expect(r.isNewRecord).toBe(true);
  });

  it('es idempotente dentro del mismo día', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(1);
    expect(r.incremented).toBe(false);
  });

  it('sube en días consecutivos', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-02');
    AS().recordActivity(UID);
    setDay('2026-01-03');
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(3);
    expect(r.best).toBe(3);
  });

  it('faltar un solo día no corta la racha (día de gracia)', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-02');
    AS().recordActivity(UID); // count = 2
    setDay('2026-01-04'); // faltó el 03
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(3);
    expect(r.best).toBe(3);
    expect(r.incremented).toBe(true);
  });

  it('se reinicia a 1 tras dos días sin actividad y conserva el récord', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-02');
    AS().recordActivity(UID); // count = 2
    setDay('2026-01-05'); // faltaron el 03 y el 04
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(1);
    expect(r.best).toBe(2); // el récord se conserva
    expect(r.isNewRecord).toBe(false);
  });

  it('expone un solo día de gracia', () => {
    expect(AS().GRACE_DAYS).toBe(1);
  });
});

describe('AppStreak.getStreak', () => {
  it('marca countedToday cuando ya se contó hoy', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    const s = AS().getStreak(UID);
    expect(s.count).toBe(1);
    expect(s.countedToday).toBe(true);
    expect(s.atRisk).toBe(false);
  });

  it('ayer activo: racha viva, sin riesgo, quedan hoy o mañana', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-02');
    const s = AS().getStreak(UID);
    expect(s.count).toBe(1);
    expect(s.countedToday).toBe(false);
    expect(s.atRisk).toBe(false);
    expect(s.daysLeft).toBe(2);
  });

  it('marca atRisk recién el segundo día sin actividad', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-03');
    const s = AS().getStreak(UID);
    expect(s.count).toBe(1);
    expect(s.countedToday).toBe(false);
    expect(s.atRisk).toBe(true);
    expect(s.daysLeft).toBe(1);
  });

  it('reporta count 0 cuando la racha ya está rota (dos días o más sin actividad)', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    setDay('2026-01-04');
    const s = AS().getStreak(UID);
    expect(s.count).toBe(0);
    expect(s.atRisk).toBe(false);
    expect(s.daysLeft).toBe(0);
    expect(s.best).toBe(1);
  });
});

describe('AppStreak.bonusForStreak', () => {
  it('no da bonus el primer día', () => {
    expect(AS().bonusForStreak(1)).toBe(0);
    expect(AS().bonusForStreak(0)).toBe(0);
  });

  it('escala con la racha', () => {
    expect(AS().bonusForStreak(2)).toBe(5);
    expect(AS().bonusForStreak(4)).toBe(15);
  });

  it('topa en 50', () => {
    expect(AS().bonusForStreak(100)).toBe(50);
  });
});

describe('AppStreak con invitado', () => {
  it('cuenta en este navegador (la suma el reto del día)', () => {
    setDay('2026-01-01');
    expect(AS().recordActivity('Invitado').count).toBe(1);
    setDay('2026-01-02');
    expect(AS().recordActivity('Invitado').count).toBe(2);
    expect(AS().getStreak('Invitado').count).toBe(2);
  });

  it('una cuenta sin racha en el aparato adopta la del invitado', () => {
    setDay('2026-01-01');
    AS().recordActivity('Invitado');
    setDay('2026-01-02');
    AS().recordActivity('Invitado');
    setDay('2026-01-03');
    const r = AS().recordActivity(UID);
    expect(r.count).toBe(3);
    expect(AS().getStreak('Invitado').count).toBe(0);
  });

  it('una cuenta con racha propia no la cambia por la del invitado', () => {
    setDay('2026-01-01');
    AS().recordActivity(UID);
    AS().recordActivity('Invitado');
    setDay('2026-01-02');
    AS().recordActivity('Invitado');
    expect(AS().recordActivity(UID).count).toBe(2);
  });
});

describe('AppStreak: nombre visible e id de la cuenta', () => {
  afterEach(() => {
    delete window.AppSupabase;
    delete window.getCurrentUserIdSafe;
  });

  it('el nombre visible lee la racha guardada con el id de Supabase', () => {
    setDay('2026-01-01');
    AS().recordActivity('uuid-1');
    setDay('2026-01-02');
    AS().recordActivity('uuid-1');
    window.AppSupabase = { getCurrentUserSync: () => ({ id: 'uuid-1' }) };
    window.getCurrentUserIdSafe = () => 'teo';
    expect(AS().idDeRacha('teo')).toBe('uuid-1');
    expect(AS().getStreak('teo').count).toBe(2);
    expect(AS().idDeRacha('otro')).toBe('otro');
  });
});
