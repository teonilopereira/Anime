/**
 * guest-store.js — Lo que marca alguien sin cuenta queda guardado en este
 * navegador (window.GuestStore).
 *
 * Antes, sin cuenta no se guardaba nada: tocar "Visto", "Viendo" o un
 * episodio pedía iniciar sesión. Ahora el invitado marca igual que alguien con
 * cuenta y se guarda acá. UserStore (en memoria) sigue siendo la fuente que
 * leen las cards, la ficha y Mis listas: este módulo solo copia a localStorage
 * las claves del invitado (`u:Invitado|…`) y las devuelve a UserStore al cargar
 * la página.
 *
 * Al iniciar sesión, pasa todo a la cuenta (migrar): estados de cada título
 * (favorito, visto, seguimiento) sin pisar lo que la cuenta ya tenía, y las
 * marcas de episodios y tomos. Si algo falla, lo que no subió queda guardado
 * para el próximo intento.
 *
 * Sin cuenta no se suma EXP ni se manda nada al servidor.
 */
(function (window) {
    'use strict';

    var GUEST = 'Invitado';
    var PREFIX = 'u:' + GUEST + '|';
    var LS_KEY = 'mirudoku:invitado:v1';
    var LOCK_KEY = 'mirudoku:invitado:migrando';
    var LOCK_MS = 2 * 60 * 1000;

    function storage() {
        try { return window.localStorage || null; } catch (_) { return null; }
    }

    function readAll() {
        var ls = storage();
        if (!ls) return {};
        try {
            var data = JSON.parse(ls.getItem(LS_KEY) || '{}');
            return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
        } catch (_) { return {}; }
    }

    function writeAll(data) {
        var ls = storage();
        if (!ls) return;
        try {
            if (Object.keys(data).length) ls.setItem(LS_KEY, JSON.stringify(data));
            else ls.removeItem(LS_KEY);
        } catch (_) { /* cuota llena o modo privado: queda solo en memoria */ }
    }

    // ── Persistir lo que se marca ────────────────────────────────────────

    var pendiente = null;
    var cambios = {};

    function flush() {
        pendiente = null;
        var data = readAll();
        Object.keys(cambios).forEach(function (k) {
            if (cambios[k] === null) delete data[k];
            else data[k] = cambios[k];
        });
        cambios = {};
        writeAll(data);
    }

    function onStoreChange(key, value) {
        if (typeof key !== 'string' || key.indexOf(PREFIX) !== 0) return;
        cambios[key] = value === null || value === undefined ? null : String(value);
        if (!pendiente) pendiente = setTimeout(flush, 0);
    }

    function hydrate() {
        var store = window.UserStore;
        if (!store) return;
        var data = readAll();
        Object.keys(data).forEach(function (k) {
            if (k.indexOf(PREFIX) !== 0) return;
            if (store.getItem(k) === null) store.setItem(k, data[k]);
        });
    }

    // ── Leer lo guardado como títulos ────────────────────────────────────

    var CAT_PROGRESO = { anime: 'anime', manga: 'manga', novela: 'novelas' };

    /**
     * Agrupa las claves del invitado por título:
     * [{ itemId, category, fav, viewed, watchStatus, meta, progressKeys }]
     */
    function items(data) {
        data = data || readAll();
        var porId = {};
        function slot(id) {
            if (!porId[id]) porId[id] = { itemId: id, category: '', fav: false, viewed: false, watchStatus: '', meta: null, progressKeys: [] };
            return porId[id];
        }
        Object.keys(data).forEach(function (k) {
            if (k.indexOf(PREFIX) !== 0 || !data[k]) return;
            var rest = k.slice(PREFIX.length);
            var m;
            if ((m = rest.match(/^item:(.+)\|(fav|viewed|wstatus)$/))) {
                var it = slot(m[1]);
                if (m[2] === 'wstatus') it.watchStatus = String(data[k]);
                else it[m[2]] = true;
            } else if ((m = rest.match(/^itemMeta:(.+)$/))) {
                try {
                    var meta = JSON.parse(data[k]);
                    if (meta && typeof meta === 'object') {
                        var s = slot(m[1]);
                        s.meta = meta;
                        if (meta.__category && !s.category) s.category = String(meta.__category);
                    }
                } catch (_) { /* meta rota: se ignora */ }
            } else if ((m = rest.match(/^anime:(.+)\|(s:\d+\|ep:\d+)$/))) {
                var a = slot(m[1]);
                a.category = 'anime';
                a.progressKeys.push(m[2]);
            } else if ((m = rest.match(/^(manga|novela):(.+)\|(vol:\d+)$/))) {
                var v = slot(m[2]);
                v.category = CAT_PROGRESO[m[1]];
                v.progressKeys.push(m[3]);
            }
        });
        return Object.keys(porId).map(function (id) {
            var it = porId[id];
            if (!it.category || it.category === 'listas') it.category = (it.meta && it.meta.__category) || 'listas';
            return it;
        }).filter(function (it) {
            return it.fav || it.viewed || it.watchStatus || it.progressKeys.length;
        });
    }

    function hasData() {
        return items().length > 0;
    }

    // Saca del navegador y de UserStore las claves de los títulos indicados
    // (todos si no se pasa lista).
    function clear(ids) {
        var store = window.UserStore;
        var data = readAll();
        var set = ids ? new Set(ids.map(String)) : null;
        Object.keys(data).forEach(function (k) {
            if (set) {
                var id = idDeClave(k);
                if (!id || !set.has(id)) return;
            }
            delete data[k];
            if (store) store.removeItem(k);
        });
        writeAll(data);
    }

    function idDeClave(k) {
        var rest = k.slice(PREFIX.length);
        var m = rest.match(/^item:(.+)\|[a-zA-Z]+$/) || rest.match(/^itemMeta:(.+)$/)
            || rest.match(/^anime:(.+)\|s:\d+\|ep:\d+$/);
        if (m) return m[1];
        m = rest.match(/^(?:manga|novela):(.+)\|vol:\d+$/);
        return m ? m[1] : '';
    }

    // ── Pasar a la cuenta ────────────────────────────────────────────────

    function idCuenta() {
        try {
            var id = typeof window.getCurrentUserId === 'function' ? window.getCurrentUserId() : '';
            return id && id !== GUEST ? String(id) : '';
        } catch (_) { return ''; }
    }

    function conLock(fn) {
        var ls = storage();
        var ahora = Date.now();
        try {
            var previo = Number(ls && ls.getItem(LOCK_KEY));
            if (previo && ahora - previo < LOCK_MS) return Promise.resolve(null);
            if (ls) ls.setItem(LOCK_KEY, String(ahora));
        } catch (_) { /* sin storage: se sigue igual */ }
        return Promise.resolve().then(fn).then(function (r) {
            try { if (ls) ls.removeItem(LOCK_KEY); } catch (_) { /* nada */ }
            return r;
        }, function (e) {
            try { if (ls) ls.removeItem(LOCK_KEY); } catch (_) { /* nada */ }
            throw e;
        });
    }

    /**
     * Sube lo guardado sin cuenta a la cuenta con sesión. Resuelve
     * { ok, failed } (ids) o null si no había nada o no se pudo intentar.
     * Fusiona: favorito y visto quedan si estaban en cualquiera de los dos
     * lados, y el estado de seguimiento de la cuenta gana sobre el del invitado.
     */
    function migrate(client) {
        client = client || window.AppSupabase;
        if (!client || typeof client.saveItemState !== 'function') return Promise.resolve(null);
        if (typeof client.isSignedIn === 'function' && !client.isSignedIn()) return Promise.resolve(null);
        var lista = items();
        if (!lista.length) return Promise.resolve(null);

        return conLock(function () {
            var existentes = typeof client.loadItemStates === 'function'
                ? Promise.resolve(client.loadItemStates('')).catch(function () { return []; })
                : Promise.resolve([]);
            return existentes.then(function (states) {
                var porId = {};
                (Array.isArray(states) ? states : []).forEach(function (s) {
                    if (s && s.item_id != null) porId[String(s.item_id)] = s;
                });
                var ok = [];
                var failed = [];
                return lista.reduce(function (chain, it) {
                    return chain.then(function () {
                        var ex = porId[it.itemId] || {};
                        var tieneEstado = it.fav || it.viewed || it.watchStatus;
                        var paso = Promise.resolve();
                        if (tieneEstado) {
                            paso = paso.then(function () {
                                return client.saveItemState({
                                    category: it.category,
                                    itemId: it.itemId,
                                    fav: !!(ex.fav || it.fav),
                                    viewed: !!(ex.viewed || it.viewed),
                                    watchStatus: ex.watch_status || it.watchStatus || '',
                                    meta: it.meta || {}
                                });
                            });
                        }
                        if (it.progressKeys.length) {
                            paso = paso.then(function () {
                                if (typeof client.setProgressBulk === 'function') {
                                    return client.setProgressBulk({ category: it.category, itemId: it.itemId, keys: it.progressKeys });
                                }
                                return it.progressKeys.reduce(function (c, key) {
                                    return c.then(function () {
                                        return client.setProgress({ category: it.category, itemId: it.itemId, key: key, value: true });
                                    });
                                }, Promise.resolve());
                            });
                        }
                        return paso.then(function () { ok.push(it.itemId); }, function () { failed.push(it.itemId); });
                    });
                }, Promise.resolve()).then(function () {
                    copiarACuenta(ok);
                    clear(ok);
                    return { ok: ok, failed: failed };
                });
            });
        });
    }

    // Lo migrado también queda en la memoria de esta página con la clave de
    // la cuenta, para que se vea enseguida sin recargar.
    function copiarACuenta(ids) {
        var store = window.UserStore;
        var uid = idCuenta();
        if (!store || !uid || !ids.length) return;
        var set = new Set(ids.map(String));
        var data = readAll();
        Object.keys(data).forEach(function (k) {
            var id = idDeClave(k);
            if (!id || !set.has(id)) return;
            var nueva = 'u:' + uid + '|' + k.slice(PREFIX.length);
            if (store.getItem(nueva) === null) store.setItem(nueva, data[k]);
        });
    }

    function avisar(res) {
        if (!res || !res.ok.length || !window.Toast) return;
        var n = res.ok.length;
        var msg = n === 1
            ? 'Pasamos a tu cuenta el título que habías marcado sin cuenta.'
            : 'Pasamos a tu cuenta los ' + n + ' títulos que habías marcado sin cuenta.';
        if (typeof window.Toast.success === 'function') window.Toast.success(msg, 6000);
    }

    function alCambiarSesion() {
        if (!idCuenta() || !hasData()) return;
        migrate().then(function (res) {
            if (!res) return;
            avisar(res);
            try { window.dispatchEvent(new CustomEvent('guest-data-migrated', { detail: res })); } catch (_) { /* nada */ }
        }).catch(function (e) {
            console.warn('[invitado] no se pudo pasar lo guardado a la cuenta:', e);
        });
    }

    // ── Arranque ─────────────────────────────────────────────────────────

    hydrate();
    if (window.UserStore && typeof window.UserStore.subscribe === 'function') {
        window.UserStore.subscribe(onStoreChange);
    }
    window.addEventListener('supabase-auth-changed', alCambiarSesion);
    window.addEventListener('pagehide', function () { if (pendiente) { clearTimeout(pendiente); flush(); } });

    window.GuestStore = {
        PREFIX: PREFIX,
        LS_KEY: LS_KEY,
        items: function () { return items(); },
        hasData: hasData,
        clear: clear,
        migrate: migrate,
        _hydrate: hydrate,
        _flush: function () { if (pendiente) clearTimeout(pendiente); flush(); }
    };
})(window);
