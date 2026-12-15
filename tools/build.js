/**
 * build.js — Pipeline de build unificado de Mirudoku.
 *
 * Un solo comando (`npm run build`) que:
 *   1. Concatena los CSS compartidos y los minifica → css/bundle.min.css
 *      (y una variante sin cards → css/bundle-lite.min.css)
 *   2. Concatena los JS core y los minifica → js/core-bundle.min.js
 *      (la mascota va aparte → js/mascot.min.js + css/mascot.min.css)
 *   3. Calcula UNA versión (hash de contenido) y la estampa en todos los HTML + sw.js,
 *      reemplazando los tres contadores manuales que antes se bumpeaban a mano.
 *
 * Usa esbuild para minificar: rápido, correcto y string-safe (no corrompe textos, a
 * diferencia del viejo tools/minify.js basado en regex). Reemplaza a minify.js y
 * build-js-bundle.ps1.
 */

import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { leerCspCabecera, cspParaMeta, cspConHost, CSP_META_RE } from './csp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const abs = (...p) => path.join(ROOT, ...p);

// Dominio publico: se usa para las URLs canonicas y para generar el sitemap.
const SITE_URL = 'https://mirudoku.netlify.app';

// Paginas que NO deben indexarse ni entrar al sitemap (privadas o sin valor
// de busqueda). El resto se agrega solo, asi no hay que mantener una lista.
const NO_INDEXABLES = new Set(['404.html', 'Login.html', 'usuario.html', 'configuracion.html', 'personajes.html', 'volumenes.html', 'top.html']);

/**
 * Verificacion de propiedad de Google Search Console (token del meta tag).
 *
 * Se estampa por build en vez de subir el googleXXXX.html que ofrece Google:
 * ese archivo iria a la raiz y el sitemap se arma listando los .html de ahi
 * (ver mas abajo), asi que terminaria pidiendole a Google que indexe su propio
 * archivo de verificacion. Con el meta tag no hay archivo suelto que excluir.
 *
 * Google deja de reconocer la propiedad si el tag desaparece: vaciar esto lo
 * quita de todos los HTML y tumba la verificacion.
 */
const GOOGLE_SITE_VERIFICATION = 'x6Ye451jPznGAmYSkuq4o_Q50Bn_wR8mI1nRVHGq2F0';

/**
 * Analitica. Viene DESACTIVADA: poner el id la enciende y el build se encarga
 * del resto (inyecta el script en cada HTML y abre el CSP lo justo).
 * Dejarlo vacio quita el script y vuelve a cerrar el CSP.
 *
 * Se eligio Umami: no usa cookies ni recolecta datos personales, asi que no
 * hace falta banner de consentimiento (con Google Analytics si haria falta) y
 * el tier gratuito alcanza de sobra para el trafico actual.
 *
 *   1. Crear la cuenta y agregar el sitio en https://cloud.umami.is
 *   2. Copiar el "Website ID" (un UUID) y pegarlo abajo en `id`
 *   3. npm run build
 *
 * Para cambiar de proveedor se tocan las cuatro claves y nada mas: `attr` es
 * el atributo con el que cada uno identifica al sitio (Umami usa
 * data-website-id; Plausible, data-domain con el dominio en vez del UUID).
 */
const ANALYTICS = {
    id: 'acc5c2ad-fe55-460d-99e5-5d214040799b',
    attr: 'data-website-id',
    host: 'https://cloud.umami.is',
    src: 'https://cloud.umami.is/script.js',
    // A donde manda los datos el script (solo connect-src). Umami Cloud usa
    // gateway.umami.is; sin este host el CSP bloquearia cada envio.
    connect: 'https://gateway.umami.is',
};

// ── Definición de fuentes ────────────────────────────────────────────────

// CSS compartido → bundle. Orden fijo (base primero por reset/variables).
// mascot.css ya no va aca: viaja con la mascota (ver MASCOT mas abajo).
const CSS_SOURCES = ['base', 'theme', 'components', 'cards', 'chapters-modal', 'responsive', 'destiny-navbar']
    .map((n) => `css/${n}.css`);

// Variante liviana del bundle, sin los estilos de cards ni del modal de
// capitulos. La usan las paginas que no cargan core-bundle.min.js (login,
// legales, configuracion...): sin ese JS no hay forma de que pinten una card.
// Mismo orden que CSS_SOURCES menos esos archivos, asi la cascada es identica.
const CSS_LITE_EXCLUDE = new Set(['css/cards.css', 'css/chapters-modal.css']);
const CSS_LITE_SOURCES = CSS_SOURCES.filter((rel) => !CSS_LITE_EXCLUDE.has(rel));

// JS core → bundle. Orden por dependencias de inicialización (igual que el viejo
// build-js-bundle.ps1). config.js / i18n.js / namespace.js quedan FUERA a propósito:
// las páginas los cargan sueltos y temprano, antes del bundle.
const JS_SOURCES = [
    'js/core/constants.js',
    'js/core/genres.js',
    'js/core/recommend.js',
    'js/core/api.js',
    'js/core/api-mangadex.js',
    'js/datos.js',
    'js/core/user-store.js',
    'js/core/storage.js',
    'js/core/streak.js',
    'js/core/game-sync.js',
    'js/core/auth.js',
    'js/security/sanitizer.js',
    'js/security/validator.js',
    'js/utils.js',
    'js/ui/toast.js',
    'js/ui/ripple.js',
    'js/ui/tooltip.js',
    'js/ui/tabs.js',
    // La mascota no va en el bundle: este cargador la pide despues del
    // contenido. Tiene que ir despues de toast.js (envuelve window.Toast).
    'js/ui/mascot-loader.js',
    'js/catalog/states.js',
    'js/catalog/cards.js',
    'js/catalog/chapters-modal.js',
    'js/catalog/search.js',
    'js/catalog/pagination.js',
    'js/core/common-ui.js',
    'js/core/notif-prefs.js',
    'js/core/reminders.js',
    'js/core/missions.js',
    // Regla única de progreso (siguiente paso, resumen y "+1"): la usan la
    // portada y Mis listas.
    'js/core/progreso.js',
    'js/core/novedades.js',
];

// Mascota: bundle aparte que mascot-loader.js pide cuando la pagina ya cargo.
// Los registros de personajes van ANTES que mascot.js para que el elegido este
// disponible al arrancar. configuracion.html y personajes.html lo cargan con
// <script>/<link> propios (necesitan window.Mascot aunque este apagada).
const MASCOT = {
    js: ['js/ui/mascots.js', 'js/ui/characters.js', 'js/ui/mascot-progress.js', 'js/ui/mascot-lines.js', 'js/ui/mascot.js'],
    css: ['css/mascot.css'],
    jsOut: 'js/mascot.min.js',
    cssOut: 'css/mascot.min.css',
};

// Nota: los CSS y JS especificos de cada pagina (usuario, detalle, login, etc.)
// NO van al bundle compartido — se cargan sueltos y el estampado de version los
// cubre automaticamente, sin necesidad de listarlos aca.

// Excepcion: paginas con VARIOS CSS propios. Cada archivo suelto es un request
// que bloquea el render; unirlos en un bundle minificado por pagina baja los
// requests y el peso (mejora LCP). detalle.html cargaba 4 CSS sin minificar.
const PAGE_CSS_BUNDLES = {
    'css/detalle.min.css': [
        'css/detalle-premium.css',
        'css/detalle-local.css',
        'css/detalle-responsive.css',
        'css/detalle-extras.css',
        'css/detalle-vinetas.css',
        'css/detalle-layout.css',
        'css/detalle-volumenes.css',
        'css/detalle-cards.css',
    ],
};

// Dependencias de terceros que se auto-hospedan en vez de cargarse desde un CDN.
// Se copian desde node_modules para que la version quede fijada por package.json
// (antes se traia "npm/lucide" sin version ni SRI desde jsDelivr: el codigo podia
// cambiar solo y tenia acceso al JWT en localStorage).
const VENDOR = [];

// Dependencias que hay que empaquetar (no traen un build listo para el navegador).
// api/supabase-config.js importaba el SDK desde jsDelivr; al cerrar el CSP a
// script-src 'self' ese import quedaba bloqueado, asi que se sirve local.
const VENDOR_BUNDLES = [
    { entry: '@supabase/supabase-js', to: 'js/vendor/supabase.esm.js', format: 'esm' },
    // Subconjunto de Lucide: el UMD completo trae todos los iconos (~402 KB) y
    // la app usa ~22. Se sirve como IIFE porque se carga con <script> plano.
    { entry: 'tools/lucide-entry.js', to: 'js/vendor/lucide.min.js', format: 'iife' },
];

// ── Utilidades ───────────────────────────────────────────────────────────

function assertExists(rel) {
    if (!fs.existsSync(abs(rel))) {
        throw new Error(`Fuente no encontrada: ${rel}`);
    }
}

// Lee normalizando CRLF -> LF. Sin esto el build no es reproducible entre
// plataformas: en Windows las fuentes se leen con CRLF y esos saltos sobreviven
// dentro de plantillas de texto multilinea, cambiando el hash de version
// respecto de Linux (y rompiendo el chequeo de bundles al dia en CI).
function readSource(rel) {
    assertExists(rel);
    return fs.readFileSync(abs(rel), 'utf8').replace(/\r\n/g, '\n');
}

// UTF-8 sin BOM (fs.writeFileSync con 'utf8' no agrega BOM).
function writeUtf8(rel, data) {
    fs.writeFileSync(abs(rel), data, { encoding: 'utf8' });
}

function concatCss(fuentes = CSS_SOURCES) {
    return fuentes
        .map((rel) => `/* ===== ${path.basename(rel)} ===== */\n${readSource(rel)}`)
        .join('\n');
}

function concatJs() {
    let out = '/* === Mirudoku Core Bundle === */\n';
    for (const rel of JS_SOURCES) {
        out += '\n/* ========================================== */\n';
        out += `/* === FILE: ${rel} === */\n`;
        out += '/* ========================================== */\n\n';
        out += `${readSource(rel)}\n`;
    }
    return out;
}

// ── Build ────────────────────────────────────────────────────────────────

// Copiar dependencias auto-hospedadas desde node_modules.
const vendorContents = [];
for (const { from, to } of VENDOR) {
    assertExists(from);
    fs.mkdirSync(path.dirname(abs(to)), { recursive: true });
    fs.copyFileSync(abs(from), abs(to));
    vendorContents.push(fs.readFileSync(abs(to)));
}

for (const { entry, to, format } of VENDOR_BUNDLES) {
    fs.mkdirSync(path.dirname(abs(to)), { recursive: true });
    await esbuild.build({
        entryPoints: [entry.startsWith('tools/') ? abs(entry) : entry],
        outfile: abs(to),
        bundle: true,
        format: format,
        platform: 'browser',
        target: 'es2020',
        minify: true,
        legalComments: 'none',
        logLevel: 'silent',
    });
    vendorContents.push(fs.readFileSync(abs(to)));
}

// ── Validar que todo icono usado este en el subconjunto de Lucide ─────────
// Si falta uno, Lucide simplemente no lo dibuja: fallo silencioso. Mejor
// romper el build.
(function validarIconos() {
    const entrada = readSource('tools/lucide-entry.js');
    const bloque = entrada.match(/const icons = \{([\s\S]*?)\};/);
    if (!bloque) throw new Error('No se pudo leer la lista de iconos de tools/lucide-entry.js');
    const disponibles = new Set(
        bloque[1]
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            // PascalCase -> kebab-case, como hace Lucide con data-lucide.
            // Contempla siglas (XCircle -> x-circle) y digitos (Share2 -> share-2).
            .map((n) => n
                .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
                .replace(/([a-z])([A-Z])/g, '$1-$2')
                .replace(/([A-Za-z])(\d)/g, '$1-$2')
                .toLowerCase()),
    );

    // Todo el JS propio (no una lista a mano: js/pages/ranking-top.js quedo
    // afuera y sus iconos wifi-off y list-ordered no se dibujaban). Se excluyen
    // vendor/ y los bundles generados, que repiten las fuentes.
    const jsPropios = (function walk(dir) {
        return fs.readdirSync(abs(dir), { withFileTypes: true }).flatMap((e) => {
            const rel = dir + '/' + e.name;
            if (e.isDirectory()) return e.name === 'vendor' ? [] : walk(rel);
            return e.name.endsWith('.js') && !/^core-bundle/.test(e.name) ? [rel] : [];
        });
    })('js');
    const archivos = [
        ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).map((f) => f),
        ...jsPropios,
    ];

    const usados = new Set();
    for (const rel of archivos) {
        if (!fs.existsSync(abs(rel))) continue;
        const txt = fs.readFileSync(abs(rel), 'utf8');
        // Estaticos: data-lucide="nombre"
        for (const m of txt.matchAll(/data-lucide="([a-z][a-z0-9-]*)"/g)) usados.add(m[1]);
        // Dinamicos: data-lucide="${cond ? 'a' : 'b'}" -> literales de adentro
        for (const m of txt.matchAll(/data-lucide="\$\{[^}]*\}"/g)) {
            for (const lit of m[0].matchAll(/'([a-z][a-z0-9-]*)'/g)) usados.add(lit[1]);
        }
        // Configs tipo { icon: "clapperboard" } (los emoji no matchean).
        for (const m of txt.matchAll(/\bicon:\s*["']([a-z][a-z0-9-]{2,})["']/g)) usados.add(m[1]);
    }

    const faltantes = [...usados].filter((n) => !disponibles.has(n)).sort();
    if (faltantes.length) {
        throw new Error(
            'Iconos usados que faltan en tools/lucide-entry.js: ' + faltantes.join(', ') +
            '\nAgregalos a ese archivo (en PascalCase) o no se van a dibujar.',
        );
    }
})();

// ── Mascota ──────────────────────────────────────────────────────────────
// Primero, porque su version se estampa dentro del core bundle (el cargador
// necesita saber que URL pedir). Es un hash propio de sus archivos, no la
// version global: la global depende del core bundle y seria circular.
const [mascotJsRes, mascotCssRes] = await Promise.all([
    esbuild.transform(MASCOT.js.map((rel) => `${readSource(rel)}\n`).join('\n'), { loader: 'js', minify: true }),
    esbuild.transform(MASCOT.css.map(readSource).join('\n'), { loader: 'css', minify: true }),
]);
writeUtf8(MASCOT.jsOut, mascotJsRes.code);
writeUtf8(MASCOT.cssOut, mascotCssRes.code);
const mascotVersion = crypto.createHash('sha256')
    .update(mascotJsRes.code).update(mascotCssRes.code)
    .digest('hex').slice(0, 8);

// ── Traducciones ─────────────────────────────────────────────────────────
// i18n.js (motor + español) va en todas las paginas; el ingles viaja aparte y
// i18n.js lo pide solo si pref:lang es "en". Ambos se minifican. La version
// del diccionario ingles se estampa dentro de i18n.min.js (mismo esquema que
// la mascota) para que un cambio de textos no quede tapado por el cache.
const I18N = {
    src: 'js/core/i18n.js',
    out: 'js/core/i18n.min.js',
    langs: [{ lang: 'en', src: 'js/core/i18n-en.js', out: 'js/core/i18n-en.min.js', marker: '__I18N_EN_VERSION__' }],
};
let i18nSource = readSource(I18N.src);
for (const { src, out, marker } of I18N.langs) {
    const min = (await esbuild.transform(readSource(src), { loader: 'js', minify: true })).code;
    writeUtf8(out, min);
    if (!i18nSource.includes(marker)) throw new Error(`${I18N.src} no tiene el marcador ${marker}`);
    const v = crypto.createHash('sha256').update(min).digest('hex').slice(0, 8);
    i18nSource = i18nSource.split(marker).join(v);
}
writeUtf8(I18N.out, (await esbuild.transform(i18nSource, { loader: 'js', minify: true })).code);

const cssBundle = concatCss();
const cssLiteBundle = concatCss(CSS_LITE_SOURCES);
const jsBundle = concatJs();
if (!jsBundle.includes('__MASCOT_VERSION__')) {
    throw new Error('js/ui/mascot-loader.js no tiene el marcador __MASCOT_VERSION__');
}

const [cssMinRes, cssLiteMinRes, jsMinRes] = await Promise.all([
    esbuild.transform(cssBundle, { loader: 'css', minify: true }),
    esbuild.transform(cssLiteBundle, { loader: 'css', minify: true }),
    esbuild.transform(jsBundle.split('__MASCOT_VERSION__').join(mascotVersion), { loader: 'js', minify: true }),
]);
const cssMin = cssMinRes.code;
const cssLiteMin = cssLiteMinRes.code;
const jsMin = jsMinRes.code;

writeUtf8('css/bundle.min.css', cssMin);
writeUtf8('css/bundle-lite.min.css', cssLiteMin);
writeUtf8('js/core-bundle.min.js', jsMin);

// ── Bundles CSS por pagina ───────────────────────────────────────────────
const pageCssBundles = [];
for (const [out, fuentes] of Object.entries(PAGE_CSS_BUNDLES)) {
    const concat = fuentes
        .map((rel) => `/* ===== ${path.basename(rel)} ===== */\n${readSource(rel)}`)
        .join('\n');
    const min = (await esbuild.transform(concat, { loader: 'css', minify: true })).code;
    writeUtf8(out, min);
    pageCssBundles.push([out, min]);
}

// ── Versión ──────────────────────────────────────────────────────────────

const htmlFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));

// La variante liviana no trae los estilos de cards: una pagina que la use y
// cargue el core bundle (que las pinta) se veria rota.
for (const file of htmlFiles) {
    const src = fs.readFileSync(abs(file), 'utf8');
    if (src.includes('css/bundle-lite.min.css') && src.includes('js/core-bundle.min.js')) {
        throw new Error(`${file} carga js/core-bundle.min.js: tiene que usar css/bundle.min.css, no bundle-lite.`);
    }
}

// Expresion unica: identifica los assets locales tanto para calcular la version
// como para estamparla. Asi no pueden desincronizarse.
const ASSET_RE = /(src|href)="((?:css|js|api)\/[^"?]+\.(?:css|js))(?:\?v=[^"]*)?"/g;

// La version es el hash de TODO asset local referenciado por los HTML, no solo
// del bundle: los CSS/JS por pagina (usuario.css, script.js, i18n.js...) tambien
// se sirven con ?v=, asi que si no entraran en el hash cambiarian sin que la
// version se moviera y los usuarios seguirian recibiendo la copia cacheada.
const assetPaths = new Set();
for (const file of htmlFiles) {
    const src = fs.readFileSync(abs(file), 'utf8');
    for (const m of src.matchAll(ASSET_RE)) {
        // bundle.css se reescribe a bundle.min.css al estampar.
        assetPaths.add(m[2] === 'css/bundle.css' ? 'css/bundle.min.css' : m[2]);
    }
}

// Las dependencias vendorizadas que se importan como modulo (no via <script>)
// no aparecen en los HTML, asi que se suman a mano. Lo mismo la mascota, que
// la pide mascot-loader.js desde el JS.
for (const { to } of VENDOR_BUNDLES) assetPaths.add(to);
assetPaths.add(MASCOT.jsOut);
assetPaths.add(MASCOT.cssOut);
for (const { out } of I18N.langs) assetPaths.add(out);

// Se hashea el contenido NORMALIZADO (CRLF -> LF), no los bytes crudos: los
// saltos de linea dependen de como llego el archivo al disco (git checkout con
// autocrlf en Windows vs LF en Linux), y si entraran al hash la version
// cambiaria de plataforma en plataforma. Eso rompia el chequeo de CI, que
// reconstruye y compara contra lo commiteado.
// Archivos referenciados por los HTML pero que NO deben entrar al hash de
// version: son generados y gitignoreados, asi que existen en la maquina del
// dev pero no en el checkout limpio del CI. Si entraran, la version cambiaria
// segun quien construya (con o sin config.js), y el chequeo de drift del CI
// fallaria aunque los fuentes y bundles sean identicos.
const HASH_EXCLUDE = new Set(['js/core/config.js']);

const hash = crypto.createHash('sha256');
for (const rel of [...assetPaths].sort()) {
    if (HASH_EXCLUDE.has(rel)) continue;
    if (fs.existsSync(abs(rel))) hash.update(rel).update(readSource(rel));
}

// Los HTML tambien entran al hash. Sin esto, un cambio que toque solo HTML
// (meta tags de SEO, el script de analitica, canonicals) no movia la version,
// y como sw.js usa CACHE_NAME = version y sirve HTML cache-first, el visitante
// que ya tenia el service worker instalado seguia recibiendo la copia vieja
// para siempre.
//
// Se hashea con los ?v= borrados: esos los escribe el propio estampado, asi
// que si entraran al hash cada build cambiaria la version que acaba de
// calcular y no convergeria nunca.
for (const file of [...htmlFiles].sort()) {
    hash.update(file).update(readSource(file).replace(/\?v=[^"]*/g, ''));
}
const version = hash.digest('hex').slice(0, 8);

// ── Estampar versión en los HTML ─────────────────────────────────────────

let stampedHtml = 0;

// ── CSP de la analitica ──
// netlify.toml es la unica fuente del CSP (cabecera y <meta> salen de ahi),
// asi que encender la analitica tiene que abrir el host ALLI, y en vercel.json
// que debe coincidir. Antes se abria solo en el <meta> y la cabecera, mas
// estricta, bloqueaba el script. Con el id vacio el host se quita de los dos.
{
    const actual = leerCspCabecera(ROOT);
    if (actual) {
        // Se quitan los hosts de ambos proveedores y se agrega solo el actual,
        // asi cambiar de uno a otro no deja un dominio de mas abierto.
        let nuevo = actual;
        for (const host of new Set([ANALYTICS.host, ANALYTICS.connect, 'https://cloud.umami.is', 'https://gateway.umami.is', 'https://plausible.io'].filter(Boolean))) {
            nuevo = cspConHost(nuevo, host, false);
        }
        if (ANALYTICS.id) {
            nuevo = cspConHost(nuevo, ANALYTICS.host, true);
            if (ANALYTICS.connect) nuevo = cspConHost(nuevo, ANALYTICS.connect, true, ['connect-src']);
        }
        if (nuevo !== actual) {
            for (const rel of ['netlify.toml', 'vercel.json']) {
                const p = path.join(ROOT, rel);
                const txt = fs.readFileSync(p, 'utf8');
                if (txt.includes(actual)) fs.writeFileSync(p, txt.split(actual).join(nuevo), 'utf8');
            }
        }
    }
}

const CSP_CABECERA = leerCspCabecera(ROOT);
if (!CSP_CABECERA) throw new Error('No se encontro el Content-Security-Policy en netlify.toml');
const CSP_META = cspParaMeta(CSP_CABECERA);

for (const file of htmlFiles) {
    const p = abs(file);
    const before = fs.readFileSync(p, 'utf8');
    let src = before;

    // El bundle CSS se sirve minificado: unificar bundle.css -> bundle.min.css.
    src = src.replace(/css\/bundle\.css(?=[?"'])/g, 'css/bundle.min.css');

    // Estampar la version en TODO asset local (css/, js/, api/). Una sola regla
    // cubre el bundle, los CSS y JS por pagina, y las dependencias vendorizadas,
    // para que ninguno quede sin cache-busting al agregarse en el futuro.
    src = src.replace(ASSET_RE, (_m, attr, ruta) => `${attr}="${ruta}?v=${version}"`);

    // Canonical: sin esto, la misma pagina servida como /x.html, /x.html?utm=...
    // o con / final se indexa como varias URLs distintas y se reparte el ranking.
    // detalle.html y personaje.html se excluyen a proposito: su canonical lo pone
    // el JS de la pagina con el id, porque el contenido depende del query string.
    if (file !== 'detalle.html' && file !== 'personaje.html') {
        const canonical = `${SITE_URL}/${file}`;
        if (/<link rel="canonical"/.test(src)) {
            src = src.replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${canonical}">`);
        } else {
            src = src.replace(/(<title>)/, `<link rel="canonical" href="${canonical}">\n    $1`);
        }
    }

    // ── Verificacion de Search Console ──
    // Se borra y se re-inyecta en cada build (igual que la analitica): asi el
    // tag no se duplica al reconstruir y vaciar la constante lo saca de todos
    // los HTML de una.
    src = src.replace(/\s*<meta name="google-site-verification"[^>]*>/g, '');
    if (GOOGLE_SITE_VERIFICATION) {
        src = src.replace(
            /(\s*)<\/head>/,
            `$1    <meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}">$1</head>`,
        );
    }

    // ── Analitica ──
    // Se re-genera en cada build: si ANALYTICS.id esta vacio, el script se
    // quita y el CSP vuelve a cerrarse. Asi encender/apagar es un solo cambio.
    // La limpieza contempla los atributos de ambos proveedores y borra el host
    // viejo ademas del actual, para que cambiar de uno a otro no deje el script
    // anterior colgado ni un dominio de mas abierto en el CSP.
    src = src.replace(
        /\s*<script defer [^>]*\bdata-(?:website-id|domain)="[^"]*"[^>]*><\/script>/g,
        '',
    );

    if (ANALYTICS.id) {
        // El script va al final del <head>, con defer: no bloquea el render.
        src = src.replace(
            /(\s*)<\/head>/,
            `$1    <script defer ${ANALYTICS.attr}="${ANALYTICS.id}" src="${ANALYTICS.src}"><\/script>$1</head>`,
        );
        // El host ya quedo abierto en el CSP de netlify.toml (ver arriba), y el
        // <meta> de abajo sale de ahi. Sin data-do-not-track: Umami no guarda
        // cookies ni IP, asi que se cuentan tambien los navegadores con DNT.
    }

    // ── CSP en <meta> ──
    // Va despues de la analitica para que el <meta> sea siempre identico a la
    // cabecera de netlify.toml (ver tools/csp.js). Justo despues del charset:
    // el <meta> solo protege lo que viene despues de el en el documento.
    src = src.replace(CSP_META_RE, '');
    src = src.replace(
        /(<meta charset="UTF-8">)/,
        `$1\n    <meta http-equiv="Content-Security-Policy" content="${CSP_META}">`,
    );

    if (src !== before) {
        fs.writeFileSync(p, src, 'utf8');
        stampedHtml += 1;
    }
}

// ── Sitemap ──────────────────────────────────────────────────────────────
// Se genera desde los HTML que existen: el que habia estaba escrito a mano,
// tenia 8 URLs y le faltaba comparar.html.

// Sin <lastmod>: es opcional en el protocolo y era la unica entrada no
// determinista del build. Se estampaba con la fecha del dia, asi que el paso de
// CI que reconstruye y compara contra lo commiteado fallaba en cualquier corrida
// hecha un dia despues del ultimo build, sin que nadie hubiera tocado nada. Un
// lastmod que cambia todos los dias en paginas que no cambiaron tampoco le sirve
// a Google: lo ignora cuando no se corresponde con el contenido.

const prioridades = { 'index.html': '1.0', 'anime.html': '0.9', 'manga.html': '0.9', 'novelas.html': '0.9' };

const urlsSitemap = htmlFiles
    .filter((f) => !NO_INDEXABLES.has(f) && f !== 'detalle.html' && f !== 'personaje.html')
    .sort()
    .map((f) => {
        const prio = prioridades[f] || '0.6';
        return `  <url>\n    <loc>${SITE_URL}/${f}</loc>\n    <priority>${prio}</priority>\n  </url>`;
    });

// ── Fichas de obras (URLs SEO por título) ──
// Sin esto el sitemap solo lista las paginas estaticas y Google no tiene forma
// fiable de descubrir las miles de fichas (viven detras de JS y de un query
// string). La lista se lee de tools/seo-titles.json — determinista, asi el
// chequeo de bundles al dia de CI sigue pasando. Se usa ?cat=&nombre= (no un id
// de AniList) porque el id no se puede saber en build sin llamar a la API: la
// ficha resuelve por titulo y fija el canonical al id real al cargar. Para
// refrescar la lista: `node tools/generate-seo-titles.mjs` (necesita red).
const CATS_SEO = new Set(['anime', 'manga', 'novelas']);
let urlsFichas = [];
const seoTitlesPath = abs('tools', 'seo-titles.json');
if (fs.existsSync(seoTitlesPath)) {
    let seed = { titles: [] };
    try {
        seed = JSON.parse(fs.readFileSync(seoTitlesPath, 'utf8').replace(/\r\n/g, '\n'));
    } catch (e) {
        throw new Error(`tools/seo-titles.json no es JSON valido: ${e.message}`);
    }
    const vistos = new Set();
    urlsFichas = (Array.isArray(seed.titles) ? seed.titles : [])
        .filter((t) => t && CATS_SEO.has(t.cat) && typeof t.nombre === 'string' && t.nombre.trim())
        .filter((t) => {
            const clave = `${t.cat}|${t.nombre.trim()}`;
            if (vistos.has(clave)) return false;
            vistos.add(clave);
            return true;
        })
        .map((t) => {
            // &amp; para que la URL con query string sea XML valido.
            const loc = `${SITE_URL}/detalle.html?cat=${t.cat}&amp;nombre=${encodeURIComponent(t.nombre.trim())}`;
            return `  <url>\n    <loc>${loc}</loc>\n    <priority>0.7</priority>\n  </url>`;
        });
}

writeUtf8(
    'sitemap.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urlsSitemap.concat(urlsFichas).join('\n') + '\n</urlset>\n',
);

// ── Estampar CACHE_NAME del service worker ───────────────────────────────

const swPath = abs('sw.js');
const swBefore = fs.readFileSync(swPath, 'utf8');
const swAfter = swBefore.replace(
    /const CACHE_NAME = '[^']*';/,
    `const CACHE_NAME = 'anime-destiny-${version}';`,
);
if (swAfter !== swBefore) fs.writeFileSync(swPath, swAfter, 'utf8');

// ── Reporte ──────────────────────────────────────────────────────────────

const kb = (s) => `${(s.length / 1024).toFixed(1)} KB`;
console.log(`Build OK — versión ${version}`);
console.log(`  css/bundle.min.css     ${kb(cssMin)}  (fuente ${kb(cssBundle)})`);
console.log(`  css/bundle-lite.min.css ${kb(cssLiteMin)}  (sin cards)`);
console.log(`  js/core-bundle.min.js  ${kb(jsMin)}  (fuente ${kb(jsBundle)})`);
console.log(`  mascota                ${kb(mascotJsRes.code)} JS + ${kb(mascotCssRes.code)} CSS  (v ${mascotVersion})`);
console.log(`  HTML estampados: ${stampedHtml}/${htmlFiles.length}`);
console.log(`  sw.js CACHE_NAME: anime-destiny-${version}`);
