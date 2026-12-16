// Sinopsis por episodio desde Jikan (MyAnimeList). Cachea también el
// "sin datos" para no repetir requests (límite Jikan: 3 req/s, 60/min).
var JIKAN_EP_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
// Sin timeout, un Jikan caído que cuelga la conexión (su forma típica de fallar)
// deja el modal en "Cargando..." y nunca llega al fallback de Kitsu.
var EP_FETCH_TIMEOUT_MS = 8000;

function fetchConTimeout(url, opts) {
    var o = Object.assign({}, opts);
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        o.signal = AbortSignal.timeout(EP_FETCH_TIMEOUT_MS);
    }
    return fetch(url, o);
}

async function fetchJikanEpisode(malId, ep) {
    if (!malId || !ep) return null;
    var cacheKey = 'jikan_ep_' + malId + '_' + ep;
    try {
        var cached = localStorage.getItem(cacheKey);
        if (cached) {
            var parsed = JSON.parse(cached);
            if (Date.now() < parsed.expiry) return parsed.data;
        }
    } catch (_) {}

    try {
        var resp = await fetchConTimeout('https://api.jikan.moe/v4/anime/' + encodeURIComponent(malId) + '/episodes/' + encodeURIComponent(ep));
        if (!resp.ok) return null;
        var json = await resp.json();
        var d = json?.data || null;
        var data = d ? {
            title: d.title || '',
            synopsis: d.synopsis || '',
            filler: !!d.filler,
            recap: !!d.recap
        } : null;
        try {
            localStorage.setItem(cacheKey, JSON.stringify({ data: data, expiry: Date.now() + JIKAN_EP_CACHE_TTL }));
        } catch (_) {}
        return data;
    } catch (err) {
        console.warn('fetchJikanEpisode error:', err);
        return null;
    }
}

// Fallback: sinopsis por episodio desde Kitsu (cuando Jikan/MAL está caído).
// Kitsu no tiene datos de relleno/recap, solo título y sinopsis.
async function resolveKitsuAnimeId(anilistId) {
    if (!anilistId) return null;
    var cacheKey = 'kitsu_id_' + anilistId;
    try {
        var cached = localStorage.getItem(cacheKey);
        if (cached) {
            // El "sin mapeo" vence: Kitsu agrega mapeos de AniList con el tiempo
            // (sobre todo de anime en emisión) y antes quedaba negado para siempre.
            // Un id real no cambia, así que ese se guarda sin vencimiento.
            // 'null' es el formato viejo del negativo (sin vencimiento): se reintenta.
            if (cached !== 'null' && cached.charAt(0) !== '{') return cached;
            if (cached !== 'null' && Date.now() < JSON.parse(cached).expiry) return null;
        }
    } catch (_) {}

    try {
        var resp = await fetchConTimeout('https://kitsu.app/api/edge/mappings?filter%5BexternalSite%5D=anilist/anime&filter%5BexternalId%5D=' + encodeURIComponent(anilistId) + '&include=item', {
            headers: { 'Accept': 'application/vnd.api+json' }
        });
        if (!resp.ok) return null;
        var json = await resp.json();
        var kitsuId = json?.included?.[0]?.type === 'anime' ? String(json.included[0].id) : null;
        try {
            localStorage.setItem(cacheKey, kitsuId || JSON.stringify({ expiry: Date.now() + JIKAN_EP_CACHE_TTL }));
        } catch (_) {}
        return kitsuId;
    } catch (err) {
        console.warn('resolveKitsuAnimeId error:', err);
        return null;
    }
}

async function fetchKitsuEpisode(anilistId, ep) {
    if (!anilistId || !ep) return null;
    var kitsuId = await resolveKitsuAnimeId(anilistId);
    if (!kitsuId) return null;

    var cacheKey = 'kitsu_ep_' + kitsuId + '_' + ep;
    try {
        var cached = localStorage.getItem(cacheKey);
        if (cached) {
            var parsed = JSON.parse(cached);
            if (Date.now() < parsed.expiry) return parsed.data;
        }
    } catch (_) {}

    try {
        var resp = await fetchConTimeout('https://kitsu.app/api/edge/anime/' + encodeURIComponent(kitsuId) + '/episodes?filter%5Bnumber%5D=' + encodeURIComponent(ep), {
            headers: { 'Accept': 'application/vnd.api+json' }
        });
        if (!resp.ok) return null;
        var json = await resp.json();
        var attrs = json?.data?.[0]?.attributes || null;
        var data = attrs ? {
            title: attrs.titles?.en_us || attrs.canonicalTitle || '',
            synopsis: attrs.synopsis || attrs.description || ''
        } : null;
        try {
            localStorage.setItem(cacheKey, JSON.stringify({ data: data, expiry: Date.now() + JIKAN_EP_CACHE_TTL }));
        } catch (_) {}
        return data;
    } catch (err) {
        console.warn('fetchKitsuEpisode error:', err);
        return null;
    }
}

async function showEpisodeInfoModal(item, epNum, isAnime, categoria, coverHint) {
    const modal = document.getElementById('resumenModal');
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');
    
    if (!modal || !modalTitle || !modalBody) return;

    const label = isAnime ? 'Episodio' : 'Volumen';
    modalTitle.textContent = `${label} ${epNum}`;
    replaceChildrenWithTextElement(modalBody, 'p', 'Cargando información...');
    modal.style.display = 'flex';

    try {
        let html = '';
        
        if (isAnime) {
            // Buscar si hay streamingEpisodes en los datos del anime
            const episodes = item.streamingEpisodes || [];
            let streamEp = null;

            if (episodes.length >= epNum) {
                streamEp = episodes[epNum - 1];
            } else {
                // Fallback: buscar por el número de episodio en el título
                streamEp = episodes.find(e => {
                    const match = String(e.title).match(/Episode\s+(\d+)/i);
                    return match && parseInt(match[1], 10) === epNum;
                });
            }

            let title = `Episodio ${epNum}`;
            let synopsis = 'Sin resumen individual disponible. Marcá tu progreso y completá el anime.';
            let thumbnail = '';
            let site = '';

            if (streamEp) {
                title = streamEp.title || `Episodio ${epNum}`;
                thumbnail = streamEp.thumbnail || '';
                site = streamEp.site || '';
                synopsis = `Este episodio está disponible oficialmente en ${site}. Marcá tu progreso y completá el anime.`;
            }

            // Sinopsis real del episodio: Jikan (MAL) primero, Kitsu de fallback
            let fillerLabel = 'No especificado (Canon probable)';
            let fillerColor = '#22c55e';
            let epSynopsis = '';
            const jikanEp = await fetchJikanEpisode(item?.mal_id, epNum);
            if (jikanEp) {
                if (jikanEp.title) title = jikanEp.title;
                if (jikanEp.synopsis) epSynopsis = jikanEp.synopsis;
                if (jikanEp.filler) {
                    fillerLabel = 'Relleno';
                    fillerColor = '#f59e0b';
                } else if (jikanEp.recap) {
                    fillerLabel = 'Recap';
                    fillerColor = '#94a3b8';
                } else {
                    fillerLabel = 'Canon';
                }
            }
            if (!epSynopsis) {
                const kitsuEp = await fetchKitsuEpisode(item?.id, epNum);
                if (kitsuEp) {
                    if (kitsuEp.title && (!jikanEp || !jikanEp.title)) title = kitsuEp.title;
                    if (kitsuEp.synopsis) epSynopsis = kitsuEp.synopsis;
                }
            }
            if (epSynopsis) {
                synopsis = epSynopsis.replace(/\s*\(Source:.*?\)\s*$/i, '').trim();
            }

            if (typeof translateText === 'function') {
                if (title && !title.startsWith('Episodio')) {
                    try { title = await translateText(title); } catch (_) {}
                }
                if (epSynopsis) {
                    try { synopsis = await translateText(synopsis); } catch (_) {}
                }
            }

            html = `
                <div class="modal-episode-info" style="display: flex; flex-direction: column; gap: 15px;">
                    ${thumbnail ? `
                        <div class="modal-episode-thumb" style="width: 100%; max-height: 220px; overflow: hidden; border-radius: 8px; border: 1px solid var(--accent-cyan); box-shadow: 0 4px 15px rgba(var(--accent-cyan-rgb), 0.25);">
                            <img src="${safeUrl(thumbnail)}" alt="${escapeHtml(title)}" style="width: 100%; height: 100%; object-fit: cover;">
                        </div>
                    ` : ''}
                    <h3 style="color: var(--accent-cyan); margin: 0; font-size: 1.4rem; font-family: 'Orbitron', sans-serif;">${escapeHtml(title)}</h3>
                    <div class="modal-meta" style="font-size: 0.9rem; color: #aaa;">
                        <p style="margin: 4px 0;"><strong>Número de episodio:</strong> ${epNum}</p>
                        <p style="margin: 4px 0;"><strong>Tipo / Estado:</strong> <span style="color: ${fillerColor}; font-weight: bold; padding: 2px 6px; background: ${fillerColor}15; border: 1px solid ${fillerColor}; border-radius: 4px;">${escapeHtml(fillerLabel)}</span></p>
                        ${site ? `<p style="margin: 4px 0;"><strong>Streaming Oficial:</strong> <span style="color: #fff; padding: 2px 6px; background: rgba(var(--accent-cyan-rgb), 0.1); border-radius: 4px; border: 1px solid var(--accent-cyan);">${escapeHtml(site)}</span></p>` : ''}
                    </div>
                    <div class="modal-synopsis" style="border-top: 1px solid rgba(255, 255, 255, 0.1); padding-top: 12px; margin-top: 5px;">
                        <h4 style="margin: 0 0 8px 0; color: #fff; font-size: 1rem;">${epSynopsis ? 'RESUMEN' : 'INFORMACIÓN'}</h4>
                        <p style="margin: 0; color: #ccc; line-height: 1.5; font-size: 0.95rem;">${escapeHtml(synopsis)}</p>
                    </div>
                </div>
            `;
        } else {
            const fallbackLabel = categoria === 'novelas' ? 'Novela' : 'Manga';
            const fallbackArticle = categoria === 'novelas' ? 'esta novela' : 'este manga';
            const title = `${item.titulo || item.title || fallbackLabel} - Volumen ${epNum}`;
            const chapters = item.chapters || 'No especificado';
            const typeLabel = categoria === 'novelas' ? 'Canon (Novela Original)' : 'Canon (Manga Original)';
            const synopsis = `Contenido correspondiente al Volumen ${epNum} de ${item.titulo || item.title || fallbackArticle}. Registrá tu lectura marcándolo en la cuadrícula principal.`;

            const isMangaDexUuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
            const hasMangaDexSource = isMangaDexUuid(item?.id) || isMangaDexUuid(item?.mangadex_id) || isMangaDexUuid(item?.mangaDexId);

            // Pista de portada: la tapa que ya se veía en el tomo de la grilla
            // (portada específica del volumen). Se muestra al instante y luego,
            // si MangaDex resuelve una mejor, se reemplaza.
            const hintCover = (typeof coverHint === 'string' && coverHint) ? coverHint : '';
            let coverHtml = hintCover
                ? `
                <div class="modal-volume-cover">
                    <img src="${safeUrl(hintCover)}" alt="Portada Volumen ${epNum}" referrerpolicy="no-referrer">
                </div>
            `
                : `
                <div class="modal-volume-cover modal-volume-cover--empty" aria-hidden="true">
                    <span>Portada del volumen no disponible</span>
                </div>
            `;

            const canResolveCover = typeof window.resolveMangaDexCoverForVolume === 'function'
                && (categoria === 'manga' || hasMangaDexSource);

            if (canResolveCover) {
                try {
                    const coverUrl = await window.resolveMangaDexCoverForVolume(item, epNum);
                    if (coverUrl) {
                        coverHtml = `
                            <div class="modal-volume-cover">
                                <img src="${safeUrl(coverUrl)}" alt="Portada Volumen ${epNum}" referrerpolicy="no-referrer">
                            </div>
                        `;
                    }
                } catch (cErr) {
                    console.warn("No se pudo cargar la portada del volumen en MangaDex:", cErr);
                }
            }

            html = `
                <div class="modal-volume-info" style="display: flex; flex-direction: column; gap: 15px;">
                    ${coverHtml}
                    <h3 style="color: var(--accent-purple); margin: 0; font-size: 1.4rem; font-family: 'Orbitron', sans-serif;">${escapeHtml(title)}</h3>
                    <div class="modal-meta" style="font-size: 0.9rem; color: #aaa;">
                        <p style="margin: 4px 0;"><strong>Volumen:</strong> ${epNum}</p>
                        <p style="margin: 4px 0;"><strong>Tipo:</strong> <span style="color: #22c55e; font-weight: bold; padding: 2px 6px; background: rgba(34, 197, 94, 0.1); border: 1px solid #22c55e; border-radius: 4px;">${escapeHtml(typeLabel)}</span></p>
                        <p style="margin: 4px 0;"><strong>Capítulos totales:</strong> ${escapeHtml(String(chapters))}</p>
                    </div>
                    <div class="modal-synopsis" style="border-top: 1px solid rgba(255, 255, 255, 0.1); padding-top: 12px; margin-top: 5px;">
                        <h4 style="margin: 0 0 8px 0; color: #fff; font-size: 1rem;">INFORMACIÓN</h4>
                        <p style="margin: 0; color: #ccc; line-height: 1.5; font-size: 0.95rem;">${escapeHtml(synopsis)}</p>
                    </div>
                </div>
            `;
        }

        modalBody.innerHTML = html;
    } catch (error) {
        console.error('Error al mostrar información detallada:', error);
        replaceChildrenWithTextElement(modalBody, 'p', 'Error al cargar la información. Intentá de nuevo.');
    }
}
async function renderApiResult(item, apiCat) {
    if (item) {
        renderApiDetalle(item, apiCat);
        return true;
    }
    return false;
}

const DETALLE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Último recurso cuando el id no resuelve: buscar la obra por nombre. Rescata
// dos casos que antes morían en "No encontrado":
//   1. la ficha se abrió con un id que ya no existe (o de la fuente equivocada);
//   2. la API que le tocaba por id está caída y la otra fuente sí la tiene.
// Se prueba AniList primero: ordena por popularidad, así que "Kimetsu no
// Yaiba" da la obra principal. MangaDex devolvía como primer resultado un
// spin-off (otro género, un solo tomo) y la ficha mostraba la obra equivocada.
// Las portadas por tomo salen igual de MangaDex a partir del id de AniList.
// MangaDex queda de respaldo para manga si AniList no responde (no tiene
// novelas ligeras: para una novela devolvía su adaptación a manga).
async function buscarDetallePorTitulo(nombre, categoria) {
    const titulo = String(nombre || '').trim();
    if (titulo.length < 2) return null;

    // Solo manga: buscar una novela por título en MangaDex abría su manga.
    const usaMangaDex = categoria === 'manga';
    const fuentes = [];
    if (typeof window.buscarEnApi === 'function') {
        fuentes.push({ nombre: 'anilist', buscar: () => window.buscarEnApi(titulo, categoria) });
    }
    if (usaMangaDex && typeof window.searchMangaDex === 'function') {
        fuentes.push({ nombre: 'mangadex', buscar: () => window.searchMangaDex(titulo, 1) });
    }

    for (const fuente of fuentes) {
        try {
            const resultados = await fuente.buscar();
            const primero = Array.isArray(resultados) ? resultados[0] : null;
            if (primero) return primero;
        } catch (e) {
            AnimeDestiny.reportError(fuente.nombre, 'Error al buscar detalle por título', { titulo, categoria, error: String(e?.message ?? e) });
        }
    }
    return null;
}

async function cargarDetalleDesdeApi(id, categoria, nombre) {
    if (categoria !== 'manga' && categoria !== 'anime' && categoria !== 'novelas') return false;

    setDetailViewState('loading');

    const esBiblioteca = categoria === 'manga' || categoria === 'novelas';

    // Fase 1: AniList por ID numérico
    if (id && Number.isFinite(Number(id))) {
        const getById = categoria === 'anime' ? window.getAnimeById : window.getMangaById;
        if (typeof getById === 'function') {
            try {
                const found = await getById(id);
                if (found) return renderApiResult(found, categoria);
            } catch (e) {
                AnimeDestiny.reportError('anilist', 'Error al obtener detalle por ID', { id, categoria, error: String(e?.message ?? e) });
            }
        }
    }

    // Fase 2: MangaDex por UUID (solo manga/novelas). Se exige UUID: con un id
    // numérico la petición a /manga/{id} era un 400 asegurado y gastaba un
    // request al pedo antes de caer al fallback.
    if (esBiblioteca && DETALLE_UUID_RE.test(String(id)) && typeof window.getMangaDexById === 'function') {
        try {
            const found = await window.getMangaDexById(id);
            if (found) return renderApiResult(found, categoria);
        } catch (e) {
            AnimeDestiny.reportError('mangadex', 'Error inesperado en getMangaDexById', { id, categoria, error: String(e?.message ?? e) });
        }
    }

    // Fase 3: búsqueda por título (cierra la grieta del fallback y da plan B si
    // una API está caída).
    const porTitulo = await buscarDetallePorTitulo(nombre, categoria);
    if (porTitulo) return renderApiResult(porTitulo, categoria);

    return false;
}

function renderApiDetalle(item, apiCat) {
    var synopsisField = item.sinopsis || item.synopsis || item.description || '';
    if (synopsisField && typeof translateText === 'function') {
        translateText(synopsisField).then(function (translated) {
            item.sinopsis = translated;
            renderDetalle(item, item.title || item.titulo || '', apiCat);
        });
    } else {
        renderDetalle(item, item.title || item.titulo || '', apiCat);
    }
}

(function initDetallePage() {
    var params = getParams();
    // Se admite entrar con id O con nombre: los enlaces del cat\u00E1logo traen id,
    // pero las URLs del sitemap/SEO usan solo ?cat=&nombre= (no hay forma de
    // saber el id de AniList en build). Sin id, la Fase 3 resuelve por t\u00EDtulo y
    // applyDetailSeo fija el canonical al id real una vez cargada la obra.
    if ((!params.id && !params.nombre) || !params.cat) {
        setDetailViewState('error', 'Faltan par\u00E1metros', 'Us\u00E1 el cat\u00E1logo para elegir un t\u00EDtulo.');
        return;
    }

    var retryBtn = document.getElementById('detail-error-retry');
    var intentoDesde = Date.now();

    function mostrarFalloDeCarga() {
        var falloEn = window.AnimeDestiny?.internals?.anilistFalloEn || 0;
        var sinRed = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (sinRed || falloEn >= intentoDesde) {
            // Fall\u00F3 la conexi\u00F3n o AniList, no es que el t\u00EDtulo no exista.
            setDetailViewState('error',
                trOr('detail.err_conexion', 'No se pudo cargar'),
                trOr('detail.err_conexion_msg', 'Hubo un problema al conectar con AniList. Revis\u00E1 tu conexi\u00F3n y toc\u00E1 Reintentar.'));
            var kicker = document.getElementById('detail-error-kicker');
            if (kicker) kicker.textContent = trOr('detail.err_conexion_kicker', 'Error de conexi\u00F3n');
            if (retryBtn) retryBtn.hidden = false;
        } else {
            setDetailViewState('error', trOr('detail.no_encontrado_kicker', 'No encontrado'), 'No se pudo encontrar el t\u00EDtulo en las APIs.');
            if (retryBtn) retryBtn.hidden = true;
        }
    }

    function trOr(key, fallback) {
        var out = window.AppI18n && typeof window.AppI18n.t === 'function' ? window.AppI18n.t(key) : '';
        return out && out.charAt(0) !== '[' ? out : fallback;
    }

    if (retryBtn) {
        retryBtn.addEventListener('click', function () {
            retryBtn.hidden = true;
            intentoDesde = Date.now();
            cargarDetalleDesdeApi(params.id, params.cat, params.nombre).then(function (found) {
                if (!found) mostrarFalloDeCarga();
            });
        });
    }

    cargarDetalleDesdeApi(params.id, params.cat, params.nombre).then(function (found) {
        if (!found) mostrarFalloDeCarga();
        // Los comentarios se escopean por id: sin id (entrada por nombre) no se
        // cargan para no mezclar hilos bajo una clave vac\u00EDa.
        if (params.id && window.AnimeDestiny?.Comments?.load) {
            window.AnimeDestiny.Comments.load(params.cat, params.id);
        }
    });
})();

