/**
 * tests/unit/importar-no-catalogo.test.js
 * importar.html no es un catálogo: el bundle núcleo no debe pintar cards
 * encima del formulario.
 *
 * js/catalog/pagination.js pinta el catálogo dentro de #main-content salvo en
 * las páginas de su lista de exclusión. Sin "importar" en esa lista, el
 * formulario de AniList desaparecía apenas cargaba la página (lo detectó el
 * e2e del PR). Acá se cargan los scripts reales de la página en un jsdom
 * aparte, sin red.
 */
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const leer = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('importar.html con el bundle núcleo', () => {
  it('conserva el formulario de AniList', async () => {
    const html = leer('importar.html').replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, { url: 'http://localhost/importar.html', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window;
    w.fetch = () => Promise.reject(new Error('sin red'));
    w.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
    w.matchMedia = () => ({ matches: false, addListener() {}, addEventListener() {}, removeEventListener() {} });
    for (const f of ['js/core/config.js', 'js/core/i18n.js', 'js/core/namespace.js', 'js/core-bundle.min.js', 'js/pages/import-anilist.js']) {
      w.eval(leer(f));
    }
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    await new Promise((r) => setTimeout(r, 300));
    expect(w.document.getElementById('alForm')).not.toBeNull();
    expect(w.document.getElementById('alUser')).not.toBeNull();
    expect(w.document.querySelector('#main-content .card-container')).toBeNull();
    w.close();
  });
});
