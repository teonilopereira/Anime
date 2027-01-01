/**
 * inicio.js — Retención en la portada.
 *
 * Tres bloques que solo aparecen para usuarios con sesión y datos:
 *   1. Widget de racha diaria (días seguidos + récord + aviso de riesgo).
 *   2. Escenario "Seguí donde lo dejaste": el título con progreso más reciente
 *      en grande, arriba de todo, y los dos siguientes al costado, cada uno con
 *      su siguiente paso concreto (Ep. N de M / Cap. N / Vol. N / "Empezar") y
 *      una acción rápida "+1" que guarda como la ficha.
 *   3. "Porque viste…": recomendaciones por el género más frecuente en lo que
 *      el usuario marcó como visto/favorito.
 *
 * Además muestra la invitación a crear cuenta (#homeJoin, oculta en el HTML)
 * solo cuando se confirma que no hay sesión, para que no parpadee al entrar.
 *
 * Todo es best-effort: si no hay sesión, si Supabase no cargó o si la API
 * falla, cada bloque se queda oculto sin romper el resto de la home.
 */
(function () {
    'use strict';

    var CONTINUE_MAX = 3; // 1 en grande + 2 al costado
    var RECO_MAX = 12;

    function esc(s) {
        return (window.escapeHtml ? window.escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
    }

    function detailUrl(cat, id) {
        return 'detalle.html?cat=' + encodeURIComponent(cat) + '&id=' + encodeURIComponent(id);
    }

    // Desde "Seguí donde lo dejaste" la ficha abre con la grilla de
    // episodios/tomos a la vista (#epGrid; el scroll y foco los hace la ficha).
    function progressUrl(cat, id) {
        return detailUrl(cat, id) + '#epGrid';
    }

    // ─────────────────────────────────────────────────────────────
    // 1. Widget de racha
    // ─────────────────────────────────────────────────────────────
    function renderStreakWidget() {
        var host = document.getElementById('streakWidget');
        if (!host) return;

        var userId = (typeof getCurrentUserIdSafe === 'function') ? getCurrentUserIdSafe() : 'Invitado';
        var invitado = !userId || userId === 'Invitado';
        var s = window.AppStreak ? window.AppStreak.getStreak(invitado ? 'Invitado' : userId) : null;
        // Sin cuenta se muestra solo si ya hay racha (la suma el reto del día).
        if (!window.AppStreak || (invitado && !(s && s.count > 0))) {
            host.hidden = true;
            host.innerHTML = '';
            return;
        }

        // Un renglón que acompaña, no un aviso que compite con lo que se está
        // haciendo: la racha y las misiones van juntas, en tono suave.
        var title, sub;
        if (!s || s.count <= 0) {
            title = 'Racha';
            sub = 'Marcá un episodio o capítulo hoy para empezarla.';
        } else {
            title = s.count + (s.count === 1 ? ' día' : ' días') + ' de racha';
            sub = s.countedToday
                ? 'Sumada hoy ✓'
                : (invitado ? 'Jugá el reto de hoy para sumarla.'
                    : (s.atRisk ? 'Hoy todavía no sumaste; cuando quieras.' : 'Récord: ' + s.best + (s.best === 1 ? ' día' : ' días') + '.'));
        }
        host.hidden = false;
        host.innerHTML =
            '<div class="streak-card' + (s && s.count > 0 ? '' : ' streak-card--start') + '">' +
                '<span class="streak-flame" aria-hidden="true">🔥</span>' +
                '<p class="streak-copy">' +
                    '<strong class="streak-title">' + esc(title) + '</strong> ' +
                    '<span class="streak-sub">' + esc(sub) + '</span>' +
                '</p>' +
            '</div>';
    }

    // Debajo de la racha: cuántas misiones de hoy van, con acceso a Retos.
    function renderMissionTeaser() {
        var host = document.getElementById('streakWidget');
        if (!host || host.hidden || !window.AppMissions) return;
        var card = host.querySelector('.streak-card') || host;
        var old = host.querySelector('.streak-missions');
        if (old) old.remove();
        var s = window.AppMissions.getState();
        if (!s.signedIn) return;
        var done = s.daily.filter(function (m) { return m.done; }).length;
        var a = document.createElement('a');
        a.className = 'streak-missions';
        a.href = 'retos.html#misiones';
        a.textContent = done >= s.daily.length
            ? 'Misiones completas ✓'
            : 'Misiones: ' + done + ' de ' + s.daily.length;
        card.appendChild(a);
    }

    // ─────────────────────────────────────────────────────────────
    // 2 + 3. Datos desde Supabase
    // ─────────────────────────────────────────────────────────────
    function cardHtml(item) {
        var img = item.img || '';
        var badge = item.badge
            ? '<span class="wcard-pill home-mini-badge">' + esc(item.badge) + '</span>'
            : '';
        var imgTag = img
            ? '<img class="home-mini-img" loading="lazy" src="' + esc(img) + '" alt="' + esc(item.titulo) +
              '" data-title="' + esc(item.titulo) + '" data-fallback-catalog="1">'
            : '<span class="wcard-empty" aria-hidden="true">' + esc(String(item.titulo || '?').charAt(0)) + '</span>';

        return '<a class="wcard home-mini-card" href="' + esc(detailUrl(item.category, item.id)) + '">' +
                    '<span class="wcard-media">' + imgTag + badge + '</span>' +
                    '<span class="wcard-text"><span class="wcard-title">' + esc(item.titulo) + '</span>' +
                        (item.reason ? '<span class="wcard-reason">' + esc(item.reason) + '</span>' : '') +
                    '</span>' +
                '</a>';
    }

    function fillRow(trackId, sectionId, items) {
        var track = document.getElementById(trackId);
        var section = document.getElementById(sectionId);
        if (!track || !section) return;
        if (!items.length) { section.hidden = true; return; }
        track.innerHTML = items.map(cardHtml).join('');
        section.hidden = false;
    }

    // Género más frecuente en los títulos guardados, ignorando los genéricos que
    // no dicen nada sobre el gusto del usuario.
    var GENRE_STOP = { 'Comedy': 1, 'Drama': 1, 'Slice of Life': 1 };

    function topGenreFrom(states) {
        var tally = {};
        var sampleTitle = {};
        states.forEach(function (st) {
            var info = (st.meta && st.meta.info) || '';
            if (!info) return;
            String(info).split(/[|,]/).forEach(function (raw) {
                var g = raw.trim();
                if (!g || GENRE_STOP[g]) return;
                tally[g] = (tally[g] || 0) + 1;
                if (!sampleTitle[g] && st.meta && st.meta.titulo) sampleTitle[g] = st.meta.titulo;
            });
        });
        var best = null, bestN = 0;
        Object.keys(tally).forEach(function (g) {
            if (tally[g] > bestN) { bestN = tally[g]; best = g; }
        });
        return best ? { genre: best, sample: sampleTitle[best] || '' } : null;
    }

    async function loadRecommendations(states, ownedIds) {
        var section = document.getElementById('homeReco');
        var track = document.getElementById('homeRecoTrack');
        var titleEl = document.getElementById('homeRecoTitle');
        if (!section || !track) return;

        // Solo recomienda a partir de lo que el usuario terminó o marcó fav; con
        // poca señal, no muestra nada (mejor vacío que ruido).
        var signal = states.filter(function (st) { return st.viewed || st.fav; });
        if (signal.length < 2 || typeof window.getTopAnimes !== 'function') { section.hidden = true; return; }

        var top = topGenreFrom(signal);
        if (!top) { section.hidden = true; return; }

        if (titleEl) {
            titleEl.textContent = top.sample
                ? 'Porque viste ' + top.sample
                : 'Recomendado para vos';
        }

        try {
            var list = await window.getTopAnimes(1, { genres: top.genre });
            var Reco = window.AppRecommend;
            var items;
            if (Reco) {
                // Motivo visible por tarjeta y exclusión de lo ya marcado / +18
                // según pref:nsfw (js/core/recommend.js).
                items = Reco.scoreCandidates(list, Reco.buildProfile(states), {
                    allowNsfw: Reco.allowNsfw(), category: 'anime', max: RECO_MAX
                }).map(function (r) {
                    var m = r.item;
                    return {
                        id: m.id != null ? m.id : m.mal_id,
                        category: 'anime',
                        titulo: m.title || 'Sin título',
                        img: (window.getApiPoster ? window.getApiPoster(m) : '') || '',
                        badge: '',
                        reason: r.reason
                    };
                });
            } else {
                items = (Array.isArray(list) ? list : [])
                    .filter(function (m) { return m && !ownedIds.has(String(m.id != null ? m.id : m.mal_id)); })
                    .slice(0, RECO_MAX)
                    .map(function (m) {
                        var id = m.id != null ? m.id : m.mal_id;
                        return {
                            id: id,
                            category: 'anime',
                            titulo: m.title || 'Sin título',
                            img: (window.getApiPoster ? window.getApiPoster(m) : '') || '',
                            badge: ''
                        };
                    });
            }
            if (!items.length) { section.hidden = true; return; }
            fillRow('homeRecoTrack', 'homeReco', items);
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        } catch (e) {
            console.warn('[inicio] recomendaciones:', e);
            section.hidden = true;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // "Siguiente paso": la regla vive en js/core/progreso.js (la comparte
    // con Mis listas). Acá solo se delega.
    // ─────────────────────────────────────────────────────────────
    function P() { return window.AppProgreso; }

    function nextStep(category, pkeys, total) {
        return P().nextStep(category, pkeys, total);
    }

    function tsNum(raw) {
        if (!raw) return 0;
        var n = new Date(raw).getTime();
        return Number.isFinite(n) ? n : 0;
    }

    function storeGet(key) {
        try { return window.UserStore ? window.UserStore.getItem(key) : null; } catch (e) { return null; }
    }

    function localTotal(userId, itemId) {
        try {
            var raw = storeGet('u:' + userId + '|itemMeta:' + itemId);
            var meta = raw ? JSON.parse(raw) : null;
            return Number(meta && meta.total) || 0;
        } catch (e) { return 0; }
    }

    // progressByItem: "<cat>|<id>" → { keys: [pkey...], ts: número }
    function buildContinueWatching(states, progressByItem, userId) {
        var out = [];
        states.forEach(function (st) {
            var id = String(st.item_id);
            var category = st.category || 'anime';
            var key = category + '|' + id;
            var prog = progressByItem[key] || { keys: [], ts: 0 };
            var progressCount = prog.keys.length;
            var status = st.watch_status || '';

            // Está "en curso" si lo marcó como Viendo, o si tiene progreso y no
            // lo dio por terminado ni abandonado.
            var enCurso = status === 'viendo' ||
                (progressCount > 0 && !st.viewed && status !== 'abandonado' && status !== 'pausado');
            if (!enCurso) return;

            var meta = st.meta || {};
            if (!meta.titulo) return; // sin título no hay tarjeta útil

            var total = Number(meta.total || 0) || localTotal(userId, id);
            out.push({
                id: id,
                category: category,
                titulo: meta.titulo,
                img: meta.img || '',
                keys: prog.keys.slice(),
                visto: progressCount,
                total: total,
                step: nextStep(category, prog.keys, total),
                // Último progreso primero; si nunca marcó nada, cuenta el
                // último cambio de estado.
                _ts: Math.max(prog.ts || 0,
                    tsNum(storeGet('u:' + userId + '|item:' + id + '|progressTs')),
                    tsNum(st.updated_at))
            });
        });

        out.sort(function (a, b) { return b._ts - a._ts; });
        return out;
    }

    // ─────────────────────────────────────────────────────────────
    // 2. Escenario "Seguí donde lo dejaste"
    // ─────────────────────────────────────────────────────────────
    var _continueItems = [];

    function progresoTexto(item) {
        return P().resumen(item.category, item.keys, item.total).texto;
    }

    function stepTexto(item) {
        return P().stepText(item.step);
    }

    function plusBtnHtml(item, extraClass) {
        if (item.step.kind === 'done') return '';
        return '<button type="button" class="home-plus' + (extraClass ? ' ' + extraClass : '') + '"' +
                   ' data-plus-cat="' + esc(item.category) + '" data-plus-id="' + esc(item.id) + '"' +
                   ' aria-label="' + esc(P().plusAria(item.category, item.titulo, item.step)) + '">' +
                   esc(P().plusText(item.category)) + '</button>';
    }

    function stageSideHtml(item) {
        var img = item.img
            ? '<img src="' + esc(item.img) + '" alt="" loading="lazy">'
            : '<span aria-hidden="true">' + esc(String(item.titulo || '?').charAt(0)) + '</span>';
        return '<li class="home-stage-row"><a class="home-stage-mini" href="' + esc(progressUrl(item.category, item.id)) + '">' +
                    '<span class="home-stage-thumb">' + img + '</span>' +
                    '<span class="home-stage-mini-copy">' +
                        '<strong>' + esc(item.titulo) + '</strong>' +
                        '<span class="home-stage-next">' + esc(stepTexto(item)) + '</span>' +
                    '</span>' +
                '</a>' + plusBtnHtml(item, 'home-plus--mini') + '</li>';
    }

    // Con sesión y nada en curso, el escenario no desaparece: explica qué va
    // ahí y da el primer paso. hasSaved = tiene algo guardado (fav, visto,
    // pendiente) aunque nada esté en curso.
    function renderStageEmpty(hasSaved) {
        var host = document.getElementById('homeStage');
        if (!host) return;
        _continueItems = [];
        var title = hasSaved ? 'No tenés nada en curso' : 'Todavía no seguís nada';
        var body = hasSaved
            ? 'Elegí algo de tus pendientes y tocá "Viendo" en la ficha: acá vas a ver el próximo episodio o capítulo, con un botón para marcarlo.'
            : 'Abrí un anime, manga o novela y tocá "Viendo": acá vas a ver el próximo episodio o capítulo, con un botón para marcarlo.';
        var second = hasSaved
            ? '<a class="home-stage-link" href="mis-listas.html">Ver mis pendientes</a>'
            : '<a class="home-stage-link" href="usuario.html#malImportSection">Traer mi lista de MyAnimeList</a>';
        host.innerHTML =
            '<div class="home-stage-main home-stage-main--empty">' +
                '<div class="home-stage-copy">' +
                    '<p class="home-stage-label" id="homeStageLabel">Seguí donde lo dejaste</p>' +
                    '<h2 class="home-stage-title">' + esc(title) + '</h2>' +
                    '<p class="home-stage-progress">' + esc(body) + '</p>' +
                    '<div class="home-stage-actions">' +
                        '<a class="home-stage-btn" href="anime.html">Explorar anime</a>' +
                        second +
                    '</div>' +
                '</div>' +
            '</div>';
        host.hidden = false;
    }

    function renderStage(items) {
        var host = document.getElementById('homeStage');
        if (!host) return;
        _continueItems = items || [];
        var shown = _continueItems.slice(0, CONTINUE_MAX);
        if (!shown.length) { host.hidden = true; host.innerHTML = ''; return; }

        var main = shown[0];
        var rest = shown.slice(1);
        var pct = P().resumen(main.category, main.keys, main.total).pct;
        var bar = pct > 0
            ? '<span class="home-stage-bar" role="img" aria-label="' + esc(progresoTexto(main)) + '">' +
                  '<span style="width:' + pct + '%"></span>' +
              '</span>'
            : '';
        var bg = main.img
            ? '<img class="home-stage-bg" src="' + esc(main.img) + '" alt="">'
            : '';
        var cta = main.step.kind === 'start'
            ? 'Empezar'
            : (main.category === 'anime' ? 'Seguir viendo' : 'Seguir leyendo');

        host.innerHTML =
            '<div class="home-stage-main">' +
                bg +
                '<div class="home-stage-copy">' +
                    '<p class="home-stage-label" id="homeStageLabel">Seguí donde lo dejaste</p>' +
                    '<h2 class="home-stage-title">' + esc(main.titulo) + '</h2>' +
                    '<p class="home-stage-step">' + esc(stepTexto(main)) + '</p>' +
                    (main.visto > 0 ? '<p class="home-stage-progress">' + esc(progresoTexto(main)) + '</p>' : '') +
                    '<div class="home-stage-actions">' +
                        '<a class="home-stage-btn" href="' + esc(progressUrl(main.category, main.id)) + '">' + cta + '</a>' +
                        plusBtnHtml(main) +
                        bar +
                    '</div>' +
                '</div>' +
            '</div>' +
            (rest.length
                ? '<div class="home-stage-side">' +
                      '<p class="home-stage-side-label">También en curso</p>' +
                      '<ul>' + rest.map(stageSideHtml).join('') + '</ul>' +
                      '<a class="home-stage-all" href="mis-listas.html">Ver todas tus listas</a>' +
                  '</div>'
                : '');
        // Si el arte no carga, queda el fondo liso en vez del ícono de imagen rota.
        host.querySelectorAll('img').forEach(function (img) {
            img.addEventListener('error', function () { img.remove(); }, { once: true });
        });
        host.hidden = false;
    }

    // ─────────────────────────────────────────────────────────────
    // Acción rápida "+1": la ruta (UserStore, XP, Supabase y la cola
    // "progressSyncQueue" que también vacía la ficha) está en
    // js/core/progreso.js, compartida con Mis listas.
    // ─────────────────────────────────────────────────────────────
    function drainQueue() {
        return P().drain();
    }

    function grantProgressXp(userId) {
        return P().grantXp(userId);
    }

    async function plusOne(cat, id, btn) {
        var item = _continueItems.find(function (it) { return it.category === cat && it.id === id; });
        if (!item || !item.step || !item.step.pkey) return;
        var step = item.step;
        if (btn) btn.disabled = true;

        // La UI no espera a la red: se avanza ya y marcar() guarda y sincroniza.
        item.keys.push(step.pkey);
        item.visto += 1;
        item.step = nextStep(item.category, item.keys, item.total);
        item._ts = Date.now();
        _continueItems.sort(function (a, b) { return b._ts - a._ts; });
        renderStage(_continueItems);

        await P().marcar(item, step);
    }

    function bindStage() {
        var host = document.getElementById('homeStage');
        if (!host || host.dataset.plusBound) return;
        host.dataset.plusBound = '1';
        host.addEventListener('click', function (e) {
            var btn = e.target instanceof Element ? e.target.closest('button.home-plus') : null;
            if (!btn || btn.disabled) return;
            e.preventDefault();
            plusOne(btn.getAttribute('data-plus-cat'), btn.getAttribute('data-plus-id'), btn);
        });
    }

    // Si Supabase no carga (sin config, red caída) la invitación se muestra
    // igual pasado este tiempo: sin cuenta no hay otra forma de guardar nada.
    var JOIN_FALLBACK_MS = 1500;
    var _joinTimer = null;

    // La presentación de arriba es para quien no tiene cuenta: con sesión se
    // achica a solo el h1 (oculto) y la portada arranca en lo suyo.
    function setMember(isMember) {
        var hero = document.getElementById('homeHero');
        if (hero) hero.classList.toggle('is-member', !!isMember);
    }

    function syncJoin() {
        var join = document.getElementById('homeJoin');
        if (!join) return;
        var client = window.AppSupabase;
        if (client && typeof client.getCurrentUser === 'function') {
            if (_joinTimer) { clearTimeout(_joinTimer); _joinTimer = null; }
            // getCurrentUser espera a que la sesión esté resuelta (no da
            // "invitado" mientras se restaura el token guardado).
            Promise.resolve(client.getCurrentUser()).then(function (user) {
                join.hidden = !!user;
                setMember(!!user);
            }).catch(function () { join.hidden = false; setMember(false); });
            return;
        }
        if (client && typeof client.isSignedIn === 'function') {
            join.hidden = !!client.isSignedIn();
            setMember(client.isSignedIn());
            return;
        }
        if (!_joinTimer) {
            _joinTimer = setTimeout(function () {
                _joinTimer = null;
                var c = window.AppSupabase;
                if (!c || typeof c.getCurrentUser !== 'function') join.hidden = false;
            }, JOIN_FALLBACK_MS);
        }
    }

    // Novedades (js/core/novedades.js) es opcional; si no está o falla, el
    // contenedor queda oculto y la home sigue. Le pasamos lo que ya cargó la
    // home para no repetir loadItemStates/loadAllProgress (sin sesión el
    // módulo no muestra nada, así que no se llama).
    function renderNovedades(data) {
        try {
            if (window.AppNovedades && typeof window.AppNovedades.render === 'function') {
                var p = window.AppNovedades.render(document.getElementById('homeNovedades'), data);
                if (p && typeof p.catch === 'function') p.catch(function (e) { console.warn('[inicio] novedades:', e); });
            }
        } catch (e) {
            console.warn('[inicio] novedades:', e);
        }
    }

    // Sin cuenta: "Seguí donde lo dejaste" con lo que el invitado marcó en este
    // navegador (js/core/guest-store.js), con la misma regla que con cuenta.
    function continueInvitado() {
        var G = window.GuestStore;
        if (!G || typeof G.items !== 'function') return [];
        var items = G.items();
        if (!items.length) return [];
        var states = items.map(function (it) {
            return { item_id: it.itemId, category: it.category, fav: it.fav, viewed: it.viewed, watch_status: it.watchStatus, meta: it.meta || {} };
        });
        var progressByItem = {};
        items.forEach(function (it) {
            progressByItem[it.category + '|' + it.itemId] = { keys: it.progressKeys.slice(), ts: 0 };
        });
        return buildContinueWatching(states, progressByItem, 'Invitado');
    }

    // supabase-auth-changed llega varias veces por carga (ready, getUser,
    // INITIAL_SESSION): para el mismo usuario se carga una sola vez.
    var _homeLoadedFor = '';

    async function loadHomeData() {
        syncJoin();
        var client = window.AppSupabase;
        if (!client || !client.isSignedIn || !client.isSignedIn()) {
            _homeLoadedFor = '';
            renderStage(continueInvitado());
            return;
        }
        if (typeof client.loadItemStates !== 'function' || typeof client.loadAllProgress !== 'function') return;
        var sessionUser = typeof client.getCurrentUserSync === 'function' ? client.getCurrentUserSync() : null;
        var loadKey = String((sessionUser && sessionUser.id) || 'signed-in');
        if (_homeLoadedFor === loadKey) return;
        _homeLoadedFor = loadKey;

        var states = [];
        var progress = [];
        try {
            var res = await Promise.all([client.loadItemStates(''), client.loadAllProgress()]);
            states = Array.isArray(res[0]) ? res[0] : [];
            progress = Array.isArray(res[1]) ? res[1] : [];
        } catch (e) {
            console.warn('[inicio] carga de datos de home:', e);
            _homeLoadedFor = ''; // reintentar en el próximo evento
            return;
        }
        renderNovedades({ states: states, progress: progress });

        var progressByItem = {};
        function addKey(cat, itemId, pkey, ts) {
            var key = (cat || '') + '|' + String(itemId);
            var entry = progressByItem[key] || (progressByItem[key] = { keys: [], ts: 0 });
            if (pkey && entry.keys.indexOf(pkey) === -1) entry.keys.push(pkey);
            if (ts > entry.ts) entry.ts = ts;
        }
        progress.forEach(function (row) {
            if (!row || !row.value) return;
            // updated_at solo llega si loadAllProgress lo selecciona.
            addKey(row.category, row.item_id, String(row.pkey || ''), tsNum(row.updated_at));
        });
        // Lo que quedó pendiente de sincronizar (+1 sin conexión) también cuenta.
        P().pendingFor(client).forEach(function (op) {
            addKey(op.category, op.itemId, String(op.key || ''), Number(op.ts) || 0);
        });

        var ownedIds = new Set();
        states.forEach(function (st) { ownedIds.add(String(st.item_id)); });

        // 2. Seguí donde lo dejaste
        var userId = (typeof getCurrentUserIdSafe === 'function') ? getCurrentUserIdSafe() : 'Invitado';
        var enCurso = buildContinueWatching(states, progressByItem, userId);
        if (enCurso.length) renderStage(enCurso);
        else renderStageEmpty(states.length > 0);
        drainQueue().catch(function () { /* se reintenta en la próxima carga */ });

        // 3. Recomendaciones
        await loadRecommendations(states, ownedIds);
    }

    // ─────────────────────────────────────────────────────────────
    // Arranque
    // ─────────────────────────────────────────────────────────────
    function renderTop() {
        renderStreakWidget();
        renderMissionTeaser();
    }

    function start() {
        renderTop();
        syncJoin();
        window.addEventListener('streak-updated', renderTop);
        window.addEventListener('missions-updated', renderTop);

        if (window.AppSupabaseReady && typeof window.AppSupabaseReady.then === 'function') {
            window.AppSupabaseReady.then(function () {
                renderTop();
                loadHomeData();
            }).catch(function () { /* sin supabase: solo carruseles públicos */ });
        }
        // La sesión puede resolverse después del ready inicial.
        window.addEventListener('supabase-auth-changed', function () {
            renderTop();
            loadHomeData();
        });
        bindStage();
        window.addEventListener('online', function () { drainQueue().catch(function () {}); });
    }

    // Expuesto para tests y para quien quiera reutilizar el cálculo.
    window.AppInicio = {
        nextStep: nextStep,
        buildContinueWatching: buildContinueWatching,
        progressUrl: progressUrl,
        grantProgressXp: grantProgressXp,
        renderStreakWidget: renderStreakWidget
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
