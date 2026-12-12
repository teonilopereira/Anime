/**
 * anilist.js — Consulta a la API GraphQL de AniList desde las edge functions.
 *
 * Corta a los `timeoutMs` (una vista previa nunca debe demorar la pagina) y
 * devuelve null ante cualquier error: quien llama sirve la pagina sin tocar.
 * `fetchImpl` se inyecta en los tests.
 */
export const ANILIST_URL = 'https://graphql.anilist.co';

export async function anilistQuery(query, variables, { fetchImpl = fetch, timeoutMs = 2500 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(ANILIST_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ query, variables }),
            signal: ctrl.signal,
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (!json || json.errors || !json.data) return null;
        return json.data;
    } catch (_) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export function mediaTitle(title) {
    return (title && (title.english || title.romaji)) || '';
}

export function mediaAltTitle(title) {
    const main = mediaTitle(title);
    const alt = (title && (title.romaji || title.english)) || '';
    return alt && alt !== main ? alt : '';
}
