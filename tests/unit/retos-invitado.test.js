/**
 * tests/unit/retos-invitado.test.js
 * El reto del día sin cuenta (js/pages/retos.js):
 *  - terminarlo suma la racha del invitado en este navegador
 *  - al final dice cuál es el próximo número ("Volvé mañana: el #N…")
 *  - el texto para compartir es la grilla, sin el nombre del anime, y lleva
 *    al reto (#anime)
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';

function makePool(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = 2000 + i * 31;
    out.push({ id, title: 'Anime ' + id, english: '', synonyms: [], format: 'TV', episodes: 12, year: 2020, genres: ['Action'], popularity: 1000 - i, studio: 'Estudio', cover: '' });
  }
  return out;
}

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
let compartido = '';

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-31T12:00:00'));
  localStorage.clear();
  window.getCurrentUserIdSafe = () => 'Invitado';
  window.addUserPoints = vi.fn();
  window.Toast = { success: vi.fn() };
  const pool = makePool(150);
  window.getQuizPool = async () => pool;
  Object.defineProperty(navigator, 'share', { configurable: true, value: (d) => { compartido = d.text; return Promise.resolve(); } });
  document.body.innerHTML =
    '<section id="quiz"><span id="quizNumber"></span><span id="quizTries"></span><div id="quizBody"></div></section>';
  window.HTMLElement.prototype.scrollIntoView = function () {};
  await import('../../js/core/missions.js');
  await import('../../js/core/streak.js');
  await import('../../js/pages/retos.js');
  await flush();
});

describe('reto del día sin cuenta', () => {
  it('terminarlo suma la racha y dice cuándo sale el próximo', async () => {
    const num = Number(document.getElementById('quizNumber').textContent.replace('#', ''));
    for (let i = 0; i < 5; i++) document.getElementById('quizSkip').click();
    await flush();
    expect(window.AppStreak.getStreak('Invitado').count).toBe(1);
    expect(window.addUserPoints).not.toHaveBeenCalled();
    expect(document.querySelector('.quiz-next').textContent).toContain('Volvé mañana: el #' + (num + 1));
  });

  it('comparte la grilla sin el nombre del anime y con el enlace al reto', async () => {
    const answer = document.querySelector('.quiz-answer').textContent;
    document.getElementById('quizShare').click();
    await flush();
    expect(compartido).toMatch(/Adiviná el anime #\d+ X\/5/);
    expect(compartido).toContain('🟥🟥🟥🟥🟥');
    expect(compartido).toMatch(/#anime$/);
    expect(compartido).not.toContain(answer);
  });
});
