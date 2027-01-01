/**
 * tests/unit/comparar-cara.test.js
 * "Cara a cara" de Comparar (js/pages/comparar.js): en el celular las cards
 * se apilan y esta tabla pone los números de las dos lado a lado.
 */
import { beforeAll, describe, it, expect } from 'vitest';

function card(titulo, stats, detalles) {
  return '<article class="cmp-card"><h3 class="cmp-title">' + titulo + '</h3>' +
    '<div class="cmp-details">' + detalles.map(([l, v]) =>
      '<div class="cmp-detail"><span class="cmp-detail-label">' + l + '</span><span class="cmp-detail-value">' + v + '</span></div>').join('') + '</div>' +
    '<div class="cmp-stats">' + stats.map(([l, v, raw]) =>
      '<div class="cmp-stat" data-label="' + l + '" data-raw="' + raw + '"><span class="cmp-stat-value">' + v + '</span></div>').join('') + '</div></article>';
}

beforeAll(async () => {
  document.body.innerHTML = '<section id="cmpCaraACara" hidden></section><div id="a"></div><div id="b"></div>';
  // En la página viene del bundle (js/utils.js).
  window.escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  await import('../../js/pages/comparar.js');
});

describe('cara a cara', () => {
  it('sin las dos cards queda oculta', () => {
    document.getElementById('a').innerHTML = card('Naruto', [['Puntaje', '79', 79]], []);
    document.getElementById('b').innerHTML = '';
    window.AppComparar.pintarCaraACara(document.getElementById('a'), document.getElementById('b'));
    expect(document.getElementById('cmpCaraACara').hidden).toBe(true);
  });

  it('pone las métricas y fichas compartidas lado a lado y marca al ganador', () => {
    const a = document.getElementById('a');
    const b = document.getElementById('b');
    a.innerHTML = card('Naruto', [['Puntaje', '79', 79], ['Episodios', '220', 220]], [['Estudio', 'Pierrot']]);
    b.innerHTML = card('Bleach &lt;i&gt;', [['Puntaje', '78', 78], ['Episodios', '366', 366], ['Solo B', '1', 1]], [['Estudio', 'Pierrot']]);
    window.AppComparar.resaltarGanadores(a, b);
    window.AppComparar.pintarCaraACara(a, b);
    const host = document.getElementById('cmpCaraACara');
    expect(host.hidden).toBe(false);
    const heads = [...host.querySelectorAll('thead th')].map((t) => t.textContent.trim());
    expect(heads.slice(1)).toEqual(['Naruto', 'Bleach <i>']);
    const filas = [...host.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim()));
    expect(filas.map((f) => f[0])).toEqual(['Puntaje', 'Episodios', 'Estudio']);
    const puntaje = host.querySelectorAll('tbody tr')[0].querySelectorAll('td');
    expect(puntaje[0].classList.contains('is-winner')).toBe(true);
    expect(puntaje[1].classList.contains('is-winner')).toBe(false);
    expect(host.querySelector('i')).toBeNull();
  });
});
