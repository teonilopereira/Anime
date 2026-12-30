/**
 * proximo-tomo.js — Paginas "¿Cuándo sale el próximo tomo?" de novelas ligeras.
 *
 * Por que: "cuándo sale el tomo N de X" es la pregunta que mas se hace quien
 * sigue una novela ligera, y AniList no trae fechas de tomos. RanobeDB si:
 * cada tomo con su fecha en Japon y en cada traduccion. Esto lo publica como
 * HTML que Google puede leer sin JavaScript, igual que las paginas de
 * "próximo capítulo" del anime (ver proximo.js).
 *
 * Funciones puras: reciben los datos de AniList y RanobeDB y devuelven HTML.
 * La edge function (netlify/edge-functions/proximo-tomo.js) hace las consultas.
 */
import { escapeHtml, plainText, recortar } from './html.js';
import { mediaTitle, mediaAltTitle } from './anilist.js';
import { RANOBEDB_WEB } from './ranobedb.js';

export const SITE_URL = 'https://mirudoku.netlify.app';
const ZONA_AR = 'America/Argentina/Buenos_Aires';

const MEDIA_FIELDS = 'id title { romaji english native } synonyms coverImage { extraLarge large } bannerImage ' +
    'status format volumes genres description(asHtml: false) startDate { year }';

// type: MANGA + format NOVEL: lo mismo que usa el catalogo de Novelas.
export const QUERY_NOVELA = `query ($id: Int) { Media(id: $id, type: MANGA, format: NOVEL) { ${MEDIA_FIELDS} } }`;

const LISTA_FIELDS = (status) => `media(type: MANGA, format: NOVEL, ${status ? `status: ${status}, ` : ''}sort: POPULARITY_DESC, isAdult: false) ` +
    '{ id title { romaji english } coverImage { large } status }';

/** Novelas en curso mas seguidas: el listado de /proximo-tomo.html. */
export const QUERY_EN_CURSO = `query { a: Page(page: 1, perPage: 50) { ${LISTA_FIELDS('RELEASING')} } }`;

/** Novelas mas seguidas (todas): el sitemap de novelas. */
export const QUERY_SITEMAP = `query {
  a: Page(page: 1, perPage: 50) { ${LISTA_FIELDS('')} }
  b: Page(page: 2, perPage: 50) { ${LISTA_FIELDS('')} }
  c: Page(page: 3, perPage: 50) { ${LISTA_FIELDS('')} }
  d: Page(page: 4, perPage: 50) { ${LISTA_FIELDS('')} }
  e: Page(page: 1, perPage: 50) { ${LISTA_FIELDS('RELEASING')} }
  f: Page(page: 2, perPage: 50) { ${LISTA_FIELDS('RELEASING')} } }`;

export function urlTomo(id, base = SITE_URL) {
    return `${base}/proximo-tomo.html?id=${encodeURIComponent(String(id))}`;
}

export function urlFicha(id, base = SITE_URL) {
    return `${base}/detalle.html?cat=novelas&id=${encodeURIComponent(String(id))}`;
}

// ── Fechas de RanobeDB ───────────────────────────────────────────────────
// Vienen como numero AAAAMMDD. 99 en el dia o el mes = todavia sin precisar;
// 99999999 = anunciado sin fecha.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function fechaValida(n) {
    const v = Number(n);
    if (!Number.isInteger(v) || v < 19000101 || v >= 99990000) return false;
    const mes = Math.floor(v / 100) % 100;
    return mes >= 1 && (mes <= 12 || mes === 99);
}

/** "25 de diciembre de 2026", "diciembre de 2026" o "2026". */
export function fechaTomo(n) {
    if (!fechaValida(n)) return '';
    const v = Number(n);
    const anio = Math.floor(v / 10000);
    const mes = Math.floor(v / 100) % 100;
    const dia = v % 100;
    if (mes === 99) return String(anio);
    if (dia === 99 || dia === 0) return `${MESES[mes - 1]} de ${anio}`;
    return `${dia} de ${MESES[mes - 1]} de ${anio}`;
}

/** Hoy como AAAAMMDD, en hora de Argentina. */
export function hoyClave(nowMs = Date.now()) {
    const s = new Intl.DateTimeFormat('en-CA', {
        timeZone: ZONA_AR, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(nowMs));
    return Number(s.replace(/-/g, ''));
}

function diasHasta(n, nowMs) {
    const v = Number(n);
    const dia = v % 100;
    const mes = Math.floor(v / 100) % 100;
    if (dia === 99 || dia === 0 || mes === 99) return null;
    const objetivo = Date.UTC(Math.floor(v / 10000), mes - 1, dia);
    const hoy = hoyClave(nowMs);
    const base = Date.UTC(Math.floor(hoy / 10000), Math.floor(hoy / 100) % 100 - 1, hoy % 100);
    return Math.round((objetivo - base) / 86400000);
}

/** "Sale hoy", "Sale mañana", "Faltan 9 días". */
export function cuantoFaltaTomo(n, nowMs = Date.now()) {
    const d = diasHasta(n, nowMs);
    if (d == null || d < 0) return '';
    if (d === 0) return 'Sale hoy';
    if (d === 1) return 'Sale mañana';
    return `Faltan ${d} días`;
}

// ── Tomos ────────────────────────────────────────────────────────────────

export const IDIOMAS = [
    { codigo: 'ja', nombre: 'Japón', adjetivo: 'en Japón' },
    { codigo: 'en', nombre: 'Inglés', adjetivo: 'en inglés' },
    { codigo: 'es', nombre: 'Español', adjetivo: 'en español' },
];

function fechaEn(book, lang, olang) {
    const fechas = (book && book.c_release_dates) || {};
    const f = fechas[lang];
    if (f != null) return Number(f);
    // Sin fecha por idioma: la general es la del idioma original.
    if (lang === olang && book && book.c_release_date != null) return Number(book.c_release_date);
    return null;
}

/**
 * Resume una serie de RanobeDB por idioma: { ja: {ultimo, proximo}, en, es }.
 * Cuenta solo los tomos principales ("main"); los numera por su orden, porque
 * sort_order puede saltear numeros (Re:Zero tiene el tomo 47 en sort_order 49).
 * `proximo` puede ser { numero, fecha: null } si esta anunciado sin fecha.
 */
export function resumenTomos(series, nowMs = Date.now()) {
    const olang = (series && series.olang) || 'ja';
    const hoy = hoyClave(nowMs);
    const principales = ((series && series.books) || [])
        .filter((b) => b && b.book_type === 'main')
        .slice()
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
        .map((b, i) => ({ book: b, numero: i + 1 }));
    const out = { total: principales.length };
    for (const { codigo } of IDIOMAS) {
        let ultimo = null;
        let proximo = null;
        for (const t of principales) {
            const f = fechaEn(t.book, codigo, olang);
            if (f == null) continue;
            if (fechaValida(f) && f <= hoy) {
                ultimo = { numero: t.numero, fecha: f };
            } else if (!proximo) {
                proximo = { numero: t.numero, fecha: fechaValida(f) ? f : null };
            }
        }
        out[codigo] = { ultimo, proximo };
    }
    return out;
}

/** Proximos tomos de la serie (principales y extras) con fecha, en orden. */
export function proximosTomos(series, nowMs = Date.now(), max = 5) {
    const olang = (series && series.olang) || 'ja';
    const hoy = hoyClave(nowMs);
    return ((series && series.books) || [])
        .map((b) => ({ book: b, fecha: fechaEn(b, olang, olang) }))
        .filter((x) => x.fecha != null && fechaValida(x.fecha) && x.fecha > hoy)
        .sort((a, b) => a.fecha - b.fecha)
        .slice(0, max)
        .map((x) => ({
            titulo: String(x.book.romaji || x.book.title || '').trim(),
            extra: x.book.book_type !== 'main',
            fecha: x.fecha,
        }));
}

// ── Pagina de una novela ─────────────────────────────────────────────────

const GENEROS_ES = {
    Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama', Ecchi: 'Ecchi',
    Fantasy: 'Fantasía', Horror: 'Terror', 'Mahou Shoujo': 'Chicas mágicas', Mecha: 'Mecha',
    Music: 'Música', Mystery: 'Misterio', Psychological: 'Psicológico', Romance: 'Romance',
    'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Recuentos de la vida', Sports: 'Deportes',
    Supernatural: 'Sobrenatural', Thriller: 'Suspenso',
};

/** Titulos con los que buscar la serie en RanobeDB, del mas al menos probable. */
export function titulosParaBuscar(media) {
    const t = (media && media.title) || {};
    return [t.romaji, t.english, t.native, ...((media && media.synonyms) || []).slice(0, 2)]
        .map((x) => String(x || '').trim())
        .filter(Boolean);
}

/** "el 25 de diciembre de 2026", "en diciembre de 2026" o "en 2026". */
export function cuandoTomo(n) {
    const v = Number(n);
    const exacta = v % 100 !== 99 && v % 100 !== 0 && Math.floor(v / 100) % 100 !== 99;
    return `${exacta ? 'el' : 'en'} ${fechaTomo(n)}`;
}

/**
 * Datos de la pagina de una novela: { status, meta, html, robots }.
 * `series` es la serie de RanobeDB, o null si no se encontro. Sin serie la
 * pagina sirve a quien llega (link a la ficha) pero no compite en Google.
 */
export function paginaNovela(media, series, { nowMs = Date.now(), base = SITE_URL } = {}) {
    const titulo = mediaTitle(media.title);
    const alt = mediaAltTitle(media.title);
    const cover = media.coverImage && (media.coverImage.extraLarge || media.coverImage.large);
    const fichaHref = `detalle.html?cat=novelas&id=${encodeURIComponent(media.id)}`;
    const t = escapeHtml(titulo);
    const resumen = series ? resumenTomos(series, nowMs) : null;
    const ja = resumen && resumen.ja;
    const sigue = ja && ja.proximo;

    const partes = [];
    partes.push(`<nav class="proximo-migas" aria-label="Migas de pan"><a href="proximo-tomo.html">Próximos tomos</a> <span aria-hidden="true">›</span> <span>${t}</span></nav>`);

    let h1;
    let cuerpo;
    let meta;
    if (sigue) {
        h1 = `¿Cuándo sale el tomo ${sigue.numero} de ${titulo}?`;
        const falta = sigue.fecha ? cuantoFaltaTomo(sigue.fecha, nowMs) : '';
        cuerpo = sigue.fecha
            ? `<p class="proximo-cuando">El tomo ${sigue.numero} de ${t} sale en Japón <strong>${escapeHtml(cuandoTomo(sigue.fecha))}</strong>.</p>`
            : `<p class="proximo-cuando">El tomo ${sigue.numero} de ${t} ya está anunciado en Japón, todavía sin fecha.</p>`;
        if (falta) cuerpo += `\n            <p class="proximo-cuenta">${escapeHtml(falta)}</p>`;
        const descr = sigue.fecha
            ? `El tomo ${sigue.numero} de la novela ligera ${titulo} sale en Japón ${cuandoTomo(sigue.fecha)}. Por qué tomo va cada edición.`
            : `El tomo ${sigue.numero} de la novela ligera ${titulo} ya está anunciado en Japón. Por qué tomo va cada edición.`;
        meta = {
            title: `${titulo} tomo ${sigue.numero}: fecha de salida | Mirudoku`,
            description: recortar(descr, 200),
        };
    } else {
        h1 = `¿Cuándo sale el próximo tomo de ${titulo}?`;
        let texto;
        if (ja && ja.ultimo && (media.status === 'FINISHED' || series.publication_status === 'completed')) {
            texto = `${t} ya terminó: el último tomo es el ${ja.ultimo.numero}, que salió en Japón ${escapeHtml(cuandoTomo(ja.ultimo.fecha))}.`;
        } else if (ja && ja.ultimo) {
            texto = `Todavía no hay fecha para el tomo ${ja.ultimo.numero + 1} de ${t}. El último que salió en Japón es el ${ja.ultimo.numero} (${escapeHtml(fechaTomo(ja.ultimo.fecha))}).`;
        } else if (media.status === 'FINISHED') {
            texto = `${t} ya terminó de publicarse.`;
        } else {
            texto = `Por ahora no tenemos las fechas de los tomos de ${t}.`;
        }
        cuerpo = `<p class="proximo-cuando">${texto}</p>`;
        meta = {
            title: `${titulo}: próximo tomo de la novela | Mirudoku`,
            description: recortar(`${titulo}: cuántos tomos tiene la novela ligera, por cuál va cada edición y cuándo sale el próximo.`, 200),
        };
    }

    partes.push(`<article class="proximo-ficha">
        ${cover ? `<img class="proximo-portada" src="${escapeHtml(cover)}" alt="Portada de ${t}" width="230" height="325" loading="eager">` : ''}
        <div class="proximo-info">
            <h1 class="proximo-titulo">${escapeHtml(h1)}</h1>
            ${alt ? `<p class="proximo-alt">También conocida como <em>${escapeHtml(alt)}</em></p>` : ''}
            ${cuerpo}
            <a class="proximo-cta" href="${fichaHref}">Seguila en Mirudoku y marcá tus tomos</a>
        </div>
    </article>`);

    if (resumen && resumen.total) {
        const filas = IDIOMAS
            .filter(({ codigo }) => resumen[codigo].ultimo || resumen[codigo].proximo)
            .map(({ codigo, nombre }) => {
                const r = resumen[codigo];
                const ultimo = r.ultimo ? `Tomo ${r.ultimo.numero} (${fechaTomo(r.ultimo.fecha)})` : 'Todavía ninguno';
                const prox = r.proximo
                    ? `Tomo ${r.proximo.numero}${r.proximo.fecha ? ` (${fechaTomo(r.proximo.fecha)})` : ' (sin fecha)'}`
                    : 'Sin anunciar';
                return `<tr><th scope="row">${escapeHtml(nombre)}</th><td>${escapeHtml(ultimo)}</td><td>${escapeHtml(prox)}</td></tr>`;
            }).join('');
        partes.push(`<section class="proximo-seccion">
            <h2>Por qué tomo va cada edición</h2>
            <table class="proximo-tabla"><thead><tr><th scope="col">Edición</th><th scope="col">Último publicado</th><th scope="col">Próximo</th></tr></thead><tbody>${filas}</tbody></table>
            ${resumen.es.ultimo || resumen.es.proximo ? '' : '<p class="proximo-nota">Todavía no hay datos de una edición en español de esta novela.</p>'}
            <p class="proximo-nota">Cuenta los tomos principales: ${resumen.total} en total contando los anunciados. Las historias cortas y los extras van aparte.</p>
        </section>`);
    }

    const siguientes = series ? proximosTomos(series, nowMs) : [];
    if (siguientes.length > 1 || (siguientes.length === 1 && siguientes[0].extra)) {
        partes.push(`<section class="proximo-seccion">
            <h2>Lo que viene en Japón</h2>
            <ul class="proximo-siguientes">${siguientes.map((s) =>
                `<li><strong>${escapeHtml(fechaTomo(s.fecha))}</strong>: ${escapeHtml(s.titulo)}${s.extra ? ' (extra)' : ''}</li>`).join('')}</ul>
        </section>`);
    }

    const datos = [];
    if (media.startDate && media.startDate.year) datos.push(`desde ${Number(media.startDate.year)}`);
    const generos = (media.genres || []).slice(0, 4).map((g) => GENEROS_ES[g] || g);
    if (generos.length) datos.push(generos.join(', '));
    const sinopsis = recortar(plainText(media.description), 320);
    partes.push(`<section class="proximo-seccion">
            <h2>Sobre ${t}</h2>
            ${sinopsis ? `<p class="proximo-sinopsis" lang="en">${escapeHtml(sinopsis)}</p>` : ''}
            <p>Novela ligera${datos.length ? ` · ${escapeHtml(datos.join(' · '))}` : ''}. <a href="${fichaHref}">Ver la ficha completa</a>.</p>
        </section>`);

    if (series && Number(series.id) > 0) {
        partes.push(`<p class="proximo-nota proximo-fuente">Fechas de tomos: <a href="${RANOBEDB_WEB}/series/${Number(series.id)}" rel="noopener" target="_blank">RanobeDB</a> (licencia ODbL). Pueden cambiar si la editorial mueve una fecha.</p>`);
    }
    partes.push('<p class="proximo-volver"><a href="proximo-tomo.html">Ver más novelas en curso</a></p>');

    const indexable = Boolean(resumen && resumen.total);
    return {
        status: 200,
        robots: indexable ? 'index,follow' : 'noindex,follow',
        html: partes.join('\n'),
        meta: {
            ...meta,
            url: urlTomo(media.id, base),
            image: cover || '',
            imageAlt: titulo,
            type: 'article',
            card: 'summary',
        },
    };
}

// ── Listado y sitemap ────────────────────────────────────────────────────

function unirPaginas(data, claves) {
    const vistos = new Set();
    return claves
        .flatMap((k) => (data && data[k] && data[k].media) || [])
        .filter((m) => m && Number.isInteger(Number(m.id)) && Number(m.id) > 0)
        .filter((m) => (vistos.has(m.id) ? false : (vistos.add(m.id), true)));
}

export function paginaListaTomos(data) {
    const items = unirPaginas(data, ['a']);
    if (!items.length) {
        return { status: 200, html: '<p class="proximo-vacio">No pudimos traer las novelas en este momento. Probá en un rato o mirá el <a href="novelas.html">catálogo de novelas</a>.</p>' };
    }
    const html = `<section class="proximo-dia">
        <h2>Novelas en curso más seguidas</h2>
        <ul class="proximo-lista">${items.map((m) => {
            const titulo = mediaTitle(m.title);
            const img = m.coverImage && m.coverImage.large;
            return `<li><a class="proximo-item" href="proximo-tomo.html?id=${encodeURIComponent(m.id)}">
                ${img ? `<img src="${escapeHtml(img)}" alt="" width="46" height="65" loading="lazy">` : ''}
                <span class="proximo-item-texto"><span class="proximo-item-titulo">${escapeHtml(titulo)}</span>
                <span class="proximo-item-cuando">Ver cuándo sale el próximo tomo</span></span>
            </a></li>`;
        }).join('')}</ul>
    </section>`;
    return { status: 200, html };
}

/**
 * Sitemap de novelas: la ficha de las 200 novelas mas seguidas y la pagina
 * del proximo tomo de las que siguen en curso. El sitemap estatico (que arma
 * el build) solo tenia 10 novelas.
 */
export function sitemapNovelas(data, { base = SITE_URL } = {}) {
    const todas = unirPaginas(data, ['a', 'b', 'c', 'd', 'e', 'f']);
    const enCurso = todas.filter((m) => m.status === 'RELEASING');
    const url = (loc, freq) => `  <url>\n    <loc>${escapeHtml(loc)}</loc>\n    <changefreq>${freq}</changefreq>\n  </url>`;
    const urls = [url(`${base}/proximo-tomo.html`, 'weekly')]
        .concat(enCurso.map((m) => url(urlTomo(m.id, base), 'weekly')))
        .concat(todas.map((m) => url(urlFicha(m.id, base), 'monthly')));
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        urls.join('\n') +
        '\n</urlset>\n';
}
