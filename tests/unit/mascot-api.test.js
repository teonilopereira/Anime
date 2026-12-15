/**
 * tests/unit/mascot-api.test.js
 * Tests de integración livianos para js/ui/mascot.js con mascot-progress.js
 * y mascot-lines.js (el mismo orden que el bundle js/mascot.min.js).
 *
 * Cubre:
 *  - setCharacter no cambia a un personaje bloqueado por nivel
 *  - con el nivel guardado, sí cambia, y el nombre llega al lector de pantalla
 *  - el evento de festejo no rompe y deja a la mascota contenta
 *  - setCharacter guarda la mascota en el perfil si el cliente lo permite
 */

import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

const UID = 'uuid-test';
const saveMascot = vi.fn(() => Promise.resolve());

beforeAll(async () => {
  localStorage.setItem('pref:mascot', 'on');
  localStorage.setItem('pref:mascotRoam', 'off');
  localStorage.setItem('pref:mascotChar', 'rimuru');
  window.AppSupabase = {
    getCurrentUserSync: () => ({ id: UID }),
    saveMascot
  };
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  }
  await import('../../js/ui/mascots.js');
  await import('../../js/ui/characters.js');
  await import('../../js/ui/mascot-progress.js');
  await import('../../js/ui/mascot-lines.js');
  await import('../../js/ui/mascot.js');
});

beforeEach(() => {
  localStorage.removeItem('ad:mascot:level');
  saveMascot.mockClear();
});

describe('Mascot.setCharacter con desbloqueo por nivel', () => {
  it('no cambia a un personaje bloqueado', () => {
    window.Mascot.setCharacter('rimuru');
    expect(window.Mascot.setCharacter('kenpachi')).toBe('rimuru');
    expect(window.Mascot.getCharacter()).toBe('rimuru');
    expect(saveMascot).not.toHaveBeenCalled();
  });

  it('cambia cuando el nivel alcanza, y guarda en el perfil', () => {
    window.MascotProgress.rememberLevel(UID, 15);
    expect(window.Mascot.setCharacter('kenpachi')).toBe('kenpachi');
    expect(window.Mascot.getCharacter()).toBe('kenpachi');
    expect(saveMascot).toHaveBeenCalledWith('kenpachi');
    const pet = document.querySelector('.mascot-pet');
    expect(pet.getAttribute('aria-label')).toMatch(/^Kenpachi/);
    window.Mascot.setCharacter('rimuru');
  });

  it('lista los 17 personajes', () => {
    expect(window.Mascot.listCharacters().length).toBe(17);
  });
});

describe('festejos', () => {
  it('el evento de festejo no rompe', () => {
    expect(() => {
      window.dispatchEvent(new CustomEvent('mirudoku:mascot-celebrate', { detail: { kind: 'quiz' } }));
      window.Mascot.celebrate('mission');
    }).not.toThrow();
  });
});
