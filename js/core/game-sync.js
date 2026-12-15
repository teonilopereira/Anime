/**
 * game-sync.js — Guarda la racha, las misiones y los retos en la cuenta
 * (window.AppGameSync).
 *
 * La racha (streak.js), las misiones (missions.js) y los retos (retos.js,
 * retos-juegos.js) viven en localStorage. Eso alcanza en un solo aparato, pero
 * quien entra desde el celular y después desde la compu ve la racha en cero y
 * las misiones sin hacer. Este módulo copia esas claves a la tabla
 * user_game_state (una fila por usuario, columna data jsonb, RLS "solo la
 * propia fila") y las trae de vuelta al iniciar sesión.
 *
 * Cómo se combinan dos copias (la del aparato y la de la cuenta): nunca se
 * pierde progreso.
 *   - Racha: gana la copia con el último día contado más nuevo; si es el mismo
 *     día, la cuenta más alta. El récord es el máximo de las dos.
 *   - Misiones: por cada día, semana y mes, el máximo de cada contador y la
 *     unión de las misiones cumplidas (no se vuelve a dar EXP por una cumplida).
 *   - Reto del día: estadísticas de la copia que jugó más; historial unido por
 *     día (si las dos tienen el mismo día, la que terminó la partida).
 *   - Mejores rachas de los juegos: el máximo.
 *
 * Cuándo sube: al traer la copia de la cuenta (si el aparato tenía algo nuevo),
 * unos segundos después de que cambie la racha o una misión, al salir de la
 * pestaña y cada minuto mientras está abierta, solo si algo cambió desde la
 * última subida. No hace nada sin sesión.
 */
(function (window) {
    'use strict';

    var TABLE = 'user_game_state';
    var VERSION = 1;
    // Días de historial del reto que viajan a la cuenta (la tabla limita el
    // tamaño de la fila; 120 días entran con margen).
    var HIST_SYNC_DAYS = 120;
    // Días de misiones diarias que se conservan (igual que missions.js).
    var MISSION_DAYS = 7;
    var MAX_JSON = 60000;
    var PUSH_EVERY_MS = 60000;
    var RESTORE_TIMEOUT_MS = 4000;

    var GLOBAL_KEYS = ['ad:quiz:stats', 'ad:quiz:hist', 'ad:charquiz:prog'];
    var BEST_PREFIXES = ['ad:versus:best', 'ad:deque:best'];

    function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* lleno/bloqueado */ } }
    function lsKeys() {
        try {
            var out = [];
            for (var i = 0; i < localStorage.length; i++) out.push(localStorage.key(i));
            return out;
        } catch (_) { return []; }
    }

    function parse(v) {
        if (v == null) return null;
        try { return JSON.parse(v); } catch (_) { return null; }
    }
    function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
    function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }

    function pad(n) { return String(n).padStart(2, '0'); }
    function dayStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function daysAgo(n, now) {
        var d = new Date((now || new Date()).getTime());
        d.setDate(d.getDate() - n);
        return dayStr(d);
    }

    function streakKeys(uid) {
        return {
            count: 'ad:streak:count:' + uid,
            best: 'ad:streak:best:' + uid,
            day: 'ad:streak:day:' + uid
        };
    }

    function isBestKey(k) {
        if (/:level$/.test(k)) return false; // el nivel elegido es una preferencia, no progreso
        for (var i = 0; i < BEST_PREFIXES.length; i++) {
            if (k === BEST_PREFIXES[i] || k.indexOf(BEST_PREFIXES[i] + ':') === 0) return true;
        }
        return false;
    }

    // ¿Esta clave es progreso de juego de este usuario?
    function belongs(k, uid) {
        var s = streakKeys(uid);
        if (k === s.count || k === s.best || k === s.day) return true;
        if (k.indexOf('ad:mis:' + uid + ':') === 0) return true;
        if (GLOBAL_KEYS.indexOf(k) !== -1) return true;
        return isBestKey(k);
    }

    // Lee del aparato las claves que viajan a la cuenta.
    function collect(uid) {
        var out = {};
        if (!uid) return out;
        lsKeys().forEach(function (k) {
            if (k && belongs(k, uid)) {
                var v = lsGet(k);
                if (v != null) out[k] = v;
            }
        });
        return out;
    }

    // ── Reglas para combinar ──────────────────────────────────────────

    function mergeBucket(a, b) {
        var A = parse(a), B = parse(b);
        if (!isObj(A)) return b;
        if (!isObj(B)) return a;
        var counts = {}, done = {};
        [A.counts, B.counts].forEach(function (c) {
            if (!isObj(c)) return;
            Object.keys(c).forEach(function (k) { counts[k] = Math.max(counts[k] || 0, num(c[k])); });
        });
        [A.done, B.done].forEach(function (d) {
            if (!isObj(d)) return;
            Object.keys(d).forEach(function (k) { if (d[k]) done[k] = d[k]; });
        });
        var out = { counts: counts };
        if (isObj(A.done) || isObj(B.done)) out.done = done;
        return JSON.stringify(out);
    }

    function mergeQuizStats(a, b) {
        var A = parse(a), B = parse(b);
        if (!isObj(A)) return b;
        if (!isObj(B)) return a;
        if (num(B.played) !== num(A.played)) return num(B.played) > num(A.played) ? b : a;
        return num(B.won) > num(A.won) ? b : a;
    }

    function mergeHist(a, b) {
        var A = parse(a), B = parse(b);
        if (!isObj(A)) return b;
        if (!isObj(B)) return a;
        var out = {};
        Object.keys(A).forEach(function (d) { out[d] = A[d]; });
        Object.keys(B).forEach(function (d) {
            var mine = out[d];
            var finished = function (e) { return e && (e.status === 'won' || e.status === 'lost'); };
            if (!mine || (!finished(mine) && finished(B[d]))) out[d] = B[d];
        });
        return JSON.stringify(out);
    }

    function mergeCharProg(a, b) {
        var A = parse(a), B = parse(b);
        if (!isObj(A)) return b;
        if (!isObj(B)) return a;
        var out = {};
        Object.keys(A).concat(Object.keys(B)).forEach(function (id) {
            var x = isObj(A[id]) ? A[id] : {}, y = isObj(B[id]) ? B[id] : {};
            var got = [];
            (Array.isArray(x.got) ? x.got : []).concat(Array.isArray(y.got) ? y.got : []).forEach(function (g) {
                if (got.indexOf(g) === -1) got.push(g);
            });
            out[id] = { got: got, best: Math.max(num(x.best), num(y.best)) };
        });
        return JSON.stringify(out);
    }

    function maxNum(a, b) {
        if (a == null) return b;
        if (b == null) return a;
        return num(b) > num(a) ? b : a;
    }

    /**
     * Combina dos copias ({ clave: texto }) sin perder progreso.
     * Función pura: no toca localStorage (se prueba sola).
     */
    function merge(local, remote, uid, now) {
        local = isObj(local) ? local : {};
        remote = isObj(remote) ? remote : {};
        var out = {};
        var s = streakKeys(uid);
        var oldestMissionDay = daysAgo(MISSION_DAYS - 1, now);
        var dayPrefix = 'ad:mis:' + uid + ':d:';

        // Racha: se decide como grupo (cuenta y día van juntos).
        var lDay = local[s.day] || '', rDay = remote[s.day] || '';
        var pick = null;
        if (lDay || rDay) {
            if (rDay > lDay) pick = remote;
            else if (lDay > rDay) pick = local;
            else pick = num(remote[s.count]) > num(local[s.count]) ? remote : local;
            if (pick[s.day] != null) out[s.day] = pick[s.day];
            if (pick[s.count] != null) out[s.count] = pick[s.count];
        }
        var best = maxNum(local[s.best], remote[s.best]);
        if (best != null) out[s.best] = best;

        var keys = {};
        Object.keys(local).concat(Object.keys(remote)).forEach(function (k) { keys[k] = true; });
        Object.keys(keys).forEach(function (k) {
            if (k === s.day || k === s.count || k === s.best) return;
            if (!belongs(k, uid)) return;
            // No resucitar días de misiones que missions.js ya borró.
            if (k.indexOf(dayPrefix) === 0 && k.slice(dayPrefix.length) < oldestMissionDay) return;
            var a = local[k], b = remote[k];
            var v;
            if (k.indexOf('ad:mis:' + uid + ':') === 0) v = mergeBucket(a, b);
            else if (k === 'ad:quiz:stats') v = mergeQuizStats(a, b);
            else if (k === 'ad:quiz:hist') v = mergeHist(a, b);
            else if (k === 'ad:charquiz:prog') v = mergeCharProg(a, b);
            else v = maxNum(a, b);
            if (v != null) out[k] = v;
        });
        return out;
    }

    // Lo que se sube: igual que el aparato, pero con el historial del reto
    // recortado para que la fila no pase el límite de tamaño.
    function forUpload(keys, now) {
        var out = {};
        Object.keys(keys).forEach(function (k) { out[k] = keys[k]; });
        var h = parse(out['ad:quiz:hist']);
        if (isObj(h)) {
            var desde = daysAgo(HIST_SYNC_DAYS, now);
            var recorte = {};
            Object.keys(h).forEach(function (d) { if (d >= desde) recorte[d] = h[d]; });
            out['ad:quiz:hist'] = JSON.stringify(recorte);
        }
        return out;
    }

    function sameKeys(a, b) {
        var ka = Object.keys(a || {}), kb = Object.keys(b || {});
        if (ka.length !== kb.length) return false;
        for (var i = 0; i < ka.length; i++) if (a[ka[i]] !== (b || {})[ka[i]]) return false;
        return true;
    }

    // ── Red ───────────────────────────────────────────────────────────

    var state = { uid: null, lastPushed: null, timer: null, restoring: null };

    function client() {
        var sb = window.AppSupabase;
        return sb && sb.client ? sb.client : null;
    }

    function currentUid() {
        var sb = window.AppSupabase;
        var u = sb && typeof sb.getCurrentUserSync === 'function' ? sb.getCurrentUserSync() : null;
        return u && u.id ? u.id : null;
    }

    async function fetchRemote(uid) {
        var c = client();
        if (!c) return null;
        var res = await c.from(TABLE).select('data').eq('user_id', uid).maybeSingle();
        if (res && res.error) throw res.error;
        var data = res && res.data && res.data.data;
        return isObj(data) && isObj(data.keys) ? data.keys : {};
    }

    async function push(uid, force) {
        uid = uid || state.uid;
        var c = client();
        if (!uid || !c) return false;
        var payload = forUpload(collect(uid));
        if (!force && state.lastPushed && sameKeys(payload, state.lastPushed)) return false;
        var body = { v: VERSION, keys: payload };
        if (JSON.stringify(body).length > MAX_JSON) return false;
        var res = await c.from(TABLE).upsert(
            { user_id: uid, data: body, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' }
        );
        if (res && res.error) throw res.error;
        state.lastPushed = payload;
        return true;
    }

    /**
     * Trae la copia de la cuenta, la combina con la del aparato y sube el
     * resultado si el aparato aportó algo. Nunca rechaza: ante un error deja
     * todo como estaba (el juego sigue funcionando local).
     */
    function restore(uid) {
        uid = uid || currentUid();
        if (!uid) return Promise.resolve(false);
        if (state.restoring && state.uid === uid) return state.restoring;
        state.uid = uid;
        state.restoring = (async function () {
            try {
                var remote = await fetchRemote(uid);
                if (remote == null) return false;
                var local = collect(uid);
                var merged = merge(local, remote, uid);
                Object.keys(merged).forEach(function (k) {
                    if (local[k] !== merged[k]) lsSet(k, merged[k]);
                });
                state.lastPushed = forUpload(remote);
                await push(uid);
                try { window.dispatchEvent(new CustomEvent('game-state-restored')); } catch (_) { /* viejo */ }
                return true;
            } catch (err) {
                console.warn('[game-sync] no se pudo sincronizar:', err && err.message ? err.message : err);
                return false;
            }
        })();
        return state.restoring;
    }

    // Igual que restore, pero no espera más que unos segundos (para no
    // demorar el bonus de login si la red está lenta).
    function restoreQuick(uid) {
        return Promise.race([
            restore(uid),
            new Promise(function (r) { setTimeout(function () { r(false); }, RESTORE_TIMEOUT_MS); })
        ]);
    }

    function pushSoon() {
        if (!state.uid) return;
        push(state.uid).catch(function () { /* se reintenta en el próximo ciclo */ });
    }

    var soonTimer = null;
    function pushDebounced() {
        clearTimeout(soonTimer);
        soonTimer = setTimeout(pushSoon, 3000);
    }

    function start() {
        if (state.timer || typeof document === 'undefined') return;
        // La racha y las misiones avisan cuando cambian: se sube a los pocos
        // segundos (agrupado, para no pedir una escritura por cada clic).
        window.addEventListener('streak-updated', pushDebounced);
        window.addEventListener('missions-updated', pushDebounced);
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') pushSoon();
        });
        window.addEventListener('pagehide', pushSoon);
        state.timer = setInterval(function () {
            if (document.visibilityState !== 'hidden') pushSoon();
        }, PUSH_EVERY_MS);
    }

    window.addEventListener('supabase-auth-changed', function () {
        var uid = currentUid();
        if (!uid) { state.uid = null; state.lastPushed = null; state.restoring = null; return; }
        restore(uid);
        start();
    });

    window.AppGameSync = Object.freeze({
        restore: restore,
        restoreQuick: restoreQuick,
        push: push,
        _merge: merge,
        _collect: collect,
        _forUpload: forUpload
    });
})(window);
