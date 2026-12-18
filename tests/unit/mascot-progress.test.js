/**
 * tests/unit/mascot-progress.test.js
 * Tests para js/ui/mascot-progress.js → window.MascotProgress
 * y js/ui/mascot-lines.js → window.MascotLines
 *
 * Cubre:
 *  - desbloqueo por nivel: libres de arranque, la elegida nunca se bloquea,
 *    rememberLevel no anuncia en la primera lectura ni baja el nivel
 *  - cariño: mimos con tope diario, visita una vez por día, subida de nivel
 *  - duelos: ganador por vida y estadísticas
 *  - frases: cada personaje tiene las suyas y ninguno ajeno dice "Rimuru"
 */

import { beforeAll, beforeEach, describe, it, expect } from 'vitest';

beforeAll(async () => {
  await import('../../js/ui/mascot-progress.js');
  await import('../../js/ui/mascot-lines.js');
});

const MP = () => window.MascotProgress;
const ML = () => window.MascotLines;
const UID = 'uuid-1';

beforeEach(() => {
  localStorage.clear();
});

describe('desbloqueo por nivel', () => {
  it('Rimuru, Hikari y Luna están libres sin nivel', () => {
    ['rimuru', 'hikari', 'luna'].forEach((id) => {
      expect(MP().isUnlocked(id, 0, 'rimuru')).toBe(true);
    });
  });

  it('los demás piden su nivel', () => {
    expect(MP().isUnlocked('kenpachi', 14, 'rimuru')).toBe(false);
    expect(MP().isUnlocked('kenpachi', 15, 'rimuru')).toBe(true);
  });

  it('la mascota que ya tenés elegida nunca queda bloqueada', () => {
    expect(MP().isUnlocked('valkiria', 0, 'valkiria')).toBe(true);
  });

  it('un personaje nuevo sin nivel asignado queda libre', () => {
    expect(MP().unlockLevel('nuevo')).toBe(0);
  });

  it('la primera lectura del nivel no anuncia nada', () => {
    expect(MP().rememberLevel(UID, 9)).toEqual([]);
    expect(MP().knownLevel(UID)).toBe(9);
  });

  it('al subir de nivel devuelve los personajes que se abrieron', () => {
    MP().rememberLevel(UID, 3);
    const abiertos = MP().rememberLevel(UID, 5);
    expect(abiertos.sort()).toEqual(['kitsune', 'nix']);
  });

  it('nunca baja el nivel guardado', () => {
    MP().rememberLevel(UID, 8);
    expect(MP().rememberLevel(UID, 2)).toEqual([]);
    expect(MP().knownLevel(UID)).toBe(8);
  });

  it('el nivel guardado es de una sola cuenta', () => {
    MP().rememberLevel(UID, 8);
    expect(MP().knownLevel('otra')).toBe(0);
    expect(MP().knownLevel(null)).toBe(0);
  });
});

describe('cariño', () => {
  const dia = new Date(2026, 11, 15, 12);

  it('cada mimo suma 1 hasta 8 por día', () => {
    let total = 0;
    for (let i = 0; i < 12; i++) total += MP().addBond('kitsune', 'pat', dia).gained;
    expect(total).toBe(8);
    const otroDia = new Date(2026, 11, 16, 12);
    expect(MP().addBond('kitsune', 'pat', otroDia).gained).toBe(1);
  });

  it('la visita suma una vez por día', () => {
    expect(MP().addBond('luna', 'visit', dia).gained).toBe(3);
    expect(MP().addBond('luna', 'visit', dia).gained).toBe(0);
  });

  it('el cariño es de cada personaje', () => {
    MP().addBond('luna', 'visit', dia);
    expect(MP().bondInfo('luna').points).toBe(3);
    expect(MP().bondInfo('nix').points).toBe(0);
  });

  it('avisa cuando sube de nivel de cariño', () => {
    let subio = false;
    for (let d = 1; d <= 4 && !subio; d++) {
      const fecha = new Date(2026, 0, d, 12);
      MP().addBond('nix', 'visit', fecha);
      for (let i = 0; i < 8; i++) {
        if (MP().addBond('nix', 'pat', fecha).leveledUp) subio = true;
      }
    }
    expect(subio).toBe(true);
    expect(MP().bondInfo('nix').name).toBe('Conocidos');
  });

  it('ganar un duelo suma 5 y cuenta para el mejor cariño', () => {
    for (let i = 0; i < 30; i++) MP().addBond('vampi', 'duel');
    expect(MP().bondInfo('vampi').max).toBe(true);
    expect(MP().bestBondLevel()).toBe(3);
  });
});

describe('duelos', () => {
  it('gana el que tiene más vida, y el que llega a 0 pierde', () => {
    expect(MP().duelWinner(40, 10)).toBe('mascot');
    expect(MP().duelWinner(10, 40)).toBe('rival');
    expect(MP().duelWinner(30, 30)).toBe('draw');
    expect(MP().duelWinner(5, 0)).toBe('mascot');
    expect(MP().duelWinner(0, 5)).toBe('rival');
  });

  it('guarda ganados, perdidos y empates', () => {
    MP().recordDuel('mascot');
    MP().recordDuel('mascot');
    MP().recordDuel('rival');
    MP().recordDuel('draw');
    expect(MP().duelStats()).toEqual({ won: 2, lost: 1, draw: 1 });
  });
});

describe('frases por personaje', () => {
  const ids = ['rimuru', 'ichigo', 'kenpachi', 'hikari', 'luna', 'aurora', 'corvina', 'diablilla',
    'escarlata', 'infernal', 'kazuha', 'kitsune', 'kurenai', 'marea', 'nix', 'valkiria', 'vampi'];

  it('los 17 personajes tienen saludos propios', () => {
    ids.forEach((id) => {
      expect(ML().BY_CHAR[id] && ML().BY_CHAR[id].hi.length, id).toBeGreaterThan(0);
    });
  });

  it('solo Rimuru se presenta como Rimuru o dice "Blop"', () => {
    ids.filter((id) => id !== 'rimuru').forEach((id) => {
      ['hi', 'love', 'win', 'hurt', 'friend', 'lose', 'level'].forEach((g) => {
        ML().linesFor(id, g).forEach((line) => {
          expect(line, id + '.' + g).not.toMatch(/Rimuru|Blop/i);
        });
      });
    });
  });

  it('un personaje sin frases usa las genéricas', () => {
    expect(ML().linesFor('nuevo', 'hi')).toEqual(ML().GENERIC.hi);
    expect(ML().linesFor('kitsune', 'level')).toEqual(ML().GENERIC.level);
  });
});
