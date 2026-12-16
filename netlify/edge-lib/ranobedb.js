/**
 * ranobedb.js — Consulta a la API de RanobeDB (https://ranobedb.org/api/docs/v0)
 * desde las edge functions.
 *
 * RanobeDB es la base de novelas ligeras: trae cada tomo con su fecha de
 * salida en Japon y en cada traduccion, que AniList no tiene. Pide no pasar de
 * 60 consultas por minuto y uso no comercial: por eso solo se consulta desde la
 * edge function, con la respuesta cacheada en la CDN de Netlify por horas.
 *
 * Igual que anilistQuery: corta a los `timeoutMs` y devuelve null ante
 * cualquier error. `fetchImpl` se inyecta en los tests.
 */
export const RANOBEDB_API = 'https://ranobedb.org/api/v0';
export const RANOBEDB_WEB = 'https://ranobedb.org';

export async function ranobeGet(path, { fetchImpl = fetch, timeoutMs = 4000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(`${RANOBEDB_API}${path}`, {
            headers: { Accept: 'application/json' },
            signal: ctrl.signal,
        });
        if (!res.ok) return null;
        const json = await res.json();
        return json && typeof json === 'object' ? json : null;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Busca la serie de RanobeDB que corresponde a una novela de AniList.
 *
 * La busqueda de RanobeDB no filtra por id de AniList, pero cada serie trae su
 * `anilist_id`: se busca por titulo y se abren los primeros resultados hasta
 * dar con el que tiene ese id. Nunca se elige por parecido de titulo solo: una
 * coincidencia falsa publicaria fechas de otra obra.
 *
 * Devuelve { series } si la encontro, { series: null } si RanobeDB respondio
 * todo y ninguna coincide, y null si alguna consulta fallo.
 */
export async function buscarSeriePorAnilist(anilistId, titulos, { fetchImpl = fetch, maxAbiertas = 4 } = {}) {
    const vistos = new Set();
    let abiertas = 0;
    let respondio = false;
    let fallo = false;
    for (const titulo of titulos) {
        const q = String(titulo || '').trim();
        if (!q || vistos.has(q.toLowerCase())) continue;
        vistos.add(q.toLowerCase());
        const busqueda = await ranobeGet(`/series?q=${encodeURIComponent(q)}&limit=5`, { fetchImpl });
        if (!busqueda) { fallo = true; continue; }
        respondio = true;
        const ids = (Array.isArray(busqueda.series) ? busqueda.series : [])
            .map((s) => Number(s && s.id))
            .filter((id) => Number.isInteger(id) && id > 0);
        for (const id of ids) {
            if (abiertas >= maxAbiertas) return fallo ? null : { series: null };
            abiertas += 1;
            const data = await ranobeGet(`/series/${id}`, { fetchImpl });
            const series = data && data.series;
            if (!series) { fallo = true; continue; }
            if (Number(series.anilist_id) === Number(anilistId)) return { series };
        }
    }
    // Si algo no respondio, no se puede decir que la serie no existe: quien
    // llama lo trata como falla pasajera y no como "sin datos".
    return respondio && !fallo ? { series: null } : null;
}
