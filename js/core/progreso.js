/**
 * progreso.js — Una sola regla de progreso para la portada y Mis listas.
 *
 * Antes la portada (js/pages/inicio.js) y Mis listas (js/pages/mis-listas.js)
 * calculaban el progreso cada una a su manera: la portada mostraba "Sigue:
 * Ep. 4 de 12" y Mis listas contaba "Ep. 3 de 12" para la misma serie, y el
 * "+1" existía solo en la portada. Este módulo junta:
 *
 *   - Las claves de progreso, con el mismo formato que js/detalle/progress.js:
 *     en Supabase "s:<temp>|ep:<n>" (anime) y "ch:<n>" / "vol:<n>" (manga y
 *     novelas); en UserStore "u:<user>|anime:<id>|s:<t>|ep:<n>" y
 *     "u:<user>|manga:<id>|vol:<n>" / "u:<user>|novela:<id>|ch:<n>".
 *   - nextStep(): qué toca ahora (Ep. N de M, Cap. N, Vol. N, Empezar, Al día).
 *   - resumen(): cuánto lleva marcado y el porcentaje, con la misma unidad.
 *   - marcar(): el "+1" (UserStore, XP, Supabase y la cola de reintentos que
 *     también vacía la ficha, "progressSyncQueue").
 *
 * Funciones puras salvo marcar() y la cola. Lo cubre tests/unit/progreso.test.js.
 */
(function () {
    'use strict';

    var PROGRESS_SYNC_KEY = 'progressSyncQueue';

    function maxOf(list) {
        return list.reduce(function (m, n) { return n > m ? n : m; }, 0);
    }

    function normCat(category) {
        return category === 'manga' || category === 'novelas' ? category : 'anime';
    }

    function catSingular(category) {
        return category === 'novelas' ? 'novela' : normCat(category);
    }

    function totalOk(total) {
        var n = Number(total);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }

    // ─────────────────────────────────────────────────────────────
    // Qué toca ahora
    // ─────────────────────────────────────────────────────────────
    function nextStep(category, pkeys, total) {
        var cat = normCat(category);
        var keys = Array.isArray(pkeys) ? pkeys.map(String) : [];
        var tot = totalOk(total);

        if (cat === 'anime') {
            var bySeason = {};
            keys.forEach(function (k) {
                var m = k.match(/^s:(\d+)\|ep:(\d+)$/);
                if (!m || Number(m[2]) <= 0) return;
                var s = Number(m[1]);
                (bySeason[s] = bySeason[s] || []).push(Number(m[2]));
            });
            var seasons = Object.keys(bySeason).map(Number);
            if (!seasons.length) {
                return { kind: 'start', unit: 'ep', season: 0, number: 1, total: tot, pkey: 's:0|ep:1', label: 'Empezar' };
            }
            var season = maxOf(seasons);
            var ep = maxOf(bySeason[season]) + 1;
            // El total guardado es el de la serie: solo lo usamos en la 1.ª temporada.
            var t = season === 0 ? tot : 0;
            if (t && ep > t) {
                return { kind: 'done', unit: 'ep', season: season, number: t, total: t, pkey: '', label: 'Al día' };
            }
            var prefix = season > 0 ? 'T' + (season + 1) + ' · ' : '';
            return {
                kind: 'next', unit: 'ep', season: season, number: ep, total: t,
                pkey: 's:' + season + '|ep:' + ep,
                label: prefix + 'Ep. ' + ep + (t ? ' de ' + t : '')
            };
        }

        var chs = [], vols = [];
        keys.forEach(function (k) {
            var m = k.match(/^(ch|vol):(\d+)$/);
            if (!m || Number(m[2]) <= 0) return;
            (m[1] === 'ch' ? chs : vols).push(Number(m[2]));
        });
        if (chs.length) {
            // Capítulos: el total guardado suele ser de volúmenes, no lo mezclamos.
            var ch = maxOf(chs) + 1;
            return { kind: 'next', unit: 'cap', season: 0, number: ch, total: 0, pkey: 'ch:' + ch, label: 'Cap. ' + ch };
        }
        if (vols.length) {
            var vol = maxOf(vols) + 1;
            if (tot && vol > tot) {
                return { kind: 'done', unit: 'vol', season: 0, number: tot, total: tot, pkey: '', label: 'Al día' };
            }
            return { kind: 'next', unit: 'vol', season: 0, number: vol, total: tot, pkey: 'vol:' + vol, label: 'Vol. ' + vol + (tot ? ' de ' + tot : '') };
        }
        // La ficha marca manga y novelas por volumen: "Empezar" = volumen 1.
        return { kind: 'start', unit: 'vol', season: 0, number: 1, total: tot, pkey: 'vol:1', label: 'Empezar' };
    }

    // Texto corto del paso, igual en todas las pantallas.
    function stepText(step) {
        if (!step) return '';
        if (step.kind === 'start') return 'Empezar';
        if (step.kind === 'done') return 'Al día';
        return 'Sigue: ' + step.label;
    }

    // ─────────────────────────────────────────────────────────────
    // Cuánto lleva marcado
    // ─────────────────────────────────────────────────────────────
    var UNIT_NAMES = { ep: 'episodios', cap: 'capítulos', vol: 'volúmenes' };

    function resumen(category, pkeys, total) {
        var cat = normCat(category);
        var keys = Array.isArray(pkeys) ? pkeys.map(String) : [];
        var tot = totalOk(total);
        var unit, count;
        if (cat === 'anime') {
            unit = 'ep';
            count = keys.filter(function (k) { return /^s:\d+\|ep:[1-9]\d*$/.test(k); }).length;
        } else {
            var chs = keys.filter(function (k) { return /^ch:[1-9]\d*$/.test(k); }).length;
            // Si un manga tiene capítulos y volúmenes marcados, cuentan los capítulos.
            if (chs) { unit = 'cap'; count = chs; } else {
                unit = 'vol';
                count = keys.filter(function (k) { return /^vol:[1-9]\d*$/.test(k); }).length;
            }
        }
        // El total guardado no sirve para capítulos (suele ser de volúmenes).
        var t = unit === 'cap' ? 0 : tot;
        var pct = count && t ? Math.min(100, Math.round(count / t * 100)) : 0;
        var texto = !count
            ? 'Sin progreso marcado'
            : (t ? count + ' de ' + t + ' ' + UNIT_NAMES[unit] + ' marcados' : count + ' ' + UNIT_NAMES[unit] + ' marcados');
        return { unit: unit, count: count, total: t, pct: pct, texto: texto };
    }

    // ─────────────────────────────────────────────────────────────
    // Claves locales (UserStore)
    // ─────────────────────────────────────────────────────────────
    function localKey(userId, category, itemId, step) {
        var cat = normCat(category);
        if (cat === 'anime') return 'u:' + userId + '|anime:' + itemId + '|s:' + step.season + '|ep:' + step.number;
        return 'u:' + userId + '|' + catSingular(cat) + ':' + itemId + '|' + (step.unit === 'cap' ? 'ch' : 'vol') + ':' + step.number;
    }

    // Recorre UserStore UNA vez y devuelve "<cat>:<id>" → [pkeys de Supabase].
    var LOCAL_RE = /\|(anime|manga|novela):([^|]+)\|(s:\d+\|ep:\d+|ch:\d+|vol:\d+)$/;

    function storeIndex(userId) {
        var index = new Map();
        var store = window.UserStore;
        if (!store || typeof store.keys !== 'function' || !userId) return index;
        var prefix = 'u:' + userId + '|';
        try {
            store.keys().forEach(function (key) {
                if (key.indexOf(prefix) !== 0) return;
                var m = key.match(LOCAL_RE);
                if (!m || !store.getItem(key)) return;
                var cat = m[1] === 'novela' ? 'novelas' : m[1];
                var k = cat + ':' + m[2];
                var list = index.get(k);
                if (!list) index.set(k, list = []);
                if (list.indexOf(m[3]) === -1) list.push(m[3]);
            });
        } catch (e) { console.warn('[progreso] índice local:', e); }
        return index;
    }

    // ─────────────────────────────────────────────────────────────
    // Cola de reintentos (misma que js/detalle/progress.js)
    // ─────────────────────────────────────────────────────────────
    function readQueue() {
        try { return JSON.parse(localStorage.getItem(PROGRESS_SYNC_KEY)) || []; } catch (e) { return []; }
    }

    function writeQueue(q) {
        try { localStorage.setItem(PROGRESS_SYNC_KEY, JSON.stringify(q)); return true; } catch (e) { return false; }
    }

    function localUserId() {
        var fn = typeof window.getCurrentUserIdSafe === 'function' ? window.getCurrentUserIdSafe : null;
        var uid = fn ? fn() : 'Invitado';
        return uid || 'Invitado';
    }

    // Dueño de cada op encolada: id de Supabase si hay sesión, si no el usuario local.
    function queueOwner(client) {
        try {
            var user = client && typeof client.getCurrentUserSync === 'function' ? client.getCurrentUserSync() : null;
            if (user && user.id) return String(user.id);
        } catch (e) { /* cliente roto: usuario local */ }
        var uid = localUserId();
        return uid && uid !== 'Invitado' ? String(uid) : '';
    }

    function hasSession(client) {
        if (!client) return false;
        try {
            if (typeof client.isSignedIn === 'function') return !!client.isSignedIn();
            if (typeof client.getCurrentUserSync === 'function') return !!client.getCurrentUserSync();
        } catch (e) { return false; }
        return !!queueOwner(null);
    }

    // ¿La op es de esta cuenta? Las viejas sin owner cuentan para quien tenga sesión.
    function ownsOp(op, owner) {
        return !(op && op.owner && owner && String(op.owner) !== owner);
    }

    function enqueue(op, client) {
        var q = readQueue();
        var queued = { category: op.category, itemId: op.itemId, key: op.key, value: op.value, ts: Date.now() };
        var owner = queueOwner(client);
        if (owner) queued.owner = owner;
        q.push(queued);
        return writeQueue(q);
    }

    async function drain() {
        // Si la ficha cargó su módulo de progreso, la cola la vacía él (misma lógica).
        if (window.DetalleProgress && typeof window.DetalleProgress.drain === 'function') {
            return window.DetalleProgress.drain();
        }
        var client = window.AppSupabase;
        if (!client || typeof client.setProgress !== 'function') return;
        // Sin sesión no se intenta: la cola queda intacta hasta que alguien entre.
        if (!hasSession(client)) return;
        var queue = readQueue();
        if (!queue.length) return;
        var owner = queueOwner(client);
        var remaining = [];
        for (var i = 0; i < queue.length; i++) {
            var op = queue[i];
            if (!ownsOp(op, owner)) { remaining.push(op); continue; }
            try {
                await client.setProgress({ category: op.category, itemId: op.itemId, key: op.key, value: op.value });
            } catch (e) {
                remaining.push(op);
            }
        }
        writeQueue(remaining);
    }

    // Lo que quedó pendiente de esta cuenta, como "<cat>|<id>" → [{ key, ts }].
    function pendingFor(client) {
        var owner = queueOwner(client);
        return readQueue().filter(function (op) { return op && op.value && ownsOp(op, owner); });
    }

    // ─────────────────────────────────────────────────────────────
    // "+1": misma ruta que la ficha
    // ─────────────────────────────────────────────────────────────
    // Usa AppSupabase.grantProgressXp (api/supabase-client.js), que replica la
    // regla de js/detalle/render.js; si no está, la misma ruta a mano.
    function grantXp(userId) {
        var client = window.AppSupabase;
        if (client && typeof client.grantProgressXp === 'function') return client.grantProgressXp(userId);
        if (!userId || userId === 'Invitado' || typeof window.addUserPoints !== 'function') return 0;
        var C = (window.AnimeDestiny && window.AnimeDestiny.Constants) || {};
        var xp = C.XP_PROGRESS || 2;
        window.addUserPoints(userId, xp);
        if (window.AppMissions && typeof window.AppMissions.track === 'function') window.AppMissions.track('progress');
        return xp;
    }

    function toast(kind, msg) {
        if (window.Toast && typeof window.Toast[kind] === 'function') window.Toast[kind](msg);
    }

    function unitName(step) {
        return step.unit === 'ep' ? 'Episodio' : (step.unit === 'cap' ? 'Capítulo' : 'Volumen');
    }

    // Etiqueta accesible del botón "+1" (mismo texto en portada y Mis listas).
    function plusAria(category, titulo, step) {
        var verbo = normCat(category) === 'anime' ? 'visto' : 'leído';
        var paso = step.kind === 'start' ? (step.unit === 'ep' ? 'Ep. 1' : 'Vol. 1') : step.label;
        return 'Marcar ' + paso + ' de ' + (titulo || 'este título') + ' como ' + verbo;
    }

    function plusText(category) {
        return '+1 ' + (normCat(category) === 'anime' ? 'visto' : 'leído');
    }

    /**
     * Marca el paso `step` de una obra. Primero guarda en este dispositivo
     * (la pantalla no espera a la red), después da la XP y manda a Supabase;
     * si falla, queda en la cola y avisa sin alarmar.
     * @returns {Promise<{ synced: boolean }>}
     */
    async function marcar(item, step) {
        if (!item || !step || !step.pkey) return { synced: false };
        var userId = localUserId();
        var nowIso = new Date().toISOString();
        try {
            if (window.UserStore) {
                window.UserStore.setItem(localKey(userId, item.category, item.id, step), '1');
                window.UserStore.setItem('u:' + userId + '|item:' + item.id + '|progressTs', nowIso);
            }
        } catch (e) { /* sin store: seguimos con Supabase */ }

        grantXp(userId);

        var label = unitName(step) + ' ' + step.number;
        var op = { category: normCat(item.category), itemId: item.id, key: step.pkey, value: true };
        // Invitado: la marca ya quedó en este navegador (guest-store.js) y pasa
        // a la cuenta al entrar. No se manda ni se encola: la cola se drenaría
        // en la próxima cuenta que inicie sesión.
        if (!userId || userId === 'Invitado') {
            if (typeof window.avisoInvitado === 'function') window.avisoInvitado(label + ' marcado');
            else toast('success', label + ' marcado');
            try {
                window.dispatchEvent(new CustomEvent('progress-updated', { detail: { category: op.category, itemId: item.id, key: step.pkey } }));
            } catch (e) { /* noop */ }
            return { synced: false };
        }
        var client = window.AppSupabase;
        var synced = false;
        try {
            if (!client || typeof client.setProgress !== 'function') throw new Error('Supabase no disponible');
            await drain();
            await client.setProgress(op);
            synced = true;
            toast('success', label + ' marcado');
        } catch (e) {
            console.warn('[progreso] +1:', e);
            enqueue(op, client);
            toast('warning', label + ' guardado en este dispositivo. Se sincroniza cuando vuelva la conexión.');
        }
        try {
            window.dispatchEvent(new CustomEvent('progress-updated', { detail: { category: op.category, itemId: item.id, key: step.pkey } }));
        } catch (e) { /* noop */ }
        return { synced: synced };
    }

    window.AppProgreso = {
        QUEUE_KEY: PROGRESS_SYNC_KEY,
        nextStep: nextStep,
        stepText: stepText,
        resumen: resumen,
        localKey: localKey,
        storeIndex: storeIndex,
        readQueue: readQueue,
        writeQueue: writeQueue,
        enqueue: enqueue,
        drain: drain,
        pendingFor: pendingFor,
        queueOwner: queueOwner,
        hasSession: hasSession,
        ownsOp: ownsOp,
        grantXp: grantXp,
        plusAria: plusAria,
        plusText: plusText,
        marcar: marcar
    };
})();
