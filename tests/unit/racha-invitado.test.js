/**
 * tests/unit/racha-invitado.test.js
 * La racha sin cuenta en la portada (js/pages/inicio.js + js/core/streak.js):
 *  - sin racha, el invitado no ve el renglón (no se le insiste)
 *  - con racha (la suma el reto del día) se muestra con su próximo paso
 */
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

beforeAll(async () => {
  document.body.innerHTML = '<div id="streakWidget" hidden></div><section id="homeJoin" hidden></section>' +
    '<section id="homeStage" hidden></section>';
  window.getCurrentUserIdSafe = () => 'Invitado';
  window.AppSupabase = null;
  window.AppSupabaseReady = Promise.resolve(null);
  window.AppMissions = { track: vi.fn(), getState: () => ({ signedIn: false, daily: [] }) };
  await import('../../js/core/streak.js');
  await import('../../js/pages/inicio.js');
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

describe('racha del invitado en la portada', () => {
  it('sin racha no se muestra', () => {
    window.AppInicio.renderStreakWidget();
    expect(document.getElementById('streakWidget').hidden).toBe(true);
  });

  it('con racha se muestra y dice cómo sumar hoy', () => {
    vi.setSystemTime(new Date('2026-12-30T12:00:00'));
    window.AppStreak.recordActivity('Invitado');
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    window.AppInicio.renderStreakWidget();
    const host = document.getElementById('streakWidget');
    expect(host.hidden).toBe(false);
    expect(host.textContent).toContain('1 día de racha');
    expect(host.textContent).toContain('Jugá el reto de hoy');
    vi.useRealTimers();
  });
});
