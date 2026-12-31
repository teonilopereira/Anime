/**
 * streak.js — Racha diaria de días activos (window.AppStreak).
 *
 * Retención: premia volver cada día. La racha sube si el usuario estuvo
 * activo AYER o ANTEAYER (un día de gracia: faltar un día no la corta), se
 * mantiene si ya contó HOY, y se reinicia a 1 si faltó dos días o más. El
 * récord (best) nunca baja. Todo vive en localStorage por usuario (los datos de racha son
 * un contador local; no necesitan viajar al servidor para funcionar).
 *
 * No otorga EXP por sí solo: devuelve cuánto subió para que quien lo llama
 * (auth.grantDailyLoginBonus) sume el bonus con addUserPoints y evite premiar
 * dos veces. Así el motor de EXP sigue centralizado.
 *
 * La cuenta guarda la racha con su id de Supabase (auth.js y game-sync.js usan
 * user.id). Las páginas suelen pasar el nombre visible (getCurrentUserIdSafe):
 * idDeRacha() lo traduce al id de la cuenta para que lean lo mismo.
 *
 * Sin cuenta ('Invitado') la racha vive solo en este navegador y la suma el
 * reto del día (retos.js). Al entrar con una cuenta que todavía no tiene racha
 * en este aparato, la cuenta adopta la del invitado.
 *
 * Claves:
 *   ad:streak:count:<uid>  → días seguidos actuales
 *   ad:streak:best:<uid>   → récord histórico
 *   ad:streak:day:<uid>    → último día contado (YYYY-MM-DD)
 */
(function (window) {
    "use strict";

    var K_COUNT = 'ad:streak:count:';
    var K_BEST  = 'ad:streak:best:';
    var K_DAY   = 'ad:streak:day:';

    function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* lleno/bloqueado */ } }

    // Fecha local en YYYY-MM-DD. Local a propósito: la racha se siente por el
    // "día del usuario", no por UTC; con UTC alguien en América perdería la
    // racha a media tarde.
    function dayStr(date) {
        var d = date || new Date();
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function daysBetween(fromStr, toStr) {
        // Diferencia en días naturales entre dos YYYY-MM-DD, ignorando la hora.
        var a = new Date(fromStr + 'T00:00:00');
        var b = new Date(toStr + 'T00:00:00');
        if (isNaN(a) || isNaN(b)) return null;
        return Math.round((b - a) / 86400000);
    }

    function readNum(key, uid) {
        var n = Number(lsGet(key + uid));
        return Number.isFinite(n) && n > 0 ? n : 0;
    }

    var INVITADO = 'Invitado';

    // El nombre visible de la cuenta actual se traduce a su id de Supabase,
    // que es con el que auth.js guarda la racha. Otro id queda igual.
    function idDeRacha(uid) {
        var id = String(uid || '');
        if (!id || id === INVITADO) return id;
        var C = window.AppSupabase;
        var u = C && typeof C.getCurrentUserSync === 'function' ? C.getCurrentUserSync() : null;
        if (!u || !u.id || id === String(u.id)) return id;
        var nombres = [];
        if (typeof window.getCurrentUserIdSafe === 'function') nombres.push(window.getCurrentUserIdSafe());
        if (typeof window.getCurrentUserId === 'function') nombres.push(window.getCurrentUserId());
        return nombres.indexOf(id) !== -1 ? String(u.id) : id;
    }

    // Días sin actividad que se toleran sin cortar la racha.
    var GRACE_DAYS = 1;
    var MAX_GAP = GRACE_DAYS + 1; // gap 1 = ayer, gap 2 = anteayer (día de gracia)

    // Estado actual sin modificar nada. Devuelve además si la racha ya se contó
    // hoy y si está "en riesgo" para que la UI muestre el recordatorio. Con el
    // día de gracia, "en riesgo" es recién el segundo día sin actividad (gap 2):
    // si no entra hoy, mañana la racha arranca de nuevo. daysLeft dice cuántos
    // días (contando hoy) quedan para seguirla: 2 = hoy o mañana, 1 = solo hoy.
    function getStreak(uid) {
        var id = idDeRacha(uid);
        if (!id) {
            return { count: 0, best: 0, lastDay: null, countedToday: false, atRisk: false, daysLeft: 0 };
        }
        var count = readNum(K_COUNT, id);
        var best  = readNum(K_BEST, id);
        var lastDay = lsGet(K_DAY + id);
        var today = dayStr();
        var gap = lastDay ? daysBetween(lastDay, today) : null;

        // Si pasaron más días que la gracia, la racha ya está rota: se refleja
        // como 0 aunque el contador guardado siga en su último valor (se
        // normaliza al llamar a recordActivity).
        var alive = gap !== null && gap >= 0 && gap <= MAX_GAP && count > 0;
        return {
            count: alive ? count : 0,
            best: best,
            lastDay: lastDay,
            countedToday: gap === 0,
            atRisk: alive && gap === MAX_GAP,
            daysLeft: alive && gap > 0 ? MAX_GAP - gap + 1 : 0
        };
    }

    // Registra actividad de hoy y actualiza la racha. Idempotente dentro del
    // mismo día. Devuelve { count, best, incremented, isNewRecord }.
    // Una cuenta sin racha en este aparato adopta la del invitado (si sigue
    // viva) y el invitado queda en cero: así crear la cuenta no la corta.
    function adoptarInvitado(id) {
        if (id === INVITADO || lsGet(K_DAY + id)) return;
        var g = getStreak(INVITADO);
        if (!g.count) return;
        lsSet(K_COUNT + id, String(g.count));
        lsSet(K_DAY + id, g.lastDay);
        if (g.best > readNum(K_BEST, id)) lsSet(K_BEST + id, String(g.best));
        try {
            localStorage.removeItem(K_COUNT + INVITADO);
            localStorage.removeItem(K_DAY + INVITADO);
        } catch (_) { /* bloqueado */ }
    }

    function recordActivity(uid) {
        var id = idDeRacha(uid);
        if (!id) {
            return { count: 0, best: 0, incremented: false, isNewRecord: false };
        }
        adoptarInvitado(id);
        var today = dayStr();
        var lastDay = lsGet(K_DAY + id);
        var count = readNum(K_COUNT, id);
        var best  = readNum(K_BEST, id);

        var incremented = false;
        if (lastDay === today) {
            // Ya contó hoy: no tocar el contador.
            if (count < 1) count = 1;
        } else {
            var gap = lastDay ? daysBetween(lastDay, today) : null;
            if (gap !== null && gap >= 1 && gap <= MAX_GAP) {
                count = count + 1;   // día consecutivo o dentro de la gracia
            } else {
                count = 1;           // primera vez o racha rota
            }
            incremented = true;
            lsSet(K_DAY + id, today);
            lsSet(K_COUNT + id, String(count));
        }

        var isNewRecord = false;
        if (count > best) {
            best = count;
            lsSet(K_BEST + id, String(best));
            isNewRecord = true;
        }

        return { count: count, best: best, incremented: incremented, isNewRecord: isNewRecord };
    }

    // Bonus de EXP por mantener la racha: crece con los días y se topa para que
    // no se dispare. Lo consume auth.grantDailyLoginBonus.
    function bonusForStreak(count) {
        var n = Number(count) || 0;
        if (n <= 1) return 0;
        return Math.min((n - 1) * 5, 50);
    }

    window.AppStreak = Object.freeze({
        getStreak: getStreak,
        recordActivity: recordActivity,
        bonusForStreak: bonusForStreak,
        idDeRacha: idDeRacha,
        GRACE_DAYS: GRACE_DAYS,
        _dayStr: dayStr // expuesto para tests
    });
})(window);
