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
    // novelas guardan "vol:N"; anime "s:T|ep:N". Esta página lista una sola
    // temporada (la de la ficha de AniList), que el detalle guarda como s:0.
    function doneFromRows(rows, category) {
        var set = new Set();
        (rows || []).forEach(function (row) {
            if (!row || Number(row.value) !== 1) return;
            var pkey = String(row.pkey || '');
            var m = category === 'anime' ? pkey.match(/^s:0\|ep:(\d+)$/) : pkey.match(/^vol:(\d+)$/);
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
            ? new RegExp('^u:' + reEsc(userId) + '\\|anime:' + reEsc(id) + '\\|s:0\\|ep:(\\d+)$')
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

    // Clave de progress_keys para un número: la misma que escribe el detalle
    // (progressSqlKeyVolume / progressSqlKeyEpisode con temporada 0).
    function progressKey(category, n) {
        return category === 'anime' ? ('s:0|ep:' + n) : ('vol:' + n);
    }

    // Números sin marcar de 1 a n (para "Marcar del 1 al n").
    function pendingUpTo(n, done) {
        var out = [];
        for (var i = 1; i <= n; i++) if (!done.has(i)) out.push(i);
        return out;
    }

    // Novela sin total conocido (modo abierto): la lista llega hasta el tomo
    // siguiente al último marcado, así siempre hay uno más para marcar.
    function openTotal(done) {
        var max = 0;
        if (done) done.forEach(function (n) { if (n > max) max = n; });
        return max + 1;
    }

    // Modo de la lista cuando AniList no da el total: con volúmenes en
    // MangaDex, grilla de tomos; si solo hay capítulos, lista de capítulos.
    function modeFromCounts(counts) {
        if (!counts) return null;
        if (Number(counts.volumes) > 0) return { prefix: 'VOL', total: Math.floor(Number(counts.volumes)) };
        if (Number(counts.chapters) > 0) return { prefix: 'CH', total: Math.floor(Number(counts.chapters)) };
        return null;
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
        var isNovela = category === 'novelas';
        // Las novelas se marcan siempre por tomo (vol:N). Los enlaces viejos
        // mandaban CH cuando AniList no daba tomos.
        var prefix = isNovela ? 'VOL' : (param('prefix') || (category === 'anime' ? 'EP' : 'VOL'));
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
            isNovela: isNovela,
            open: false,          // novela sin total: la lista crece con lo marcado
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
            remote: new Set(),    // números de progress_keys (vol o ep)
            localCh: new Set(),   // capítulos marcados sueltos (UserStore)
            source: '',           // 'mangadex' si el total vino de MangaDex
            busy: false,          // guardando marcas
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
        doneFromKeys(keys, get, userId, S.id, S.category, S.isChapter ? 'ch' : 'vol').forEach(function (n) {
            S.done.add(n);
            if (S.isChapter) S.localCh.add(n);
        });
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
    // Se recalcula desde cero para que desmarcar un tomo también desmarque
    // sus capítulos.
    function applyReadVolsToChapters() {
        if (!S.isChapter) return;
        S.done = new Set(S.localCh);
        if (!S.chapVol) return;
        Object.keys(S.chapVol).forEach(function (cap) {
            if (S.readVols.has(Number(S.chapVol[cap]))) S.done.add(Number(cap));
        });
    }

    // Progreso de Supabase (S.remote) → números marcados del modo actual.
    function applyRemote() {
        if (S.isChapter) {
            S.remote.forEach(function (v) { S.readVols.add(v); });
            applyReadVolsToChapters();
        } else {
            S.remote.forEach(function (n) { S.done.add(n); });
        }
    }

    // ─── Render ──────────────────────────────────────────────────────────────

    function syncOpenTotal() {
        if (S.open) S.total = openTotal(S.done);
    }

    function renderHero() {
        var L = S.labels;
        var total = S.total;
        var doneCount = countDone(total, S.done, S.viewedAll);
        var pct = total ? Math.round((doneCount / total) * 100) : 0;
        var sinTotal = totalDesconocido(S.estado);
        var doneTxt = L.doneMany.toLowerCase();

        if (S.open) {
            // Sin total: no hay porcentaje ni "completo"; sí lo leído y el
            // tomo siguiente.
            var nextOpen = nextUnread(total, S.done, false);
            if (els.dl1) els.dl1.textContent = L.many;
            if (els.dv1) els.dv1.textContent = sinTotal;
            if (els.dl2) els.dl2.textContent = L.doneMany;
            if (els.dv2) els.dv2.textContent = String(doneCount);
            if (els.dv3) els.dv3.textContent = '—';
            if (els.capsCount) els.capsCount.textContent = doneCount + ' ' + doneTxt + ' · total sin informar';
            if (els.bar) els.bar.hidden = true;
            if (els.next) {
                els.next.hidden = !nextOpen;
                if (nextOpen) {
                    els.next.textContent = (doneCount > 0 ? 'Seguir con el ' : 'Empezar por el ') + L.one.toLowerCase() + ' ' + nextOpen;
                    els.next.setAttribute('data-target', String(nextOpen));
                }
            }
            if (els.complete) els.complete.hidden = true;
            var openCounts = { todos: total, hechos: doneCount, pendientes: total - doneCount };
            Object.keys(openCounts).forEach(function (k) {
                var c = document.querySelector('[data-filter-count="' + k + '"]');
                if (c) c.textContent = String(openCounts[k]);
            });
            return;
        }

        if (els.dl1) els.dl1.textContent = L.many + (S.source === 'mangadex' ? ' (MangaDex)' : (S.source === 'aired' ? ' (emitidos)' : ''));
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
            return '<li class="vols-cell" id="vols-' + n + '">'
                + '<button type="button" class="' + cls + ' vols-tile" data-open="' + n + '" aria-haspopup="dialog">'
                + '<span class="vols-tile-cover">' + img
                + '<span class="vols-tile-num" aria-hidden="true">' + n + '</span>'
                + '</span>'
                + '<span class="vols-tile-body">'
                + '<span class="vols-item-name">' + esc(L.one + ' ' + n) + '</span>'
                + '<span class="vols-item-meta">' + esc(volMeta(n)) + '</span>'
                + state
                + '</span>'
                + '</button></li>';
        }

        var name = L.one + ' ' + n;
        var meta = '';
        if (S.isAnime && S.epTitles[String(n)]) {
            meta = name;
            name = S.epTitles[String(n)];
        } else if (S.isChapter && S.chapVol && S.chapVol[String(n)]) {
            meta = 'Volumen ' + S.chapVol[String(n)];
        }
        return '<li class="vols-cell" id="vols-' + n + '">'
            + '<button type="button" class="' + cls + ' vols-line" data-open="' + n + '" aria-haspopup="dialog">'
            + '<span class="vols-line-num" aria-hidden="true">' + n + '</span>'
            + '<span class="vols-line-body">'
            + '<span class="vols-item-name" title="' + esc(name) + '">' + esc(name) + '</span>'
            + (meta ? '<span class="vols-item-meta">' + esc(meta) + '</span>' : '')
            + '</span>'
            + state
            + '</button></li>';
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
        syncOpenTotal();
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
        var cell = document.getElementById('vols-' + n);
        if (!cell) return false;
        var el = cell.querySelector('[data-open]') || cell;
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
        var unidad = S.isChapter ? 'un capítulo' : (S.isAnime ? 'un episodio' : 'un volumen');
        els.hint.innerHTML = liveSignedIn()
            ? 'Tocá ' + unidad + ' para ver qué incluye y marcar lo que ' + verbo + '.'
            : '<a href="Login.html">Ingresá</a> para ver tu progreso y marcar lo que ' + verbo + '.';
        els.hint.hidden = false;
    }

    // ─── Panel de cada volumen / capítulo / episodio ────────────────────────
    //
    // Tocar un ítem abre un <dialog> con lo que se sabe de él y, con sesión,
    // los botones para marcarlo. Se guarda en progress_keys igual que el
    // detalle (vol:N para tomos, s:0|ep:N para episodios). En modo capítulos
    // el progreso de manga se guarda por tomo, así que se ofrece marcar el
    // tomo que contiene el capítulo cuando MangaDex lo sabe.

    var MAX_BULK = 300;
    var SAVE_CONCURRENCY = 6;
    var _openN = 0;

    function liveSignedIn() {
        return !!S.signedIn || (!!window.AppSupabase && isSignedIn(window.AppSupabase));
    }

    function volOfChapter(n) {
        var v = S.chapVol ? Number(S.chapVol[String(n)]) : 0;
        return v > 0 ? v : 0;
    }

    function dialogHtml(n) {
        var L = S.labels;
        var done = isDone(n, S.done, S.viewedAll);
        var name = L.one + ' ' + n;
        var sub = '';
        var media = '';
        var body = [];

        if (S.isVolume) {
            var cover = coverFor(n);
            if (cover) media = '<img class="vols-dlg-cover" src="' + esc(cover) + '" alt="" decoding="async" referrerpolicy="no-referrer">';
            var info = S.details[String(n)];
            if (info && info.count) {
                var rango = (info.first != null && info.last != null)
                    ? (info.first === info.last ? ' (el ' + info.first + ')' : ' (del ' + info.first + ' al ' + info.last + ')')
                    : '';
                body.push('Incluye ' + info.count + (info.count === 1 ? ' capítulo' : ' capítulos') + rango + '.');
            }
        } else if (S.isChapter) {
            var v = volOfChapter(n);
            if (v) body.push('Está en el volumen ' + v + '.');
            else body.push('MangaDex no dice en qué volumen está.');
        } else if (S.epTitles[String(n)]) {
            sub = S.epTitles[String(n)];
        }

        var estado = done ? L.done : 'Pendiente';
        var dis = S.busy ? ' disabled' : '';
        var acciones = '';
        if (S.viewedAll) {
            body.push('Marcaste la obra entera como ' + L.done.toLowerCase() + ' en el detalle.');
        } else if (!liveSignedIn()) {
            body.push('<a href="Login.html">Ingresá</a> para marcar tu progreso.');
        } else if (S.isChapter) {
            var vol = volOfChapter(n);
            if (vol) {
                var volDone = S.readVols.has(vol);
                acciones += '<button type="button" class="vols-dlg-btn is-primary" data-mark="vol"' + dis + ' data-value="' + (volDone ? '0' : '1') + '" data-n="' + vol + '">'
                    + (volDone ? 'Desmarcar el volumen ' + vol : 'Marcar el volumen ' + vol + ' como leído') + '</button>';
            } else {
                body.push('El progreso de manga se guarda por volumen; sin volumen no se puede marcar desde acá.');
            }
        } else {
            acciones += '<button type="button" class="vols-dlg-btn is-primary" data-mark="one"' + dis + ' data-value="' + (done ? '0' : '1') + '" data-n="' + n + '">'
                + (done ? 'Desmarcar' : 'Marcar como ' + L.done.toLowerCase()) + '</button>';
            var pend = pendingUpTo(n, S.done);
            if (n > 1 && pend.length > (done ? 0 : 1)) {
                acciones += '<button type="button" class="vols-dlg-btn" data-mark="upto"' + dis + ' data-value="1" data-n="' + n + '">'
                    + 'Marcar del 1 al ' + n + '</button>';
            }
        }
        acciones += '<a class="vols-dlg-btn is-link" href="' + esc(els.detailHref) + '">Abrir en el detalle</a>';

        return '<div class="vols-dlg-inner">'
            + '<div class="vols-dlg-head">'
            + '<div class="vols-dlg-titles">'
            + '<h3 class="vols-dlg-title" id="volsDlgTitle">' + esc(name) + '</h3>'
            + (sub ? '<p class="vols-dlg-sub">' + esc(sub) + '</p>' : '')
            + '<span class="vols-item-state' + (done ? ' is-done' : '') + '">' + (done ? CHECK_SVG : '') + esc(estado) + '</span>'
            + '</div>'
            + '<button type="button" class="vols-dlg-close" data-close aria-label="Cerrar">&times;</button>'
            + '</div>'
            + '<div class="vols-dlg-main">' + media
            + '<div class="vols-dlg-text">' + body.map(function (t) { return '<p>' + t + '</p>'; }).join('') + '</div>'
            + '</div>'
            + '<div class="vols-dlg-actions">' + acciones + '</div>'
            + '<p class="vols-dlg-status" data-dlg-status role="status" aria-live="polite"></p>'
            + '</div>';
    }

    function refreshDialog(status) {
        if (!_openN || !els.dialog) return;
        var hadFocus = els.dialog.contains(document.activeElement);
        els.dialog.innerHTML = dialogHtml(_openN);
        if (status) setDlgStatus(status);
        if (hadFocus) {
            var f = els.dialog.querySelector('.vols-dlg-btn.is-primary:not([disabled])') || els.dialog.querySelector('[data-close]');
            if (f) try { f.focus({ preventScroll: true }); } catch (e) {}
        }
    }

    function openItem(n) {
        n = Math.floor(Number(n));
        if (!(n >= 1 && n <= S.total) || !els.dialog) return;
        _openN = n;
        els.dialog.innerHTML = dialogHtml(n);
        if (!els.dialog.open) {
            if (typeof els.dialog.showModal === 'function') {
                try { els.dialog.showModal(); } catch (e) { els.dialog.setAttribute('open', ''); }
            } else {
                els.dialog.setAttribute('open', '');
            }
        }
        var first = els.dialog.querySelector('.vols-dlg-btn.is-primary') || els.dialog.querySelector('[data-close]');
        if (first) try { first.focus(); } catch (e) {}
    }

    function closeItem() {
        if (!els.dialog) return;
        if (typeof els.dialog.close === 'function' && els.dialog.open) {
            try { els.dialog.close(); } catch (e) { els.dialog.removeAttribute('open'); }
        } else {
            els.dialog.removeAttribute('open');
            onDialogClosed();
        }
    }

    function onDialogClosed() {
        var n = _openN;
        _openN = 0;
        if (!n) return;
        var cell = document.getElementById('vols-' + n);
        var btn = cell && cell.querySelector('[data-open]');
        if (btn) try { btn.focus({ preventScroll: true }); } catch (e) {}
    }

    function setDlgStatus(text) {
        var st = els.dialog && els.dialog.querySelector('[data-dlg-status]');
        if (st) st.textContent = text || '';
    }

    function toast(kind, msg) {
        try {
            if (window.Toast && typeof window.Toast[kind] === 'function') window.Toast[kind](msg);
        } catch (e) {}
    }

    // Guarda en Supabase de a SAVE_CONCURRENCY. Devuelve los números que fallaron.
    function saveKeys(nums, value) {
        var client = window.AppSupabase;
        if (!client || typeof client.setProgress !== 'function') return Promise.resolve(nums.slice());
        var failed = [];
        var queue = nums.slice();
        function worker() {
            var n = queue.shift();
            if (n == null) return Promise.resolve();
            return Promise.resolve()
                .then(function () { return client.setProgress({ category: S.category, itemId: S.id, key: progressKey(S.category, n), value: !!value }); })
                .catch(function () { failed.push(n); })
                .then(worker);
        }
        var workers = [];
        for (var i = 0; i < Math.min(SAVE_CONCURRENCY, queue.length); i++) workers.push(worker());
        return Promise.all(workers).then(function () { return failed; });
    }

    // nums: tomos (modo volumen y capítulos) o episodios. Se marca en pantalla
    // al instante y se vuelve atrás lo que no se pudo guardar.
    function markNumbers(nums, value) {
        if (S.busy || !nums.length) return Promise.resolve(false);
        if (!liveSignedIn()) { setDlgStatus('Ingresá para marcar tu progreso.'); return Promise.resolve(false); }
        if (nums.length > MAX_BULK) {
            setDlgStatus('Son ' + nums.length + '. Para tantos, usá «Marcar como ' + S.labels.done.toLowerCase() + '» en el detalle.');
            return Promise.resolve(false);
        }
        var target = S.isChapter ? S.readVols : S.done;
        var apply = function (list, v) {
            list.forEach(function (n) {
                if (v) { target.add(n); S.remote.add(n); } else { target.delete(n); S.remote.delete(n); }
            });
            if (S.isChapter) applyReadVolsToChapters();
        };
        S.busy = true;
        apply(nums, value);
        renderAll();
        refreshDialog(nums.length > 1 ? 'Guardando ' + nums.length + '…' : 'Guardando…');
        return saveKeys(nums, value).then(function (failed) {
            S.busy = false;
            if (failed.length) apply(failed, !value);
            renderAll();
            refreshDialog();
            var unidad = S.isChapter ? 'Volumen' : S.labels.one;
            if (failed.length) {
                setDlgStatus(failed.length === nums.length
                    ? 'No se pudo guardar. Probá de nuevo.'
                    : 'Se guardaron ' + (nums.length - failed.length) + ' de ' + nums.length + '. Probá de nuevo con el resto.');
                toast('error', 'No se pudo guardar el progreso');
                return false;
            }
            var msg = nums.length === 1
                ? unidad + ' ' + nums[0] + (value ? ' marcado' : ' desmarcado')
                : nums.length + ' ' + (S.isChapter ? 'volúmenes' : S.labels.many.toLowerCase()) + ' marcados';
            setDlgStatus(msg + '.');
            toast(value ? 'success' : 'info', msg);
            return true;
        });
    }

    function onDialogClick(e) {
        var t = e.target instanceof Element ? e.target : null;
        if (!t) return;
        if (t === els.dialog || t.closest('[data-close]')) { closeItem(); return; }
        var btn = t.closest('[data-mark]');
        if (!btn) return;
        var kind = btn.getAttribute('data-mark');
        var n = Math.floor(Number(btn.getAttribute('data-n')));
        var value = btn.getAttribute('data-value') === '1';
        if (!(n > 0)) return;
        if (kind === 'upto') markNumbers(pendingUpTo(n, S.done), true);
        else markNumbers([n], value);
    }

    // AniList no informó el total: se arma la lista con el conteo de MangaDex.
    function loadCountsFromMangaDex() {
        // Novelas no: MangaDex solo tiene la adaptación a manga y sus tomos no
        // son los de la novela.
        if (S.isAnime || S.isNovela || S.total > 0 || typeof window.resolveMangaDexAggregateCounts !== 'function') return false;
        if (els.empty) {
            els.empty.textContent = 'Buscando ' + S.labels.many.toLowerCase() + ' en MangaDex…';
            els.empty.hidden = false;
        }
        Promise.resolve(window.resolveMangaDexAggregateCounts({ id: S.id, title: S.title, title_english: S.titleAlt }))
            .catch(function () { return null; })
            .then(function (counts) {
                var mode = modeFromCounts(counts);
                if (!mode) { showNoTotal(); return; }
                setMode(mode.prefix, mode.total, 'mangadex');
                readLocalProgress();
                applyRemote();
                applyMode();
                renderAll();
                updateHint();
                if (S.isVolume) loadVolumeDetails(); else loadChapterVolumes();
            });
        return true;
    }

    // Anime en emisión sin total: AniList dice cuál es el próximo episodio, así
    // que los ya emitidos son ese número menos uno.
    function airedFromAnime(item) {
        var total = Number(item && item.episodes) || 0;
        if (total > 0) return { total: total, source: '' };
        var next = Number(item && item.nextAiringEpisode && item.nextAiringEpisode.episode) || 0;
        return next > 1 ? { total: next - 1, source: 'aired' } : null;
    }

    function loadAiredEpisodes() {
        if (!S.isAnime || S.total > 0 || typeof window.getAnimeById !== 'function') return false;
        if (els.empty) {
            els.empty.textContent = 'Buscando los episodios emitidos…';
            els.empty.hidden = false;
        }
        Promise.resolve(window.getAnimeById(S.id))
            .catch(function () { return null; })
            .then(function (item) {
                var aired = airedFromAnime(item);
                if (!aired) { showNoTotal(); return; }
                setMode(S.prefix, aired.total, aired.source);
                readLocalProgress();
                applyRemote();
                applyMode();
                renderAll();
                updateHint();
                loadEpisodeTitles();
            });
        return true;
    }

    function setMode(prefix, total, source) {
        S.prefix = prefix;
        S.isChapter = !S.isAnime && prefix === 'CH';
        S.isVolume = !S.isAnime && prefix !== 'CH';
        S.labels = unitLabels(S.category, prefix);
        S.total = total;
        S.source = source || '';
        S.done = new Set();
        S.readVols = new Set();
        S.localCh = new Set();
    }

    function showNoTotal() {
        if (!els.empty) return;
        var unidad = S.labels.many.toLowerCase();
        els.empty.textContent = totalDesconocido(S.estado) === 'Sin dato'
            ? 'No encontramos ' + unidad + ' de este título ' + (S.isAnime ? 'en AniList.' : 'ni en AniList ni en MangaDex.')
            : (S.isAnime
                ? 'En emisión: AniList todavía no informa cuántos episodios salieron.'
                : 'En emisión: todavía no hay un total de ' + unidad + ' en AniList ni en MangaDex.');
        els.empty.hidden = false;
    }

    // Textos y controles que dependen del modo (volúmenes / capítulos / episodios).
    function applyMode() {
        var L = S.labels;
        var capsTitle = q('[data-caps-title]');
        if (capsTitle) capsTitle.textContent = L.many;
        var hechosLabel = q('[data-filter-label-hechos]');
        if (hechosLabel) hechosLabel.textContent = L.doneMany;
        if (S.total > 0) {
            if (els.empty) els.empty.hidden = true;
            if (els.toolbar) els.toolbar.hidden = false;
            if (els.jump) {
                els.jump.hidden = S.open || !(S.total > 24);
                if (els.jumpInput) els.jumpInput.max = String(S.total);
                var jl = q('[data-jump-label]');
                if (jl) jl.textContent = 'Ir al ' + L.one.toLowerCase();
            }
        }
        if (els.openForm) els.openForm.hidden = !S.open;
    }

    // "Voy por el tomo N": marca del 1 al N lo que falte.
    function onOpenFormSubmit(e) {
        e.preventDefault();
        var input = els.openInput;
        var n = Math.floor(Number(input ? input.value : ''));
        var setMsg = function (t) { if (els.openStatus) els.openStatus.textContent = t || ''; };
        if (!(n >= 1 && n <= MAX_BULK)) {
            if (input) input.setAttribute('aria-invalid', 'true');
            setMsg('Escribí un número del 1 al ' + MAX_BULK + '.');
            return;
        }
        if (input) input.setAttribute('aria-invalid', 'false');
        if (!liveSignedIn()) { setMsg('Ingresá para guardar por qué tomo vas.'); return; }
        var pend = pendingUpTo(n, S.done);
        if (!pend.length) { setMsg('Ya tenías marcados del 1 al ' + n + '.'); return; }
        setMsg('Guardando…');
        markNumbers(pend, true).then(function (ok) {
            setMsg(ok ? 'Listo: marcados del 1 al ' + n + '.' : 'No se pudo guardar. Probá de nuevo.');
        });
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
            S.remote = doneFromRows(rows, S.category);
            applyRemote();
            states.forEach(function (st) {
                if (st && String(st.item_id) === String(S.id) && st.viewed) S.viewedAll = true;
            });
            renderAll();
            updateHint();
        }).catch(function () {}).then(function () { _remoteBusy = false; });
    }

    function loadVolumeDetails() {
        if (S.isNovela || typeof window.resolveMangaDexVolumeDetails !== 'function') return;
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
        if (S.isNovela || typeof window.resolveMangaDexChapterVolumeMap !== 'function') return;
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
            hint: q('[data-hint]'), dialog: q('[data-dialog]'), detailHref: '',
            openForm: q('[data-open-form]'), openInput: q('[data-open-input]'), openStatus: q('[data-open-status]')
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
        els.detailHref = 'detalle.html?cat=' + encodeURIComponent(S.category) + '&id=' + encodeURIComponent(S.id) + '&nombre=' + encodeURIComponent(S.title);
        var dl = q('[data-detail-link]');
        if (dl) dl.setAttribute('href', els.detailHref);

        readLocalProgress();
        if (S.isNovela && !(S.total > 0)) {
            S.open = true;
            syncOpenTotal();
        }
        applyMode();
        var buscando = loadCountsFromMangaDex() || loadAiredEpisodes();
        if (!(S.total > 0) && !buscando && els.empty) {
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
        if (els.list) els.list.addEventListener('click', function (e) {
            var t = e.target instanceof Element ? e.target.closest('[data-open]') : null;
            if (t) openItem(t.getAttribute('data-open'));
        });
        if (els.dialog) {
            els.dialog.addEventListener('click', onDialogClick);
            els.dialog.addEventListener('close', onDialogClosed);
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && els.dialog.hasAttribute('open') && typeof els.dialog.showModal !== 'function') closeItem();
            });
        }
        if (els.openForm) els.openForm.addEventListener('submit', onOpenFormSubmit);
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
        progressKey: progressKey,
        pendingUpTo: pendingUpTo,
        modeFromCounts: modeFromCounts,
        openTotal: openTotal,
        airedFromAnime: airedFromAnime,
        goTo: function (n) { return S ? goTo(n) : false; },
        openItem: function (n) { if (S) openItem(n); },
        closeItem: function () { closeItem(); },
        markNumbers: function (nums, value) { return S ? markNumbers(nums, value) : Promise.resolve(false); }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', render);
    } else {
        render();
    }
})();
