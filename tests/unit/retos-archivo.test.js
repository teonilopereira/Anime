/**
 * tests/unit/retos-archivo.test.js
 * Tests para js/pages/retos.js: el anime del día sin repetidos y el archivo.
 *
 * Cubre:
 *  - antes de NO_REPEAT_FROM la elección es la de siempre (el archivo muestra
 *    el mismo anime que se jugó ese día)
 *  - desde NO_REPEAT_FROM ningún anime se repite dentro de NO_REPEAT_DAYS días
 *  - pozo chico: siempre hay respuesta
 *  - el archivo lista los días anteriores, se juega sin EXP y queda marcado
 *  - un reto empezado conserva su anime aunque el pozo cambie
 */
import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';

let uid = 'teo';
let pool = [];

function makePool(n, seed) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = 1000 + i * 37 + (seed || 0);
    out.push({ id, title: 'Anime ' + id, english: '', synonyms: [], format: 'TV', episodes: 12, year: 2020, genres: ['Action'], popularity: 1000 - i, studio: 'Estudio', image: 'img/' + id + '.jpg' });
  }
  return out;
}

function dayPlus(base, n) {
  const p = base.split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2] + n);
  return window.AppMissions.dayStr(d);
}

function rendezvous(list, day) {
  let best = null, bestH = -1;
  list.forEach((m) => {
    const h = window.AppMissions.hash(day + ':' + m.id);
    if (h > bestH) { bestH = h; best = m; }
  });
  return best;
}

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:00'));
  window.getCurrentUserIdSafe = () => uid;
  window.addUserPoints = vi.fn();
  window.Toast = { success: vi.fn() };
  window.getQuizPool = async () => pool;
  pool = makePool(150);
  document.body.innerHTML =
    '<section id="quiz"><span id="quizNumber"></span><span id="quizTries"></span><div id="quizBody"></div></section>';
  window.HTMLElement.prototype.scrollIntoView = function () {};
  await import('../../js/core/missions.js');
  await import('../../js/pages/retos.js');
  await flush();
});

afterEach(() => {
  window.addUserPoints.mockClear();
});

const Q = () => window.AppQuizDaily;

describe('anime del día', () => {
  it('antes del cambio elige igual que siempre', () => {
    const list = makePool(150, 5);
    for (let i = 0; i < 77; i++) {
      const day = dayPlus('2026-09-29', i);
      if (day >= Q().NO_REPEAT_FROM) break;
      expect(Q().answerFor(list, day)).toBe(rendezvous(list, day));
    }
  });

  it('desde el cambio no repite dentro de la ventana', () => {
    const list = makePool(150, 11);
    const last = {};
    for (let i = 0; i < 500; i++) {
      const day = dayPlus(Q().NO_REPEAT_FROM, i);
      const a = Q().answerFor(list, day);
      expect(a).toBeTruthy();
      if (a.id in last) expect(i - last[a.id]).toBeGreaterThan(Q().NO_REPEAT_DAYS);
      last[a.id] = i;
    }
  });

  it('los primeros días después del cambio evitan los que salieron hace poco', () => {
    const list = makePool(150, 3);
    const recent = new Set();
    for (let k = 1; k <= 30; k++) recent.add(Q().answerFor(list, dayPlus(Q().NO_REPEAT_FROM, -k)).id);
    expect(recent.has(Q().answerFor(list, Q().NO_REPEAT_FROM).id)).toBe(false);
  });

  it('con un pozo chico siempre hay respuesta', () => {
    const list = makePool(4, 2);
    for (let i = 0; i < 40; i++) expect(Q().answerFor(list, dayPlus(Q().NO_REPEAT_FROM, i))).toBeTruthy();
  });

  it('es el mismo para todos aunque el pozo venga en otro orden', () => {
    const list = makePool(150, 7);
    const shuffled = list.slice().reverse();
    const day = dayPlus(Q().NO_REPEAT_FROM, 40);
    expect(Q().answerFor(shuffled, day).id).toBe(Q().answerFor(list, day).id);
  });
});

describe('archivo', () => {
  beforeEach(async () => {
    // Vuelve a la lista del archivo antes de cada caso.
    const chip = document.querySelector('[data-qmode="archive"]');
    chip.click();
    const again = document.querySelector('[data-qmode="archive"]');
    if (!document.querySelector('.quiz-archive')) again.click();
    await flush();
  });

  it('lista los días desde el #1 hasta ayer, del más nuevo al más viejo', () => {
    const days = document.querySelectorAll('[data-arch]');
    expect(days.length).toBe(30); // primera tanda
    expect(days[0].getAttribute('data-arch')).toBe('2026-12-19');
    expect(days[0].textContent).toContain('#82');
    document.getElementById('archMore').click();
    document.getElementById('archMore').click();
    const all = document.querySelectorAll('[data-arch]');
    expect(all.length).toBe(82);
    expect(all[all.length - 1].getAttribute('data-arch')).toBe('2026-09-29');
  });

  it('se juega sin EXP y queda marcado en la lista', async () => {
    document.querySelector('[data-arch="2026-10-10"]').click();
    expect(document.getElementById('quizNumber').textContent).toBe('#12');
    for (let i = 0; i < 5; i++) document.getElementById('quizSkip').click();
    const answer = document.querySelector('.quiz-answer');
    expect(answer.getAttribute('href')).toContain('id=' + rendezvous(pool, '2026-10-10').id);
    expect(window.addUserPoints).not.toHaveBeenCalled();
    expect(document.querySelector('.quiz-next').textContent).toContain('no dan EXP');
    document.querySelector('[data-arch-back]').click();
    const btn = document.querySelector('[data-arch="2026-10-10"]');
    expect(btn.classList.contains('is-lost')).toBe(true);
    const hist = JSON.parse(localStorage.getItem('ad:quiz:hist'));
    expect(hist['2026-10-10'].status).toBe('lost');
  });

  it('un reto a medias se retoma donde quedó', () => {
    document.querySelector('[data-arch="2026-11-01"]').click();
    document.getElementById('quizSkip').click();
    document.querySelector('[data-arch-back]').click();
    expect(document.querySelector('[data-arch="2026-11-01"]').classList.contains('is-playing')).toBe(true);
    document.querySelector('[data-arch="2026-11-01"]').click();
    expect(document.getElementById('quizTries').textContent).toBe('Intento 2 de 5');
  });

  it('no toca las estadísticas del reto del día', () => {
    expect(localStorage.getItem('ad:quiz:stats')).toBeNull();
  });
});

describe('reto del día', () => {
  it('conserva su anime aunque el pozo cambie', async () => {
    document.querySelector('[data-qmode="daily"]').click();
    document.getElementById('quizSkip').click();
    const saved = JSON.parse(localStorage.getItem('ad:quiz:day:2026-12-20'));
    expect(saved.answerId).toBe(Q().answerFor(pool, '2026-12-20').id);
    expect(saved.guesses.length).toBe(1);
  });
});
