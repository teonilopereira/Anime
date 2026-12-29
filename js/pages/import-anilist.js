/**
 * import-anilist.js — Importar la lista pública de AniList con el usuario.
 *
 * Quien ya lleva su lista en AniList escribe su usuario (o pega el link de su
 * perfil) y trae anime, manga y novelas a Mirudoku en un paso:
 *
 *   1. Se leen sus listas públicas con MediaListCollection (por tandas de 500,
 *      así una lista enorme no se corta).
 *   2. Vista previa: cuántos títulos son nuevos, cuántos ya están igual y
 *      cuáles tienen diferencias con lo que ya hay en la biblioteca.
 *      Sin cuenta también se ve, y el botón invita a crearla para guardarla.
 *   3. Al importar: estado (visto / viendo / pendiente / pausado /
 *      abandonado), progreso (episodios, capítulos o volúmenes) y la ficha
 *      (título y portada) para que la biblioteca la muestre bien.
 *
 * Nunca borra nada: los favoritos y el progreso que ya había se conservan.
 * Ante una diferencia, por defecto se deja lo de Mirudoku; la persona puede
 * elegir actualizar con lo de AniList. Los puntajes no se importan porque
 * Mirudoku no guarda puntajes.
 *
 * Las funciones puras quedan en window.AnilistImport para las pruebas.
 */
(function () {
    "use strict";

    var ANILIST_ENDPOINT = 'https://graphql.anilist.co';
    var PER_CHUNK = 500;      // máximo que acepta AniList por tanda
    var MAX_CHUNKS = 20;      // 10.000 entradas por tipo: de sobra
    var MAX_KEYS = 3000;      // tope de marcas de progreso por título
    var MAX_RETRY_WAIT = 65;  // segundos que vale la pena esperar a AniList
    var WRITE_CONCURRENCY = 4;

    var LIST_QUERY = '\
        query ($userName: String, $type: MediaType, $chunk: Int, $perChunk: Int) {\
            MediaListCollection(userName: $userName, type: $type, chunk: $chunk, perChunk: $perChunk) {\
                hasNextChunk\
                user { name }\
                lists {\
                    isCustomList\
                    entries {\
                        status\
                        progress\
                        progressVolumes\
                        score(format: POINT_10_DECIMAL)\
                        media {\
                            id idMal type format episodes chapters volumes\
                            title { userPreferred romaji english }\
                            coverImage { medium large }\
                            genres\
                        }\
                    }\
                }\
            }\
        }';

    // ── Funciones puras ───────────────────────────────────────────────

    /**
     * Usuario de AniList a partir de lo que escribió la persona: el nombre,
     * "@nombre" o cualquier link de su perfil (anilist.co/user/nombre/...).
     * Devuelve "" si no parece un usuario válido.
     */
    function parseUserInput(raw) {
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return '';
        var m = s.match(/anilist\.co\/user\/([^\/?#\s]+)/i);
        if (m) s = m[1];
        try { s = decodeURIComponent(s); } catch (_) { /* queda como está */ }
        s = s.replace(/^@/, '').trim();
        return /^[A-Za-z0-9_-]{2,20}$/.test(s) ? s : '';
    }

    function categoryOf(media) {
        if (!media) return '';
        if (media.type === 'ANIME') return 'anime';
        if (media.type === 'MANGA') return media.format === 'NOVEL' ? 'novelas' : 'manga';
        return '';
    }

    function titleOf(media) {
        var t = (media && media.title) || {};
        return t.userPreferred || t.romaji || t.english || '';
    }

    /**
     * Pasa las respuestas de MediaListCollection (una o varias tandas, de anime
     * y de manga) a una lista plana sin repetidos. Un título que también está
     * en una lista personalizada de AniList aparece dos veces: se queda la
     * entrada de la lista normal.
     */
    function normalizeEntries(collections) {
        var byId = {};
        var order = [];
        (collections || []).forEach(function (col) {
            ((col && col.lists) || []).forEach(function (list) {
                var custom = !!(list && list.isCustomList);
                ((list && list.entries) || []).forEach(function (e) {
                    var media = e && e.media;
                    var category = categoryOf(media);
                    if (!media || !media.id || !category) return;
                    var id = String(media.id);
                    if (byId[id] && (custom || !byId[id]._custom)) return;
                    if (!byId[id]) order.push(id);
                    var total = category === 'anime' ? Number(media.episodes) || 0 : Number(media.volumes) || 0;
                    byId[id] = {
                        _custom: custom,
                        anilistId: id,
                        malId: Number(media.idMal) || 0,
                        category: category,
                        title: titleOf(media),
                        cover: (media.coverImage && (media.coverImage.medium || media.coverImage.large)) || '',
                        genres: Array.isArray(media.genres) ? media.genres.slice() : [],
                        status: String(e.status || ''),
                        progress: Math.max(0, Number(e.progress) || 0),
                        progressVolumes: Math.max(0, Number(e.progressVolumes) || 0),
                        score: Number(e.score) || 0,
                        total: total,
                        chapters: Number(media.chapters) || 0
                    };
                });
            });
        });
        return order.map(function (id) {
            var entry = byId[id];
            delete entry._custom;
            return entry;
        });
    }

    // Estado de AniList → estado de la app. REPEATING (volviendo a ver) ya
    // lo terminó una vez: queda visto y además en "Viendo".
    function anilistStatusToState(status) {
        switch (status) {
            case 'COMPLETED': return { viewed: true,  watchStatus: '' };
            case 'REPEATING': return { viewed: true,  watchStatus: 'viendo' };
            case 'CURRENT':   return { viewed: false, watchStatus: 'viendo' };
            case 'PLANNING':  return { viewed: false, watchStatus: 'pendiente' };
            case 'PAUSED':    return { viewed: false, watchStatus: 'pausado' };
            case 'DROPPED':   return { viewed: false, watchStatus: 'abandonado' };
            default:          return null;
        }
    }

    function keysUpTo(prefix, n) {
        var keys = [];
        var max = Math.min(Math.floor(n) || 0, MAX_KEYS);
        for (var i = 1; i <= max; i++) keys.push(prefix + i);
        return keys;
    }

    /**
     * Qué se guarda para una entrada: estado y marcas de progreso, con el
     * mismo formato que usa la ficha (s:0|ep:N para anime; ch:N o vol:N para
     * manga y novelas). Un completo sin progreso cargado usa el total.
     * Devuelve null si el estado de AniList no se reconoce.
     */
    function planEntry(entry) {
        var state = anilistStatusToState(entry && entry.status);
        if (!state) return null;
        var unit, count;
        if (entry.category === 'anime') {
            unit = 'ep';
            count = entry.progress || (entry.status === 'COMPLETED' ? entry.total : 0);
        } else if (entry.progress > 0) {
            unit = 'ch';
            count = entry.progress;
        } else if (entry.progressVolumes > 0) {
            unit = 'vol';
            count = entry.progressVolumes;
        } else if (entry.status === 'COMPLETED' && entry.chapters > 0) {
            unit = 'ch';
            count = entry.chapters;
        } else {
            unit = entry.category === 'anime' ? 'ep' : 'ch';
            count = 0;
        }
        var prefix = unit === 'ep' ? 's:0|ep:' : unit + ':';
        return {
            viewed: state.viewed,
            watchStatus: state.watchStatus,
            unit: unit,
            count: Math.min(count, MAX_KEYS),
            progressKeys: keysUpTo(prefix, count)
        };
    }

    /**
     * Índice de lo que la persona ya tiene en Mirudoku, a partir de
     * loadItemStates('') y loadAllProgress(): por título, fav / visto /
     * estado y el número más alto marcado de cada unidad.
     */
    function buildExistingIndex(states, progressRows) {
        var idx = {};
        function slot(id) {
            if (!idx[id]) idx[id] = { fav: false, viewed: false, watchStatus: '', inLibrary: false, ep: 0, ch: 0, vol: 0 };
            return idx[id];
        }
        (states || []).forEach(function (s) {
            var id = s && s.item_id != null ? String(s.item_id) : '';
            if (!id) return;
            var it = slot(id);
            it.fav = !!s.fav;
            it.viewed = !!s.viewed;
            it.watchStatus = s.watch_status || '';
            it.inLibrary = it.fav || it.viewed || !!it.watchStatus;
        });
        (progressRows || []).forEach(function (r) {
            var id = r && r.item_id != null ? String(r.item_id) : '';
            var m = String((r && r.pkey) || '').match(/^(?:s:0\|(ep)|(ch)|(vol)):(\d+)$/);
            if (!id || !m) return;
            var unit = m[1] || m[2] || m[3];
            var n = Number(m[4]) || 0;
            var it = slot(id);
            if (n > it[unit]) it[unit] = n;
        });
        return idx;
    }

    /**
     * Compara una entrada de AniList con lo que ya hay:
     *   'nuevo'    — no está en la biblioteca ni tiene progreso
     *   'igual'    — mismo estado y AniList no suma progreso
     *   'distinto' — difiere el estado o AniList tiene más progreso
     */
    function compareEntry(plan, existing) {
        if (!existing || (!existing.inLibrary && !existing.ep && !existing.ch && !existing.vol)) return 'nuevo';
        var sameState = existing.viewed === plan.viewed && (existing.watchStatus || '') === (plan.watchStatus || '');
        var hasMore = plan.count > (existing[plan.unit] || 0);
        return sameState && !hasMore ? 'igual' : 'distinto';
    }

    /**
     * Vista previa completa. existingIndex puede ser null (sin cuenta):
     * entonces todo cuenta como nuevo.
     */
    function buildPreview(entries, existingIndex) {
        var preview = {
            total: 0,
            byCategory: { anime: 0, manga: 0, novelas: 0 },
            nuevos: [], iguales: [], distintos: [], ignorados: []
        };
        (entries || []).forEach(function (entry) {
            var plan = planEntry(entry);
            if (!plan) { preview.ignorados.push(entry); return; }
            var existing = existingIndex ? existingIndex[entry.anilistId] || null : null;
            var row = { entry: entry, plan: plan, existing: existing };
            var kind = compareEntry(plan, existing);
            preview.total++;
            preview.byCategory[entry.category]++;
            if (kind === 'nuevo') preview.nuevos.push(row);
            else if (kind === 'igual') preview.iguales.push(row);
            else preview.distintos.push(row);
        });
        return preview;
    }

    function metaFor(entry) {
        var meta = { titulo: entry.title || '', img: entry.cover || '', info: (entry.genres || []).join('|') };
        if (entry.total > 0) meta.total = entry.total;
        return meta;
    }

    /**
     * Lista de escrituras según la vista previa y la elección ante
     * diferencias: 'mantener' (no toca esos títulos) o 'anilist' (estado de
     * AniList, conservando el favorito, y suma el progreso que falte).
     * Lo que está igual no se vuelve a escribir.
     */
    function buildWriteOps(preview, choice) {
        var ops = [];
        function push(row, keepFav) {
            var existing = row.existing || {};
            var have = existing[row.plan.unit] || 0;
            ops.push({
                category: row.entry.category,
                itemId: row.entry.anilistId,
                title: row.entry.title,
                state: {
                    fav: keepFav ? !!existing.fav : false,
                    viewed: row.plan.viewed,
                    watchStatus: row.plan.watchStatus
                },
                meta: metaFor(row.entry),
                // Solo las marcas que faltan: upsert de las que ya están no suma nada.
                progressKeys: row.plan.progressKeys.slice(have)
            });
        }
        preview.nuevos.forEach(function (row) { push(row, true); });
        if (choice === 'anilist') preview.distintos.forEach(function (row) { push(row, true); });
        return ops;
    }

    // ── Red: AniList ──────────────────────────────────────────────────

    function importError(code, message, extra) {
        var err = new Error(message || code);
        err.code = code;
        if (extra) Object.keys(extra).forEach(function (k) { err[k] = extra[k]; });
        return err;
    }

    // Clasifica una respuesta fallida de AniList en un código que la UI sabe explicar.
    function classifyAnilistError(httpStatus, json, retryAfter) {
        var first = (json && json.errors && json.errors[0]) || {};
        var msg = String(first.message || '');
        var status = Number(first.status) || httpStatus || 0;
        if (status === 429 || /too many requests/i.test(msg)) {
            return importError('rate_limit', msg || 'Too Many Requests', { retryAfter: retryAfter });
        }
        if (/private/i.test(msg)) return importError('private', msg);
        if (status === 404 || /not found/i.test(msg)) return importError('not_found', msg);
        return importError('unknown', msg || ('AniList HTTP ' + status));
    }

    function parseRetryAfter(headers) {
        var get = headers && typeof headers.get === 'function' ? function (h) { return headers.get(h); } : function () { return null; };
        var ra = Number(get('Retry-After'));
        if (Number.isFinite(ra) && ra > 0) return Math.ceil(ra);
        var reset = Number(get('X-RateLimit-Reset'));
        if (Number.isFinite(reset) && reset > 0) {
            var secs = Math.ceil(reset - Date.now() / 1000);
            if (secs > 0) return secs;
        }
        return 60;
    }

    function defaultWait(seconds) {
        return new Promise(function (resolve) { setTimeout(resolve, seconds * 1000); });
    }

    /**
     * Una consulta a AniList. Ante 429 espera lo que pide AniList (si es
     * razonable) y reintenta hasta dos veces; avisa la espera con onWait.
     */
    function anilistRequest(variables, opts, attempt) {
        opts = opts || {};
        attempt = attempt || 0;
        var doFetch = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(window) : null);
        var wait = opts.wait || defaultWait;
        if (!doFetch) return Promise.reject(importError('network', 'fetch no disponible'));

        return Promise.resolve().then(function () {
            return doFetch(ANILIST_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ query: LIST_QUERY, variables: variables })
            });
        }).catch(function (e) {
            throw importError('network', (e && e.message) || 'Network error');
        }).then(function (res) {
            return Promise.resolve(res.json ? res.json() : null).catch(function () { return null; }).then(function (json) {
                if (res.ok && json && !json.errors) return json;
                var err = classifyAnilistError(res.status, json, parseRetryAfter(res.headers));
                if (err.code === 'rate_limit' && attempt < 2 && err.retryAfter <= MAX_RETRY_WAIT) {
                    if (typeof opts.onWait === 'function') opts.onWait(err.retryAfter);
                    return wait(err.retryAfter).then(function () {
                        return anilistRequest(variables, opts, attempt + 1);
                    });
                }
                throw err;
            });
        });
    }

    /**
     * Trae las listas públicas de anime y manga (incluye novelas) de un
     * usuario, tanda por tanda. Resuelve { userName, entries }.
     */
    function fetchAnilistLists(userName, opts) {
        opts = opts || {};
        var collections = [];
        var realName = userName;

        function fetchType(type) {
            function step(chunk) {
                return anilistRequest({ userName: userName, type: type, chunk: chunk, perChunk: PER_CHUNK }, opts).then(function (json) {
                    var col = json && json.data && json.data.MediaListCollection;
                    if (!col) throw importError('not_found', 'User not found');
                    if (col.user && col.user.name) realName = col.user.name;
                    collections.push(col);
                    if (typeof opts.onChunk === 'function') opts.onChunk(type, chunk);
                    if (col.hasNextChunk && chunk < MAX_CHUNKS) return step(chunk + 1);
                });
            }
            return step(1);
        }

        return fetchType('ANIME').then(function () { return fetchType('MANGA'); }).then(function () {
            return { userName: realName, entries: normalizeEntries(collections) };
        }).catch(function (err) {
            // AniList contesta "User not found" tanto si el usuario no existe
            // como si su lista es privada (probado el 29/12/2026). Antes de
            // decir "no encontramos a…" se pregunta por el usuario solo: si
            // existe, la lista es privada.
            if (!err || err.code !== 'not_found') throw err;
            return userExists(userName, opts).then(function (existe) {
                if (existe) throw importError('private', 'Private list');
                throw err;
            });
        });
    }

    var USER_QUERY = 'query ($userName: String) { User(name: $userName) { id } }';

    /**
     * ¿Existe el usuario en AniList? Resuelve true/false. Ante cualquier
     * falla de red o respuesta rara resuelve false, para que el mensaje
     * quede en "no encontramos a…" como antes.
     */
    function userExists(userName, opts) {
        opts = opts || {};
        var doFetch = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(window) : null);
        if (!doFetch) return Promise.resolve(false);
        return Promise.resolve().then(function () {
            return doFetch(ANILIST_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ query: USER_QUERY, variables: { userName: userName } })
            });
        }).then(function (res) {
            return Promise.resolve(res && res.json ? res.json() : null).catch(function () { return null; });
        }).then(function (json) {
            return !!(json && json.data && json.data.User && json.data.User.id);
        }).catch(function () { return false; });
    }

    // ── Escritura en Supabase ─────────────────────────────────────────

    function saveKeys(client, op) {
        if (!op.progressKeys.length) return Promise.resolve();
        if (typeof client.setProgressBulk === 'function') {
            return client.setProgressBulk({ category: op.category, itemId: op.itemId, keys: op.progressKeys });
        }
        return op.progressKeys.reduce(function (chain, key) {
            return chain.then(function () {
                return client.setProgress({ category: op.category, itemId: op.itemId, key: key, value: true });
            });
        }, Promise.resolve());
    }

    /**
     * Ejecuta las escrituras con pocas a la vez. onStep(done, total, op, ok)
     * se llama al terminar cada título. Resuelve { ok, errors, failed }.
     */
    function runWrites(ops, client, onStep) {
        var result = { ok: 0, errors: 0, failed: [] };
        var next = 0;
        var done = 0;
        var total = ops.length;

        function worker() {
            if (next >= total) return Promise.resolve();
            var op = ops[next++];
            return Promise.resolve().then(function () {
                return client.saveItemState({
                    category: op.category,
                    itemId: op.itemId,
                    fav: op.state.fav,
                    viewed: op.state.viewed,
                    watchStatus: op.state.watchStatus,
                    meta: op.meta
                });
            }).then(function () {
                return saveKeys(client, op);
            }).then(function () {
                result.ok++;
                done++;
                if (onStep) onStep(done, total, op, true);
            }, function () {
                result.errors++;
                result.failed.push(op.title);
                done++;
                if (onStep) onStep(done, total, op, false);
            }).then(worker);
        }

        var workers = [];
        for (var i = 0; i < Math.min(WRITE_CONCURRENCY, total); i++) workers.push(worker());
        return Promise.all(workers).then(function () { return result; });
    }

    // ── Página ────────────────────────────────────────────────────────

    function t(key, fallback, args) {
        var text = fallback;
        try {
            if (window.AppI18n && typeof window.AppI18n.t === 'function') {
                var v = window.AppI18n.t(key, args);
                if (v && v.charAt(0) !== '[') return v;
            }
        } catch (_) { /* sin i18n */ }
        if (args) Object.keys(args).forEach(function (k) { text = text.split('{' + k + '}').join(String(args[k])); });
        return text;
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function stateLabel(viewed, watchStatus) {
        var labels = {
            viendo: t('importar.estado.viendo', 'Viendo'),
            pendiente: t('importar.estado.pendiente', 'Pendiente'),
            pausado: t('importar.estado.pausado', 'Pausado'),
            abandonado: t('importar.estado.abandonado', 'Abandonado')
        };
        var parts = [];
        if (viewed) parts.push(t('importar.estado.visto', 'Visto'));
        if (watchStatus && labels[watchStatus]) parts.push(labels[watchStatus]);
        return parts.join(' · ') || t('importar.estado.sin', 'Sin estado');
    }

    function progressLabel(unit, n) {
        if (!n) return '';
        if (unit === 'ep') return t('importar.prog.ep', 'Ep. {n}', { n: n });
        if (unit === 'vol') return t('importar.prog.vol', 'Vol. {n}', { n: n });
        return t('importar.prog.cap', 'Cap. {n}', { n: n });
    }

    function describe(viewed, watchStatus, unit, n) {
        var p = progressLabel(unit, n);
        return stateLabel(viewed, watchStatus) + (p ? ' · ' + p : '');
    }

    function errorText(err, userName) {
        switch (err && err.code) {
            case 'not_found': return t('importar.error.no_existe', 'No encontramos a "{u}" en AniList. Revisá que esté bien escrito.', { u: userName });
            case 'private': return t('importar.error.privada', 'La lista de "{u}" es privada. En AniList, andá a Configuración › Listas y desmarcá "Lista privada", o hacé tu perfil público, y probá de nuevo.', { u: userName });
            case 'rate_limit': return t('importar.error.limite', 'AniList está recibiendo muchas consultas. Esperá un minuto y probá de nuevo.');
            case 'network': return t('importar.error.red', 'No pudimos conectar con AniList. Revisá tu conexión y probá de nuevo.');
            default: return t('importar.error.otro', 'AniList no respondió como esperábamos. Probá de nuevo en un rato.');
        }
    }

    function initPage() {
        var root = document.getElementById('anilistImport');
        if (!root) return;

        var form = document.getElementById('alForm');
        var input = document.getElementById('alUser');
        var button = document.getElementById('alBuscar');
        var statusEl = document.getElementById('alStatus');
        var previewEl = document.getElementById('alPreview');
        var progressEl = document.getElementById('alProgress');
        var resultEl = document.getElementById('alResult');

        var state = { busy: false, importing: false, preview: null, userName: '', client: null, user: null };

        function setStatus(text, kind) {
            statusEl.textContent = text || '';
            statusEl.className = 'imp-status' + (kind ? ' imp-status--' + kind : '');
            statusEl.hidden = !text;
        }

        function resolveSession() {
            var getUser = typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : Promise.resolve(null);
            return Promise.resolve(getUser).catch(function () { return null; }).then(function (user) {
                if (!user) return { user: null, client: null };
                var waitClient = typeof window.waitForSupabase === 'function' ? window.waitForSupabase() : Promise.resolve(window.AppSupabase);
                return Promise.resolve(waitClient).catch(function () { return null; }).then(function (client) {
                    return { user: user, client: client && client.saveItemState ? client : null };
                });
            });
        }

        function loadExisting(client) {
            if (!client) return Promise.resolve(null);
            return Promise.all([
                client.loadItemStates ? client.loadItemStates('') : [],
                client.loadAllProgress ? client.loadAllProgress() : []
            ]).then(function (r) {
                return buildExistingIndex(r[0], r[1]);
            });
        }

        function returnUrl() {
            return 'importar.html?u=' + encodeURIComponent(state.userName);
        }

        function search(raw) {
            if (state.busy || state.importing) return;
            var userName = parseUserInput(raw);
            if (!userName) {
                setStatus(t('importar.error.usuario', 'Escribí tu usuario de AniList (por ejemplo, Kenji_22) o pegá el link de tu perfil.'), 'error');
                input.focus();
                return;
            }
            state.busy = true;
            state.userName = userName;
            button.disabled = true;
            previewEl.hidden = true;
            resultEl.hidden = true;
            progressEl.hidden = true;
            setStatus(t('importar.buscando', 'Leyendo la lista de {u} en AniList...', { u: userName }), 'loading');

            var fetching = fetchAnilistLists(userName, {
                onWait: function (secs) {
                    setStatus(t('importar.esperando', 'AniList pidió esperar un poco. Seguimos en {s} segundos...', { s: secs }), 'loading');
                }
            });

            Promise.all([fetching, resolveSession()]).then(function (r) {
                var lists = r[0];
                state.user = r[1].user;
                state.client = r[1].client;
                state.userName = lists.userName || userName;
                return loadExisting(state.client).catch(function () { return null; }).then(function (existing) {
                    state.preview = buildPreview(lists.entries, existing);
                    setStatus('');
                    renderPreview();
                    try {
                        var url = new URL(window.location.href);
                        url.searchParams.set('u', state.userName);
                        window.history.replaceState(null, '', url.pathname + url.search);
                    } catch (_) { /* sin history */ }
                });
            }).catch(function (err) {
                setStatus(errorText(err, userName), 'error');
            }).then(function () {
                state.busy = false;
                button.disabled = false;
            });
        }

        function renderPreview() {
            var p = state.preview;
            if (!p.total) {
                previewEl.innerHTML = '<div class="imp-card"><p class="imp-empty">' +
                    esc(t('importar.vacia', 'La lista de {u} en AniList está vacía.', { u: state.userName })) + '</p></div>';
                previewEl.hidden = false;
                return;
            }
            var signedIn = !!state.client;
            var covers = p.nuevos.concat(p.distintos, p.iguales).slice(0, 8).filter(function (row) { return row.entry.cover; });

            var html = '<div class="imp-card">';
            html += '<h2 class="imp-card-title">' + esc(t('importar.prev.titulo', 'La lista de {u}', { u: state.userName })) + '</h2>';
            html += '<div class="imp-stats">';
            [['anime', t('importar.cat.anime', 'Anime')], ['manga', t('importar.cat.manga', 'Manga')], ['novelas', t('importar.cat.novelas', 'Novelas')]].forEach(function (c) {
                html += '<div class="imp-stat"><span class="imp-stat-num">' + p.byCategory[c[0]] + '</span><span class="imp-stat-label">' + esc(c[1]) + '</span></div>';
            });
            html += '</div>';

            if (covers.length) {
                html += '<div class="imp-covers" aria-hidden="true">' + covers.map(function (row) {
                    return '<img src="' + esc(row.entry.cover) + '" alt="" width="54" height="76" loading="lazy" decoding="async">';
                }).join('') + '</div>';
            }

            if (signedIn) {
                html += '<ul class="imp-summary">';
                html += '<li><strong>' + p.nuevos.length + '</strong> ' + esc(t('importar.prev.nuevos', 'nuevos para tu biblioteca')) + '</li>';
                if (p.iguales.length) html += '<li><strong>' + p.iguales.length + '</strong> ' + esc(t('importar.prev.iguales', 'ya están igual en Mirudoku')) + '</li>';
                if (p.distintos.length) html += '<li><strong>' + p.distintos.length + '</strong> ' + esc(t('importar.prev.distintos', 'están distinto en Mirudoku')) + '</li>';
                html += '</ul>';

                if (p.distintos.length) {
                    var shown = p.distintos.slice(0, 40);
                    html += '<details class="imp-diffs"><summary>' + esc(t('importar.prev.ver', 'Ver las diferencias')) + '</summary><ul class="imp-diff-list">';
                    shown.forEach(function (row) {
                        var ex = row.existing || {};
                        html += '<li class="imp-diff"><span class="imp-diff-title">' + esc(row.entry.title) + '</span>' +
                            '<span class="imp-diff-row"><span class="imp-diff-src">Mirudoku</span> ' + esc(describe(ex.viewed, ex.watchStatus, row.plan.unit, ex[row.plan.unit] || 0)) + '</span>' +
                            '<span class="imp-diff-row"><span class="imp-diff-src">AniList</span> ' + esc(describe(row.plan.viewed, row.plan.watchStatus, row.plan.unit, row.plan.count)) + '</span></li>';
                    });
                    if (p.distintos.length > shown.length) {
                        html += '<li class="imp-diff-more">' + esc(t('importar.prev.mas', 'y {n} más', { n: p.distintos.length - shown.length })) + '</li>';
                    }
                    html += '</ul></details>';
                    html += '<fieldset class="imp-choice"><legend>' + esc(t('importar.choice.legend', 'Con los que están distinto:')) + '</legend>' +
                        '<label><input type="radio" name="alChoice" value="mantener" checked> ' + esc(t('importar.choice.mantener', 'Dejarlos como están en Mirudoku')) + '</label>' +
                        '<label><input type="radio" name="alChoice" value="anilist"> ' + esc(t('importar.choice.anilist', 'Actualizarlos con lo de AniList')) + '</label>' +
                        '</fieldset>';
                }
                html += '<p class="imp-note">' + esc(t('importar.nota', 'No se borra nada: tus favoritos y el progreso que ya marcaste se quedan. Los puntajes de AniList no se importan porque Mirudoku no guarda puntajes.')) + '</p>';
                html += '<div class="imp-actions"><button type="button" class="imp-btn imp-btn--primary" id="alImportar"></button></div>';
            } else {
                html += '<p class="imp-note">' + esc(t('importar.guest.texto', 'Creá una cuenta gratis para guardar estos {n} títulos con su progreso. Volvés acá y se importan con un toque.', { n: p.total })) + '</p>';
                html += '<div class="imp-actions">' +
                    '<a class="imp-btn imp-btn--primary" href="Login.html?modo=registro&return=' + encodeURIComponent(returnUrl()) + '">' + esc(t('importar.guest.crear', 'Crear cuenta y guardarla')) + '</a>' +
                    '<a class="imp-btn" href="Login.html?return=' + encodeURIComponent(returnUrl()) + '">' + esc(t('importar.guest.entrar', 'Ya tengo cuenta')) + '</a>' +
                    '</div>';
            }
            html += '</div>';
            previewEl.innerHTML = html;
            previewEl.hidden = false;

            var importBtn = document.getElementById('alImportar');
            if (importBtn) {
                var updateLabel = function () {
                    var n = buildWriteOps(p, currentChoice()).length;
                    importBtn.textContent = n
                        ? t('importar.boton', 'Importar {n} títulos', { n: n })
                        : t('importar.boton_nada', 'No hay nada nuevo para importar');
                    importBtn.disabled = !n;
                };
                updateLabel();
                previewEl.querySelectorAll('input[name="alChoice"]').forEach(function (r) { r.addEventListener('change', updateLabel); });
                importBtn.addEventListener('click', runImport);
            }
        }

        function currentChoice() {
            var checked = previewEl.querySelector('input[name="alChoice"]:checked');
            return checked ? checked.value : 'mantener';
        }

        function runImport() {
            if (state.importing || !state.client) return;
            var ops = buildWriteOps(state.preview, currentChoice());
            if (!ops.length) return;
            state.importing = true;
            button.disabled = true;
            var importBtn = document.getElementById('alImportar');
            if (importBtn) { importBtn.disabled = true; importBtn.textContent = t('importar.importando', 'Importando...'); }

            progressEl.hidden = false;
            resultEl.hidden = true;
            progressEl.innerHTML = '<div class="imp-progress"><div class="imp-progress-bar q-linear q-linear--stripe"><div class="imp-progress-fill q-linear__bar" style="width:0%"></div></div>' +
                '<p class="imp-progress-text" aria-live="polite"></p></div>';
            var fill = progressEl.querySelector('.imp-progress-fill');
            var text = progressEl.querySelector('.imp-progress-text');
            text.textContent = t('importar.guardando', 'Guardando {d} de {n}...', { d: 0, n: ops.length });

            var uid = (typeof window.getCurrentUserId === 'function') ? window.getCurrentUserId() : null;

            runWrites(ops, state.client, function (done, total, op, ok) {
                if (fill) fill.style.width = Math.round((done / total) * 100) + '%';
                if (text) text.textContent = t('importar.guardando', 'Guardando {d} de {n}...', { d: done, n: total });
                // Copia local del estado, como la importación de MAL: se ve aunque
                // la migración watch_status no esté aplicada en Supabase.
                if (ok && op.state.watchStatus && uid && uid !== 'Invitado' && window.UserStore) {
                    try { window.UserStore.setItem('u:' + uid + '|item:' + op.itemId + '|wstatus', op.state.watchStatus); } catch (_) {}
                }
            }).then(function (res) {
                progressEl.hidden = true;
                var html = '<div class="imp-card imp-result">';
                html += '<h2 class="imp-card-title">' + esc(res.errors
                    ? t('importar.res.parcial', 'Importamos {n} títulos', { n: res.ok })
                    : t('importar.res.ok', 'Listo: {n} títulos en tu biblioteca', { n: res.ok })) + '</h2>';
                if (res.errors) {
                    html += '<p class="imp-note">' + esc(t('importar.res.errores', '{n} no se pudieron guardar. Podés importar de nuevo: lo que ya está no se duplica.', { n: res.errors })) + '</p>';
                }
                html += '<div class="imp-actions"><a class="imp-btn imp-btn--primary" href="mis-listas.html">' + esc(t('importar.res.ver', 'Ver mi biblioteca')) + '</a></div></div>';
                resultEl.innerHTML = html;
                resultEl.hidden = false;
                previewEl.hidden = true;
                grantImportXp();
            }).catch(function () {
                progressEl.hidden = true;
                setStatus(t('importar.error.guardar', 'No se pudo guardar la importación. Probá de nuevo.'), 'error');
                if (importBtn) importBtn.disabled = false;
            }).then(function () {
                state.importing = false;
                button.disabled = false;
            });
        }

        // EXP una sola vez por persona por traer su lista (de AniList o de MAL).
        function grantImportXp() {
            var user = state.client && typeof state.client.getCurrentUserSync === 'function' ? state.client.getCurrentUserSync() : state.user;
            var uId = user && user.id;
            if (!uId || !window.UserStore) return;
            var key = 'u:' + uId + '|anilist_imported';
            if (window.UserStore.getItem(key) || window.UserStore.getItem('u:' + uId + '|mal_imported')) return;
            window.UserStore.setItem(key, '1');
            var C = (window.AnimeDestiny && window.AnimeDestiny.Constants) || {};
            var delta = C.XP_MAL_IMPORT || 100;
            if (typeof window.addUserPoints === 'function') window.addUserPoints(uId, delta);
            else if (typeof state.client.addExperience === 'function') state.client.addExperience(delta);
            if (window.Toast) window.Toast.success(t('importar.res.exp', '¡Lista importada! (+{n} EXP)', { n: delta }));
        }

        form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            search(input.value);
        });

        var fromUrl = '';
        try { fromUrl = new URLSearchParams(window.location.search).get('u') || ''; } catch (_) {}
        if (fromUrl) {
            input.value = fromUrl;
            search(fromUrl);
        }
    }

    window.AnilistImport = {
        parseUserInput: parseUserInput,
        normalizeEntries: normalizeEntries,
        anilistStatusToState: anilistStatusToState,
        planEntry: planEntry,
        buildExistingIndex: buildExistingIndex,
        compareEntry: compareEntry,
        buildPreview: buildPreview,
        buildWriteOps: buildWriteOps,
        classifyAnilistError: classifyAnilistError,
        fetchAnilistLists: fetchAnilistLists,
        runWrites: runWrites
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPage);
    } else {
        initPage();
    }
})();
