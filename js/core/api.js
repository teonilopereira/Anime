(function () {
    "use strict";

    var ANILIST_ENDPOINT = 'https://graphql.anilist.co';
    var PER_PAGE = AnimeDestiny.Constants.PER_PAGE || 40;
    var REQUEST_TIMEOUT = AnimeDestiny.Constants.REQUEST_TIMEOUT_MS || 12000;

    // Marca cuándo AniList falló por red, timeout, rate limit o caída (no por
    // "no existe"). El detalle lo usa para no decir "No encontrado" cuando en
    // realidad lo que falló fue la conexión.
    function marcarFalloDeApi() {
        if (window.AnimeDestiny && AnimeDestiny.internals) AnimeDestiny.internals.anilistFalloEn = Date.now();
    }

    function anilistFetch(query, variables, retries) {
        if (retries === undefined) retries = 2;
        return new Promise(function (resolve, reject) {
            var controller = new AbortController();
            var timer = setTimeout(function () {
                controller.abort();
                marcarFalloDeApi();
                reject(new Error('Timeout'));
            }, REQUEST_TIMEOUT);

            function done() {
                clearTimeout(timer);
            }

            fetch(ANILIST_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ query: query, variables: variables }),
                signal: controller.signal
            }).then(function (res) {
                done();
                if (!res.ok) {
                    if ((res.status === 429 && retries <= 0) || res.status >= 500) marcarFalloDeApi();
                    if (res.status === 429 && retries > 0) {
                        var retryAfter = res.headers.get('Retry-After');
                        var delay = retryAfter ? (parseInt(retryAfter, 10) * 1000) : Math.min(2000 * (4 - retries), 6000);
                        
                        if (delay > 15000) {
                            marcarFalloDeApi();
                            return res.text().then(function (text) {
                                reject(new Error('Límite de peticiones de AniList excedido. Espera unos minutos.'));
                            });
                        }
                        
                        console.warn('AniList rate limited (429), retrying in ' + delay + 'ms...');
                        setTimeout(function () {
                            anilistFetch(query, variables, retries - 1).then(resolve, reject);
                        }, delay);
                        return;
                    }
                    return res.text().then(function (text) {
                        reject(new Error('AniList HTTP ' + res.status + ': ' + text.slice(0, 200)));
                    });
                }
                return res.json();
            }).then(function (json) {
                if (json && json.errors) {
                    // GraphQL puede devolver errores Y datos a la vez: en una
                    // consulta con varios alias (buildMultiPageQuery) puede
                    // fallar uno solo y venir los otros dos completos. Tirar
                    // todo por la borda ahi seria peor que mostrar lo que llego.
                    var campos = json.data ? Object.keys(json.data) : [];
                    var hayDatos = campos.some(function (k) { return json.data[k] != null; });
                    if (!hayDatos) {
                        reject(new Error('AniList error: ' + (json.errors[0]?.message || 'Unknown')));
                        return;
                    }
                    console.warn('AniList devolvio errores parciales:', json.errors[0]?.message || 'Unknown');
                }
                if (json) resolve(json);
            }).catch(function (err) {
                done();
                if (err && err.name !== 'AbortError') marcarFalloDeApi();
                reject(err);
            });
        });
    }

    function extractTitle(title) {
        return title?.english || title?.romaji || '';
    }

    function extractAltTitle(title) {
        return title?.romaji || title?.english || '';
    }

    // Cadena principal + secuelas directas. Cada temporada lleva su cantidad
    // en una sola unidad (`unit`: episodes | chapters | volumes) y `count`;
    // antes en manga se mezclaba `chapters || volumes`, así que una entrada
    // podía contar capítulos y la siguiente tomos sin que se notara.
    // En manga la unidad es capítulos si alguna entrada los informa; si
    // ninguna, tomos. `count` 0 = total desconocido (no se inventa).
    // `episodes` se mantiene por compatibilidad y solo tiene valor en anime.
    function buildSeasonsFromItem(item, type) {
        var seasons = [];
        var isAnime = type === 'anime';
        var edges = item.relations?.edges || [];
        var sequelEdges = edges.filter(function (e) {
            return e && e.relationType === 'SEQUEL' && e.node;
        });
        if (!sequelEdges.length) return seasons;

        var unit = 'episodes';
        if (!isAnime) {
            var hayCapitulos = (Number(item.chapters) > 0) || sequelEdges.some(function (e) {
                return Number(e.node.chapters) > 0;
            });
            unit = hayCapitulos ? 'chapters' : 'volumes';
        }
        function entry(src, count, fallbackTitle, img) {
            return {
                id: src.id,
                unit: unit,
                count: count,
                episodes: isAnime ? count : 0,
                chapters: isAnime ? 0 : (Number(src.chapters) || 0),
                volumes: isAnime ? 0 : (Number(src.volumes) || 0),
                season: src.season || null,
                seasonYear: src.seasonYear || null,
                title: extractTitle(src.title) || fallbackTitle,
                format: src.format || null,
                img: img
            };
        }

        seasons.push(entry(item, Number(item[unit]) || 0, 'Temporada 1',
            item.coverImage?.extraLarge || item.coverImage?.large || ''));
        sequelEdges.forEach(function (edge) {
            var node = edge.node;
            var count = Number(node[unit]) || 0;
            if (count > 0) seasons.push(entry(node, count, 'Secuela', node.coverImage?.large || ''));
        });
        return seasons;
    }

    function anilistItemToLocal(item, type) {
        if (!item) return null;
        var title = extractTitle(item.title);
        var altTitle = extractAltTitle(item.title);
        var image = item.coverImage?.extraLarge || item.coverImage?.large || '';
        var description = item.description || '';
        var cleanDesc = description.replace(/<[^>]*>/g, '').trim();
        var genres = (item.genres || []).map(function (g) { return { name: g }; });
        
        var isAnime = String(type).toLowerCase() === 'anime';
        var isNovel = String(type).toLowerCase() === 'novelas' || item.format === 'NOVEL';
        var friendlyType = item.format || 'Manga';
        if (isNovel) {
            friendlyType = 'Novela';
        } else if (isAnime) {
            friendlyType = item.format || 'TV';
        } else {
            var origin = String(item.countryOfOrigin || '').toUpperCase();
            if (origin === 'KR') {
                friendlyType = 'Manhwa';
            } else if (origin === 'CN' || origin === 'TW') {
                friendlyType = 'Manhua';
            } else if (item.source === 'DOUJINSHI') {
                friendlyType = 'Doujinshi';
            } else if (item.format === 'ONE_SHOT') {
                friendlyType = 'One-shot';
            } else {
                friendlyType = 'Manga';
            }
        }

        return {
            id: item.id,
            mal_id: item.idMal,
            title: title,
            title_english: altTitle,
            synopsis: cleanDesc || window.SIN_SINOPSIS || 'Sin sinopsis disponible.',
            status: item.status || 'UNKNOWN',
            type: friendlyType,
            episodes: isAnime ? (item.episodes || 0) : 0,
            chapters: !isAnime ? (item.chapters || 0) : 0,
            volumes: !isAnime ? (item.volumes || 0) : 0,
            score: item.averageScore != null ? (item.averageScore / 10) : null,
            // Solo vienen en la query por id (MEDIA_BY_ID_QUERY), no en las de
            // catalogo: los usa la pagina de comparar. En items de MangaDex y en
            // las listas quedan en 0, y el que los muestra cae a "—".
            popularity: item.popularity || 0,
            favourites: item.favourites || 0,
            // El manga no tiene season/seasonYear (eso es solo de anime), asi que
            // sin startDate no habia forma de mostrarle el año.
            startYear: item.startDate?.year || item.seasonYear || null,
            endYear: item.endDate?.year || null,
            // Los campos de abajo solo vienen en MEDIA_BY_ID_QUERY: alimentan la
            // seccion "Informacion" de la ficha (js/detalle/info.js), que omite
            // cada fila que falte (catalogo, MangaDex o cache viejo).
            startDate: item.startDate || null,
            endDate: item.endDate || null,
            format: item.format || null,
            title_native: item.title?.native || null,
            title_romaji: item.title?.romaji || null,
            synonyms: item.synonyms || [],
            meanScore: item.meanScore != null ? (item.meanScore / 10) : null,
            rankings: item.rankings || [],
            tags: item.tags || [],
            // Solo viene en la query por id, igual que popularity: lo usa la
            // pagina de comparar para mostrar el autor de un manga o novela.
            staff: (item.staff?.edges || []).map(function (e) {
                return { role: e.role || '', name: e.node?.name?.full || '' };
            }).filter(function (s) { return s.name; }),
            images: {
                webp: { large_image_url: image, image_url: image },
                jpg: { large_image_url: image, image_url: image }
            },
            genres: genres,
            themes: [],
            studios: (item.studios?.nodes || []).map(function (s) { return s.name; }),
            relations: (item.relations?.edges || []).map(function (edge) {
                var node = edge.node || {};
                return {
                    relationType: edge.relationType || 'OTHER',
                    id: node.id,
                    title: extractTitle(node.title),
                    episodes: node.episodes || 0,
                    chapters: node.chapters || 0,
                    volumes: node.volumes || 0,
                    format: node.format || null,
                    seasonYear: node.seasonYear || null,
                    // La portada la usan tanto "Relacionados" como la cadena de
                    // temporadas, que hasta ahora dibujaba huecos vacios hasta
                    // que la hidratacion traia las fichas completas.
                    img: node.coverImage?.large || ''
                };
            }),
            // Solo viene en MEDIA_BY_ID_QUERY: "Si te gustó esto" de la ficha
            // (buildRecommendationsHtml). Se descartan las recomendaciones con
            // votos netos negativos y las +18, que el catalogo oculta por defecto.
            recommendations: (item.recommendations?.nodes || []).map(function (n) {
                var m = n && n.mediaRecommendation;
                if (!m || m.isAdult || (n.rating != null && n.rating <= 0)) return null;
                return {
                    id: m.id,
                    type: m.type || null,
                    title: extractTitle(m.title),
                    format: m.format || null,
                    seasonYear: m.seasonYear || null,
                    episodes: m.episodes || 0,
                    chapters: m.chapters || 0,
                    volumes: m.volumes || 0,
                    img: m.coverImage?.large || ''
                };
            }).filter(function (r) { return r && r.id != null && r.title; }),
            season: item.season || null,
            seasonYear: item.seasonYear || null,
            source: item.source || null,
            duration: item.duration || null,
            countryOfOrigin: item.countryOfOrigin || null,
            nextAiringEpisode: item.nextAiringEpisode || null,
            streamingEpisodes: item.streamingEpisodes || [],
            // Solo viene en MEDIA_BY_ID_QUERY. Alimenta "Dónde ver / Dónde leer"
            // en la ficha (js/detalle/watch-links.js), que filtra los oficiales.
            externalLinks: item.externalLinks || [],
            // Los tres campos de abajo solo vienen en MEDIA_BY_ID_QUERY: en las
            // listas del catalogo quedan vacios y la ficha simplemente no pinta
            // esas secciones.
            // Ojo con el nombre: normalizeDetailItem() usa `banner` como uno de
            // los fallbacks de portada, asi que llamarlo asi hacia que la ficha
            // mostrara la imagen ancha recortada a 2:3 en lugar del poster.
            bannerImage: item.bannerImage || null,
            // El id viene sucio en varias obras (Attack on Titan lo trae con un
            // tabulador al final), y ese mismo id es el que arma la URL del
            // embed y de la miniatura: sin el trim, ninguna de las dos carga.
            trailer: (item.trailer && item.trailer.id)
                ? { id: String(item.trailer.id).trim(), site: item.trailer.site || '' }
                : null,
            characters: mapCharacterEdges(item.characters?.edges),
            seasons: buildSeasonsFromItem(item, type)
        };
    }

    // ── Dynamic query builder ──
    // AniList genre_in solo acepta sus géneros oficiales; el resto (Isekai,
    // Wuxia...) va en tag_in. La lista y el nombre exacto de cada tag salen de
    // js/core/genres.js.

    // ── MangaDex: cliente y helpers ──
    // Movidos a js/core/api-mangadex.js (va en el bundle junto a este archivo).
    // getTopMangas/getTopNovelas los consumen vía window.mdTagUuidsFromKeys,
    // window.fetchMangaDexPage y window.mergeAnilistAndMd.

    // Las claves de los chips llegan normalizadas ("girls' love"); a AniList
    // hay que mandarle el nombre tal cual lo conoce ("Girls' Love").
    function splitGenresAndTags(genreKeys) {
        return AnimeDestiny.Genres.separar(genreKeys);
    }

    // Partes sueltas de una consulta de catalogo: declaraciones de variables,
    // argumentos de `media(...)` y campos a pedir. Se separo de
    // buildDynamicQuery para poder meter varias consultas en un mismo POST
    // (ver buildMultiPageQuery).
    function buildQueryParts(opts) {
        var type = opts.type || 'ANIME';
        var isAnime = type === 'ANIME';
        var fields = isAnime
            ? 'id idMal title { romaji english } coverImage { extraLarge large } episodes status genres averageScore description type format season seasonYear source duration countryOfOrigin studios { nodes { name } } nextAiringEpisode { episode }'
            // startDate { year }: el manga no tiene seasonYear y sin esto las
            // cards de manga/novelas quedaban sin año (anilistItemToLocal lo
            // mapea a startYear).
            : 'id idMal title { romaji english } coverImage { extraLarge large } chapters volumes status genres averageScore description type format countryOfOrigin source startDate { year }';

        // Build variable declarations
        var varDecls = ['$page: Int', '$perPage: Int'];
        var sort = /^[A-Z_]+$/.test(String(opts.sort || '')) ? opts.sort : 'POPULARITY_DESC';
        var mediaArgs = ['type: ' + type, 'sort: ' + sort];

        // Temporada + año. La temporada es solo de anime; el año se aplica en
        // ambos: en anime como seasonYear y en manga/novelas como rango de
        // startDate (FuzzyDateInt YYYYMMDD, de YYYY0000 a YYYY9999).
        var seasonValid = isAnime && /^(WINTER|SPRING|SUMMER|FALL)$/.test(String(opts.season || ''));
        var yearNum = Number(opts.seasonYear || opts.year);
        var yearValid = Number.isFinite(yearNum) && yearNum > 1940 && yearNum < 2100;
        if (isAnime) {
            if (seasonValid) mediaArgs.push('season: ' + opts.season);
            if (yearValid) mediaArgs.push('seasonYear: ' + yearNum);
        } else if (yearValid) {
            mediaArgs.push('startDate_greater: ' + (yearNum * 10000));
            mediaArgs.push('startDate_lesser: ' + (yearNum * 10000 + 9999));
        }

        if (opts.search) {
            varDecls.push('$search: String');
            mediaArgs.push('search: $search');
        }
        if (opts.genreIn && opts.genreIn.length) {
            varDecls.push('$genre_in: [String]');
            mediaArgs.push('genre_in: $genre_in');
        }
        if (opts.tagIn && opts.tagIn.length) {
            varDecls.push('$tag_in: [String]');
            mediaArgs.push('tag_in: $tag_in');
        }
        if (opts.isAdult) {
            mediaArgs.push('isAdult: true');
        }
        if (opts.formatIn) {
            mediaArgs.push('format_in: [' + opts.formatIn.join(', ') + ']');
        }
        if (opts.formatNot) {
            mediaArgs.push('format_not: ' + opts.formatNot);
        }
        if (opts.countryOfOrigin) {
            mediaArgs.push('countryOfOrigin: "' + opts.countryOfOrigin + '"');
        }
        if (opts.source) {
            mediaArgs.push('source: ' + opts.source);
        }

        return { varDecls: varDecls, mediaArgs: mediaArgs, fields: fields };
    }

    function buildDynamicQuery(opts) {
        var p = buildQueryParts(opts);
        return 'query (' + p.varDecls.join(', ') + ') { Page(page: $page, perPage: $perPage) { media(' + p.mediaArgs.join(', ') + ') { ' + p.fields + ' } } }';
    }

    /**
     * Varias consultas de catalogo en un solo POST, aliasando el `Page` de cada
     * una (`jp: Page(...)`, `kr: Page(...)`, ...).
     *
     * AniList cobra por request, no por campo: tres Page aliasadas salen lo
     * mismo que una sola. El catalogo de manga se armaba con tres requests
     * paralelos y era, de lejos, lo que mas cuota gastaba de toda la app.
     *
     * Los bloques comparten $page y $perPage, y las declaraciones de variables
     * se unifican (todos filtran por lo mismo; lo unico que cambia son los
     * argumentos fijos: pais, formato, source).
     */
    function buildMultiPageQuery(bloques) {
        var varDecls = [];
        var cuerpo = bloques.map(function (b) {
            var p = buildQueryParts(b.opts);
            p.varDecls.forEach(function (v) {
                if (varDecls.indexOf(v) === -1) varDecls.push(v);
            });
            return b.alias + ': Page(page: $page, perPage: $perPage) { media(' +
                p.mediaArgs.join(', ') + ') { ' + p.fields + ' } }';
        }).join(' ');
        return 'query (' + varDecls.join(', ') + ') { ' + cuerpo + ' }';
    }

    // ─── Modos de descubrimiento del catálogo ───
    function getCurrentSeason() {
        var now = new Date();
        var m = now.getMonth() + 1;
        var season = m <= 3 ? 'WINTER' : (m <= 6 ? 'SPRING' : (m <= 9 ? 'SUMMER' : 'FALL'));
        return { season: season, year: now.getFullYear() };
    }
    window.getCurrentSeason = getCurrentSeason;
    // Mappers puros expuestos para los tests (tests/unit/catalogo-datos.test.js).
    if (window.AnimeDestiny) {
        AnimeDestiny.internals = AnimeDestiny.internals || {};
        AnimeDestiny.internals.anilistItemToLocal = anilistItemToLocal;
        AnimeDestiny.internals.buildSeasonsFromItem = buildSeasonsFromItem;
        AnimeDestiny.internals.buildQueryParts = buildQueryParts;
    }

    // browse: 'populares' (default) | 'tendencias' | 'puntuados' | 'temporada' (solo anime)
    function browseToQueryOpts(browse, isAnime) {
        if (browse === 'tendencias') return { sort: 'TRENDING_DESC' };
        if (browse === 'puntuados') return { sort: 'SCORE_DESC' };
        if (browse === 'temporada' && isAnime) {
            var s = getCurrentSeason();
            return { sort: 'POPULARITY_DESC', season: s.season, seasonYear: s.year };
        }
        return {};
    }

    var MEDIA_BY_ID_QUERY = `
        query ($id: Int) {
            Media(id: $id) {
                id idMal title { romaji english native } synonyms coverImage { extraLarge large }
                episodes chapters volumes status genres averageScore meanScore description type format
                season seasonYear source duration countryOfOrigin popularity favourites
                startDate { year month day } endDate { year month day }
                rankings { rank type allTime context }
                tags { name rank isMediaSpoiler }
                staff(perPage: 6) { edges { role node { name { full } } } }
                nextAiringEpisode { airingAt timeUntilAiring episode }
                streamingEpisodes { title thumbnail url site }
                externalLinks { url site type language isDisabled }
                studios { nodes { name } }
                bannerImage
                trailer { id site }
                characters(sort: [ROLE, RELEVANCE], perPage: 12) {
                    edges {
                        role
                        node { id name { full } image { large } }
                        voiceActors(language: JAPANESE, sort: [RELEVANCE]) { id name { full } image { large } }
                    }
                }
                recommendations(sort: [RATING_DESC], perPage: 12) {
                    nodes {
                        rating
                        mediaRecommendation {
                            id type format seasonYear episodes chapters volumes isAdult
                            title { romaji english }
                            coverImage { large }
                        }
                    }
                }
                relations {
                    edges {
                        relationType
                        node {
                            id
                            episodes
                            chapters
                            volumes
                            format
                            season
                            seasonYear
                            coverImage { large }
                            title { romaji english }
                        }
                    }
                }
            }
        }`;

    // ─── Search Cache Helpers ───
    function getSearchCache(key) {
        // key should already include type and query
        return getApiCache('search_' + key);
    }

    function setSearchCache(key, data, ttlMs) {
        setApiCache('search_' + key, data, ttlMs);
    }

    // ─── Cache Helpers ─────────────────────────────────────────────────────
    // L1: in-memory Map (ultra-fast, lost on navigation)
    // L2: localStorage (survives reload, TTL = 1 hour for catalog, 5 min for search)
    var _memCache = new Map();
    var CACHE_PREFIX = 'adApiCache_';

    // Ventana de gracia tras la expiración: la entrada sigue guardada (aunque ya
    // no se sirve como "fresca") para poder devolverla como respaldo si la API
    // falla. Sin esto, una caída de AniList dejaba la app en "API no disponible"
    // aunque el catálogo ya se hubiera cargado antes.
    var STALE_GRACE_MS = 3 * 24 * 60 * 60 * 1000; // 3 días

    function _pruneOldCache() {
        // Solo se descartan las entradas más viejas que expiry + gracia, para no
        // perder el respaldo utilizable ante fallos de la API.
        var toRemove = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && k.startsWith(CACHE_PREFIX)) {
                    try {
                        var p = JSON.parse(localStorage.getItem(k));
                        if (Date.now() > p.expiry + STALE_GRACE_MS) toRemove.push(k);
                    } catch (_) { toRemove.push(k); }
                }
            }
            toRemove.forEach(function(k) { localStorage.removeItem(k); });
        } catch (_) {}
    }

    // Prune once per session
    _pruneOldCache();

    function getApiCache(key) {
        // L1 hit
        var mem = _memCache.get(key);
        if (mem && Date.now() < mem.expiry) return mem.data;

        // L2 hit
        try {
            var raw = localStorage.getItem(CACHE_PREFIX + key);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            // Expirada: NO se borra (queda como respaldo durante la gracia), pero
            // no se sirve como fresca.
            if (Date.now() > parsed.expiry) return null;
            // Promote to L1
            _memCache.set(key, parsed);
            return parsed.data;
        } catch (e) { return null; }
    }

    // Devuelve datos cacheados ignorando la expiración (respaldo ante fallos de
    // la API). No promueve a L1 ni altera el estado del cache.
    function getStaleApiCache(key) {
        var mem = _memCache.get(key);
        if (mem && mem.data != null) return mem.data;
        try {
            var raw = localStorage.getItem(CACHE_PREFIX + key);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            return parsed && parsed.data != null ? parsed.data : null;
        } catch (e) { return null; }
    }

    // JSON.stringify depende del orden de insercion de las propiedades, asi que
    // {genres,search} y {search,genres} generaban claves distintas para el mismo
    // filtro y fallaba el cache al pedo. Serializa con las claves ordenadas.
    function stableStringify(value) {
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
        return '{' + Object.keys(value).sort().map(function (k) {
            return JSON.stringify(k) + ':' + stableStringify(value[k]);
        }).join(',') + '}';
    }

    // Peticiones en vuelo: sin esto, dos componentes que piden lo mismo a la vez
    // (p.ej. dos carruseles, o navegar rapido) disparan dos requests identicos y
    // gastan cuota de la API al dopoble.
    var _inflight = new Map();

    /**
     * Devuelve del cache si hay; si no, ejecuta `producer` una sola vez aunque
     * lo llamen varias veces en paralelo. Si `producer` falla, se intenta
     * devolver la última copia cacheada (aunque esté expirada) como respaldo
     * ante caídas de la API; solo si no hay respaldo se propaga el error, para
     * que el llamador pueda distinguir "sin resultados" de "la API se cayó".
     */
    function fetchCached(cacheKey, ttlMs, producer) {
        var cached = getApiCache(cacheKey);
        if (cached) return Promise.resolve(cached);

        var pendiente = _inflight.get(cacheKey);
        if (pendiente) return pendiente;

        var p = Promise.resolve()
            .then(producer)
            .then(function (data) {
                if (Array.isArray(data) ? data.length : data) setApiCache(cacheKey, data, ttlMs);
                return data;
            })
            .catch(function (err) {
                // Respaldo: servir la copia expirada si existe. Mejor contenido
                // viejo que un cartel de "API no disponible".
                var stale = getStaleApiCache(cacheKey);
                if (stale != null && (Array.isArray(stale) ? stale.length : true)) {
                    console.warn('AniList falló; usando caché de respaldo para', cacheKey);
                    return stale;
                }
                throw err;
            })
            .finally(function () { _inflight.delete(cacheKey); });

        _inflight.set(cacheKey, p);
        return p;
    }

    function setApiCache(key, data, ttlMs) {
        var expiry = Date.now() + (ttlMs || 3600000);
        // L1
        _memCache.set(key, { data: data, expiry: expiry });
        // L2
        try {
            localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ data: data, expiry: expiry }));
        } catch (e) {
            // Quota exceeded — clear old cache entries and retry once
            _pruneOldCache();
            try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ data: data, expiry: expiry })); } catch (_) {}
        }
    }

    window.getTopAnimes = async function (page, filters) {
        filters = filters || {};
        var split = splitGenresAndTags(filters.genres);
        var browse = filters.browse || '';
        var hasFilters = !!(filters.search || (filters.genres && filters.genres.length) || filters.isAdult || browse || filters.year || filters.season || filters.format || filters.sort);
        var cacheKey = 'topAnimes_p' + (page || 1) + (hasFilters ? '_f' + stableStringify(filters) : '');

        return fetchCached(cacheKey, hasFilters ? 300000 : 3600000, async function () {
            // Con búsqueda de texto ignoramos el modo de descubrimiento: ordenar
            // por relevancia (SEARCH_MATCH) y NO limitar por temporada/tendencia,
            // que dejaban fuera títulos válidos (p. ej. buscar "Dxd" con
            // "Temporada actual" activo devolvía cero resultados).
            var animeSortOpts = filters.search ? { sort: 'SEARCH_MATCH' } : browseToQueryOpts(browse, true);
            var animeOpts = Object.assign({
                type: 'ANIME',
                search: filters.search || null,
                genreIn: split.genres.length ? split.genres : null,
                tagIn: split.tags.length ? split.tags : null,
                isAdult: filters.isAdult || false,
                formatIn: filters.format ? [filters.format] : ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']
            }, animeSortOpts);
            // Los filtros avanzados (orden/año/temporada) pisan al modo de
            // descubrimiento, salvo cuando hay búsqueda por texto (ahí manda
            // SEARCH_MATCH para no perder relevancia).
            if (filters.sort && !filters.search) animeOpts.sort = filters.sort;
            if (filters.year) animeOpts.seasonYear = filters.year;
            if (filters.season) animeOpts.season = filters.season;
            var query = buildDynamicQuery(animeOpts);
            var vars = { page: page || 1, perPage: PER_PAGE };
            if (filters.search) vars.search = filters.search;
            if (split.genres.length) vars.genre_in = split.genres;
            if (split.tags.length) vars.tag_in = split.tags;

            var json = await anilistFetch(query, vars);
            var media = json?.data?.Page?.media || [];
            // El error NO se atrapa aca a proposito: antes se devolvia [] y el
            // llamador mostraba "sin resultados" cuando en realidad la API habia
            // fallado. cargarCatalogoDesdeApi y los carruseles ya tienen su
            // try/catch y muestran el estado de error correcto.
            return media.map(function (m) { return anilistItemToLocal(m, 'anime'); });
        });
    };

    window.getTopMangas = async function (page, filters) {
        filters = filters || {};
        var split = splitGenresAndTags(filters.genres);
        var browse = filters.browse || '';
        var hasFilters = !!(filters.search || (filters.genres && filters.genres.length) || filters.isAdult || browse || filters.year || filters.sort);
        var cacheKey = 'topMangas_mix_p' + (page || 1) + (hasFilters ? '_f' + stableStringify(filters) : '');

        return fetchCached(cacheKey, hasFilters ? 300000 : 3600000, async function () {
            var perPage = Math.floor(PER_PAGE / 3) || 13;
            // Ver getTopAnimes: al buscar por texto priorizamos relevancia y no
            // restringimos por modo de descubrimiento.
            var mangaSortOpts = filters.search ? { sort: 'SEARCH_MATCH' } : browseToQueryOpts(browse, false);
            var baseOpts = Object.assign({
                type: 'MANGA',
                search: filters.search || null,
                genreIn: split.genres.length ? split.genres : null,
                tagIn: split.tags.length ? split.tags : null,
                isAdult: filters.isAdult || false
            }, mangaSortOpts);
            if (filters.sort && !filters.search) baseOpts.sort = filters.sort;
            if (filters.year) baseOpts.year = filters.year;
            var baseVars = {};
            if (filters.search) baseVars.search = filters.search;
            if (split.genres.length) baseVars.genre_in = split.genres;
            if (split.tags.length) baseVars.tag_in = split.tags;

            // Las tres consultas (manga JP, manhwa KR, doujinshi) van en un
            // unico POST aliasado. Antes eran tres requests paralelos: el
            // catalogo de manga costaba el triple de cuota que el de anime o el
            // de novelas, y era lo que primero rompia el rate limit.
            //
            // Un solo request tampoco pierde la tolerancia a fallas parciales:
            // si AniList devuelve error en uno de los tres alias, anilistFetch
            // resuelve igual con los que si trajeron datos (ver el manejo de
            // json.errors). Solo si no vino nada de nada propaga el error, para
            // que el llamador pueda distinguir "la API se cayo" de "la busqueda
            // no tuvo resultados".
            var query = buildMultiPageQuery([
                { alias: 'jp', opts: Object.assign({}, baseOpts, { formatIn: ['MANGA', 'ONE_SHOT'], countryOfOrigin: 'JP' }) },
                { alias: 'kr', opts: Object.assign({}, baseOpts, { formatIn: ['MANGA', 'ONE_SHOT'], countryOfOrigin: 'KR' }) },
                { alias: 'dj', opts: Object.assign({}, baseOpts, { source: 'DOUJINSHI' }) }
            ]);

            var pg = page || 1;
            var json = await anilistFetch(query, Object.assign({ page: pg, perPage: perPage }, baseVars));

            var mediaManga = json?.data?.jp?.media || [];
            var mediaManhwa = json?.data?.kr?.media || [];
            var mediaDoujin = json?.data?.dj?.media || [];

            var media = [];
            var seenIds = new Set();
            var maxLen = Math.max(mediaManga.length, mediaManhwa.length, mediaDoujin.length);
            for (var i = 0; i < maxLen; i++) {
                [mediaManga[i], mediaManhwa[i], mediaDoujin[i]].forEach(function(m) {
                    if (m && !seenIds.has(m.id)) { seenIds.add(m.id); media.push(m); }
                });
            }
            
            var mapped = media.map(function (m) { return anilistItemToLocal(m, 'manga'); });

            // Supplement with MangaDex. Con filtro de año activo lo omitimos:
            // MangaDex no filtra por año en esta ruta y colaría títulos de otros
            // años, rompiendo el filtro.
            var mdTagUuids = window.mdTagUuidsFromKeys(filters.genres);
            if ((mdTagUuids.length || filters.search) && !filters.year) {
                var mdPage = await window.fetchMangaDexPage(pg, PER_PAGE, mdTagUuids, filters.search);
                if (mdPage.length) mapped = window.mergeAnilistAndMd(mapped, mdPage);
            }

            return mapped;
        });
    };

    window.getTopNovelas = async function (page, filters) {
        filters = filters || {};
        var split = splitGenresAndTags(filters.genres);
        var browse = filters.browse || '';
        var hasFilters = !!(filters.search || (filters.genres && filters.genres.length) || filters.isAdult || browse || filters.year || filters.sort);
        var cacheKey = 'novonly_p' + (page || 1) + (hasFilters ? '_f' + stableStringify(filters) : '');

        return fetchCached(cacheKey, hasFilters ? 300000 : 3600000, async function () {
            // Ver getTopAnimes: al buscar por texto priorizamos relevancia y no
            // restringimos por modo de descubrimiento.
            var novelaSortOpts = filters.search ? { sort: 'SEARCH_MATCH' } : browseToQueryOpts(browse, false);
            var novelaOpts = Object.assign({
                type: 'MANGA',
                search: filters.search || null,
                genreIn: split.genres.length ? split.genres : null,
                tagIn: split.tags.length ? split.tags : null,
                isAdult: filters.isAdult || false,
                formatIn: ['NOVEL']
            }, novelaSortOpts);
            if (filters.sort && !filters.search) novelaOpts.sort = filters.sort;
            if (filters.year) novelaOpts.year = filters.year;
            var query = buildDynamicQuery(novelaOpts);
            var vars = { page: page || 1, perPage: PER_PAGE };
            if (filters.search) vars.search = filters.search;
            if (split.genres.length) vars.genre_in = split.genres;
            if (split.tags.length) vars.tag_in = split.tags;

            var json = await anilistFetch(query, vars);
            var media = json?.data?.Page?.media || [];
            var mapped = media.map(function (m) { return anilistItemToLocal(m, 'novelas'); });

            // Supplement with MangaDex (omitido con filtro de año: ver getTopMangas).
            var mdTagUuids = window.mdTagUuidsFromKeys(filters.genres);
            if ((mdTagUuids.length || filters.search) && !filters.year) {
                var pg = page || 1;
                var mdPage = await window.fetchMangaDexPage(pg, PER_PAGE, mdTagUuids, filters.search);
                if (mdPage.length) mapped = window.mergeAnilistAndMd(mapped, mdPage);
            }

            return mapped;
        });
    };

    window.getAnimeById = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId)) return null;
        var cacheKey = 'animeDetail_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;

        try {
            var json = await anilistFetch(MEDIA_BY_ID_QUERY, { id: numId });
            var media = json?.data?.Media;
            var mapped = anilistItemToLocal(media || null, 'anime');
            if (mapped) setApiCache(cacheKey, mapped);
            return mapped;
        } catch (err) {
            console.warn('AniList getAnimeById error:', err);
            return null;
        }
    };

    // ─── Reparto completo de una obra (paginado) ───
    // MEDIA_BY_ID_QUERY solo trae 12 personajes para que la ficha cargue rápido.
    // Esta consulta pide el resto bajo demanda cuando el usuario toca
    // "Ver todos los personajes" en el detalle.
    var CHARACTERS_BY_ID_QUERY = `
        query ($id: Int, $page: Int) {
            Media(id: $id) {
                characters(sort: [ROLE, RELEVANCE], page: $page, perPage: 25) {
                    pageInfo { hasNextPage currentPage }
                    edges {
                        role
                        node { id name { full } image { large } }
                        voiceActors(language: JAPANESE, sort: [RELEVANCE]) { id name { full } image { large } }
                    }
                }
            }
        }`;

    // Techo defensivo: obras con cientos de personajes (One Piece, etc.) podrían
    // disparar el rate limit de AniList si pidiéramos todas las páginas. 8 * 25 =
    // 200 personajes es más que suficiente para un reparto.
    var MAX_CHARACTER_PAGES = 8;

    // Normaliza los edges de personajes de AniList al shape que usa la app. Lo
    // comparten anilistItemToLocal (los 12 del detalle) y getCharactersByMediaId
    // (el reparto completo), así que la forma del objeto queda en un solo lugar.
    function mapCharacterEdges(edges) {
        return (edges || []).map(function (e) {
            var va = (e.voiceActors || [])[0] || null;
            return {
                id: e.node?.id || null,
                name: e.node?.name?.full || '',
                image: e.node?.image?.large || '',
                role: e.role || '',
                vaId: va?.id || null,
                vaName: va?.name?.full || '',
                vaImage: va?.image?.large || ''
            };
        }).filter(function (c) { return c.name; });
    }

    window.getCharactersByMediaId = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId)) return [];
        var cacheKey = 'mediaCharacters_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;

        try {
            var all = [];
            var page = 1;
            var hasNext = true;
            while (hasNext && page <= MAX_CHARACTER_PAGES) {
                var json = await anilistFetch(CHARACTERS_BY_ID_QUERY, { id: numId, page: page });
                var chars = json?.data?.Media?.characters;
                if (!chars) break;
                all = all.concat(mapCharacterEdges(chars.edges));
                hasNext = !!(chars.pageInfo && chars.pageInfo.hasNextPage);
                page += 1;
            }
            if (all.length) setApiCache(cacheKey, all);
            return all;
        } catch (err) {
            console.warn('AniList getCharactersByMediaId error:', err);
            return [];
        }
    };

    // ─── Calendario de emisión: próximos episodios de un set de animes ───
    var AIRING_QUERY = `
        query ($ids: [Int]) {
            Page(page: 1, perPage: 50) {
                media(id_in: $ids, type: ANIME, status: RELEASING) {
                    id
                    title { romaji english }
                    coverImage { large }
                    nextAiringEpisode { airingAt episode }
                }
            }
        }`;

    window.getAiringSchedule = async function (ids) {
        var numIds = (Array.isArray(ids) ? ids : [])
            .map(Number)
            .filter(function (n) { return Number.isFinite(n) && n > 0; });
        if (!numIds.length) return [];

        numIds.sort(function (a, b) { return a - b; });
        var cacheKey = 'airing_' + numIds.join(',');
        var cached = getApiCache(cacheKey);
        if (cached) return cached;

        try {
            var chunks = [];
            for (var i = 0; i < numIds.length; i += 50) chunks.push(numIds.slice(i, i + 50));

            var pages = await Promise.all(chunks.map(function (chunk) {
                return anilistFetch(AIRING_QUERY, { ids: chunk });
            }));

            var results = [];
            pages.forEach(function (json) {
                (json?.data?.Page?.media || []).forEach(function (m) {
                    if (!m?.nextAiringEpisode?.airingAt) return;
                    results.push({
                        id: m.id,
                        title: extractTitle(m.title),
                        img: m.coverImage?.large || '',
                        episode: Number(m.nextAiringEpisode.episode) || 0,
                        airingAt: Number(m.nextAiringEpisode.airingAt) || 0
                    });
                });
            });

            results.sort(function (a, b) { return a.airingAt - b.airingAt; });
            setApiCache(cacheKey, results, 30 * 60 * 1000);
            return results;
        } catch (err) {
            console.warn('getAiringSchedule error:', err);
            return [];
        }
    };

    // Calendario semanal de estrenos: todos los episodios que salen al aire en
    // una ventana de días desde ahora. Alimenta calendario.html. Distinto de
    // getAiringSchedule (ese consulta el "próximo episodio" de una lista de ids
    // concreta, para las notificaciones del usuario).
    var WEEKLY_AIRING_QUERY = `
        query ($start: Int, $end: Int, $page: Int) {
            Page(page: $page, perPage: 50) {
                pageInfo { hasNextPage }
                airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
                    episode
                    airingAt
                    media {
                        id
                        title { romaji english }
                        coverImage { large }
                        format
                        episodes
                        genres
                        isAdult
                        countryOfOrigin
                    }
                }
            }
        }`;

    window.getWeeklyAiringSchedule = async function (days) {
        var span = Number(days) > 0 ? Math.min(Number(days), 14) : 7;
        var now = Math.floor(Date.now() / 1000);
        var end = now + span * 86400;

        var cacheKey = 'weeklyAiring_v2_' + span + '_' + Math.floor(now / 3600); // bucket horario
        var cached = getApiCache(cacheKey);
        if (cached) return cached;

        try {
            var all = [];
            var page = 1;
            var hasNext = true;
            // Tope de páginas: una semana de estrenos entra de sobra en 5×50.
            while (hasNext && page <= 5) {
                var json = await anilistFetch(WEEKLY_AIRING_QUERY, { start: now, end: end, page: page });
                var pageData = json && json.data && json.data.Page;
                if (!pageData) break;
                (pageData.airingSchedules || []).forEach(function (row) {
                    var m = row && row.media;
                    if (!m || m.isAdult) return;
                    all.push({
                        id: m.id,
                        title: extractTitle(m.title),
                        img: (m.coverImage && m.coverImage.large) || '',
                        format: m.format || '',
                        genres: Array.isArray(m.genres) ? m.genres : [],
                        // Total de episodios (null si AniList no lo sabe todavía).
                        totalEpisodes: Number(m.episodes) > 0 ? Number(m.episodes) : null,
                        episode: Number(row.episode) || 0,
                        airingAt: Number(row.airingAt) || 0
                    });
                });
                hasNext = !!(pageData.pageInfo && pageData.pageInfo.hasNextPage);
                page += 1;
            }
            all.sort(function (a, b) { return a.airingAt - b.airingAt; });
            setApiCache(cacheKey, all, 30 * 60 * 1000);
            return all;
        } catch (err) {
            console.warn('getWeeklyAiringSchedule error:', err);
            return [];
        }
    };

    window.getMangaById = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId)) return null;
        var cacheKey = 'mangaDetail_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;

        try {
            var json = await anilistFetch(MEDIA_BY_ID_QUERY, { id: numId });
            var media = json?.data?.Media;
            var mapped = anilistItemToLocal(media || null, 'manga');
            if (mapped) setApiCache(cacheKey, mapped);
            return mapped;
        } catch (err) {
            console.warn('AniList getMangaById error:', err);
            return null;
        }
    };

    // ─── Portadas por lote: recupera coverImage de un set de ids ───
    // Se usa para reparar items guardados sin portada (metadatos viejos que
    // guardaban el id en vez de la URL). Un solo request por cada 50 ids en vez
    // de uno por item, para no chocar con el rate limit de AniList.
    var COVERS_BY_IDS_QUERY = `
        query ($ids: [Int]) {
            Page(page: 1, perPage: 50) {
                media(id_in: $ids) {
                    id
                    coverImage { extraLarge large }
                }
            }
        }`;

    window.getCoversByIds = async function (ids) {
        var numIds = (Array.isArray(ids) ? ids : [])
            .map(Number)
            .filter(function (n) { return Number.isFinite(n) && n > 0; });
        if (!numIds.length) return {};
        numIds = Array.from(new Set(numIds));

        var out = {};
        try {
            for (var i = 0; i < numIds.length; i += 50) {
                var chunk = numIds.slice(i, i + 50);
                var json = await anilistFetch(COVERS_BY_IDS_QUERY, { ids: chunk });
                (json?.data?.Page?.media || []).forEach(function (m) {
                    var url = m.coverImage?.extraLarge || m.coverImage?.large || '';
                    if (m && m.id != null && url) out[String(m.id)] = url;
                });
            }
        } catch (err) {
            console.warn('getCoversByIds error:', err);
        }
        return out;
    };

    window.buscarEnApi = async function (query, categoria) {
        var type = (categoria === 'manga' || categoria === 'novelas') ? 'MANGA' : 'ANIME';
        var cacheKey = type + '_' + query.trim().toLowerCase();
        var cached = getSearchCache(cacheKey);
        if (cached) return cached;
        try {
            var perPage = AnimeDestiny.Constants.SEARCH_PAGE_SIZE || 10;
            var opts = { type: type, search: query };
            if (categoria === 'manga') {
                opts.formatIn = ['MANGA', 'ONE_SHOT'];
            } else if (categoria === 'novelas') {
                opts.formatIn = ['NOVEL'];
            } else if (type === 'ANIME') {
                opts.formatIn = ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'];
            } else {
                opts.formatNot = 'NOVEL';
            }
            var qry = buildDynamicQuery(opts);
            var vars = { page: 1, perPage: perPage, search: query };
            var json = await anilistFetch(qry, vars);
            var media = json?.data?.Page?.media || [];
            var result = media.map(function (m) { return anilistItemToLocal(m, categoria || type); });
            setSearchCache(cacheKey, result, 300000);
            return result;
        } catch (err) {
            console.warn('AniList search error:', err);
            if (cached) return cached;
            return [];
        }
    };


    window.buscarNovelasEnApi = async function (query) {
        var cacheKey = 'novela_' + query.trim().toLowerCase();
        var cached = getSearchCache(cacheKey);
        if (cached) return cached;
        try {
            var perPage = AnimeDestiny.Constants.SEARCH_PAGE_SIZE || 10;
            var qry = buildDynamicQuery({ type: 'MANGA', search: query, formatIn: ['NOVEL'] });
            var vars = { page: 1, perPage: perPage, search: query };
            var json = await anilistFetch(qry, vars);
            var media = json?.data?.Page?.media || [];
            var result = media.map(function (m) { return anilistItemToLocal(m, 'novelas'); });
            setSearchCache(cacheKey, result, 300000);
            return result;
        } catch (err) {
            console.warn('AniList novel search error:', err);
            if (cached) return cached;
            return [];
        }
    };

    // ─── Personajes y actores de voz (staff) por ID ──────────────────────────
    // Alimentan personaje.html. Son otra entidad de AniList (Character / Staff),
    // no Media, así que van en su propia query y no salen de la ficha de la obra.

    // La categoría de detalle.html se deriva del tipo/formato AniList del media,
    // igual que en relatedCategory (render-sections del detalle): así el enlace a
    // una aparición cae en el catálogo correcto (anime / manga / novelas).
    function mediaCatFromTypeFormat(type, format) {
        if (format === 'NOVEL') return 'novelas';
        if (type === 'MANGA') return 'manga';
        return 'anime';
    }

    function pickTitle(t) {
        if (!t) return '';
        return t.english || t.romaji || t.native || '';
    }

    // AniList da la fecha como { year, month, day } con nulls sueltos. Se arma
    // solo con lo que haya; si no hay año no vale la pena mostrarla.
    function formatFuzzyDate(d) {
        if (!d || !d.year) return '';
        var meses = ['', 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        var partes = [];
        if (d.day) partes.push(String(d.day));
        if (d.month && meses[d.month]) partes.push(meses[d.month]);
        partes.push(String(d.year));
        return partes.join(' ');
    }

    var CHARACTER_BY_ID_QUERY = `
        query ($id: Int) {
            Character(id: $id) {
                id
                name { full native alternative }
                image { large }
                description(asHtml: false)
                gender
                age
                bloodType
                dateOfBirth { year month day }
                favourites
                media(sort: [POPULARITY_DESC], perPage: 24) {
                    edges {
                        characterRole
                        voiceActors(language: JAPANESE, sort: [RELEVANCE]) { id name { full } image { large } }
                        node {
                            id
                            type
                            format
                            title { romaji english native }
                            coverImage { large }
                        }
                    }
                }
            }
        }`;

    var STAFF_BY_ID_QUERY = `
        query ($id: Int) {
            Staff(id: $id) {
                id
                name { full native alternative }
                image { large }
                description(asHtml: false)
                languageV2
                primaryOccupations
                gender
                age
                homeTown
                dateOfBirth { year month day }
                favourites
                characters(sort: [FAVOURITES_DESC], perPage: 24) {
                    edges {
                        role
                        node { id name { full } image { large } }
                        media { id type format title { romaji english native } coverImage { large } }
                    }
                }
            }
        }`;

    function normalizeCharacter(c) {
        if (!c) return null;
        return {
            kind: 'character',
            id: c.id,
            name: c.name?.full || c.name?.native || '',
            native: c.name?.native || '',
            alternative: Array.isArray(c.name?.alternative) ? c.name.alternative.filter(Boolean) : [],
            image: c.image?.large || '',
            description: c.description || '',
            gender: c.gender || '',
            age: c.age || '',
            bloodType: c.bloodType || '',
            dateOfBirth: formatFuzzyDate(c.dateOfBirth),
            favourites: c.favourites || 0,
            // Apariciones: cada obra donde sale el personaje, con su seiyū en esa obra.
            appearances: (c.media?.edges || []).map(function (e) {
                var va = (e.voiceActors || [])[0] || null;
                var node = e.node || {};
                return {
                    id: node.id || null,
                    title: pickTitle(node.title),
                    cover: node.coverImage?.large || '',
                    cat: mediaCatFromTypeFormat(node.type, node.format),
                    role: e.characterRole || '',
                    vaId: va?.id || null,
                    vaName: va?.name?.full || '',
                    vaImage: va?.image?.large || ''
                };
            }).filter(function (a) { return a.title; })
        };
    }

    function normalizeStaff(s) {
        if (!s) return null;
        return {
            kind: 'staff',
            id: s.id,
            name: s.name?.full || s.name?.native || '',
            native: s.name?.native || '',
            alternative: Array.isArray(s.name?.alternative) ? s.name.alternative.filter(Boolean) : [],
            image: s.image?.large || '',
            description: s.description || '',
            language: s.languageV2 || '',
            occupations: Array.isArray(s.primaryOccupations) ? s.primaryOccupations.filter(Boolean) : [],
            gender: s.gender || '',
            age: s.age || '',
            homeTown: s.homeTown || '',
            dateOfBirth: formatFuzzyDate(s.dateOfBirth),
            favourites: s.favourites || 0,
            // Personajes interpretados: cada rol con la obra en la que aparece.
            roles: (s.characters?.edges || []).map(function (e) {
                var node = e.node || {};
                var media = (e.media || [])[0] || null;
                return {
                    charId: node.id || null,
                    charName: node.name?.full || '',
                    charImage: node.image?.large || '',
                    role: e.role || '',
                    mediaId: media?.id || null,
                    mediaTitle: pickTitle(media?.title),
                    mediaCover: media?.coverImage?.large || '',
                    mediaCat: media ? mediaCatFromTypeFormat(media.type, media.format) : 'anime'
                };
            }).filter(function (r) { return r.charName; })
        };
    }

    window.getCharacterById = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId) || numId <= 0) return null;
        var cacheKey = 'characterDetail_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;
        try {
            var json = await anilistFetch(CHARACTER_BY_ID_QUERY, { id: numId });
            var mapped = normalizeCharacter(json?.data?.Character || null);
            if (mapped) setApiCache(cacheKey, mapped);
            return mapped;
        } catch (err) {
            console.warn('AniList getCharacterById error:', err);
            return null;
        }
    };

    window.getStaffById = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId) || numId <= 0) return null;
        var cacheKey = 'staffDetail_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;
        try {
            var json = await anilistFetch(STAFF_BY_ID_QUERY, { id: numId });
            var mapped = normalizeStaff(json?.data?.Staff || null);
            if (mapped) setApiCache(cacheKey, mapped);
            return mapped;
        } catch (err) {
            console.warn('AniList getStaffById error:', err);
            return null;
        }
    };

    // ─── Estudios de animación por ID ─────────────────────────────────────────
    // Alimentan estudio.html. Studio es otra entidad de AniList (no Media): trae
    // el nombre, si es un estudio de animación y todas las obras que produjo,
    // marcando en cuáles fue el estudio principal.
    var STUDIO_BY_ID_QUERY = `
        query ($id: Int) {
            Studio(id: $id) {
                id
                name
                isAnimationStudio
                favourites
                media(sort: [POPULARITY_DESC], perPage: 48) {
                    edges {
                        isMainStudio
                        node {
                            id
                            type
                            format
                            seasonYear
                            averageScore
                            popularity
                            title { romaji english native }
                            coverImage { large }
                        }
                    }
                }
            }
        }`;

    function normalizeStudio(s) {
        if (!s) return null;
        var works = (s.media?.edges || []).map(function (e) {
            var node = e.node || {};
            return {
                id: node.id || null,
                title: pickTitle(node.title),
                cover: node.coverImage?.large || '',
                cat: mediaCatFromTypeFormat(node.type, node.format),
                format: node.format || '',
                year: node.seasonYear || null,
                score: node.averageScore || 0,
                popularity: node.popularity || 0,
                isMain: !!e.isMainStudio
            };
        }).filter(function (w) { return w.title && w.id; });

        // De-duplicar por id (una obra puede venir repetida entre temporadas).
        var seen = {};
        works = works.filter(function (w) {
            if (seen[w.id]) return false;
            seen[w.id] = true;
            return true;
        });

        return {
            kind: 'studio',
            id: s.id,
            name: s.name || '',
            isAnimationStudio: !!s.isAnimationStudio,
            favourites: s.favourites || 0,
            works: works
        };
    }

    window.getStudioById = async function (id) {
        var numId = Number(id);
        if (!Number.isFinite(numId) || numId <= 0) return null;
        var cacheKey = 'studioDetail_' + numId;
        var cached = getApiCache(cacheKey);
        if (cached) return cached;
        try {
            var json = await anilistFetch(STUDIO_BY_ID_QUERY, { id: numId });
            var mapped = normalizeStudio(json?.data?.Studio || null);
            if (mapped) setApiCache(cacheKey, mapped);
            return mapped;
        } catch (err) {
            console.warn('AniList getStudioById error:', err);
            return null;
        }
    };

    // Busca un estudio por nombre y devuelve su id (para enlazar desde el
    // detalle, que solo guarda los nombres de estudio, no sus ids). Cachea el
    // resultado por nombre normalizado.
    var STUDIO_SEARCH_QUERY = `
        query ($search: String) {
            Page(page: 1, perPage: 1) {
                studios(search: $search) { id name }
            }
        }`;

    // Pozo de "Adiviná el anime": los 150 anime más populares, con lo justo
    // para las pistas. Se cachea un día; la elección del día no depende del
    // orden (ver retos.js), así que un cambio de popularidad no la mueve.
    var QUIZ_POOL_FIELDS_MAIN = 'characters(role: MAIN, sort: [ROLE, RELEVANCE], perPage: 1) { nodes { image { large } } }';
    var QUIZ_POOL_QUERY = `
        query ($page: Int) {
            Page(page: $page, perPage: 50) {
                media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, format_in: [TV, MOVIE, ONA]) {
                    id
                    title { romaji english }
                    synonyms
                    format
                    episodes
                    seasonYear
                    genres
                    popularity
                    coverImage { extraLarge large }
                    studios(isMain: true) { nodes { name } }
                    __MAIN__
                }
            }
        }`;

    window.getQuizPool = async function () {
        return fetchCached('quizPool_v3', 24 * 60 * 60 * 1000, async function () {
            function load(withMain) {
                var q = QUIZ_POOL_QUERY.replace('__MAIN__', withMain ? QUIZ_POOL_FIELDS_MAIN : '');
                return Promise.all([1, 2, 3].map(function (page) {
                    return anilistFetch(q, { page: page });
                }));
            }
            var pages;
            try {
                pages = await load(true);
                if (!pages.every(function (j) { return j?.data?.Page?.media?.length; })) throw new Error('sin datos');
            } catch (_) {
                // Si AniList rechaza la foto del protagonista, el reto sigue sin esa pista.
                pages = await load(false);
            }
            var out = [];
            pages.forEach(function (json) {
                (json?.data?.Page?.media || []).forEach(function (m) {
                    if (!m || !m.id) return;
                    out.push({
                        id: m.id,
                        title: m.title?.romaji || m.title?.english || '',
                        english: m.title?.english || '',
                        synonyms: (m.synonyms || []).slice(0, 6),
                        format: m.format || '',
                        episodes: m.episodes || 0,
                        year: m.seasonYear || null,
                        genres: m.genres || [],
                        popularity: m.popularity || 0,
                        studio: (m.studios?.nodes || [])[0]?.name || '',
                        image: m.coverImage?.extraLarge || m.coverImage?.large || '',
                        // Foto del protagonista para la última pista; la genérica
                        // de AniList (default.jpg) no sirve.
                        mainImage: (function (img) {
                            return img && !/\/default\.(jpg|png)$/i.test(img) ? img : '';
                        })(((m.characters?.nodes || [])[0] || {}).image?.large)
                    });
                });
            });
            if (!out.length) throw new Error('Pozo del reto vacío');
            return out;
        });
    };

    window.getStudioIdByName = async function (name) {
        var q = String(name || '').trim();
        if (!q) return null;
        var cacheKey = 'studioId_' + q.toLowerCase();
        var cached = getApiCache(cacheKey);
        if (cached) return cached.id || null;
        try {
            var json = await anilistFetch(STUDIO_SEARCH_QUERY, { search: q });
            var st = (json?.data?.Page?.studios || [])[0] || null;
            if (st && st.id) {
                setApiCache(cacheKey, { id: st.id }, 7 * 24 * 60 * 60 * 1000);
                return st.id;
            }
            return null;
        } catch (err) {
            console.warn('AniList getStudioIdByName error:', err);
            return null;
        }
    };

})();
