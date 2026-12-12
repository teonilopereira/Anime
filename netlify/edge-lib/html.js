/**
 * html.js — Utilidades puras para las edge functions: escapar texto y
 * reescribir las etiquetas del <head> de una pagina estatica.
 *
 * No depende de Deno ni de Node: lo importan las edge functions (Deno) y los
 * tests de Vitest (Node). Todo valor que llega aca puede venir de una API
 * ajena (AniList, MangaDex), asi que se escapa siempre antes de entrar al HTML.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

// Texto plano de una descripcion de AniList (trae <br>, <i>, entidades).
export function plainText(value) {
    return String(value == null ? '' : value)
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
}

// Recorta en el ultimo espacio antes de `max` (mismo criterio que la ficha).
export function recortar(texto, max = 155) {
    const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
    if (limpio.length <= max) return limpio;
    const corte = limpio.slice(0, max - 1);
    const ultimoEspacio = corte.lastIndexOf(' ');
    return (ultimoEspacio > max * 0.6 ? corte.slice(0, ultimoEspacio) : corte).trim() + '…';
}

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pone (o reemplaza) una etiqueta <meta>. `attr` es "name" o "property".
 * Si no existe, la agrega justo antes de </head>.
 */
export function setMeta(html, key, content, attr = 'name') {
    const tag = `<meta ${attr}="${escapeHtml(key)}" content="${escapeHtml(content)}">`;
    const re = new RegExp(`<meta\\s+${attr}="${escapeRegExp(key)}"[^>]*>`, 'i');
    if (re.test(html)) return html.replace(re, () => tag);
    return html.replace(/(\s*)<\/head>/i, (_m, sp) => `${sp}    ${tag}${sp}</head>`);
}

export function setTitle(html, title) {
    const tag = `<title>${escapeHtml(title)}</title>`;
    if (/<title>[\s\S]*?<\/title>/i.test(html)) return html.replace(/<title>[\s\S]*?<\/title>/i, () => tag);
    return html.replace(/(\s*)<\/head>/i, (_m, sp) => `${sp}    ${tag}${sp}</head>`);
}

export function setCanonical(html, url) {
    const tag = `<link rel="canonical" href="${escapeHtml(url)}">`;
    if (/<link rel="canonical"[^>]*>/i.test(html)) return html.replace(/<link rel="canonical"[^>]*>/i, () => tag);
    return html.replace(/(\s*)<\/head>/i, (_m, sp) => `${sp}    ${tag}${sp}</head>`);
}

export function setRobots(html, value) {
    return setMeta(html, 'robots', value, 'name');
}

/**
 * Aplica un juego completo de etiquetas para buscadores y vistas previas.
 * meta: { title, description, url, image, imageAlt, type, card }
 * Los campos ausentes no se tocan.
 */
export function applyHeadMeta(html, meta) {
    let out = html;
    if (meta.title) {
        out = setTitle(out, meta.title);
        out = setMeta(out, 'og:title', meta.title, 'property');
        out = setMeta(out, 'twitter:title', meta.title);
    }
    if (meta.description) {
        out = setMeta(out, 'description', meta.description);
        out = setMeta(out, 'og:description', meta.description, 'property');
        out = setMeta(out, 'twitter:description', meta.description);
    }
    if (meta.url) {
        out = setMeta(out, 'og:url', meta.url, 'property');
        out = setCanonical(out, meta.url);
    }
    if (meta.image) {
        out = setMeta(out, 'og:image', meta.image, 'property');
        out = setMeta(out, 'twitter:image', meta.image);
        // El ancho y alto de la pagina estatica son los de la imagen de marca.
        if (!/\/images\/brand\/og-card\.png$/.test(meta.image)) {
            out = out.replace(/[ \t]*<meta\s+property="og:image:(?:width|height)"[^>]*>\r?\n?/gi, '');
        }
        if (meta.imageAlt) {
            out = setMeta(out, 'og:image:alt', meta.imageAlt, 'property');
            out = setMeta(out, 'twitter:image:alt', meta.imageAlt);
        }
    }
    if (meta.type) out = setMeta(out, 'og:type', meta.type, 'property');
    if (meta.card) out = setMeta(out, 'twitter:card', meta.card);
    return out;
}

/** Reemplaza el contenido entre <!--marca--> y <!--/marca-->. */
export function fillSlot(html, name, content) {
    const re = new RegExp(`(<!--${escapeRegExp(name)}-->)[\\s\\S]*?(<!--\\/${escapeRegExp(name)}-->)`);
    return html.replace(re, (_m, a, b) => `${a}${content}${b}`);
}
