// ==========================================
// pages/volumenes.js
// Página de volúmenes (volumenes.html). La abre el botón de lista de cada card
// del catálogo con los datos de la obra en la query string.
//
//  - Volúmenes de manga/novela: grilla de tapas (la real de cada tomo cuando
//    MangaDex la tiene) con los capítulos que incluye.
//  - Capítulos y episodios: lista compacta, una línea por unidad.
//
// Es de solo lectura (para marcar progreso está el detalle completo), pero
// muestra el progreso real de la cuenta: UserStore es una caché en memoria que
// arranca vacía en cada página, así que el progreso se pide a Supabase
// (progress_keys + item_states) apenas hay cliente. Arriba ofrece "Seguir con
// el volumen N", filtros Todos/Pendientes/Leídos y, en listas largas, un salto
// directo a un número. Las listas se pintan de a tandas para no crear miles de
// nodos de una vez.
// ==========================================

(function () {
    'use strict';

    var CHUNK = 60;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function param(name) {
        try {
            return new URLSearchParams(window.location.search).get(name) || '';
        } catch (e) {
            return '';
        }
    }

    function norm(s) {
        return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    }

    function reEsc(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // ─── Helpers puros (expuestos en window.VolumenesPage para tests) ───────

    // Palabras de la unidad según categoría y prefijo (EP / VOL / CH).
    function unitLabels(category, prefix) {
        if (category === 'anime') {
            return { one: 'Episodio', many: 'Episodios', done: 'Visto', doneMany: 'Vistos' };
        }
        if (prefix === 'CH') {
            return { one: 'Capítulo', many: 'Capítulos', done: 'Leído', doneMany: 'Leídos' };
        }
        return { one: 'Volumen', many: 'Volúmenes', done: 'Leído', doneMany: 'Leídos' };
    }

    function categoryLabel(category) {
        if (category === 'anime') return 'Anime';
        if (category === 'novelas') return 'Novela';
        return 'Manga';
    }

    // La card manda en `tipo` el formato + total ("MANGA · 42 vol."). Antes se
    // le anteponía la categoría y quedaba "Manga · MANGA · 42 vol.": se quita
    // cualquier parte que repita la categoría.
    function cleanTipo(category, tipo) {
        var cat = categoryLabel(category);
        var catN = norm(cat);
        var parts = String(tipo || '').split(/\s*[·/]\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
        var rest = parts.filter(function (p) { return norm(p) !== catN; });
        return [cat].concat(rest).join(' · ');
    }

    // Filas de progress_keys ({ pkey, value }) → números marcados. Manga y
    // novelas guardan "vol:N"; anime "s:T|ep:N".
    function doneFromRows(rows, category) {
        var set = new Set();
        (rows || []).forEach(function (row) {
            if (!row || Number(row.value) !== 1) return;
            var pkey = String(row.pkey || '');
            var m = category === 'anime' ? pkey.match(/^s:\d+\|ep:(\d+)$/) : pkey.match(/^vol:(\d+)$/);
            if (m && Number(m[1]) > 0) set.add(Number(m[1]));
        });
        return set;
    }

    // Claves en memoria (UserStore) → números marcados. Antes la regex aceptaba
    // "ch:" y "vol:" a la vez, y un capítulo 5 marcado pintaba el Volumen 5.
    function doneFromKeys(keys, getItem, userId, id, category, kind) {
        var set = new Set();
        var catS = category === 'novelas' ? 'novela' : (category === 'anime' ? 'anime' : 'manga');
        var re = category === 'anime'
            ? new RegExp('^u:' + reEsc(userId) + '\\|anime:' + reEsc(id) + '\\|s:\\d+\\|ep:(\\d+)$')
            : new RegExp('^u:' + reEsc(userId) + '\\|' + catS + ':' + reEsc(id) + '\\|' + (kind === 'ch' ? 'ch' : 'vol') + ':(\\d+)$');
        (keys || []).forEach(function (k) {
            var m = k && String(k).match(re);
            if (m && getItem(k)) set.add(Number(m[1]));
        });
        return set;
    }

    // Solo cuentan los números dentro de 1..total.
    function countDone(total, done, all) {
        if (all) return total;
        var c = 0;
        done.forEach(function (n) { if (n >= 1 && n <= total) c++; });
        return c;
    }

    function isDone(n, done, all) {
        return !!all || done.has(n);
    }

    // Primer número sin marcar (null si está todo leído o no hay total).
    function nextUnread(total, done, all) {
        if (all || !total) return null;
        for (var n = 1; n <= total; n++) if (!done.has(n)) return n;
        return null;
    }

    function visibleNumbers(total, done, all, filter) {
        var out = [];
        for (var n = 1; n <= total; n++) {
            var d = isDone(n, done, all);
            if (filter === 'pendientes' && d) continue;
            if (filter === 'hechos' && !d) continue;
            out.push(n);
        }
        return out;
    }

    // Limpia "Episode 12 - Título" → "Título"; "Episode 12" solo → ''.
    function cleanEpisodeTitle(raw) {
        var t = String(raw == null ? '' : raw).trim();
        if (!t) return '';
        var m = t.match(/^\s*Episode\s+\d+\s*[-–—:.)]+\s*(.+)$/i);
        if (m) return m[1].trim();
        if (/^\s*Episode\s+\d+\s*$/i.test(t)) return '';
        return t;
    }

    // ─── Estado de la página ─────────────────────────────────────────────────

    var S = null;
    var els = {};

    function q(sel) { return document.querySelector(sel); }

    function readParams() {
        var category = param('cat') || 'manga';
        var prefix = param('prefix') || (category === 'anime' ? 'EP' : 'VOL');
        var isAnime = category === 'anime';
        return {
            id: param('id'),
            category: category,
            title: param('nombre') || 'Sin título',
            titleAlt: param('alt'),
            img: param('img'),
            total: Math.max(0, Math.floor(Number(param('total')) || 0)),
            prefix: prefix,
            estado: param('estado'),
            tipo: param('tipo'),
            isAnime: isAnime,
            isChapter: !isAnime && prefix === 'CH',
            isVolume: !isAnime && prefix !== 'CH',
            labels: unitLabels(category, prefix),
            done: new Set(),      // números marcados (en modo capítulos: capítulos)
            readVols: new Set(),  // en modo capítulos: tomos marcados (se traducen con chapVol)
            viewedAll: false,
            filter: 'todos',
            limit: CHUNK,
            details: {},          // vol → { count, first, last, cover }
            chapVol: null,        // capítulo → vol
            epTitles: {},         // episodio → título
            signedIn: false
        };
    }

    // La card manda el estado crudo de la API (RELEASING, FINISHED...).
    var ESTADOS = {
        RELEASING: 'En emisión', FINISHED: 'Finalizado', NOT_YET_RELEASED: 'Próximamente',
        CANCELLED: 'Cancelado', HIATUS: 'En pausa', UNKNOWN: 'Sin estado'
    };
    function estadoLegible(estado) {
        var raw = String(estado || '').trim();
        return ESTADOS[raw.toUpperCase()] || raw;
    }

    // Total desconocido: si la obra sigue en curso lo dice; si no, "sin dato".
    function totalDesconocido(estado) {
        return /RELEASING|EMISI|PUBLIC/i.test(String(estado || ''))
            ? 'En emisión (sin total)'
            : 'Sin dato';
    }

    function catalogHref(category) {
        return category === 'anime' ? 'anime.html' : (category === 'novelas' ? 'novelas.html' : 'manga.html');
    }

    // Progreso local (misma página) desde UserStore.
    function readLocalProgress() {
        if (!window.UserStore || typeof UserStore.keys !== 'function') return;
        var userId = (typeof getCurrentUserId === 'function') ? getCurrentUserId() : 'Invitado';
        if (!userId || userId === 'Invitado') return;
        var keys = UserStore.keys();
        var get = function (k) { return UserStore.getItem(k); };
        doneFromKeys(keys, get, userId, S.id, S.category, S.isChapter ? 'ch' : 'vol').forEach(function (n) { S.done.add(n); });
        if (S.isChapter) {
            doneFromKeys(keys, get, userId, S.id, S.category, 'vol').forEach(function (n) { S.readVols.add(n); });
        }
        try {
            var vk = (typeof statusStorageKey === 'function')
                ? statusStorageKey(userId, S.id, 'viewed')
                : ('u:' + userId + '|item:' + S.id + '|viewed');
            if (UserStore.getItem(vk)) S.viewedAll = true;
        } catch (e) {}
    }

    // En modo capítulos, los tomos marcados en el detalle cuentan como leídos
    // todos sus capítulos (cuando MangaDex dice qué capítulos tiene cada tomo).
    function applyReadVolsToChapters() {
        if (!S.isChapter || !S.chapVol || !S.readVols.size) return;
        Object.keys(S.chapVol).forEach(function (cap) {
            if (S.readVols.has(Number(S.chapVol[cap]))) S.done.add(Number(cap));
        });
    }

    // ─── Render ──────────────────────────────────────────────────────────────

    function renderHero() {
        var L = S.labels;
        var total = S.total;
        var doneCount = countDone(total, S.done, S.viewedAll);
        var pct = total ? Math.round((doneCount / total) * 100) : 0;
        var sinTotal = totalDesconocido(S.estado);
        var doneTxt = L.doneMany.toLowerCase();

        if (els.dl1) els.dl1.textContent = L.many;
        if (els.dv1) els.dv1.textContent = total > 0 ? String(total) : sinTotal;
        if (els.dl2) els.dl2.textContent = L.doneMany;
        if (els.dv2) els.dv2.textContent = total > 0 ? (doneCount + '/' + total) : '—';
        if (els.dv3) els.dv3.textContent = total > 0 ? (pct + '%') : '—';
        if (els.capsCount) els.capsCount.textContent = total > 0 ? (doneCount + ' de ' + total + ' ' + doneTxt) : sinTotal;

        if (els.bar) {
            els.bar.hidden = !(total > 0);
            if (els.fill) els.fill.style.width = pct + '%';
            if (els.track) {
                els.track.setAttribute('aria-valuenow', String(pct));
                els.track.setAttribute('aria-valuetext', doneCount + ' de ' + total + ' ' + doneTxt);
            }
        }

        var next = nextUnread(total, S.done, S.viewedAll);
        if (els.next) {
            if (total > 0 && next) {
                els.next.hidden = false;
                els.next.textContent = (doneCount > 0 ? 'Seguir con el ' : 'Empezar por el ') + L.one.toLowerCase() + ' ' + next;
                els.next.setAttribute('data-target', String(next));
            } else {
                els.next.hidden = true;
            }
        }
        if (els.complete) els.complete.hidden = !(total > 0 && !next);

        var counts = { todos: total, hechos: doneCount, pendientes: total - doneCount };
        Object.keys(counts).forEach(function (k) {
            var c = document.querySelector('[data-filter-count="' + k + '"]');
            if (c) c.textContent = String(counts[k]);
        });
    }

    function volMeta(n) {
        var info = S.details[String(n)];
        if (!info) return '';
        var parts = [];
        if (info.count) parts.push(info.count + (info.count === 1 ? ' capítulo' : ' capítulos'));
        if (info.first != null && info.last != null) {
            parts.push(info.first === info.last ? ('Cap. ' + info.first) : ('Caps. ' + info.first + '–' + info.last));
        }
        return parts.join(' · ');
    }

    function coverFor(n) {
        var info = S.details[String(n)];
        if (info && info.cover) {
            return typeof window.mangaDexThumbUrl === 'function' ? window.mangaDexThumbUrl(info.cover) : info.cover;
        }
        return S.img || '';
    }

    var CHECK_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

    function itemHtml(n, nextN) {
        var L = S.labels;
        var done = isDone(n, S.done, S.viewedAll);
        var isNext = n === nextN;
        var cls = 'vols-item' + (done ? ' is-done' : '') + (isNext ? ' is-next' : '');
        var state = done
            ? '<span class="vols-item-state is-done">' + CHECK_SVG + L.done + '</span>'
            : (isNext ? '<span class="vols-item-state is-next">Siguiente</span>' : '');

        if (S.isVolume) {
            var cover = coverFor(n);
            var img = cover
                ? '<img class="vols-tile-img" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">'
                : '';
            return '<li class="' + cls + ' vols-tile" id="vols-' + n + '" tabindex="-1">'
                + '<div class="vols-tile-cover">' + img
                + '<span class="vols-tile-num" aria-hidden="true">' + n + '</span>'
                + '</div>'
                + '<div class="vols-tile-body">'
                + '<span class="vols-item-name">' + esc(L.one + ' ' + n) + '</span>'
                + '<span class="vols-item-meta">' + esc(volMeta(n)) + '</span>'
                + state
                + '</div>'
                + '</li>';
        }

        var name = L.one + ' ' + n;
        var meta = '';
        if (S.isAnime && S.epTitles[String(n)]) {
            meta = name;
            name = S.epTitles[String(n)];
        } else if (S.isChapter && S.chapVol && S.chapVol[String(n)]) {
            meta = 'Volumen ' + S.chapVol[String(n)];
        }
        return '<li class="' + cls + ' vols-line" id="vols-' + n + '" tabindex="-1">'
            + '<span class="vols-line-num" aria-hidden="true">' + n + '</span>'
            + '<span class="vols-line-body">'
            + '<span class="vols-item-name" title="' + esc(name) + '">' + esc(name) + '</span>'
            + (meta ? '<span class="vols-item-meta">' + esc(meta) + '</span>' : '')
            + '</span>'
            + state
            + '</li>';
    }

    function renderList() {
        var L = S.labels;
        var list = els.list;
        if (!list || !(S.total > 0)) return;

        var nums = visibleNumbers(S.total, S.done, S.viewedAll, S.filter);
        var nextN = nextUnread(S.total, S.done, S.viewedAll);
        var shown = nums.slice(0, S.limit);
        var html = '';
        for (var i = 0; i < shown.length; i++) html += itemHtml(shown[i], nextN);
        list.innerHTML = html;
        list.classList.toggle('vols-list--grid', S.isVolume);
        list.classList.toggle('vols-list--lines', !S.isVolume);

        var restantes = nums.length - shown.length;
        if (els.more) {
            els.more.hidden = restantes <= 0;
            if (restantes > 0) els.more.textContent = 'Mostrar ' + Math.min(CHUNK, restantes) + ' más (quedan ' + restantes + ')';
        }

        if (els.empty) {
            if (!nums.length) {
                els.empty.textContent = S.filter === 'hechos'
                    ? 'Todavía no hay ' + L.many.toLowerCase() + ' marcados como ' + L.doneMany.toLowerCase() + '.'
                    : 'No te queda ninguno pendiente.';
                els.empty.hidden = false;
            } else {
                els.empty.hidden = true;
            }
        }
    }

    function renderAll() {
        renderHero();
        renderList();
    }

    function setFilter(f, silent) {
        S.filter = f;
        S.limit = CHUNK;
        var btns = document.querySelectorAll('[data-filter]');
        for (var i = 0; i < btns.length; i++) {
            btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-filter') === f ? 'true' : 'false');
        }
        if (!silent) renderList();
    }

    // Lleva la vista a un número: cambia a "Todos" si el filtro lo esconde,
    // pinta hasta él y le da el foco.
    function goTo(n) {
        n = Math.floor(Number(n));
        if (!(n >= 1 && n <= S.total)) return false;
        var nums = visibleNumbers(S.total, S.done, S.viewedAll, S.filter);
        var idx = nums.indexOf(n);
        if (idx === -1) {
            setFilter('todos', true);
            nums = visibleNumbers(S.total, S.done, S.viewedAll, 'todos');
            idx = nums.indexOf(n);
        }
        S.limit = Math.max(S.limit, Math.ceil((idx + 1) / CHUNK) * CHUNK);
        renderList();
        var el = document.getElementById('vols-' + n);
        if (!el) return false;
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
        el.classList.add('is-flash');
        setTimeout(function () { el.classList.remove('is-flash'); }, 1600);
        return true;
    }

    function updateHint() {
        if (!els.hint || !(S.total > 0)) return;
        var verbo = S.isAnime ? 'viste' : 'leíste';
        els.hint.innerHTML = S.signedIn
            ? 'Para marcar lo que ' + verbo + ', abrí el <a href="' + esc(els.detailHref) + '">detalle completo</a>.'
            : '<a href="Login.html">Ingresá</a> para ver tu progreso y marcar lo que ' + verbo + '.';
        els.hint.hidden = false;
    }

    // ─── Datos externos (best-effort) ────────────────────────────────────────

    function whenSupabaseReady() {
        var fromReady = function (ready) {
            return Promise.resolve(ready).then(function () { return window.AppSupabase || null; }, function () { return null; });
        };
        if (window.AppSupabaseReady && typeof window.AppSupabaseReady.then === 'function') {
            return fromReady(window.AppSupabaseReady);
        }
        // supabase-config.js es un módulo async: puede llegar después.
        return new Promise(function (resolve) {
            var settled = false;
            var finish = function () {
                if (settled) return;
                settled = true;
                if (window.AppSupabaseReady && typeof window.AppSupabaseReady.then === 'function') {
                    fromReady(window.AppSupabaseReady).then(resolve);
                } else {
                    resolve(window.AppSupabase || null);
                }
            };
            window.addEventListener('supabase-ready', finish, { once: true });
            setTimeout(finish, 6000);
        });
    }

    function isSignedIn(client) {
        try {
            if (typeof client.isSignedIn === 'function') return !!client.isSignedIn();
            if (typeof client.getCurrentUserSync === 'function') return !!client.getCurrentUserSync();
        } catch (e) {}
        return false;
    }

    var _remoteBusy = false;
    function loadRemoteProgress() {
        if (_remoteBusy) return;
        _remoteBusy = true;
        whenSupabaseReady().then(function (client) {
            if (!client) return { client: null, rows: [], states: [] };
            var progressP = typeof client.loadProgress === 'function'
                ? Promise.resolve(client.loadProgress(S.category, S.id)).catch(function () { return []; })
                : Promise.resolve([]);
            var statesP = typeof client.loadItemStates === 'function'
                ? Promise.resolve(client.loadItemStates(S.category)).catch(function () { return []; })
                : Promise.resolve([]);
            return Promise.all([progressP, statesP]).then(function (res) {
                return { client: client, rows: res[0], states: res[1] };
            });
        }).then(function (r) {
            var rows = Array.isArray(r.rows) ? r.rows : [];
            var states = Array.isArray(r.states) ? r.states : [];
            S.signedIn = !!r.client && (isSignedIn(r.client) || rows.length > 0 || states.length > 0);
            var fromRows = doneFromRows(rows, S.category);
            if (S.isChapter) {
                fromRows.forEach(function (v) { S.readVols.add(v); });
                applyReadVolsToChapters();
            } else {
                fromRows.forEach(function (n) { S.done.add(n); });
            }
            states.forEach(function (st) {
                if (st && String(st.item_id) === String(S.id) && st.viewed) S.viewedAll = true;
            });
            renderAll();
            updateHint();
        }).catch(function () {}).then(function () { _remoteBusy = false; });
    }

    function loadVolumeDetails() {
        if (typeof window.resolveMangaDexVolumeDetails !== 'function') return;
        try {
            Promise.resolve(window.resolveMangaDexVolumeDetails({ id: S.id, title: S.title, title_english: S.titleAlt }))
                .then(function (details) {
                    if (!details) return;
                    S.details = details;
                    renderList();
                })
                .catch(function () {});
        } catch (e) {}
    }

    function loadChapterVolumes() {
        if (typeof window.resolveMangaDexChapterVolumeMap !== 'function') return;
        try {
            Promise.resolve(window.resolveMangaDexChapterVolumeMap({ id: S.id, title: S.title, title_english: S.titleAlt }))
                .then(function (map) {
                    if (!map) return;
                    S.chapVol = map;
                    applyReadVolsToChapters();
                    renderAll();
                })
                .catch(function () {});
        } catch (e) {}
    }

    function loadEpisodeTitles() {
        if (typeof window.getAnimeById !== 'function' || !/^\d+$/.test(String(S.id))) return;
        try {
            Promise.resolve(window.getAnimeById(S.id)).then(function (item) {
                var eps = (item && item.streamingEpisodes) || [];
                var map = {};
                for (var i = 0; i < eps.length; i++) {
                    var raw = eps[i] && eps[i].title;
                    if (!raw) continue;
                    var mm = String(raw).match(/Episode\s+(\d+)/i);
                    if (!mm) continue;
                    var num = String(parseInt(mm[1], 10));
                    var clean = cleanEpisodeTitle(raw);
                    if (clean && !map[num]) map[num] = clean;
                }
                if (Object.keys(map).length) {
                    S.epTitles = map;
                    renderList();
                }
            }).catch(function () {});
        } catch (e) {}
    }

    // ─── Arranque ────────────────────────────────────────────────────────────

    function render() {
        S = readParams();
        var L = S.labels;

        els = {
            dl1: q('[data-dl1]'), dv1: q('[data-dv1]'), dl2: q('[data-dl2]'), dv2: q('[data-dv2]'), dv3: q('[data-dv3]'),
            capsCount: q('[data-caps-count]'), list: q('[data-caps-list]'), empty: q('[data-caps-empty]'),
            more: q('[data-more]'), bar: q('[data-progress-bar]'), fill: q('[data-progress-fill]'),
            track: q('[data-progress-track]'), next: q('[data-next]'), complete: q('[data-complete]'),
            toolbar: q('[data-toolbar]'), jump: q('[data-jump]'), jumpInput: q('[data-jump-input]'),
            hint: q('[data-hint]'), detailHref: ''
        };

        document.title = 'Mirudoku | ' + S.title;

        // Sin id no hay de qué mostrar volúmenes.
        if (!S.id) {
            var nf = q('[data-vols-notfound]');
            var hero = q('.vols-hero');
            var listWrap = q('.vols-list-wrap');
            var nfBack = q('[data-vols-notfound-back]');
            if (hero) hero.hidden = true;
            if (listWrap) listWrap.hidden = true;
            if (nfBack) nfBack.setAttribute('href', catalogHref(S.category));
            if (nf) nf.hidden = false;
            document.title = 'Mirudoku | No encontrado';
            return;
        }

        var back = document.getElementById('volsBack');
        if (back) back.setAttribute('href', catalogHref(S.category));

        // Hero
        var bg = q('[data-hero-bg]');
        if (bg) bg.style.backgroundImage = S.img ? ('url("' + S.img.replace(/["\\]/g, '') + '")') : 'none';
        var coverImg = q('[data-hero-cover]');
        if (coverImg) {
            if (S.img) {
                coverImg.src = S.img;
                coverImg.alt = 'Portada de ' + S.title;
            } else if (coverImg.parentNode) {
                coverImg.parentNode.classList.add('is-empty');
            }
        }
        var tipoEl = q('[data-hero-tipo]');
        if (tipoEl) tipoEl.textContent = cleanTipo(S.category, S.tipo);
        var titleEl = q('[data-hero-title]');
        if (titleEl) titleEl.textContent = S.title;
        var estadoEl = q('[data-hero-estado]');
        if (estadoEl) estadoEl.textContent = estadoLegible(S.estado) || '—';
        var capsTitle = q('[data-caps-title]');
        if (capsTitle) capsTitle.textContent = L.many;
        var hechosLabel = q('[data-filter-label-hechos]');
        if (hechosLabel) hechosLabel.textContent = L.doneMany;

        els.detailHref = 'detalle.html?cat=' + encodeURIComponent(S.category) + '&id=' + encodeURIComponent(S.id) + '&nombre=' + encodeURIComponent(S.title);
        var dl = q('[data-detail-link]');
        if (dl) dl.setAttribute('href', els.detailHref);

        readLocalProgress();

        if (S.total > 0) {
            if (els.empty) els.empty.hidden = true;
            if (els.toolbar) els.toolbar.hidden = false;
            if (els.jump && S.total > 24) {
                els.jump.hidden = false;
                if (els.jumpInput) els.jumpInput.max = String(S.total);
                var jl = q('[data-jump-label]');
                if (jl) jl.textContent = 'Ir al ' + L.one.toLowerCase();
            }
        } else if (els.empty) {
            var unidad = L.many.toLowerCase();
            els.empty.textContent = totalDesconocido(S.estado) === 'Sin dato'
                ? 'La API no informó ' + unidad + ' para este título.'
                : 'En emisión: la API todavía no informa el total de ' + unidad + '.';
            els.empty.hidden = false;
        }

        renderAll();

        // Eventos
        var filtros = document.querySelectorAll('[data-filter]');
        for (var i = 0; i < filtros.length; i++) {
            filtros[i].addEventListener('click', function (e) {
                setFilter(e.currentTarget.getAttribute('data-filter'));
            });
        }
        if (els.more) els.more.addEventListener('click', function () {
            S.limit += CHUNK;
            renderList();
        });
        if (els.next) els.next.addEventListener('click', function () {
            goTo(els.next.getAttribute('data-target'));
        });
        if (els.jump) els.jump.addEventListener('submit', function (e) {
            e.preventDefault();
            var ok = goTo(els.jumpInput ? els.jumpInput.value : '');
            if (els.jumpInput) els.jumpInput.setAttribute('aria-invalid', ok ? 'false' : 'true');
        });

        if (S.total > 0) {
            if (S.isVolume) loadVolumeDetails();
            else if (S.isChapter) loadChapterVolumes();
            else loadEpisodeTitles();
        }

        loadRemoteProgress();
        window.addEventListener('supabase-auth-changed', loadRemoteProgress);
    }

    window.VolumenesPage = {
        unitLabels: unitLabels,
        cleanTipo: cleanTipo,
        doneFromRows: doneFromRows,
        doneFromKeys: doneFromKeys,
        countDone: countDone,
        nextUnread: nextUnread,
        visibleNumbers: visibleNumbers,
        cleanEpisodeTitle: cleanEpisodeTitle,
        goTo: function (n) { return S ? goTo(n) : false; }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', render);
    } else {
        render();
    }
})();
