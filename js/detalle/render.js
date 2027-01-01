// formatMediaStatus se movio a js/utils.js (bundle): comparar.js tambien lo
// necesita y esa pagina no carga los scripts de detalle. El bundle siempre se
// carga antes que este archivo, asi que el global ya esta disponible aca.

// Countdown del próximo episodio (un solo timer vivo por página)
function formatCountdown(msLeft) {
    const totalMin = Math.max(0, Math.floor(msLeft / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

function startNextEpCountdown(localLayout) {
    if (window.__nextEpTimer) {
        clearInterval(window.__nextEpTimer);
        window.__nextEpTimer = null;
    }
    const el = localLayout.querySelector('[data-airing-at]');
    if (!el) return;
    const airingMs = Number(el.getAttribute('data-airing-at')) * 1000;
    if (!airingMs) return;

    function tick() {
        const left = airingMs - Date.now();
        if (left <= 0) {
            el.textContent = '¡Ya disponible!';
            clearInterval(window.__nextEpTimer);
            window.__nextEpTimer = null;
            return;
        }
        el.textContent = formatCountdown(left);
    }
    tick();
    window.__nextEpTimer = setInterval(tick, 30000);
}

// Ficha ya contada para la mision "abri 3 fichas": renderDetalle puede correr
// mas de una vez para el mismo titulo (recarga de datos) y eso no es otra ficha.
let _missionDetailId = null;

function renderDetalle(item, nombreUrl, categoria) {
    if (window.AppMissions && item && item.id != null && String(item.id) !== _missionDetailId) {
        _missionDetailId = String(item.id);
        window.AppMissions.track('detail');
    }
    window.__lastRenderedItem = AnimeDestiny.internals.__lastRenderedItem = item;
    window.__lastRenderedCategory = AnimeDestiny.internals.__lastRenderedCategory = categoria;

    const localLayout = document.getElementById('detail-local-layout');
    if (!localLayout) return;

    if (window.__nextEpTimer) {
        clearInterval(window.__nextEpTimer);
        window.__nextEpTimer = null;
    }

    setDetailViewState('local');

    item = normalizeDetailItem(item);
    if (!item) {
        const title = nombreUrl ? `No encontrado: ${nombreUrl}` : 'No encontrado';
        document.title = title;
        const backHref = categoria === 'novelas' ? 'novelas.html' : (categoria === 'anime' ? 'anime.html' : 'manga.html');
        localLayout.innerHTML = `
            <h1 class="detail-title">${escapeHtml(title)}</h1>
            <p class="detail-subtitle">Volvé al catálogo para elegir otro.</p>
            <a class="detail-back" href="${escapeHtml(backHref)}">Volver al catálogo</a>
        `;
        return;
    }

    try {
        document.body.setAttribute('data-detail-cat', String(categoria || 'manga'));
    } catch { /* no-op (body attr) */ }

    // Marcar el botón activo del navbar según la categoría del detalle
    try {
        const nav = document.querySelector('.destiny-navbar');
        if (nav) {
            nav.querySelectorAll('.nav-btn').forEach(a => a.classList.remove('active'));
            const map = { manga: 'manga.html', anime: 'anime.html', novelas: 'novelas.html' };
            const href = map[categoria] || 'manga.html';
            const active = nav.querySelector(`a.nav-btn[href="${href}"]`);
            if (active) active.classList.add('active');
        }
    } catch { /* no-op (navbar) */ }

    const generos = parseGeneros(item);
    const anio = item.anio ?? item.año ?? null;
    const resumen = item.resumen ?? null;
    const plataforma = item.plataforma ?? null;
    const desarrollador = item.desarrollador ?? item.developer ?? null;
    const editor = item.editor ?? item.publisher ?? null;

    const volumenes = item.volumes ?? item.volumenes ?? item.volumen ?? item.vols ?? null;
    // Cantidad de tomos declarada por la API. Muchas obras (en curso, o
    // indexadas sin lastVolume) la traen en 0/null aunque tengan tomos
    // publicados: en ese caso se resuelve luego contra MangaDex (ver
    // resolveEffectiveVolumeCount más abajo), así que no es const.
    let totalVols = parseVolumenes(volumenes);
    const userId = getCurrentUserIdSafe();

    // El titulo va con el nombre de la obra primero: es lo que se lee en la
    // pestana, en el resultado de Google y al compartir el link.
    const pageTitle = `${item.titulo} | Mirudoku`;
    document.title = pageTitle;

    const isManga = categoria === 'manga' || !categoria;
    const isNovela = categoria === 'novelas';
    const isAnime = categoria === 'anime';
    const isMangaOrNovela = isManga || isNovela;
    const rawStatus = item.status || item.estado || '';
    const isAiring = String(rawStatus).toUpperCase() === 'RELEASING';
    const status = formatMediaStatus(rawStatus, categoria) || 'Sin dato';
    // Total desconocido: en emisión no es un faltante sino algo que todavía no
    // existe; terminada (o sin estado) es un dato que la API no trae.
    const missingTotal = detailMissingTotalLabel(rawStatus);

    // Próximo episodio (solo anime en emisión; airingAt es epoch absoluto,
    // así el countdown queda bien aunque el detalle venga del cache de 1h)
    const nextEp = item.nextAiringEpisode || null;
    const nextEpMs = nextEp && Number(nextEp.airingAt) ? Number(nextEp.airingAt) * 1000 : 0;
    let nextEpHtml = '';
    if (isAnime && isAiring && nextEp && nextEpMs > Date.now()) {
        const fecha = new Date(nextEpMs).toLocaleString('es-AR', {
            weekday: 'short', day: 'numeric', month: 'short',
            hour: '2-digit', minute: '2-digit', hour12: false
        });
        nextEpHtml = `
            <div class="next-episode-card">
                <span class="next-ep-dot" aria-hidden="true"></span>
                <div class="next-ep-body">
                    <span class="next-ep-label">Próximo episodio</span>
                    <strong class="next-ep-num">EP ${Number(nextEp.episode) || '?'}</strong>
                    <span class="next-ep-when">${escapeHtml(fecha)} hs</span>
                    <a class="next-ep-link" href="proximo-capitulo.html?id=${encodeURIComponent(item.id)}">Horario por país</a>
                </div>
                <div class="next-ep-countdown" data-airing-at="${Number(nextEp.airingAt)}"></div>
            </div>
        `;
    }

    // Novela en curso: tarjeta hacia la página "¿Cuándo sale el próximo tomo?"
    // (la arma el servidor con las fechas de RanobeDB). Solo con id de AniList.
    if (isNovela && isAiring && /^\d{1,9}$/.test(String(item.id || ''))) {
        nextEpHtml = `
            <div class="next-episode-card next-vol-card">
                <span class="next-ep-dot" aria-hidden="true"></span>
                <div class="next-ep-body">
                    <span class="next-ep-label">Próximo tomo</span>
                    <strong class="next-ep-num">¿Cuándo sale?</strong>
                    <a class="next-ep-link" href="proximo-tomo.html?id=${encodeURIComponent(item.id)}">Ver la fecha en Japón, inglés y español</a>
                </div>
            </div>
        `;
    }

    // Cuadraditos en emisión: si conocemos el próximo episodio sabemos cuántos
    // salieron, aunque AniList no publique el total (episodes: null en emisión).
    // Solo aplica con una única temporada: la numeración de nextAiringEpisode
    // es propia de esta entrada de AniList.
    const nextEpNum = (isAnime && isAiring && nextEp && nextEpMs > Date.now())
        ? (Number(nextEp.episode) || 0)
        : 0;
    const airedCount = nextEpNum > 0 ? nextEpNum - 1 : 0;
    const score = item.score ?? item.puntaje ?? item.calificacion ?? 'Sin dato';
    // Puntaje de AniList (0–10) también en estrellas, estilo QRating de solo
    // lectura: cinco estrellas rellenas en proporción (9,1 → 4,55 estrellas).
    const scoreNum = Number(score);
    const scoreStarsHtml = Number.isFinite(scoreNum) && scoreNum > 0
        ? `<span class="q-rating q-rating--readonly" role="img" aria-label="${escapeHtml(String(scoreNum))} de 10" style="--q-rating-pct:${Math.min(100, Math.round(scoreNum * 10))}%"></span>`
        : '';
    const countLabel = isMangaOrNovela ? 'Volúmenes' : isAnime ? 'Capítulos' : 'Capítulos';
    const countValue = isMangaOrNovela ? (volumenes || missingTotal) : isAnime ? (item.capitulos || item.episodios || item.episodes || missingTotal) : missingTotal;
    // Segunda tarjeta: antes decía "Vol." y repetía los volúmenes con un "1"
    // de relleno cuando la API no los informaba (obras en curso), así que la
    // ficha anunciaba un solo tomo aunque la grilla mostrara todos. Ahora el
    // manga muestra sus capítulos y el anime sus temporadas.
    const secondStatLabel = isMangaOrNovela ? 'Capítulos' : 'Temporadas';
    const secondStatValue = isMangaOrNovela
        ? (Number(item.chapters ?? item.capitulos) || missingTotal)
        : (isAnime ? (getAnimeStructure(item).temporadasCount || 'Sin dato') : 'No aplica');

    const summaryText = resumen || item.sinopsis || item.descripcion || item.info || 'Sin sinopsis disponible.';

    // Preguntas frecuentes: texto único long-tail + rich result de FAQ. Se arma
    // con los datos que ya se muestran en la ficha (ver buildDetailFaq).
    const faq = buildDetailFaq({
        titulo: item.titulo, categoria, isAnime, isMangaOrNovela,
        countLabel, countValue, status, anio, generos,
        studios: item.studios, summaryText, score
    });

    // Meta tags (description/OG/Twitter), canonical, JSON-LD de la obra, migas de
    // pan y FAQ: ver applyDetailSeo en js/detalle/render-sections.js.
    applyDetailSeo(item, { categoria, isAnime, generos, summaryText, pageTitle, faqEntries: faq.entries });

    // Migas de pan visibles: además del BreadcrumbList del JSON-LD, dan enlaces
    // internos reales (Inicio y categoría) para que el crawler llegue a la ficha.
    const breadcrumbHtml = `
        <nav class="detail-breadcrumb" aria-label="Migas de pan">
            <a href="index.html">Inicio</a>
            <span aria-hidden="true">›</span>
            <a href="${escapeHtml(isAnime ? 'anime.html' : (isNovela ? 'novelas.html' : 'manga.html'))}">${escapeHtml(isAnime ? 'Anime' : (isNovela ? 'Novelas' : 'Manga'))}</a>
            <span aria-hidden="true">›</span>
            <span class="detail-breadcrumb-current">${escapeHtml(item.titulo)}</span>
        </nav>`;

    const demografiaHtml = item.demografia
        ? `<span class="card-demographic demographic-${escapeHtml(item.demografia)}">${escapeHtml(item.demografia)}</span>`
        : '';

    // AniList manda los generos en ingles ("Action"); el chip muestra el
    // nombre en el idioma elegido. Los datos (SEO, FAQ, filtros) siguen igual.
    const etiquetaGenero = (g) => {
        const G = window.AnimeDestiny && window.AnimeDestiny.Genres;
        try { return (G && typeof G.etiqueta === 'function' && G.etiqueta(g)) || g; } catch { return g; }
    };
    const generosHtml = generos.length
        ? generos.map(g => `<span class="detail-chip">${escapeHtml(etiquetaGenero(g))}</span>`).join('')
        : `<span class="detail-chip detail-chip-muted">Sin dato</span>`;

    // Estudios (solo anime): chips que enlazan a la ficha del estudio. Se
    // enlaza por nombre (no tenemos el id acá) y estudio.html lo resuelve.
    const studiosArr = isAnime && Array.isArray(item.studios) ? item.studios.filter(Boolean) : [];
    const studiosHtml = studiosArr.length
        ? `<div class="detail-section">
                <h2 class="detail-section-title">ESTUDIOS</h2>
                <div class="detail-chips">${studiosArr.map(s =>
                    `<a class="detail-chip detail-chip-link" href="estudio.html?name=${encodeURIComponent(s)}">${escapeHtml(s)}</a>`
                ).join('')}</div>
            </div>`
        : '';

    // Seguidores: solo lo trae MangaDex (/statistics). En obras de AniList el
    // dato no existe y la celda directamente no se dibuja.
    const follows = Number(item.follows) || 0;
    const followsHtml = follows > 0 ? `
            <div class="detail-stat">
                <div class="detail-stat-icon"><i data-lucide="users"></i></div>
                <div class="detail-stat-content"><span>Seguidores</span><strong>${escapeHtml(follows.toLocaleString('es-AR'))}</strong></div>
            </div>
    ` : '';

    // Puntaje de MyAnimeList debajo del de AniList: sale de Jikan con el idMal
    // que ya trae la ficha (ver js/detalle/mal-stats.js). Se pinta después.
    const Mal = window.DetalleMal;
    const mostrarMal = !!(Mal && item.mal_id);

    const detailStatsHtml = `
        <div class="detail-stat-grid">
            <div class="detail-stat">
                <div class="detail-stat-icon"><i data-lucide="book-open"></i></div>
                <div class="detail-stat-content"><span>${escapeHtml(countLabel)}</span><strong${isMangaOrNovela ? ' data-stat-vols' : ''}>${escapeHtml(String(countValue))}</strong></div>
            </div>
            <div class="detail-stat">
                <div class="detail-stat-icon"><i data-lucide="book"></i></div>
                <div class="detail-stat-content"><span>${escapeHtml(secondStatLabel)}</span><strong>${escapeHtml(String(secondStatValue))}</strong></div>
            </div>
            <div class="detail-stat">
                <div class="detail-stat-icon"><i data-lucide="check-circle"></i></div>
                <div class="detail-stat-content"><span>Estado</span><strong>${escapeHtml(status)}</strong></div>
            </div>
            <div class="detail-stat">
                <div class="detail-stat-icon"><i data-lucide="star"></i></div>
                <div class="detail-stat-content"><span>Puntaje</span><strong>${escapeHtml(String(score))}</strong>${scoreStarsHtml}${mostrarMal ? '<span id="detailMalScore" class="detail-stat-mal-wrap" hidden></span>' : ''}</div>
            </div>
            ${followsHtml}
        </div>
    `;

    // ── Tráiler ── (ver buildTrailerHtml en js/detalle/render-sections.js)
    const trailerHtml = buildTrailerHtml(item);

    // ── Dónde ver / Dónde leer ── (ver js/detalle/watch-links.js)
    const watchLinksHtml = window.DetalleWatchLinks ? window.DetalleWatchLinks.html(item, isAnime) : '';

    // ── Información y etiquetas ── (ver js/detalle/info.js)
    const infoHtml = window.DetalleInfo ? window.DetalleInfo.html(item, categoria) : '';

    let extraBlockHtml = '';
    let progressPanelHtml = '';

    // Builder de un cuadradito de volumen (compartido: render inicial + "Mostrar más")
    const VOL_CHUNK = 120;
    const buildVolButton = (v) => {
        const active = UserStore.getItem(volumeStorageKey(userId, item.id, v, categoria)) ? ' is-active' : '';
        // Cada tomo tiene forma de portada (2:3) y muestra la tapa real del
        // volumen: arranca con la portada principal y loadDetailVolCovers() la
        // reemplaza por la del tomo (MangaDex); data-vol la identifica para el
        // reemplazo. Tocar el tomo abre la portada en grande (ver el volumen);
        // el botón "Leído" de la esquina marca el progreso sin salir de la grilla.
        return `
                <div class="cuadrado-wrapper cuadrado-wrapper--tomo">
                    <button class="vol-btn cuadrado-item has-cover vol-tomo${active}" type="button" data-vol-ver="${v}" aria-label="Ver portada del volumen ${v}">
                        <img class="vol-cover" data-vol="${v}" src="${safeUrl(item.img)}" alt="Portada del volumen ${v}" loading="lazy" referrerpolicy="no-referrer">
                        <span class="num-cap">${String(v).padStart(2, '0')}</span>
                        <span class="vol-leido-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>
                    </button>
                    <button class="vol-check-btn${active}" type="button" data-vol="${v}" aria-pressed="${active ? 'true' : 'false'}" aria-label="Marcar volumen ${v} como leído">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                        <span>Leído</span>
                    </button>
                </div>
            `;
    };

    if (isMangaOrNovela) {
        const markedVolumes = Array.from({ length: totalVols }, (_, i) => {
            const v = i + 1;
            return UserStore.getItem(volumeStorageKey(userId, item.id, v, categoria)) ? 1 : 0;
        }).reduce((acc, value) => acc + value, 0);
        const pct = totalVols > 0 ? Math.round((markedVolumes / totalVols) * 100) : 0;
        progressPanelHtml = `
            <div class="detail-progress-card"${totalVols > 0 ? '' : ' hidden'}>
                <div class="detail-progress-head">
                    <span>Progreso</span>
                    <strong>${pct}% visto</strong>
                </div>
                <div class="detail-progress-track q-linear">
                    <div class="detail-progress-fill q-linear__bar" style="width:${pct}%"></div>
                </div>
                <div class="detail-progress-meta">${markedVolumes} de ${totalVols} volúmenes marcados</div>
            </div>
        `;
        // Render por bloques para no inyectar cientos de nodos de una. Cuando la
        // API no declaró tomos (totalVols === 0) la grilla arranca vacía con un
        // aviso de carga y se completa al resolver el conteo real en MangaDex
        // (resolveEffectiveVolumeCount, en el bloque de eventos de abajo).
        const firstChunk = Math.min(VOL_CHUNK, totalVols);
        let buttons = '';
        for (let v = 1; v <= firstChunk; v++) buttons += buildVolButton(v);
        if (totalVols > firstChunk) {
            buttons += `<button type="button" class="vol-grid-more">Mostrar más (${totalVols - firstChunk} restantes)</button>`;
        }

        extraBlockHtml = `
            <div class="detail-section">
                <h2 class="detail-h2">Volúmenes</h2>
                <p class="detail-help" data-vol-help${totalVols > 0 ? '' : ' hidden'}>Tocá un tomo para ver su portada; usá el botón "Leído" para marcarlo.</p>
                <p class="detail-help" data-vol-loading${totalVols > 0 ? ' hidden' : ''}>Buscando los tomos publicados…</p>
                <div class="vol-grid" data-manga-id="${escapeHtml(item.id)}" data-total-vols="${totalVols}">${buttons}</div>
                <p class="capitulos-empty" data-vol-empty hidden>La API no informó tomos para este título.</p>
            </div>
        `;
    }

    if (isAnime) {
        const animeStructure = getAnimeStructure(item);
        const temporadas = animeStructure.temporadas;
        const temporadasCount = temporadas.length;
        // En emisión sin total publicado: usar los episodios ya emitidos
        const singleSeason = temporadasCount <= 1;
        const totalEps = Number(animeStructure.capitulos)
            || (singleSeason ? airedCount : 0);
        let watchedEpisodes = 0;
        temporadas.forEach((season, seasonIdx) => {
            const eps = Number(season.episodios) || (singleSeason ? airedCount : 0);
            for (let ep = 1; ep <= eps; ep++) {
                const key = episodeStorageKey(userId, item.id, seasonIdx, ep);
                if (UserStore.getItem(key)) watchedEpisodes++;
            }
        });
        const pct = totalEps > 0 ? Math.round((watchedEpisodes / totalEps) * 100) : 0;
        // En emisión con total conocido: detrás de lo visto, en gris claro, lo
        // que ya salió (el "buffer" de QLinearProgress).
        const airedPct = totalEps > 0 && airedCount > 0 && airedCount < totalEps
            ? Math.round((airedCount / totalEps) * 100) : 0;
        const bufferHtml = airedPct
            ? `<div class="q-linear__buffer" style="width:${airedPct}%" title="${airedCount} de ${totalEps} emitidos"></div>`
            : '';
        progressPanelHtml = `
            <div class="detail-progress-card">
                <div class="detail-progress-head">
                    <span>Progreso</span>
                    <strong>${pct}% visto</strong>
                </div>
                <div class="detail-progress-track q-linear">
                    ${bufferHtml}
                    <div class="detail-progress-fill q-linear__bar" style="width:${pct}%"></div>
                </div>
                <div class="detail-progress-meta">${watchedEpisodes} de ${totalEps || 0} capítulos marcados</div>
            </div>
        `;

        const tabs = temporadasCount > 1
            ? temporadas.map((t, idx) => {
                const active = idx === 0 ? ' is-active' : '';
                const name = t.nombre || `Temporada ${idx + 1}`;
                return `<button class="season-tab q-tab${active}" type="button" role="tab" data-season="${idx}">${escapeHtml(name)}</button>`;
            }).join('')
            : '';

        extraBlockHtml = `
            <div class="detail-section">
                <h2 class="detail-h2">Capítulos</h2>
                ${progressPanelHtml}
                ${tabs ? `<div class="season-tabs q-tabs" role="tablist" aria-label="Temporadas">${tabs}</div>` : ""}
                <p class="detail-help">Tocá un capítulo para marcarlo en verde (guardado por usuario).</p>
                <div class="ep-grid" id="epGrid"></div>
            </div>
        `;
    }
    // ── Temporadas ──
    // Las secuelas/precuelas en formato de serie salen de "Relacionados" y se
    // muestran aparte, en orden. Acá solo se pinta la cadena directa (la que ya
    // viene en el item); el resto lo completa DetalleTemporadas.hidratar() una
    // vez que el detalle está en el DOM.
    var Temporadas = window.DetalleTemporadas;
    var cadenaTemporadas = (isAnime && Temporadas) ? Temporadas.cadenaDirecta(item) : null;
    var temporadasHtml = cadenaTemporadas ? Temporadas.htmlSeccion(cadenaTemporadas, true) : '';

    // ── Openings y endings ──
    // Acá solo va un ancla vacía: los temas no vienen en el item, hay que
    // pedirlos a AnimeThemes. DetalleThemes.hidratar() la reemplaza por la
    // sección o la borra si el anime no está indexado ahí.
    var Themes = window.DetalleThemes;
    var mostrarThemes = isAnime && Themes && item.id != null;
    var themesHtml = mostrarThemes ? '<div id="detailThemes" hidden></div>' : '';

    // ── Related items ── (ver buildRelatedHtml en js/detalle/render-sections.js)
    var relatedHtml = buildRelatedHtml(item, cadenaTemporadas);
    var recommendationsHtml = buildRecommendationsHtml(item, cadenaTemporadas);

    // ── Personajes y seiyuus ── (ver buildCharactersHtml en js/detalle/render-sections.js)
    var charactersHtml = buildCharactersHtml(item);

    // ── Banner ── (ver buildBannerHtml en js/detalle/render-sections.js)
    var bannerHtml = buildBannerHtml(item);

    let backHref = isAnime ? 'anime.html' : (isNovela ? 'novelas.html' : 'manga.html');
    try {
        const last = sessionStorage.getItem('lastCatalogUrl');
        if (last) backHref = last;
    } catch { /* no-op (sessionStorage) */ }

    localLayout.innerHTML = `
        ${bannerHtml}
        <div class="detail-grid vn-page">
            <div class="detail-cover vn-panel vn-cover">
                <img src="${safeUrl(item.img)}" alt="${escapeHtml(item.titulo)}" width="460" height="690" decoding="async" fetchpriority="high" data-fallback-catalog="1" data-title="${escapeHtml(item.titulo)}">
            </div>
            <div class="detail-info">
                <div class="vn-panel vn-title">
                    ${breadcrumbHtml}
                    <div class="vn-title-tags">
                        ${demografiaHtml}
                        <div class="detail-status${isAiring ? ' is-airing' : ''}"><span><i data-lucide="${isAiring ? 'radio' : 'check-circle'}"></i></span> ${escapeHtml(status)}</div>
                    </div>
                    <h1 class="detail-title">${escapeHtml(item.titulo)}</h1>
                    ${nextEpHtml}
                </div>
                ${detailStatsHtml}

                <div class="vn-panel vn-actions">
                    <div class="detail-actions-bar">
                        <button class="action-btn share-btn" type="button" aria-label="Compartir" title="Compartir"><i data-lucide="share-2"></i></button>
                        <button class="action-btn fav-btn" type="button" aria-label="Favorito"><i data-lucide="heart"></i></button>
                        <button class="action-btn viewed-btn" type="button" aria-label="Marcar como visto"><i data-lucide="eye"></i><span class="vn-viewed-label" aria-hidden="true">¡Visto!</span></button>
                    </div>

                    <div class="watch-status-bar q-btn-toggle" role="group" aria-label="Estado de seguimiento">
                        <button class="watch-status-pill q-btn-toggle__btn" type="button" data-wstatus="viendo" aria-pressed="false">${isAnime ? 'Viendo' : 'Leyendo'}</button>
                        <button class="watch-status-pill q-btn-toggle__btn" type="button" data-wstatus="pendiente" aria-pressed="false">Pendiente</button>
                        <button class="watch-status-pill q-btn-toggle__btn" type="button" data-wstatus="pausado" aria-pressed="false">En pausa</button>
                        <button class="watch-status-pill q-btn-toggle__btn" type="button" data-wstatus="abandonado" aria-pressed="false">Abandonado</button>
                    </div>
                </div>

                <div class="detail-section detail-section-synopsis vn-panel vn-synopsis">
                    <h2 class="detail-section-title">SINOPSIS</h2>
                    <div class="vn-bubble">
                        <p class="detail-synopsis-text is-clamped" id="detailSynopsisText">${escapeHtml(String(summaryText))}</p>
                        <button type="button" class="detail-see-more" aria-expanded="false" aria-controls="detailSynopsisText" hidden>Ver más</button>
                    </div>
                    <h2 class="detail-section-title">GÉNEROS</h2>
                    <div class="detail-chips">${generosHtml}</div>
                </div>

                ${isMangaOrNovela ? progressPanelHtml : ''}
                ${extraBlockHtml}
                ${watchLinksHtml}
                ${trailerHtml}
                ${studiosHtml}
                ${infoHtml}

                <div class="detail-actions">
                    <a class="detail-back" href="${escapeHtml(backHref)}" data-restore-catalog="1">Volver al catálogo</a>
                </div>
            </div>
        </div>
        <div class="vn-stack">
            ${faq.html}
            ${charactersHtml}
            ${temporadasHtml}
            ${themesHtml}
            ${relatedHtml}
            ${recommendationsHtml}
            <div id="comments-section"></div>
        </div>
    `;

    // Completa la cadena de temporadas contra la API. No se espera: la sección
    // ya está pintada con la precuela/secuela inmediatas y esto solo la amplía.
    if (cadenaTemporadas) Temporadas.hidratar(item);

    // Los openings salen de otra API (AnimeThemes) y tampoco se esperan: si
    // tarda o no hay nada, el resto de la ficha ya está pintado.
    if (mostrarThemes) Themes.hidratar(item);
    if (mostrarMal) Mal.hidratar(item, isAnime ? 'anime' : 'manga');

    startNextEpCountdown(localLayout);

    // El iframe de YouTube se inserta recien al hacer clic (ver comentario del
    // armado de trailerHtml). autoplay=1 porque el clic ya es la intencion de
    // reproducir: si no, habria que darle play dos veces.
    const trailerFacade = localLayout.querySelector('.trailer-facade');
    if (trailerFacade) {
        trailerFacade.addEventListener('click', () => {
            const ytId = trailerFacade.getAttribute('data-yt');
            if (!ytId) return;
            const frame = document.createElement('iframe');
            frame.className = 'trailer-frame';
            frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId) + '?autoplay=1&rel=0';
            frame.title = 'Tráiler de ' + item.titulo;
            frame.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture';
            frame.allowFullscreen = true;
            frame.loading = 'lazy';
            trailerFacade.replaceWith(frame);
        }, { once: true });
    }

    // ── Estado de seguimiento (pills) ──
    // syncWatchPills queda accesible para que marcar progreso (que puede
    // crear el estado "viendo") refresque las pills.
    let syncWatchPills = () => {};
    const watchStatusMeta = () => ({
        titulo: item.titulo,
        img: item.img,
        info: item.info || '',
        total: totalVols || item.episodes || 0,
        __category: categoria || 'manga'
    });
    // Devuelve true si la obra pasó a "Viendo" (el toast del progreso lo avisa).
    const markWatchingIfNeeded = () => {
        if (typeof ensureWatchingOnProgress === 'function' && ensureWatchingOnProgress(item, watchStatusMeta())) {
            syncWatchPills();
            return true;
        }
        return false;
    };
    const wsBar = localLayout.querySelector('.watch-status-bar');
    if (wsBar && typeof window.getWatchStatus === 'function') {
        const syncPills = syncWatchPills = () => {
            const current = window.getWatchStatus(getCurrentUserIdSafe(), item.id);
            wsBar.querySelectorAll('.watch-status-pill').forEach(p => {
                const on = p.getAttribute('data-wstatus') === current;
                p.classList.toggle('is-active', on);
                p.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        };
        syncPills();
        wsBar.addEventListener('click', (e) => {
            const pill = e.target.closest('.watch-status-pill');
            if (!pill) return;
            const status = pill.getAttribute('data-wstatus');
            const current = window.getWatchStatus(getCurrentUserIdSafe(), item.id);
            window.setWatchStatus(item.id, current === status ? '' : status, watchStatusMeta());
            syncPills();
        });
    }

    // El detalle se inyecta despues de que corre createIcons() en el arranque,
    // asi que hay que redibujar o los <i data-lucide> quedan vacios (estado,
    // compartir, favorito, visto, puntuacion...).
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try { window.lucide.createIcons(); } catch (e) { /* no bloquear el render */ }
    }

    // ── Sinopsis: "Ver más" solo si el texto quedó recortado ──
    const synopsisEl = localLayout.querySelector('#detailSynopsisText');
    const seeMoreBtn = localLayout.querySelector('.detail-see-more');
    if (synopsisEl && seeMoreBtn) {
        const overflows = () => synopsisEl.scrollHeight > synopsisEl.clientHeight + 2;
        requestAnimationFrame(() => {
            if (overflows()) seeMoreBtn.hidden = false;
            else synopsisEl.classList.remove('is-clamped');
        });
        seeMoreBtn.addEventListener('click', () => {
            const expanded = synopsisEl.classList.toggle('is-clamped') === false;
            seeMoreBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            seeMoreBtn.textContent = expanded ? 'Ver menos' : 'Ver más';
        });
    }

    // ── Ver todos los personajes ──
    // La ficha pinta 12 personajes; este botón pide el reparto completo a AniList
    // (paginado, ver getCharactersByMediaId en api.js) y reemplaza la grilla. Si
    // no hay más o falla, deja el botón para reintentar.
    const seeAllCharsBtn = localLayout.querySelector('.detail-see-all-chars');
    if (seeAllCharsBtn && typeof window.getCharactersByMediaId === 'function') {
        seeAllCharsBtn.addEventListener('click', async () => {
            const grid = localLayout.querySelector('#charGrid');
            if (!grid) return;
            const original = seeAllCharsBtn.textContent;
            seeAllCharsBtn.disabled = true;
            seeAllCharsBtn.textContent = 'Cargando...';
            try {
                const all = await window.getCharactersByMediaId(seeAllCharsBtn.dataset.mediaId);
                if (all && all.length && typeof buildCharacterCardsHtml === 'function') {
                    grid.innerHTML = buildCharacterCardsHtml(all);
                    // Solo tiene sentido una vez: ya está el reparto completo.
                    seeAllCharsBtn.closest('.char-see-all-wrap')?.remove();
                } else {
                    seeAllCharsBtn.disabled = false;
                    seeAllCharsBtn.textContent = original;
                    if (window.Toast) window.Toast.info('No se pudieron cargar más personajes.');
                }
            } catch (e) {
                seeAllCharsBtn.disabled = false;
                seeAllCharsBtn.textContent = original;
                if (window.Toast) window.Toast.error('Error al cargar los personajes.');
            }
        });
    }

    const favBtn = localLayout.querySelector('.fav-btn');
    const viewedBtn = localLayout.querySelector('.viewed-btn');
    const shareBtn = localLayout.querySelector('.share-btn');
 
    function syncActionButton(button, type) {
        if (!button) return;
        const uId = getCurrentUserIdSafe();
        const key = detailStatusStorageKey(uId, item.id, type);
        const active = !!UserStore.getItem(key);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
 
    [
        { button: favBtn, type: 'fav' },
        { button: viewedBtn, type: 'viewed' }
    ].forEach(({ button, type }) => {
        if (!button) return;
        syncActionButton(button, type);
        button.addEventListener('click', () => {
            const uId = getCurrentUserIdSafe();
            // Sin cuenta se marca igual: queda en este navegador (guest-store.js)
            // y pasa a la cuenta al entrar. No suma EXP.
            const invitado = uId === 'Invitado';

            const key = detailStatusStorageKey(uId, item.id, type);
            const enabled = !UserStore.getItem(key);
            if (enabled) {
                UserStore.setItem(key, '1');
                // Bug 1 fix: dar XP igual que toggleStatus() en catálogo
                if (typeof addUserPoints === 'function') {
                    const xp = type === 'viewed'
                        ? (AnimeDestiny.Constants.XP_VIEWED || 10)
                        : (AnimeDestiny.Constants.XP_FAV || 5);
                    addUserPoints(uId, xp);
                }
                if (window.AppMissions) window.AppMissions.track(type === 'fav' ? 'fav' : 'viewed');
            } else {
                UserStore.removeItem(key);
            }
            syncActionButton(button, type);
            
            if (window.Toast && invitado) {
                if (enabled && typeof window.avisoInvitado === 'function') {
                    window.avisoInvitado(type === 'fav' ? 'Agregado a Favoritos' : 'Marcado como Visto');
                } else {
                    window.Toast.info(type === 'fav' ? 'Quitado de Favoritos' : 'Marcado como no visto');
                }
            } else if (window.Toast) {
                if (enabled) {
                    if (type === 'fav') window.Toast.success("¡Agregado a Favoritos! ❤️");
                    if (type === 'viewed') window.Toast.success("¡Marcado como Visto! 👁️ (+" + (AnimeDestiny.Constants.XP_VIEWED || 10) + " EXP)");
                } else {
                    if (type === 'fav') window.Toast.info("Quitado de Favoritos");
                    if (type === 'viewed') window.Toast.info("Marcado como no visto");
                }
            }

            const favKey = detailStatusStorageKey(uId, item.id, 'fav');
            const viewedKey = detailStatusStorageKey(uId, item.id, 'viewed');
            saveDetailStateToSupabase(
                categoria,
                item,
                !!UserStore.getItem(favKey),
                !!UserStore.getItem(viewedKey)
            );
        });
    });

    function loadFavViewedFromSupabase() {
        var client = window.AppSupabase;
        if (!client || !client.loadItemStates || !client.isSignedIn || !client.isSignedIn()) return;
        var uId = getCurrentUserIdSafe();
        if (uId === 'Invitado') return;
        client.loadItemStates(categoria).then(function (states) {
            if (!Array.isArray(states)) return;
            var match = states.find(function (s) {
                return String(s.item_id) === String(item.id);
            });
            if (!match) return;
            var favKey = detailStatusStorageKey(uId, item.id, 'fav');
            var viewedKey = detailStatusStorageKey(uId, item.id, 'viewed');
            var changed = false;
            if (match.fav && !UserStore.getItem(favKey)) {
                UserStore.setItem(favKey, '1');
                changed = true;
            }
            if (match.viewed && !UserStore.getItem(viewedKey)) {
                UserStore.setItem(viewedKey, '1');
                changed = true;
            }
            if (changed) {
                syncActionButton(favBtn, 'fav');
                syncActionButton(viewedBtn, 'viewed');
            }
        }).catch(function (err) {
            console.warn('No se pudo cargar estados de ítem desde Supabase:', err);
        });
    }
    loadFavViewedFromSupabase();
    window.addEventListener("supabase-auth-changed", loadFavViewedFromSupabase);

 
    function maybeGrantProgressXp(wasActive) {
        if (!wasActive) return;
        const uId = getCurrentUserIdSafe();
        if (uId === 'Invitado' || typeof addUserPoints !== 'function') return;
        addUserPoints(uId, AnimeDestiny.Constants.XP_PROGRESS || 2);
        if (window.AppMissions) window.AppMissions.track('progress');
    }

    function maybeGrantCompletionBonus() {
        const uId = getCurrentUserIdSafe();
        if (uId === 'Invitado' || typeof addUserPoints !== 'function') return;
        let watched = 0, total = 0;
        if (isMangaOrNovela && totalVols > 0) {
            total = totalVols;
            for (let v = 1; v <= total; v++) {
                if (UserStore.getItem(volumeStorageKey(uId, item.id, v, categoria))) watched++;
            }
        } else if (isAnime) {
            const temps = parseTemporadas(item);
            temps.forEach((s, si) => {
                const eps = Number(s.episodios) || 0;
                total += eps;
                for (let ep = 1; ep <= eps; ep++) {
                    if (UserStore.getItem(episodeStorageKey(uId, item.id, si, ep))) watched++;
                }
            });
        }
        if (watched >= total && total > 0) {
            const bonusKey = `u:${uId}|item:${item.id}|completed_bonus`;
            if (!UserStore.getItem(bonusKey)) {
                UserStore.setItem(bonusKey, '1');
                const xp = AnimeDestiny.Constants.XP_COMPLETE || 50;
                addUserPoints(uId, xp);
                if (window.Toast) window.Toast.success("¡Completaste la obra! 🏆 (+" + xp + " EXP)");
            }
        }
    }

    if (shareBtn) {
        shareBtn.addEventListener('click', () => {
            const shareData = {
                title: pageTitle,
                text: `¡Mirá este ${categoria} que encontré! Se llama "${item.titulo}".`,
                url: window.location.href
            };
            function onShareDone() {
                const uId = getCurrentUserIdSafe();
                if (uId !== 'Invitado' && typeof addUserPoints === 'function') {
                    addUserPoints(uId, AnimeDestiny.Constants.XP_SHARE || 5);
                    if (window.Toast) window.Toast.success("¡Compartido! (+" + (AnimeDestiny.Constants.XP_SHARE || 5) + " EXP)");
                }
                if (window.AppMissions) window.AppMissions.track('share');
            }
            if (navigator.share) {
                navigator.share(shareData).then(onShareDone).catch(err => console.warn('Error al compartir:', err));
            } else {
                navigator.clipboard.writeText(window.location.href).then(() => {
                    if (window.Toast) window.Toast.success('Enlace copiado al portapapeles. ¡Pegalo para compartir!');
                    else alert('Enlace copiado al portapapeles. ¡Pegalo para compartir!');
                    onShareDone();
                }).catch(() => {
                    if (window.Toast) window.Toast.error('No se pudo copiar el enlace.');
                    else alert('No se pudo copiar el enlace.');
                });
            }
        });
    }
 
    function renderProgressPanel() {
        const panel = localLayout.querySelector('.detail-progress-card');
        if (!panel) return;
 
        const uId = getCurrentUserIdSafe();
        if (isMangaOrNovela && totalVols > 0) {
            const markedVolumes = Array.from({ length: totalVols }, (_, i) => {
                const v = i + 1;
                return UserStore.getItem(volumeStorageKey(uId, item.id, v, categoria)) ? 1 : 0;
            }).reduce((acc, value) => acc + value, 0);
            const pct = totalVols > 0 ? Math.round((markedVolumes / totalVols) * 100) : 0;
            const head = panel.querySelector('.detail-progress-head strong');
            const fill = panel.querySelector('.detail-progress-fill');
            const meta = panel.querySelector('.detail-progress-meta');
            if (head) head.textContent = `${pct}% visto`;
            if (fill) fill.style.width = `${pct}%`;
            if (meta) meta.textContent = `${markedVolumes} de ${totalVols} volúmenes marcados`;
            return;
        }
 
        if (isAnime) {
            const temporadas = parseTemporadas(item);
            const singleSeason = temporadas.length <= 1;
            // En emisión sin total publicado: usar los episodios ya emitidos
            const totalEps = temporadas.reduce((acc, t) => acc + (Number(t.episodios) || 0), 0)
                || (singleSeason ? airedCount : 0);
            let watchedEpisodes = 0;
            const seasonList = temporadas.length ? temporadas : [{ episodios: 0 }];
            seasonList.forEach((season, seasonIdx) => {
                const eps = Number(season.episodios) || (singleSeason ? airedCount : 0);
                for (let ep = 1; ep <= eps; ep++) {
                    const key = episodeStorageKey(uId, item.id, seasonIdx, ep);
                    if (UserStore.getItem(key)) watchedEpisodes++;
                }
            });
            const pct = totalEps > 0 ? Math.round((watchedEpisodes / totalEps) * 100) : 0;
            const head = panel.querySelector('.detail-progress-head strong');
            const fill = panel.querySelector('.detail-progress-fill');
            const meta = panel.querySelector('.detail-progress-meta');
            if (head) head.textContent = `${pct}% visto`;
            if (fill) fill.style.width = `${pct}%`;
            if (meta) meta.textContent = `${watchedEpisodes} de ${totalEps || 0} capítulos marcados`;
        }
    }
 
    renderProgressPanel();

    if (isMangaOrNovela) {
        const grid = localLayout.querySelector('.vol-grid');
        if (grid) {
            // Reemplaza la portada genérica de cada cuadro por la real del tomo
            // (MangaDex). Best-effort y silencioso: si no resuelve, queda la
            // principal. Se vuelve a llamar tras "Mostrar más" para cubrir los
            // cuadros recién agregados (el mapa ya queda cacheado, es barato).
            const loadDetailVolCovers = () => {
                // Solo manga: MangaDex no tiene novelas ligeras y le ponía a
                // cada tomo de la novela la tapa del tomo del manga.
                if (categoria !== 'manga') return;
                if (typeof window.applyMangaDexVolumeCovers !== 'function') return;
                try {
                    window.applyMangaDexVolumeCovers({
                        item: item,
                        grid: grid,
                        selector: 'img.vol-cover[data-vol]'
                    });
                } catch (e) { /* silencioso */ }
            };
            loadDetailVolCovers();

            // Refleja en cada tomo (borde/badge y botón "Leído") el progreso ya
            // guardado. Se usa al pintar y tras completar la grilla asíncrona.
            const syncVolStates = () => {
                grid.querySelectorAll('button.vol-btn').forEach((btn) => {
                    const vol = Number.parseInt(btn.getAttribute('data-vol-ver') || btn.getAttribute('data-vol') || '', 10);
                    if (!Number.isFinite(vol) || vol <= 0) return;
                    const on = !!UserStore.getItem(volumeStorageKey(getCurrentUserIdSafe(), item.id, vol, categoria));
                    btn.classList.toggle('is-active', on);
                    const chk = btn.closest('.cuadrado-wrapper')?.querySelector('.vol-check-btn');
                    if (chk) {
                        chk.classList.toggle('is-active', on);
                        chk.setAttribute('aria-pressed', on ? 'true' : 'false');
                    }
                });
            };

            // #epGrid desde la home: llevar a la vista la grilla de tomos una vez
            // que tiene contenido (o el aviso de que no hay).
            const focusVolGrid = () => {
                if (typeof focusProgressGridFromHash === 'function') focusProgressGridFromHash(grid);
            };
            if (totalVols > 0) focusVolGrid();

            // Completa la grilla cuando la API no declaró tomos: pinta `count`
            // tomos, muestra el panel de progreso y engancha portadas/estado.
            const populateVols = (count) => {
                if (!(count > 0)) return;
                totalVols = count;
                grid.setAttribute('data-total-vols', String(count));
                const firstChunk = Math.min(VOL_CHUNK, count);
                let html = '';
                for (let v = 1; v <= firstChunk; v++) html += buildVolButton(v);
                if (count > firstChunk) {
                    html += `<button type="button" class="vol-grid-more">Mostrar más (${count - firstChunk} restantes)</button>`;
                }
                grid.innerHTML = html;
                const volsStat = localLayout.querySelector('[data-stat-vols]');
                if (volsStat) volsStat.textContent = String(count);
                const card = localLayout.querySelector('.detail-progress-card');
                if (card) card.hidden = false;
                const help = localLayout.querySelector('[data-vol-help]');
                if (help) help.hidden = false;
                loadDetailVolCovers();
                syncVolStates();
                renderProgressPanel();
                focusVolGrid();
            };

            // Si la API no informó cantidad de tomos, se resuelve contra MangaDex
            // (mismo mapa de portadas que ya se usa): el mayor número de volumen
            // con portada publicada es la cantidad de tomos. Así las obras en
            // curso o sin lastVolume también muestran sus tomos, no solo las que
            // traen el conteo (p. ej. Jujutsu Kaisen).
            if (totalVols === 0 && categoria === 'manga') {
                const loadingEl = localLayout.querySelector('[data-vol-loading]');
                const emptyEl = localLayout.querySelector('[data-vol-empty]');
                (async () => {
                    // Se toma el mayor número de tomo entre las portadas y el
                    // aggregate (capítulos por tomo): muchas obras solo tienen
                    // subida la portada del tomo 1, y contar solo portadas
                    // dejaba la grilla con un único volumen.
                    let count = 0;
                    const maxVolKey = (obj) => {
                        if (!obj) return;
                        Object.keys(obj).forEach((k) => {
                            const n = Number.parseInt(k, 10);
                            if (Number.isFinite(n) && n > count) count = n;
                        });
                    };
                    const safeCall = (fn) => (typeof fn === 'function'
                        ? Promise.resolve().then(() => fn(item)).catch(() => null)
                        : Promise.resolve(null));
                    const [coverMap, details] = await Promise.all([
                        safeCall(window.resolveMangaDexVolumeCoverMap),
                        safeCall(window.resolveMangaDexVolumeDetails)
                    ]);
                    maxVolKey(coverMap);
                    maxVolKey(details);
                    if (loadingEl) loadingEl.hidden = true;
                    if (count > 0) {
                        populateVols(count);
                    } else {
                        if (emptyEl) emptyEl.hidden = false;
                        focusVolGrid();
                    }
                })();
            } else if (totalVols === 0) {
                // Novelas u obras sin conteo que no se resuelven en MangaDex:
                // no dejar el aviso de carga colgado.
                const loadingEl = localLayout.querySelector('[data-vol-loading]');
                const emptyEl = localLayout.querySelector('[data-vol-empty]');
                if (loadingEl) loadingEl.hidden = true;
                if (emptyEl) {
                    // Novela sin total: la página de volúmenes deja marcar
                    // "voy por el tomo N" aunque nadie informe cuántos hay.
                    if (isNovela && item.id) {
                        const volsUrl = 'volumenes.html?cat=novelas'
                            + '&id=' + encodeURIComponent(String(item.id))
                            + '&nombre=' + encodeURIComponent(item.titulo || '')
                            + '&img=' + encodeURIComponent(item.img || '')
                            + '&total=0&prefix=VOL'
                            + '&estado=' + encodeURIComponent(rawStatus);
                        emptyEl.innerHTML = 'Ninguna fuente informa cuántos tomos tiene. '
                            + `<a href="${escapeHtml(volsUrl)}">Marcá por cuál vas</a> y la lista crece sola.`;
                    }
                    emptyEl.hidden = false;
                }
                focusVolGrid();
            }

            // Traer progreso desde SQL y reflejarlo en la UI (si hay sesión).
            syncProgressFromSupabase(categoria, item.id).then(() => {
                syncVolStates();
                renderProgressPanel();
            });

            grid.addEventListener('click', (e) => {
                const moreBtn = e.target instanceof HTMLElement ? e.target.closest('.vol-grid-more') : null;
                if (moreBtn) {
                    const rendered = grid.querySelectorAll('button.vol-btn').length;
                    const to = Math.min(rendered + VOL_CHUNK, totalVols);
                    let html = '';
                    for (let v = rendered + 1; v <= to; v++) html += buildVolButton(v);
                    moreBtn.insertAdjacentHTML('beforebegin', html);
                    if (to < totalVols) moreBtn.textContent = `Mostrar más (${totalVols - to} restantes)`;
                    else moreBtn.remove();
                    loadDetailVolCovers();
                    return;
                }

                // Botón "Leído": marca / desmarca el tomo sin abrir la portada.
                const checkBtn = e.target instanceof HTMLElement ? e.target.closest('button.vol-check-btn') : null;
                if (checkBtn) {
                    const vol = Number.parseInt(checkBtn.getAttribute('data-vol') || '', 10);
                    if (!Number.isFinite(vol) || vol <= 0) return;
                    if (!progressRequireSession()) return;
                    const key = volumeStorageKey(getCurrentUserIdSafe(), item.id, vol, categoria);
                    const isActive = !UserStore.getItem(key);
                    if (isActive) UserStore.setItem(key, '1');
                    else UserStore.removeItem(key);
                    checkBtn.classList.toggle('is-active', isActive);
                    checkBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
                    const wrapper = checkBtn.closest('.cuadrado-wrapper');
                    const tomo = wrapper ? wrapper.querySelector('button.vol-btn') : null;
                    if (tomo) tomo.classList.toggle('is-active', isActive);
                    const nowWatching = isActive && markWatchingIfNeeded();
                    saveProgressToSupabase(categoria, item.id, progressSqlKeyVolume(vol), isActive, { nowWatching });
                    renderProgressPanel();
                    maybeGrantProgressXp(isActive);
                    maybeGrantCompletionBonus();
                    return;
                }

                // Tocar el tomo: abre la portada del volumen específico en grande.
                const btn = e.target instanceof HTMLElement ? e.target.closest('button.vol-btn') : null;
                if (!btn) return;
                const vol = Number.parseInt(btn.getAttribute('data-vol-ver') || '', 10);
                if (!Number.isFinite(vol) || vol <= 0) return;
                if (typeof showEpisodeInfoModal === 'function') {
                    // La tapa ya cargada en el tomo (portada específica del
                    // volumen) se pasa como pista para mostrarla al instante.
                    const coverEl = btn.querySelector('img.vol-cover');
                    const coverHint = coverEl ? (coverEl.getAttribute('data-full') || coverEl.getAttribute('src')) : '';
                    showEpisodeInfoModal(item, vol, false, categoria, coverHint);
                }
            });
        }
    }

    if (isAnime) {
        const temporadas = parseTemporadas(item);
        const epGrid = localLayout.querySelector('#epGrid');
        const tabsEl = localLayout.querySelector('.season-tabs');
        const seasons = temporadas.length ? temporadas : [{ nombre: 'Temporada 1', episodios: 0 }];
        const GRID_CHUNK = 120;
        let _epRenderMore = null;

        function renderEpisodes(seasonIndex) {
            if (!epGrid) return;
            const season = seasons[seasonIndex] || seasons[0];
            const rawEps = Number(season.episodios) || 0;

            // En emisión: mostrar hasta el próximo episodio aunque no haya total
            const applyAiring = nextEpNum > 0 && seasons.length === 1;
            const eps = applyAiring ? Math.max(rawEps, nextEpNum) : rawEps;

            if (!eps) {
                epGrid.innerHTML = `<span class="detail-chip detail-chip-muted">Episodios: ${escapeHtml(missingTotal)}</span>`;
                _epRenderMore = null;
                return;
            }

            const uid = getCurrentUserIdSafe();
            function buildEpButton(ep) {
                const key = episodeStorageKey(uid, item.id, seasonIndex, ep);
                const active = UserStore.getItem(key) ? ' is-active' : '';

                let airingCls = '';
                let disabledAttr = '';
                let proxTag = '';
                let ariaExtra = '';
                if (applyAiring && ep === nextEpNum) {
                    airingCls = ' is-next-ep';
                    disabledAttr = ' disabled';
                    proxTag = '<span class="prox-tag">PRÓX.</span>';
                    ariaExtra = ' (próximo episodio, aún no emitido)';
                } else if (applyAiring && ep > nextEpNum) {
                    airingCls = ' is-unaired';
                    disabledAttr = ' disabled';
                    ariaExtra = ' (aún no emitido)';
                }

                return `
<div class="cuadrado-wrapper">
    <button
        class="ep-btn cuadrado-item ${active ? 'is-active' : ''}${airingCls}"
        type="button"${disabledAttr}
        data-season="${seasonIndex}"
        data-ep="${ep}"
        aria-label="Episodio ${ep}${ariaExtra}">
        ${String(ep).padStart(2, '0')}${proxTag}
    </button>
    <button
        class="btn-resumen"
        data-season="${seasonIndex}"
        data-ep="${ep}">
        Resumen
    </button>
</div>
`;
            }

            // Render por bloques para no inyectar miles de nodos de una (One Piece ~1170 eps)
            epGrid.innerHTML = '';
            let rendered = 0;
            function renderChunk() {
                epGrid.querySelector('.ep-grid-more')?.remove();
                const to = Math.min(rendered + GRID_CHUNK, eps);
                let html = '';
                for (let ep = rendered + 1; ep <= to; ep++) html += buildEpButton(ep);
                epGrid.insertAdjacentHTML('beforeend', html);
                rendered = to;
                if (rendered < eps) {
                    epGrid.insertAdjacentHTML('beforeend',
                        `<button type="button" class="ep-grid-more">Mostrar más (${eps - rendered} restantes)</button>`);
                }
            }
            _epRenderMore = renderChunk;
            renderChunk();
        }

        function setActiveTab(seasonIndex) {
            if (!tabsEl) return;
            const allTabs = tabsEl.querySelectorAll('.season-tab');
            allTabs.forEach(t => t.classList.toggle('is-active', t.getAttribute('data-season') === String(seasonIndex)));
        }

        // Render inmediato con UserStore, luego sync desde Supabase
        renderEpisodes(0);
        if (typeof focusProgressGridFromHash === 'function') focusProgressGridFromHash(epGrid);
        syncProgressFromSupabase('anime', item.id).then(() => {
            renderEpisodes(0);
            renderProgressPanel();
        });

        if (tabsEl) {
            // Las pestañas se pintan después de cargar la página: el indicador
            // deslizante (js/ui/tabs.js) se engancha a mano.
            if (window.QTabs) window.QTabs.attach(tabsEl);
            tabsEl.addEventListener('click', (e) => {
                const btn = e.target instanceof HTMLElement ? e.target.closest('button.season-tab') : null;
                if (!btn) return;
                const idx = Number.parseInt(btn.getAttribute('data-season') || '0', 10);
                if (!Number.isFinite(idx)) return;
                setActiveTab(idx);
                renderEpisodes(idx);
            });
        }

        if (epGrid) {
            epGrid.addEventListener('click', (e) => {
                const moreBtn = e.target instanceof HTMLElement ? e.target.closest('.ep-grid-more') : null;
                if (moreBtn) { if (typeof _epRenderMore === 'function') _epRenderMore(); return; }
                const btn = e.target instanceof HTMLElement ? e.target.closest('button.ep-btn') : null;
                if (!btn) return;
                const seasonIndex = Number.parseInt(btn.getAttribute('data-season') || '0', 10);
                const ep = Number.parseInt(btn.getAttribute('data-ep') || '0', 10);
                if (!Number.isFinite(seasonIndex) || !Number.isFinite(ep) || ep <= 0) return;
                if (!progressRequireSession()) return;

                const key = episodeStorageKey(getCurrentUserIdSafe(), item.id, seasonIndex, ep);
                const isActive = btn.classList.toggle('is-active');
                if (isActive) UserStore.setItem(key, '1');
                else UserStore.removeItem(key);
                const nowWatching = isActive && markWatchingIfNeeded();
                saveProgressToSupabase('anime', item.id, progressSqlKeyEpisode(seasonIndex, ep), isActive, { nowWatching });
                renderProgressPanel();
                maybeGrantProgressXp(isActive);
                maybeGrantCompletionBonus();
                // js/detalle/aviso-push.js ofrece los avisos de episodios nuevos.
                document.dispatchEvent(new CustomEvent('detalle-episodio-marcado', {
                    detail: { itemId: item.id, activo: isActive, enEmision: String(item.status || item.estado || '').toUpperCase() === 'RELEASING' }
                }));
            });

            epGrid.addEventListener('click', (e) => {
                const resumenBtn = e.target instanceof HTMLElement ? e.target.closest('button.btn-resumen') : null;
                if (!resumenBtn) return;
                const ep = Number.parseInt(resumenBtn.getAttribute('data-ep') || '0', 10);
                if (!Number.isFinite(ep) || ep <= 0) return;
                if (typeof showEpisodeInfoModal === 'function') {
                    showEpisodeInfoModal(item, ep, true, 'anime');
                }
            });
        }
    }
}
