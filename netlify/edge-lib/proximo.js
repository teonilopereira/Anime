/**
 * proximo.js — Paginas "¿Cuándo sale el próximo capítulo?".
 *
 * Por que: "cuándo sale el capítulo N de X" es una de las busquedas de anime
 * mas comunes en castellano, y hoy la responden diarios con una nota suelta por
 * episodio. Mirudoku ya tiene ese dato (nextAiringEpisode de AniList); esto lo
 * publica como HTML que Google puede leer sin correr JavaScript, con la hora en
 * cada pais de habla hispana y donde verlo.
 *
 * Funciones puras: reciben los datos de AniList y devuelven HTML. La edge
 * function (netlify/edge-functions/proximo-capitulo.js) hace la consulta y las
 * mete en la pagina estatica proximo-capitulo.html.
 */
import { escapeHtml, recortar } from './html.js';
import { mediaTitle, mediaAltTitle } from './anilist.js';

export const SITE_URL = 'https://mirudoku.netlify.app';
const ZONA_AR = 'America/Argentina/Buenos_Aires';

// Uruguay comparte la hora de Argentina; Colombia y Ecuador, la de Peru.
export const PAISES = [
    { nombre: 'Argentina y Uruguay', zona: ZONA_AR },
    { nombre: 'Chile', zona: 'America/Santiago' },
    { nombre: 'Venezuela y Bolivia', zona: 'America/Caracas' },
    { nombre: 'Perú, Colombia y Ecuador', zona: 'America/Lima' },
    { nombre: 'México', zona: 'America/Mexico_City' },
    { nombre: 'España', zona: 'Europe/Madrid' },
];

const MEDIA_FIELDS = 'id title { romaji english } coverImage { extraLarge large } bannerImage status episodes format ' +
    'genres season seasonYear duration nextAiringEpisode { airingAt episode } ' +
    'studios(isMain: true) { nodes { name } } externalLinks { site url type }';

export const QUERY_TITULO = `query ($id: Int) { Media(id: $id, type: ANIME) { ${MEDIA_FIELDS}
  airingSchedule(notYetAired: true, perPage: 4) { nodes { episode airingAt } } } }`;

const LISTA_FIELDS = 'media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC, isAdult: false) ' +
    '{ id title { romaji english } coverImage { large } nextAiringEpisode { airingAt episode } }';
export const QUERY_LISTA = `query { a: Page(page: 1, perPage: 50) { ${LISTA_FIELDS} }
  b: Page(page: 2, perPage: 50) { ${LISTA_FIELDS} } }`;

export function urlTitulo(id, base = SITE_URL) {
    return `${base}/proximo-capitulo.html?id=${encodeURIComponent(String(id))}`;
}

// ── Fechas ───────────────────────────────────────────────────────────────

export function fechaLarga(epochSec, zona) {
    return new Intl.DateTimeFormat('es-AR', {
        timeZone: zona, weekday: 'long', day: 'numeric', month: 'long',
    }).format(new Date(epochSec * 1000));
}

export function hora(epochSec, zona) {
    return new Intl.DateTimeFormat('es-AR', {
        timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(epochSec * 1000));
}

function diaClave(epochSec, zona) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(epochSec * 1000));
}

/** "Faltan 2 días y 5 horas", "Faltan 3 horas y 10 minutos", "Ya salió". */
export function cuantoFalta(epochSec, nowMs = Date.now()) {
    const min = Math.floor((epochSec * 1000 - nowMs) / 60000);
    if (min <= 0) return 'Ya salió';
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    const m = min % 60;
    const p = (n, s, pl) => `${n} ${n === 1 ? s : pl}`;
    if (d > 0) return `Faltan ${p(d, 'día', 'días')}${h ? ` y ${p(h, 'hora', 'horas')}` : ''}`;
    if (h > 0) return `Faltan ${p(h, 'hora', 'horas')}${m ? ` y ${p(m, 'minuto', 'minutos')}` : ''}`;
    return `Faltan ${p(m, 'minuto', 'minutos')}`;
}

function etiquetaDia(epochSec, nowMs) {
    const dia = diaClave(epochSec, ZONA_AR);
    const hoy = diaClave(Math.floor(nowMs / 1000), ZONA_AR);
    const manana = diaClave(Math.floor(nowMs / 1000) + 86400, ZONA_AR);
    const fecha = fechaLarga(epochSec, ZONA_AR);
    if (dia === hoy) return `Hoy, ${fecha}`;
    if (dia === manana) return `Mañana, ${fecha}`;
    return fecha.charAt(0).toUpperCase() + fecha.slice(1);
}

// ── Pagina de un titulo ──────────────────────────────────────────────────

const GENEROS_ES = {
    Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama', Ecchi: 'Ecchi',
    Fantasy: 'Fantasía', Horror: 'Terror', 'Mahou Shoujo': 'Chicas mágicas', Mecha: 'Mecha',
    Music: 'Música', Mystery: 'Misterio', Psychological: 'Psicológico', Romance: 'Romance',
    'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Recuentos de la vida', Sports: 'Deportes',
    Supernatural: 'Sobrenatural', Thriller: 'Suspenso',
};

function enlacesStreaming(media) {
    const vistos = new Set();
    return (media.externalLinks || [])
        .filter((l) => l && l.type === 'STREAMING' && /^https:\/\/[^\s"'<>]+$/.test(String(l.url || '')))
        .filter((l) => {
            const k = String(l.site || '').toLowerCase();
            if (!k || vistos.has(k)) return false;
            vistos.add(k);
            return true;
        })
        .slice(0, 6);
}

function proximoEpisodio(media, nowMs) {
    const next = media.nextAiringEpisode;
    if (!next || !Number(next.airingAt) || Number(next.airingAt) * 1000 <= nowMs) return null;
    return { episode: Number(next.episode) || 0, airingAt: Number(next.airingAt) };
}

/**
 * Datos de la pagina de un titulo: { status, meta, html, robots }.
 * status 200 si hay proximo capitulo; 200 + noindex si no lo hay (termino o
 * sin fecha), asi la pagina sirve a quien llega pero no compite en Google.
 */
export function paginaTitulo(media, { nowMs = Date.now(), base = SITE_URL } = {}) {
    const titulo = mediaTitle(media.title);
    const alt = mediaAltTitle(media.title);
    const next = proximoEpisodio(media, nowMs);
    const cover = media.coverImage && (media.coverImage.extraLarge || media.coverImage.large);
    const fichaHref = `detalle.html?cat=anime&id=${encodeURIComponent(media.id)}`;
    const t = escapeHtml(titulo);

    const partes = [];
    partes.push(`<nav class="proximo-migas" aria-label="Migas de pan"><a href="proximo-capitulo.html">Próximos capítulos</a> <span aria-hidden="true">›</span> <span>${t}</span></nav>`);

    let h1;
    let cuerpo;
    let meta;
    if (next) {
        const esEstreno = next.episode <= 1;
        const fecha = fechaLarga(next.airingAt, ZONA_AR);
        const hs = hora(next.airingAt, ZONA_AR);
        h1 = esEstreno ? `¿Cuándo se estrena ${titulo}?` : `¿Cuándo sale el capítulo ${next.episode} de ${titulo}?`;
        const frase = esEstreno
            ? `${t} se estrena el <strong>${escapeHtml(fecha)} a las ${escapeHtml(hs)}</strong> (hora de Argentina).`
            : `El capítulo ${next.episode} de ${t} sale el <strong>${escapeHtml(fecha)} a las ${escapeHtml(hs)}</strong> (hora de Argentina).`;
        cuerpo = `<p class="proximo-cuando">${frase}</p>
            <p class="proximo-cuenta" data-airing-at="${next.airingAt}">${escapeHtml(cuantoFalta(next.airingAt, nowMs))}</p>
            <p class="proximo-local" data-airing-local="${next.airingAt}" hidden></p>`;
        const descr = esEstreno
            ? `${titulo} se estrena el ${fecha} a las ${hs} (Argentina). Horario en México, Chile, Perú, Colombia y España, y dónde verlo.`
            : `El capítulo ${next.episode} de ${titulo} sale el ${fecha} a las ${hs} (Argentina). Horario en México, Chile, Perú, Colombia y España, y dónde verlo.`;
        meta = {
            title: esEstreno
                ? `${titulo}: fecha y hora de estreno | Mirudoku`
                : `${titulo} capítulo ${next.episode}: fecha y hora de estreno | Mirudoku`,
            description: recortar(descr, 200),
        };
    } else {
        h1 = `¿Cuándo sale el próximo capítulo de ${titulo}?`;
        let texto;
        if (media.status === 'FINISHED') {
            texto = media.episodes
                ? `${t} ya terminó de emitirse: tiene ${Number(media.episodes)} episodios.`
                : `${t} ya terminó de emitirse.`;
        } else if (media.status === 'NOT_YET_RELEASED') {
            texto = `${t} todavía no tiene fecha de estreno confirmada.`;
        } else {
            texto = `Por ahora no hay fecha confirmada para el próximo capítulo de ${t}.`;
        }
        cuerpo = `<p class="proximo-cuando">${texto}</p>`;
        meta = {
            title: `${titulo}: próximo capítulo | Mirudoku`,
            description: recortar(`${titulo}: estado de emisión y próximos capítulos. Seguilo en Mirudoku.`, 200),
        };
    }

    partes.push(`<article class="proximo-ficha">
        ${cover ? `<img class="proximo-portada" src="${escapeHtml(cover)}" alt="Portada de ${t}" width="230" height="325" loading="eager">` : ''}
        <div class="proximo-info">
            <h1 class="proximo-titulo">${escapeHtml(h1)}</h1>
            ${alt ? `<p class="proximo-alt">También conocido como <em>${escapeHtml(alt)}</em></p>` : ''}
            ${cuerpo}
            <a class="proximo-cta" href="${fichaHref}">Seguilo en Mirudoku y marcá tus episodios</a>
        </div>
    </article>`);

    if (next) {
        const filas = PAISES.map((p) =>
            `<tr><th scope="row">${escapeHtml(p.nombre)}</th><td>${escapeHtml(fechaLarga(next.airingAt, p.zona))}</td><td>${escapeHtml(hora(next.airingAt, p.zona))}</td></tr>`).join('');
        partes.push(`<section class="proximo-seccion">
            <h2>Horario ${next.episode <= 1 ? 'del estreno' : `del capítulo ${next.episode}`} por país</h2>
            <table class="proximo-tabla"><thead><tr><th scope="col">País</th><th scope="col">Día</th><th scope="col">Hora</th></tr></thead><tbody>${filas}</tbody></table>
            <p class="proximo-nota">Es la hora de emisión en Japón según AniList. En las plataformas de streaming suele aparecer poco después, y a veces con unas horas de diferencia.</p>
        </section>`);
    }

    const links = enlacesStreaming(media);
    if (links.length) {
        partes.push(`<section class="proximo-seccion">
            <h2>Dónde ver ${t}</h2>
            <ul class="proximo-donde">${links.map((l) =>
                `<li><a href="${escapeHtml(l.url)}" rel="nofollow noopener" target="_blank">${escapeHtml(l.site)}</a></li>`).join('')}</ul>
            <p class="proximo-nota">Según AniList. Lo que está disponible puede cambiar según tu país.</p>
        </section>`);
    }

    const futuros = ((media.airingSchedule && media.airingSchedule.nodes) || [])
        .filter((n) => n && Number(n.airingAt) * 1000 > nowMs && (!next || Number(n.episode) !== next.episode))
        .slice(0, 3);
    if (futuros.length) {
        partes.push(`<section class="proximo-seccion">
            <h2>Capítulos que siguen</h2>
            <ul class="proximo-siguientes">${futuros.map((n) =>
                `<li><strong>Capítulo ${Number(n.episode)}</strong>: ${escapeHtml(fechaLarga(n.airingAt, ZONA_AR))}, ${escapeHtml(hora(n.airingAt, ZONA_AR))} (Argentina)</li>`).join('')}</ul>
        </section>`);
    }

    const datos = [];
    if (media.seasonYear) datos.push(String(media.seasonYear));
    if (media.episodes) datos.push(`${Number(media.episodes)} episodios`);
    const estudio = media.studios && media.studios.nodes && media.studios.nodes[0] && media.studios.nodes[0].name;
    if (estudio) datos.push(`estudio ${estudio}`);
    const generos = (media.genres || []).slice(0, 4).map((g) => GENEROS_ES[g] || g);
    if (generos.length) datos.push(generos.join(', '));
    if (datos.length) {
        partes.push(`<section class="proximo-seccion">
            <h2>Sobre ${t}</h2>
            <p>Anime · ${escapeHtml(datos.join(' · '))}. <a href="${fichaHref}">Ver la ficha completa</a>.</p>
        </section>`);
    }

    partes.push('<p class="proximo-volver"><a href="proximo-capitulo.html">Ver todos los capítulos que salen esta semana</a></p>');

    const image = media.bannerImage || cover || '';
    return {
        status: 200,
        robots: next ? 'index,follow' : 'noindex,follow',
        html: partes.join('\n'),
        meta: {
            ...meta,
            url: urlTitulo(media.id, base),
            image,
            imageAlt: titulo,
            type: 'article',
            card: media.bannerImage ? 'summary_large_image' : 'summary',
        },
    };
}

// ── Listado de la semana ─────────────────────────────────────────────────

/** Une las dos paginas de la consulta y deja solo lo que sale en los proximos 7 dias. */
export function proximosDeLista(data, nowMs = Date.now()) {
    const todos = [].concat((data && data.a && data.a.media) || [], (data && data.b && data.b.media) || []);
    const limite = nowMs / 1000 + 7 * 86400;
    const vistos = new Set();
    return todos
        .filter((m) => m && m.nextAiringEpisode && Number(m.nextAiringEpisode.airingAt) * 1000 > nowMs
            && Number(m.nextAiringEpisode.airingAt) <= limite)
        .filter((m) => (vistos.has(m.id) ? false : (vistos.add(m.id), true)))
        .sort((x, y) => x.nextAiringEpisode.airingAt - y.nextAiringEpisode.airingAt);
}

export function paginaLista(data, { nowMs = Date.now() } = {}) {
    const items = proximosDeLista(data, nowMs);
    if (!items.length) {
        return { status: 200, html: '<p class="proximo-vacio">No encontramos capítulos para los próximos días. Probá en un rato o mirá el <a href="calendario.html">calendario de estrenos</a>.</p>' };
    }
    const grupos = [];
    for (const m of items) {
        const etiqueta = etiquetaDia(m.nextAiringEpisode.airingAt, nowMs);
        let g = grupos[grupos.length - 1];
        if (!g || g.etiqueta !== etiqueta) {
            g = { etiqueta, items: [] };
            grupos.push(g);
        }
        g.items.push(m);
    }
    const html = grupos.map((g) => `<section class="proximo-dia">
        <h2>${escapeHtml(g.etiqueta)}</h2>
        <ul class="proximo-lista">${g.items.map((m) => {
            const titulo = mediaTitle(m.title);
            const ep = Number(m.nextAiringEpisode.episode) || 0;
            const img = m.coverImage && m.coverImage.large;
            return `<li><a class="proximo-item" href="proximo-capitulo.html?id=${encodeURIComponent(m.id)}">
                ${img ? `<img src="${escapeHtml(img)}" alt="" width="46" height="65" loading="lazy">` : ''}
                <span class="proximo-item-texto"><span class="proximo-item-titulo">${escapeHtml(titulo)}</span>
                <span class="proximo-item-cuando">${ep <= 1 ? 'Estreno' : `Capítulo ${ep}`} · ${escapeHtml(hora(m.nextAiringEpisode.airingAt, ZONA_AR))} hs</span></span>
            </a></li>`;
        }).join('')}</ul>
    </section>`).join('\n');
    return { status: 200, html };
}

/** Sitemap con una URL por anime en emision que tiene proximo capitulo. */
export function sitemapProximos(data, { nowMs = Date.now(), base = SITE_URL } = {}) {
    const todos = [].concat((data && data.a && data.a.media) || [], (data && data.b && data.b.media) || []);
    const ids = [...new Set(todos
        .filter((m) => m && m.nextAiringEpisode && Number(m.nextAiringEpisode.airingAt) * 1000 > nowMs)
        .map((m) => Number(m.id))
        .filter((id) => Number.isInteger(id) && id > 0))];
    const urls = [`${base}/proximo-capitulo.html`].concat(ids.map((id) => urlTitulo(id, base)));
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        urls.map((u) => `  <url>\n    <loc>${escapeHtml(u)}</loc>\n    <changefreq>daily</changefreq>\n  </url>`).join('\n') +
        '\n</urlset>\n';
}
