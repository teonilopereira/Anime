// ==========================================
// catalog/states.js
// SISTEMA DE FAVORITOS, VISTOS Y SINCRONIZACIÓN
// ==========================================

(function (window) {
    "use strict";

    // Traducción con fallback al español si i18n aún no cargó.
    function stTr(key, fallback, args) {
        if (window.AppI18n && typeof window.AppI18n.t === 'function') {
            const out = window.AppI18n.t(key, args);
            if (out && out.charAt(0) !== '[') return out;
        }
        return fallback;
    }

    const SYNC_QUEUE_KEY = "syncQueue";

    function getSyncQueue() {
        try { return JSON.parse(localStorage.getItem(SYNC_QUEUE_KEY)) || []; }
        catch (e) { console.warn('getSyncQueue: corrupt data, resetting:', e); return []; }
    }

    function saveSyncQueue(queue) {
        localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
    }

    function enqueueSync(op) {
        const queue = getSyncQueue();
        queue.push({ ...op, ts: Date.now() });
        saveSyncQueue(queue);
    }

    // ─── Métricas locales de sincronización ──────────────────────────
    // Solo contadores en este navegador (sin user_id, sin mensajes de error):
    // { ok, fail, retry, lastCode, lastAt }. ok/fail cuentan intentos de
    // guardado directos y desde la cola; retry cuenta operaciones de la cola
    // reintentadas. lastCode/lastAt describen el último fallo.
    const SYNC_METRICS_KEY = "ad:metrics:sync";

    function emptySyncMetrics() {
        return { ok: 0, fail: 0, retry: 0, lastCode: "", lastAt: 0 };
    }

    function getSyncMetrics() {
        const base = emptySyncMetrics();
        try {
            const raw = JSON.parse(localStorage.getItem(SYNC_METRICS_KEY));
            if (!raw || typeof raw !== "object") return base;
            for (const k of ["ok", "fail", "retry", "lastAt"]) {
                const n = Number(raw[k]);
                base[k] = Number.isFinite(n) && n >= 0 ? n : 0;
            }
            base.lastCode = typeof raw.lastCode === "string" ? raw.lastCode.slice(0, 32) : "";
        } catch (e) { /* datos corruptos: se arranca de cero */ }
        return base;
    }

    // Código corto y no identificable: status HTTP, código PostgREST/Postgres
    // o una categoría genérica. Nunca el mensaje (puede traer datos).
    function syncErrorCode(error) {
        if (!error) return "unknown";
        if (Number.isInteger(error.status) && error.status > 0) return String(error.status);
        const code = String(error.code || "");
        if (/^[A-Za-z0-9_]{1,16}$/.test(code)) return code;
        if (error.name === "TypeError") return "network";
        if (isSessionExpired(error)) return "session";
        return "unknown";
    }

    function recordSyncMetric(kind, error) {
        try {
            const m = getSyncMetrics();
            if (kind === "ok") m.ok += 1;
            else if (kind === "retry") m.retry += 1;
            else if (kind === "fail") {
                m.fail += 1;
                m.lastCode = syncErrorCode(error);
                m.lastAt = Date.now();
            }
            localStorage.setItem(SYNC_METRICS_KEY, JSON.stringify(m));
        } catch (e) { /* localStorage lleno o bloqueado: la métrica no es crítica */ }
    }

    async function drainSyncQueue() {
        const client = window.AppSupabase;
        if (!client?.isSignedIn?.()) return;
        const queue = getSyncQueue();
        if (!queue.length) return;
        const remaining = [];
        for (const op of queue) {
            recordSyncMetric("retry");
            try {
                if (op.type === "item_state") {
                    await client.saveItemState(op.payload);
                } else if (op.type === "experience") {
                    await client.addExperience(op.payload.delta);
                }
                recordSyncMetric("ok");
            } catch (error) {
                recordSyncMetric("fail", error);
                if (isSessionExpired(error)) showSyncToast(stTr('toast.session.pending', 'Sesión expirada. Los cambios pendientes se reintentarán automáticamente.'), 'session-expired');
                remaining.push(op);
            }
        }
        saveSyncQueue(remaining);
    }

    function isSessionExpired(error) {
        return error?.status === 401
            || String(error?.message || '').toLowerCase().includes('expir')
            || String(error?.message || '').toLowerCase().includes('jwt')
            || String(error?.code || '').toLowerCase().includes('pgrst301');
    }

    function syncItemStateToSupabase(category, itemId, fav, viewed, meta = {}, watchStatus) {
        const client = window.AppSupabase;
        const payload = { category, itemId, fav, viewed, meta };
        if (watchStatus !== undefined) payload.watchStatus = watchStatus;
        if (!client?.saveItemState) {
            enqueueSync({ type: "item_state", payload });
            return;
        }
        client.saveItemState(payload).then(() => recordSyncMetric("ok"), (error) => {
            recordSyncMetric("fail", error);
            if (isSessionExpired(error)) showSyncToast(stTr('toast.session.progress', 'Sesión expirada. Tu progreso se guardó y se sincronizará al reconectar.'), 'session-expired');
            console.warn('No se pudo sincronizar estado a Supabase:', error);
            enqueueSync({ type: "item_state", payload });
        });
    }

    // ─── Estados de seguimiento (viendo / pendiente / pausado / abandonado) ──
    const WATCH_STATUSES = ['viendo', 'pendiente', 'pausado', 'abandonado'];
    // Etiquetas de seguimiento resueltas por i18n en el momento de usarse
    // (reutilizan las claves card.seguimiento.* del selector de la card).
    const WATCH_STATUS_KEYS = {
        viendo: ['card.seguimiento.viendo', 'Viendo'],
        pendiente: ['card.seguimiento.pendiente', 'Pendiente'],
        pausado: ['card.seguimiento.pausado', 'En pausa'],
        abandonado: ['card.seguimiento.abandonado', 'Abandonado']
    };
    const WATCH_STATUS_LABELS = {
        get viendo() { return stTr.apply(null, WATCH_STATUS_KEYS.viendo); },
        get pendiente() { return stTr.apply(null, WATCH_STATUS_KEYS.pendiente); },
        get pausado() { return stTr.apply(null, WATCH_STATUS_KEYS.pausado); },
        get abandonado() { return stTr.apply(null, WATCH_STATUS_KEYS.abandonado); }
    };

    function watchStatusKey(userId, itemId) {
        return `u:${userId}|item:${itemId}|wstatus`;
    }

    function getWatchStatus(userId, itemId) {
        const v = UserStore.getItem(watchStatusKey(userId, itemId)) || '';
        return WATCH_STATUSES.includes(v) ? v : '';
    }

    // status: '' para quitar. meta opcional {titulo, img, info, total, __category}.
    // opts.silent: no mostrar el toast "Estado: …" (lo usa la ficha al marcar el
    // primer episodio, que avisa el cambio dentro del toast del progreso).
    function setWatchStatus(itemId, status, meta, opts) {
        // Sin cuenta también se guarda: queda en este navegador (guest-store.js)
        // y pasa a la cuenta al entrar. syncItemStateToSupabase no manda nada
        // para el invitado.
        const userId = getCurrentUserId();
        const clean = WATCH_STATUSES.includes(status) ? status : '';
        const key = watchStatusKey(userId, itemId);
        if (clean) UserStore.setItem(key, clean);
        else UserStore.removeItem(key);
        UserStore.setItem(`u:${userId}|item:${itemId}|ts`, new Date().toISOString());

        const metaKey = `u:${userId}|itemMeta:${itemId}`;
        const fav = !!UserStore.getItem(statusStorageKey(userId, itemId, 'fav'));
        const viewed = !!UserStore.getItem(statusStorageKey(userId, itemId, 'viewed'));

        if (meta && meta.titulo && (clean || fav || viewed)) {
            UserStore.setItem(metaKey, JSON.stringify({
                id: String(itemId),
                titulo: String(meta.titulo).trim(),
                img: meta.img || '',
                info: meta.info || '',
                total: Number(meta.total || 0),
                __category: meta.__category || getCategoriaActual() || 'listas'
            }));
        } else if (!clean && !fav && !viewed) {
            UserStore.removeItem(metaKey);
        }

        var metaObj = {};
        try {
            var metaRaw = UserStore.getItem(metaKey);
            if (metaRaw) metaObj = JSON.parse(metaRaw);
        } catch { /* meta corrupta: sync sin datos de item */ }

        syncItemStateToSupabase(
            (metaObj && metaObj.__category) || 'listas',
            String(itemId), fav, viewed, metaObj, clean
        );

        if (window.Toast && !(opts && opts.silent)) {
            if (clean && userId === 'Invitado') avisoInvitado(stTr('toast.estado', 'Estado: {label}', { label: WATCH_STATUS_LABELS[clean] }));
            else if (clean) window.Toast.success(stTr('toast.estado', 'Estado: {label}', { label: WATCH_STATUS_LABELS[clean] }));
            else window.Toast.info(stTr('toast.estado_quitado', 'Estado de seguimiento quitado'));
        }
        return clean;
    }

    function addUserPoints(userId, delta) {
        if (!userId || userId === 'Invitado') return;
        const currentPoints = getUserPoints(userId);
        const oldLevelInfo = levelFromPoints(currentPoints);

        const next = Math.max(0, currentPoints + delta);
        // Delta efectivo: clamp a 0 para que la EXP nunca baje de 0 en el server
        // (evita romper el CHECK exp >= 0 al restar EXP por desmarcar).
        const effectiveDelta = next - currentPoints;
        UserStore.setItem(pointsKey(userId), String(next));

        const newLevelInfo = levelFromPoints(next);
        if (newLevelInfo.level > oldLevelInfo.level) {
            if (window.Toast) {
                const translatedMsg = window.AppI18n
                    ? window.AppI18n.t("notification.levelup", { level: newLevelInfo.level })
                    : `¡Subiste de Nivel! 🎉 ¡Ahora eres Nivel ${newLevelInfo.level}! 🌟`;
                window.Toast.success(translatedMsg, 6000);
            }
        }

        if (effectiveDelta === 0) return; // nada real que sincronizar

        const client = window.AppSupabase;
        if (!client?.addExperience) {
            enqueueSync({ type: "experience", payload: { delta: effectiveDelta } });
            return;
        }
        client.addExperience(effectiveDelta).then(() => recordSyncMetric("ok"), (error) => {
            recordSyncMetric("fail", error);
            if (isSessionExpired(error)) showSyncToast(stTr('toast.session.exp', 'Sesión expirada. La experiencia se sincronizará al reconectar.'), 'session-expired');
            enqueueSync({ type: "experience", payload: { delta: effectiveDelta } });
        });
    }

    // ─── Toast auto-contenido para alertas de sincronización ──────────
    var _sessionToastShown = false;

    function showSyncToast(message, type) {
        if (type === 'session-expired' && _sessionToastShown) return;
        if (type === 'session-expired') _sessionToastShown = true;

        var existing = document.getElementById('_syncToast');
        if (existing) existing.remove();

        var toast = document.createElement('div');
        toast.id = '_syncToast';
        toast.className = 'sync-toast';
        toast.textContent = message;
        document.body.appendChild(toast);

        requestAnimationFrame(function () {
            toast.classList.add('is-visible');
        });

        setTimeout(function () {
            toast.classList.remove('is-visible');
            setTimeout(function () { toast.remove(); }, 300);
        }, 5000);
    }

    function getCategoriaActual() {
        const pathName = String(window.location.pathname || '').toLowerCase();
        if (pathName.includes('manga.html')) return 'manga';
        if (pathName.includes('anime.html')) return 'anime';
        if (pathName.includes('novelas.html')) return 'novelas';
        const fromBody = document.body.getAttribute('data-page');
        return fromBody ? String(fromBody) : '';
    }

    function statusStorageKey(userId, itemId, type) {
        return `u:${userId}|item:${itemId}|${type}`;
    }

    function pointsKey(userId) {
        return `u:${userId}|points`;
    }

    function getUserPoints(userId) {
        const n = Number(UserStore.getItem(pointsKey(userId)) || '0');
        return Number.isFinite(n) ? n : 0;
    }

    function levelFromPoints(points) {
        const p = Number(points) || 0;
        const maxLevel = AnimeDestiny.Constants.XP_MAX_LEVEL || 50;
        let level = 1;
        let need = AnimeDestiny.Constants.XP_BASE || 100;
        let remaining = p;
        // Se corta al llegar al nivel máximo ANTES de subir, para no devolver un
        // nivel por encima del tope ni un "next" desalineado con el nivel real.
        while (remaining >= need && level < maxLevel) {
            remaining -= need;
            level += 1;
            need = Math.floor(need * (AnimeDestiny.Constants.XP_MULTIPLIER || 1.2));
        }
        const atMax = level >= maxLevel;
        return { level, current: remaining, next: need, atMax };
    }

    // Cuánta EXP hace falta para pasar del nivel `level` al siguiente.
    // Sigue la misma progresión que levelFromPoints (base ×1.2 por nivel).
    function needForLevel(level) {
        const base = AnimeDestiny.Constants.XP_BASE || 100;
        const mult = AnimeDestiny.Constants.XP_MULTIPLIER || 1.2;
        let need = base;
        for (let l = 1; l < level; l++) need = Math.floor(need * mult);
        return need;
    }

    // Nivel "de verdad" del usuario para la UI.
    // El servidor (add_user_exp) es la fuente de autoridad: guarda level y exp por
    // SEPARADO, donde exp es solo el sobrante dentro del nivel actual (ya se le
    // restó lo consumido al subir). Al sincronizar, ese sobrante queda en `points`,
    // así que levelFromPoints(points) daría ≈ nivel 1 para un usuario avanzado.
    // Por eso, si hay un nivel guardado (u:<id>|level) mayor al derivado del
    // sobrante, mandan el nivel guardado y el sobrante como progreso del nivel.
    function resolveUserLevel(userId) {
        const maxLevel = AnimeDestiny.Constants.XP_MAX_LEVEL || 50;
        const points = getUserPoints(userId);
        const lv = levelFromPoints(points);
        const storedLevel = Number(UserStore.getItem(`u:${userId}|level`) || '0');
        if (Number.isFinite(storedLevel) && storedLevel > lv.level) {
            const level = Math.min(storedLevel, maxLevel);
            const next = needForLevel(level);
            const current = Math.max(0, Math.min(points, next));
            return { level, current, next, atMax: level >= maxLevel, points };
        }
        return { level: lv.level, current: lv.current, next: lv.next, atMax: lv.atMax, points };
    }

    function countKeysWithPrefix(prefix) {
        try {
            let count = 0;
            const keys = UserStore.keys();
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!k) continue;
                if (k.startsWith(prefix) && UserStore.getItem(k)) count++;
            }
            return count;
        } catch (e) {
            console.warn('countKeysWithPrefix failed:', e);
            return 0;
        }
    }

    function countUserStatesBoth(userId) {
        if (!userId || userId === 'Invitado') return { fav: 0, viewed: 0 };
        let fav = 0, viewed = 0;
        const prefix = `u:${userId}|item:`;
        try {
            const keys = UserStore.keys();
            for (let i = 0; i < keys.length; i++) {
                const key = keys[i];
                if (!key || !key.startsWith(prefix) || !UserStore.getItem(key)) continue;
                if (key.endsWith('|fav'))         fav++;
                else if (key.endsWith('|viewed')) viewed++;
            }
        } catch (e) { console.warn('countUserStatesBoth failed:', e); }
        return { fav, viewed };
    }

    function getPreference(key, fallback = false) {
        try {
            const value = localStorage.getItem(key);
            if (value === null) return fallback;
            return value === 'true';
        } catch {
            return fallback;
        }
    }

    function applyUserPreferences() {
        if (typeof document === 'undefined' || !document.body) return;
        document.body.classList.toggle('compact-cards', getPreference('pref:compactCards', false));
        document.body.classList.toggle('reduce-motion', getPreference('pref:reduceMotion', false));
    }

    function getPreferenceValue(key, fallback = '') {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : value;
        } catch {
            return fallback;
        }
    }

    function clearInlineBackgroundStyle(body) {
        body.style.removeProperty('background');
        body.style.removeProperty('background-image');
        body.style.removeProperty('background-color');
        body.style.removeProperty('background-repeat');
        body.style.removeProperty('background-size');
        body.style.removeProperty('background-position');
        body.style.removeProperty('background-attachment');
    }

    function applyBackgroundPreference() {
        if (typeof document === 'undefined' || !document.body) return;
        const body = document.body;
        const mode = getPreferenceValue('pref:bgMode', 'default');
        clearInlineBackgroundStyle(body);

        if (mode === 'color') {
            const color = getPreferenceValue('pref:bgColor', '#2b0a55');
            body.style.background = `linear-gradient(180deg, #000000 0%, ${color} 100%)`;
            body.style.backgroundAttachment = 'fixed';
        } else if (mode === 'image') {
            const imageUrl = getPreferenceValue('pref:bgImage', '');
            if (imageUrl) {
                body.style.backgroundImage = `linear-gradient(rgba(0, 0, 0, 0.62), rgba(0, 0, 0, 0.76)), url("${safeUrl(imageUrl) || ''}")`;
                body.style.backgroundSize = 'cover';
                body.style.backgroundPosition = 'center center';
                body.style.backgroundRepeat = 'no-repeat';
                body.style.backgroundAttachment = 'fixed';
            }
        }
    }

    function buildSearchIndexForItem(category, item) {
        const parts = [
            item?.titulo,
            item?.info,
            item?.status,
            item?.demografia
        ];

        // Aca habia otra llamada a `obtenerDetalleItem` con el mismo problema:
        // devuelve una Promise, `if (detail)` daba siempre true, y todos los
        // campos que se empujaban (estudio, editor, resumen, temporadas...) eran
        // undefined y terminaban descartados por el filter(Boolean) de abajo.
        // O sea: no aportaba ni un caracter al indice y costaba una request por
        // item. El indice de los catalogos de API ya se arma en cards.js con los
        // datos que la propia respuesta trae.

        return parts
            .filter(Boolean)
            .map((value) => String(value).toLowerCase())
            .join(' ');
    }

    // Ojo con `obtenerDetalleItem`: devuelve una Promise (pega a AniList por id),
    // y aca se la usaba como si fuera un objeto plano. `det?.volumenes` sobre una
    // Promise es undefined, con lo cual el total siempre daba 0 y la funcion
    // retornaba 0 sin mirar nada — pero igual gastaba UNA request por card.
    // En un catalogo de manga eso eran ~40 requests de mas por carga, y el
    // presupuesto de AniList es de 30 por minuto: alcanzaba para agotarlo solo.
    //
    // El total real ya viaja en el atributo data-total de la card, que es lo que
    // resolveCatalogProgress consulta antes de caer aca. Si no hay total, no hay
    // porcentaje posible: se devuelve null y el llamador muestra la card
    // alternativa (mismo resultado visual que antes, sin peticiones).
    function getProgressPercentForItem(userId, category, itemId) {
        try {
            const viewed = !!UserStore.getItem(statusStorageKey(userId, itemId, 'viewed'));
            if (viewed) return 100;
        } catch (e) {
            console.warn('getProgressPercentForItem failed:', e);
        }
        return null;
    }

    function updateCardProgressIndicators() {
        const mainContainer = document.getElementById('main-content');
        if (!mainContainer) return;
        const category = document.body.getAttribute('data-page') || '';
        const userId = getCurrentUserId();
        const cards = mainContainer.querySelectorAll('.card-container[data-item-id]');

        cards.forEach((card) => {
            try {
            const itemId = card.getAttribute('data-item-id');
            if (!itemId) return;
            const progressBox = card.querySelector('[data-progress]');
            if (!progressBox) return;

            const meta = resolveCatalogProgress(userId, String(category), String(itemId), card);

            if (!meta.show) {
                progressBox.style.display = 'none';
                return;
            }

            const dataTotal = Number(progressBox.getAttribute('data-total') || 0);
            if (dataTotal === 0) {
                // Caso: Progreso Libre (safeTotal === 0)
                const noProgCard = progressBox.querySelector('.card-back-no-progress-card');
                const viewedFooter = progressBox.querySelector('[data-viewed-footer]');
                if (meta.pct === 100) {
                    if (noProgCard) noProgCard.style.display = 'none';
                    if (viewedFooter) viewedFooter.style.display = '';
                } else {
                    if (noProgCard) noProgCard.style.display = '';
                    if (viewedFooter) viewedFooter.style.display = 'none';
                }
            } else {
                // Caso normal con barra de progreso
                const fillEl = progressBox.querySelector('.card-back-progress-fill');
                const pctEl = progressBox.querySelector('[data-pct-text]');
                const pctOnlyEl = progressBox.querySelector('[data-pct-only]');
                const metaEl = progressBox.querySelector('[data-meta-text]');

                if (fillEl) fillEl.style.width = `${meta.pct}%`;
                if (pctEl) pctEl.textContent = stTr('card.pct_visto', `${meta.pct}% VISTO`, { pct: meta.pct });
                if (pctOnlyEl) pctOnlyEl.textContent = `${meta.pct}%`;
                if (metaEl) {
                    const pr = progressBox.getAttribute('data-prefix') || 'EP';
                    metaEl.textContent = meta.total
                        ? `${pr} ${meta.watched}/${meta.total}`
                        : `${meta.pct}%`;
                }
            }

            progressBox.style.display = '';
            } catch (e) {
                console.warn('updateCardProgressIndicators: card failed:', e);
            }
        });
    }

    // Primera marca sin cuenta en esta sesión: se avisa que queda guardada en
    // el navegador y que con una cuenta se ve en cualquier dispositivo. Las
    // siguientes solo confirman la acción.
    let _avisoInvitadoMostrado = false;
    function avisoInvitado(texto) {
        if (!window.Toast) return;
        if (_avisoInvitadoMostrado) { window.Toast.success(texto); return; }
        _avisoInvitadoMostrado = true;
        window.Toast.success(texto + '. Queda guardado en este navegador; con una cuenta gratis lo ves en todos tus dispositivos.', 6000);
    }
    window.avisoInvitado = avisoInvitado;

    function toggleStatus(btn, type, itemId) {
        // Sin cuenta: se marca igual y queda en este navegador (guest-store.js),
        // sin EXP (addUserPoints no hace nada para el invitado) ni servidor.
        const userId = getCurrentUserId();
        const invitado = userId === 'Invitado';

        const storageKey = statusStorageKey(userId, itemId, type);

        const xp = type === 'viewed'
            ? (AnimeDestiny.Constants.XP_VIEWED || 10)
            : (AnimeDestiny.Constants.XP_FAV || 5);

        const enabled = !UserStore.getItem(storageKey);
        if (enabled) {
            UserStore.setItem(storageKey, '1');
            if (typeof window._invalidateProgressIndex === 'function') window._invalidateProgressIndex();
            addUserPoints(userId, xp);
            if (window.AppMissions) window.AppMissions.track(type === 'fav' ? 'fav' : 'viewed');
            if (window.Toast && invitado) {
                avisoInvitado(type === 'fav' ? 'Agregado a Favoritos' : 'Marcado como Visto');
            } else if (window.Toast) {
                if (type === 'fav') window.Toast.success(stTr('toast.fav_add', `¡Agregado a Favoritos! ❤️ (+${xp} EXP)`, { xp: xp }));
                if (type === 'viewed') window.Toast.success(stTr('toast.visto_add', `¡Marcado como Visto! 👁️ (+${xp} EXP)`, { xp: xp }));
            }
        } else {
            UserStore.removeItem(storageKey);
            addUserPoints(userId, -xp);
            if (window.Toast && invitado) {
                window.Toast.info(type === 'fav' ? 'Quitado de Favoritos' : 'Marcado como no visto');
            } else if (window.Toast) {
                if (type === 'fav') window.Toast.info(stTr('toast.fav_remove', `Quitado de Favoritos (-${xp} EXP)`, { xp: xp }));
                if (type === 'viewed') window.Toast.info(stTr('toast.visto_remove', `Marcado como no visto (-${xp} EXP)`, { xp: xp }));
            }
        }

        btn.classList.toggle('active', enabled);
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');

        UserStore.setItem(`u:${userId}|item:${itemId}|ts`, new Date().toISOString());

        const card = btn.closest('.card-container') || btn.closest('[data-item-id]');

        const metaKey = `u:${userId}|itemMeta:${itemId}`;

        if (card) {
            const fav = !!UserStore.getItem(statusStorageKey(userId, itemId, 'fav'));
            const viewed = !!UserStore.getItem(statusStorageKey(userId, itemId, 'viewed'));
            const wstatus = getWatchStatus(userId, itemId);
            const category = card.getAttribute('data-category') || getCategoriaActual() || '';
            const img = card.getAttribute('data-img') || card.querySelector('img')?.getAttribute('src') || '';
            const titulo = card.getAttribute('data-title') || card.querySelector('.catalog-card-title, .card-back-title')?.textContent || itemId;
            const info = card.getAttribute('data-genres') || card.getAttribute('data-search-index') || '';

            if (fav || viewed || wstatus) {
                var total = card.getAttribute('data-total') || '0';
                var finalCat = String(category);
                if (!finalCat) finalCat = 'listas';
                UserStore.setItem(metaKey, JSON.stringify({
                    id: String(itemId),
                    titulo: String(titulo).trim(),
                    img,
                    info,
                    total: Number(total),
                    __category: finalCat
                }));
            } else {
                UserStore.removeItem(metaKey);
            }
        }

        var metaRaw = UserStore.getItem(metaKey);
        var metaObj = {};
        try { if (metaRaw) metaObj = JSON.parse(metaRaw); } catch { console.warn('Invalid meta JSON for', metaKey); }

        var syncCat = (metaObj && metaObj.__category) || 'listas';
        syncItemStateToSupabase(
            syncCat,
            String(itemId),
            !!UserStore.getItem(statusStorageKey(userId, itemId, 'fav')),
            !!UserStore.getItem(statusStorageKey(userId, itemId, 'viewed')),
            metaObj,
            getWatchStatus(userId, itemId)
        );

        updateCardProgressIndicators();
    }

    function applyRemoteStateToCards(cards, userId) {
        if (!cards || !cards.length) return;
        const favSet = new Set();
        const viewedSet = new Set();
        const prefix = `u:${userId}|item:`;
        try {
            const keys = UserStore.keys();
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!k || !k.startsWith(prefix) || !UserStore.getItem(k)) continue;
                if (k.endsWith('|fav'))         favSet.add(k.slice(prefix.length, k.length - 4));
                else if (k.endsWith('|viewed')) viewedSet.add(k.slice(prefix.length, k.length - 7));
            }
        } catch (e) { console.warn('applyRemoteStateToCards scan failed:', e); }
        cards.forEach(card => {
            const itemId = card.getAttribute('data-item-id');
            if (!itemId) return;
            const isFav    = favSet.has(itemId);
            const isViewed = viewedSet.has(itemId);
            const favBtn     = card.querySelector('.fav-btn');
            const viewedBtn  = card.querySelector('.viewed-btn');
            if (favBtn)    { favBtn.classList.toggle('active', isFav); favBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false'); }
            if (viewedBtn) { viewedBtn.classList.toggle('active', isViewed); viewedBtn.setAttribute('aria-pressed', isViewed ? 'true' : 'false'); }
        });
        updateCardProgressIndicators();
    }

    function syncStatesFromSupabase(category, userId, cards) {
        const client = window.AppSupabase;
        if (!client?.loadItemStates || !client?.isSignedIn?.()) return;
        const validCategories = ['anime', 'manga', 'novelas'];
        const filter = validCategories.includes(category) ? category : '';
        client.loadItemStates(filter).then((states) => {
            if (!Array.isArray(states)) return;
            states.forEach((state) => {
                const key = state.item_id;
                if (!key) return;
                if (state.fav)    UserStore.setItem(statusStorageKey(userId, key, 'fav'), '1');
                if (state.viewed) UserStore.setItem(statusStorageKey(userId, key, 'viewed'), '1');
                if (state.watch_status && WATCH_STATUSES.includes(state.watch_status)) {
                    UserStore.setItem(watchStatusKey(userId, key), state.watch_status);
                }
            });
            applyRemoteStateToCards(cards, userId);
        }).catch((error) => {
            console.warn('No se pudo cargar estados desde Supabase:', error);
        });
    }

    function cargarEstadosBotones() {
        const userId = getCurrentUserId();
        const cards = document.querySelectorAll('[data-item-id]');
        if (!cards.length) return;

        const favSet = new Set();
        const viewedSet = new Set();
        const prefix = `u:${userId}|item:`;
        try {
            const keys = UserStore.keys();
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!k || !k.startsWith(prefix)) continue;
                const val = UserStore.getItem(k);
                if (!val) continue;
                if (k.endsWith('|fav'))    favSet.add(k.slice(prefix.length, k.length - 4));
                if (k.endsWith('|viewed')) viewedSet.add(k.slice(prefix.length, k.length - 7));
            }
        } catch (e) { console.warn('cargarEstadosBotones scan failed:', e); }

        cards.forEach(card => {
            const itemId = card.getAttribute('data-item-id');
            if (!itemId) return;

            const isFav    = favSet.has(itemId);
            const isViewed = viewedSet.has(itemId);

            const favBtn  = card.querySelector('.fav-btn');
            const viewedBtn = card.querySelector('.viewed-btn');
            if (favBtn)    { favBtn.classList.toggle('active', isFav); favBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false'); }
            if (viewedBtn) { viewedBtn.classList.toggle('active', isViewed); viewedBtn.setAttribute('aria-pressed', isViewed ? 'true' : 'false'); }

            const statusSel = card.querySelector('.watch-status-select');
            if (statusSel) statusSel.value = getWatchStatus(userId, itemId);
        });

        updateCardProgressIndicators();
        syncStatesFromSupabase(getCategoriaActual(), userId, cards);
    }

    // ─── Inicializar cola de reintentos ─────────────────────────────────
    (function initSyncQueue() {
        drainSyncQueue();
        window.addEventListener("supabase-auth-changed", () => {
            if (window.AppSupabase?.isSignedIn?.()) {
                drainSyncQueue();
            }
        });
        window.addEventListener("online", drainSyncQueue);
    })();

    // ─── Aplicar preferencias de usuario al cargar ──────────────────────
    document.addEventListener('DOMContentLoaded', function () {
        applyUserPreferences();
        applyBackgroundPreference();
    });

    window.addEventListener('pageshow', function (e) {
        if (e.persisted) cargarEstadosBotones();
    });

    window.addEventListener('storage', function (e) {
        if (e.key && e.key.startsWith('u:')) cargarEstadosBotones();
    });

    // ─── Event delegation para acciones de catálogo ─────────────────────
    (function initCatalogDelegation() {
        document.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-action]');
            if (!btn) return;
            var itemId = btn.getAttribute('data-item-id');
            var action = btn.getAttribute('data-action');
            if (!itemId || !action) return;
            toggleStatus(btn, action, itemId);
        });

        // Select de estado de seguimiento en el dorso de las cards
        document.addEventListener('change', function (e) {
            var sel = e.target;
            if (!sel || !sel.classList || !sel.classList.contains('watch-status-select')) return;
            var itemId = sel.getAttribute('data-item-id');
            if (!itemId) return;
            // parentElement: el select también tiene data-item-id y closest lo matchearía
            var card = sel.parentElement ? sel.parentElement.closest('[data-item-id]') : null;
            var meta = card ? {
                titulo: card.getAttribute('data-title') || card.querySelector('.catalog-card-title, .card-back-title')?.textContent || itemId,
                img: card.querySelector('img')?.getAttribute('src') || '',
                info: card.getAttribute('data-genres') || '',
                total: card.getAttribute('data-total') || 0,
                __category: card.getAttribute('data-category') || getCategoriaActual() || ''
            } : null;
            var applied = setWatchStatus(itemId, sel.value, meta);
            if (applied !== sel.value) sel.value = applied;
        });
    })();

    // Exports
    window.addUserPoints = addUserPoints;
    window.cargarEstadosBotones = cargarEstadosBotones;
    window.getProgressPercentForItem = getProgressPercentForItem;
    window.buildSearchIndexForItem = buildSearchIndexForItem;
    window.getCategoriaActual = getCategoriaActual;
    window.statusStorageKey = statusStorageKey;
    window.syncItemStateToSupabase = syncItemStateToSupabase;
    window.getUserPoints = getUserPoints;
    window.levelFromPoints = levelFromPoints;
    window.needForLevel = needForLevel;
    window.resolveUserLevel = resolveUserLevel;
    window.pointsKey = pointsKey;
    window.setWatchStatus = setWatchStatus;
    window.getWatchStatus = getWatchStatus;
    window.WATCH_STATUSES = WATCH_STATUSES;
    window.WATCH_STATUS_LABELS = WATCH_STATUS_LABELS;
    // Contadores locales de sincronización (ver recordSyncMetric) y tamaño de
    // la cola pendiente, para mostrarlos en configuración o depurar.
    window.AppSyncMetrics = Object.freeze({
        get: getSyncMetrics,
        pending: () => getSyncQueue().length,
        reset: () => { try { localStorage.removeItem(SYNC_METRICS_KEY); } catch (e) { /* sin storage */ } },
        drain: drainSyncQueue
    });

})(window);
