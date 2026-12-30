import { test, expect } from '@playwright/test';

// Flujos (BACKLOG #13). Como el humo, la red externa queda cortada; AniList se
// reemplaza por un mock mínimo cuando el flujo lo necesita y Supabase nunca
// responde. Cada flujo corre en escritorio y en móvil.
const VIEWPORTS = {
  escritorio: { width: 1440, height: 900 },
  movil: { width: 390, height: 844 },
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
};

// Media mínima: lo que lee anilistItemToLocal (js/core/api.js) para pintar
// la ficha y la grilla de episodios.
const MEDIA = {
  id: 1, idMal: 1, type: 'ANIME', format: 'TV', status: 'FINISHED',
  title: { romaji: 'Obra de prueba', english: 'Test Show', native: null },
  synonyms: [], coverImage: { extraLarge: null, large: null }, bannerImage: null,
  episodes: 12, chapters: null, volumes: null, duration: 24,
  genres: ['Action'], averageScore: 80, meanScore: 80, popularity: 1, favourites: 1,
  description: 'Sinopsis de prueba.', season: 'SPRING', seasonYear: 2020, source: 'ORIGINAL',
  countryOfOrigin: 'JP', startDate: { year: 2020, month: 4, day: 1 }, endDate: { year: 2020, month: 6, day: 30 },
  rankings: [], tags: [], staff: { edges: [] }, nextAiringEpisode: null, streamingEpisodes: [],
  externalLinks: [], studios: { nodes: [] }, trailer: null,
  characters: { edges: [] }, recommendations: { nodes: [] }, relations: { edges: [] },
};

function anilistBody(query) {
  const q = String(query || '');
  if (/\bPage\s*\(/.test(q) || /\w+\s*:\s*Page\s*\(/.test(q)) {
    // Listas/búsquedas/calendario: vacías pero con forma válida.
    const page = { pageInfo: { total: 0, currentPage: 1, lastPage: 1, hasNextPage: false }, media: [], airingSchedules: [] };
    const alias = [...q.matchAll(/(\w+)\s*:\s*Page\s*\(/g)].map((m) => m[1]);
    const data = alias.length ? Object.fromEntries(alias.map((a) => [a, page])) : { Page: page };
    return { data };
  }
  if (/\bMedia\s*\(/.test(q)) return { data: { Media: MEDIA } };
  return { data: {} };
}

/** Corta toda la red externa salvo AniList, que responde el mock. */
async function mockAniList(page) {
  await page.route('https://graphql.anilist.co/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    let query = '';
    try { query = JSON.parse(req.postData() || '{}').query; } catch { /* sin cuerpo */ }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(anilistBody(query)) });
  });
}

// Lista de AniList para importar.html: un anime en curso, un manga completo y
// una novela pendiente, en una sola tanda por tipo.
function listaAniList(tipo) {
  const m = (id, extra) => ({
    id, idMal: id, type: 'ANIME', format: 'TV', episodes: 12, chapters: null, volumes: null,
    title: { userPreferred: 'Obra ' + id, romaji: 'Obra ' + id, english: null },
    coverImage: { medium: null, large: null }, genres: ['Action'], ...extra,
  });
  const entries = tipo === 'ANIME'
    ? [{ status: 'CURRENT', progress: 3, progressVolumes: 0, score: 0, media: m(1) }]
    : [
      { status: 'COMPLETED', progress: 50, progressVolumes: 5, score: 0, media: m(2, { type: 'MANGA', format: 'MANGA', episodes: null, chapters: 50, volumes: 5 }) },
      { status: 'PLANNING', progress: 0, progressVolumes: 0, score: 0, media: m(3, { type: 'MANGA', format: 'NOVEL', episodes: null }) },
    ];
  return { data: { MediaListCollection: { hasNextChunk: false, user: { name: 'Kenji_22' }, lists: [{ isCustomList: false, entries }] } } };
}

/** AniList para importar.html: responde la lista o, si se pide, "User not found". */
async function mockListaAniList(page, { existe = true } = {}) {
  await page.route((url) => url.hostname !== 'localhost' && url.hostname !== 'graphql.anilist.co', (route) => route.abort());
  await page.route('https://graphql.anilist.co/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const vars = JSON.parse(req.postData() || '{}').variables || {};
    const body = existe
      ? listaAniList(vars.type)
      : { errors: [{ message: 'User not found', status: 404 }], data: { MediaListCollection: null } };
    return route.fulfill({ status: existe ? 200 : 404, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  });
}

/** Helper del humo: excepciones de JS y violaciones del CSP. */
async function vigilar(page) {
  const errores = [];
  page.on('pageerror', (err) => errores.push(err.message));
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__csp.push(`${e.violatedDirective} -> ${e.blockedURI}`);
    });
  });
  return async () => {
    expect(errores, 'excepciones de JS').toEqual([]);
    expect(await page.evaluate(() => window.__csp), 'violaciones del CSP').toEqual([]);
  };
}

for (const [nombre, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`flujos (${nombre})`, () => {
    test.use({ viewport });

    test.beforeEach(async ({ page }) => {
      // Las rutas se evalúan de la última a la primera: los mocks registrados
      // después en cada test ganan sobre este corte general.
      await page.route((url) => url.hostname !== 'localhost', (route) => route.abort());
    });

    test('invitado marca un episodio: queda guardado en el navegador y no se encola', async ({ page }) => {
      const comprobar = await vigilar(page);
      await mockAniList(page);
      // Con la mascota encendida (por defecto) window.Toast habla por el slime
      // y no pinta .toast-item: se apaga para leer el aviso en el toast clásico.
      await page.addInitScript(() => localStorage.setItem('pref:mascot', 'off'));
      await page.goto('/detalle.html?cat=anime&id=1');

      const ep = page.locator('button.ep-btn[data-ep="1"]').first();
      await expect(ep).toBeVisible({ timeout: 15_000 });
      await ep.click();
      await expect(ep).toHaveClass(/is-active/);

      // Sin pedir login: el aviso dice que quedó en este navegador.
      await expect(page.locator('.toast-item').filter({ hasText: /este navegador/ })).toBeVisible();

      // Nada en la cola de reintentos (se mandaría a la próxima cuenta que entre).
      const cola = await page.evaluate(() => localStorage.getItem('progressSyncQueue'));
      expect(cola === null || JSON.parse(cola).length === 0, 'progressSyncQueue vacía').toBe(true);

      // Guardado con la clave del invitado y vuelve al recargar.
      await expect.poll(async () => page.evaluate(() => {
        const data = JSON.parse(localStorage.getItem('mirudoku:invitado:v1') || '{}');
        return Object.keys(data).some((k) => k.startsWith('u:Invitado|anime:1|') && k.endsWith('|ep:1'));
      })).toBe(true);
      await page.reload();
      await expect(page.locator('button.ep-btn[data-ep="1"]').first()).toHaveClass(/is-active/, { timeout: 15_000 });
      await comprobar();
    });

    test('home sin sesión: invitación visible y bloques de sesión ocultos', async ({ page }) => {
      const comprobar = await vigilar(page);
      await page.goto('/index.html');
      // JOIN_FALLBACK_MS = 1500 en js/pages/inicio.js.
      await expect(page.locator('#homeJoin')).toBeVisible({ timeout: 5_000 });
      for (const id of ['#homeStage', '#homeNovedades', '#homeReco']) {
        await expect(page.locator(id), `${id} oculto sin sesión`).toBeHidden();
      }
      await comprobar();
    });

    test('home sin sesión: bienvenida con título y dos caminos', async ({ page }) => {
      const comprobar = await vigilar(page);
      await page.goto('/index.html');
      const hero = page.locator('#homeHero');
      await expect(hero.locator('h1')).toBeVisible();
      await expect(hero.locator('a[href="retos.html#anime"]')).toBeVisible();
      await expect(hero.locator('a[href="anime.html"]')).toBeVisible();
      await comprobar();
    });

    test('home: los populares salen de /api/populares sin tocar AniList', async ({ page }) => {
      const comprobar = await vigilar(page);
      let pedidosAniList = 0;
      await page.route('https://graphql.anilist.co/**', (route) => { pedidosAniList++; return route.abort(); });
      await page.route('**/api/populares?**', (route) => route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: [
          { id: 1, title: 'Obra popular de prueba', status: 'FINISHED', format: 'TV', episodes: 12, images: { jpg: { large_image_url: '', image_url: '' } } },
        ] }),
      }));
      await page.goto('/index.html');
      await expect(page.locator('#homeTopStrip .home-top-title').first()).toHaveText('Obra popular de prueba', { timeout: 10_000 });
      expect(pedidosAniList, 'la tira no le pidió nada a AniList').toBe(0);
      await comprobar();
    });

    test('novelas: si AniList no responde, muestra las populares con un aviso', async ({ page }) => {
      const comprobar = await vigilar(page);
      await page.route('https://graphql.anilist.co/**', (route) => route.abort());
      await page.route('**/api/populares?**', (route) => route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: [
          { id: 5, title: 'Novela popular de prueba', status: 'RELEASING', format: 'NOVEL', volumes: 0, chapters: 0, images: { jpg: { large_image_url: '', image_url: '' } } },
        ] }),
      }));
      await page.goto('/novelas.html');
      await expect(page.locator('.catalog-respaldo')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.catalog-neon-card').first()).toContainText('Novela popular de prueba');
      await comprobar();
    });

    if (nombre === 'movil') {
      test('barra del celular: cada pestaña muestra su nombre', async ({ page }) => {
        const comprobar = await vigilar(page);
        await page.goto('/anime.html');
        const tabs = page.locator('.mobile-bottom-nav .bottom-tab');
        await expect(tabs.first()).toBeVisible();
        const n = await tabs.count();
        expect(n).toBeGreaterThan(0);
        for (let i = 0; i < n; i++) {
          const etiqueta = tabs.nth(i).locator('span[data-i18n]');
          await expect(etiqueta).toBeVisible();
          const caja = await etiqueta.boundingBox();
          expect(caja && caja.width, `nombre de la pestaña ${i} con ancho`).toBeGreaterThan(10);
        }
        await comprobar();
      });
    }

    test('home con Supabase caído y AniList mock: carga sin excepciones', async ({ page }) => {
      const comprobar = await vigilar(page);
      await mockAniList(page);
      await page.route(/supabase\.co/, (route) => route.abort());
      // Sesión guardada (vencida) para forzar la carga del cliente de Supabase
      // (api/supabase-config.js solo lo baja si hay sesión) y que choque con la red cortada.
      await page.addInitScript(() => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('sb-llytokoztnjuczuppzgs-auth-token', JSON.stringify({
          access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer',
          expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 60,
          user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', email: 'e2e@example.invalid' },
        }));
      });
      const res = await page.goto('/index.html', { waitUntil: 'load' });
      expect(res.status()).toBe(200);
      await expect(page.locator('#homeTopStrip')).toBeAttached();
      await page.waitForTimeout(3000);
      await comprobar();
    });

    test('configuración: avisos por categoría y pausa de 1 día', async ({ page }) => {
      const comprobar = await vigilar(page);
      await page.goto('/configuracion.html');

      const box = page.locator('#cfgNotif');
      // La sección puede estar en otro panel (hidden): se togglea por JS, como un
      // usuario lo haría tras abrir el panel, para no depender del menú.
      await expect(box).toBeAttached();
      const antes = await page.locator('#notifRacha').isChecked();
      await page.locator('#notifRacha').evaluate((el) => { el.click(); });
      const guardado = await page.evaluate(() => Object.fromEntries(
        Object.keys(localStorage).filter((k) => k.startsWith('pref:notif:')).map((k) => [k, localStorage.getItem(k)])));
      const claveRacha = Object.keys(guardado).find((k) => /racha/.test(k));
      expect(claveRacha, `clave pref:notif:* de racha (hay: ${Object.keys(guardado)})`).toBeTruthy();
      expect(await page.locator('#notifRacha').isChecked()).toBe(!antes);
      const estado = await page.evaluate(() => window.AppNotifPrefs.get().categories.racha);
      expect(estado).toBe(!antes);

      await page.locator('#notifPause1').evaluate((el) => { el.click(); });
      const status = page.locator('#notifPauseStatus');
      await expect(status).not.toHaveAttribute('hidden', /.*/);
      await expect(status).toHaveText(/pausad|paused/i);
      await expect(page.locator('#notifResume')).not.toHaveAttribute('hidden', /.*/);
      const pausa = await page.evaluate(() => window.AppNotifPrefs.get().pausedUntil);
      expect(pausa).toBeGreaterThan(Date.now() + 23 * 3600 * 1000);
      await comprobar();
    });

    test('calendario: "Solo lo que sigo" sin sesión pide iniciar sesión', async ({ page }) => {
      const comprobar = await vigilar(page);
      await mockAniList(page);
      await page.goto('/calendario.html');
      await expect(page.locator('#calendarBody .cal-loading')).toHaveCount(0, { timeout: 15_000 });
      await page.locator('#calOnlyMine').check();
      await expect(page.locator('#calendarBody .cal-empty')).toHaveText(/Inici[aá] sesi[oó]n|Sign in/);
      await comprobar();
    });

    test('importar: sin cuenta ve su lista de AniList y la invitación a crear cuenta', async ({ page }) => {
      const comprobar = await vigilar(page);
      await mockListaAniList(page);
      await page.goto('/importar.html');
      await page.locator('#alUser').fill('https://anilist.co/user/kenji_22/animelist');
      await page.locator('#alBuscar').click();
      const preview = page.locator('#alPreview');
      await expect(preview).toBeVisible({ timeout: 15_000 });
      await expect(preview.locator('.imp-card-title')).toHaveText(/Kenji_22/);
      await expect(preview.locator('.imp-stat-num')).toHaveText(['1', '1', '1']);
      const crear = preview.locator('a.imp-btn--primary');
      await expect(crear).toHaveAttribute('href', /Login\.html\?modo=registro&return=importar\.html%3Fu%3DKenji_22/);
      expect(page.url()).toContain('u=Kenji_22');
      await comprobar();
    });

    test('importar: un usuario que no existe muestra el aviso', async ({ page }) => {
      const comprobar = await vigilar(page);
      await mockListaAniList(page, { existe: false });
      await page.goto('/importar.html?u=nadie_xyz');
      await expect(page.locator('#alStatus')).toHaveText(/No encontramos a "nadie_xyz"|couldn't find "nadie_xyz"/, { timeout: 15_000 });
      await expect(page.locator('#alPreview')).toBeHidden();
      await comprobar();
    });
  });
}
