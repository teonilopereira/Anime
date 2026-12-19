/**
 * tests/unit/detalle-back-link.test.js
 * "Volver al catálogo" de detalle.html apunta al catálogo de la ficha.
 *
 * Los enlaces fijos del HTML vienen con manga.html; antes, el error de carga
 * de una ficha de anime mandaba al catálogo de manga.
 */
import { beforeAll, describe, it, expect } from 'vitest';

beforeAll(async () => {
  await import('../../js/detalle/data.js');
});

function mount(search) {
  window.history.replaceState(null, '', '/detalle.html' + search);
  document.body.innerHTML =
    '<div id="detail-error" hidden><a id="detail-error-back" href="manga.html">Volver al catálogo</a></div>' +
    '<div id="detail-api-layout"><a id="detail-back-link" href="manga.html">Volver al catálogo</a></div>';
}

describe('setDetailViewState: enlace de vuelta', () => {
  it('ficha de anime con error → anime.html', () => {
    mount('?cat=anime&id=1');
    window.DetalleData.setDetailViewState('error', 'No se pudo cargar', '');
    expect(document.getElementById('detail-error-back').getAttribute('href')).toBe('anime.html');
    expect(document.getElementById('detail-back-link').getAttribute('href')).toBe('anime.html');
  });

  it('novelas → novelas.html; manga queda en manga.html', () => {
    mount('?cat=novelas&id=2');
    window.DetalleData.setDetailViewState('error');
    expect(document.getElementById('detail-error-back').getAttribute('href')).toBe('novelas.html');
    mount('?cat=manga&id=3');
    window.DetalleData.setDetailViewState('error');
    expect(document.getElementById('detail-error-back').getAttribute('href')).toBe('manga.html');
  });

  it('categoría desconocida o ausente no cambia nada', () => {
    mount('?cat=otra');
    window.DetalleData.setDetailViewState('error');
    expect(document.getElementById('detail-error-back').getAttribute('href')).toBe('manga.html');
  });
});
