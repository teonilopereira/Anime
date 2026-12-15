/**
 * mascot-progress.js — Progreso de las mascotas (sin DOM).
 *
 * Lógica pura que comparten mascot.js (la mascota en pantalla) y
 * personajes.js (el selector). Va primero en js/mascot.min.js.
 *
 *   - Desbloqueo por nivel: qué personaje se abre en qué nivel de la cuenta.
 *     Nunca se le quita a nadie el que ya tiene elegido.
 *   - Último nivel conocido: mascot.js lo lee de la cuenta (states.js) en las
 *     páginas que lo tienen y lo deja acá para el selector.
 *   - Cariño (afinidad): sube con mimos, con los días juntos y ganando duelos.
 *   - Duelos: cuántos ganó, perdió o empató la mascota.
 *
 * Todo vive en localStorage de este dispositivo (como el resto de la mascota).
 * Expone window.MascotProgress.
 */
(function (window) {
    "use strict";

    // ── Almacenamiento ─────────────────────────────────────────────────────
    function lsGet(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } }
    function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* lleno o bloqueado */ } }
    function readJson(k, fallback) {
        try {
            var v = JSON.parse(lsGet(k) || "null");
            return v && typeof v === "object" ? v : fallback;
        } catch (_) { return fallback; }
    }

    var LEVEL_KEY = "ad:mascot:level";
    var BOND_KEY = "ad:mascot:bond";
    var DUEL_KEY = "ad:mascot:duels";

    function today(now) {
        var d = now || new Date();
        var m = d.getMonth() + 1, day = d.getDate();
        return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
    }

    // ── Desbloqueo por nivel ───────────────────────────────────────────────
    // Rimuru, Hikari y Luna están libres desde el primer día. El resto se abre
    // subiendo de nivel (hasta el 15, ~5.900 EXP: alcanzable sin trampas).
    var UNLOCK_LEVEL = Object.freeze({
        rimuru: 0, hikari: 0, luna: 0,
        aurora: 2, marea: 3, kitsune: 4, nix: 5, corvina: 6,
        ichigo: 7, vampi: 8, escarlata: 9, kurenai: 10, kazuha: 11,
        diablilla: 12, infernal: 13, valkiria: 14, kenpachi: 15
    });

    function unlockLevel(id) {
        var n = UNLOCK_LEVEL[id];
        return typeof n === "number" ? n : 0;
    }

    // Nivel guardado del usuario con sesión ({ u, lv }). Invitado: 0.
    function knownLevel(userId) {
        if (!userId || userId === "Invitado") return 0;
        var s = readJson(LEVEL_KEY, null);
        if (!s || s.u !== String(userId)) return 0;
        var lv = Number(s.lv);
        return Number.isFinite(lv) && lv > 0 ? Math.floor(lv) : 0;
    }

    // Guarda el nivel (nunca baja para el mismo usuario). Devuelve la lista de
    // ids que se abrieron con esta subida, para que la mascota lo anuncie.
    function rememberLevel(userId, level) {
        if (!userId || userId === "Invitado") return [];
        var lv = Math.floor(Number(level) || 0);
        if (lv <= 0) return [];
        var prev = knownLevel(userId);
        var hadPrev = !!readJson(LEVEL_KEY, null) && readJson(LEVEL_KEY, null).u === String(userId);
        if (lv <= prev) return [];
        lsSet(LEVEL_KEY, JSON.stringify({ u: String(userId), lv: lv }));
        // La primera vez que se conoce el nivel no se anuncia nada: no es una
        // subida, es la primera lectura.
        if (!hadPrev) return [];
        return Object.keys(UNLOCK_LEVEL).filter(function (id) {
            var need = UNLOCK_LEVEL[id];
            return need > prev && need <= lv;
        });
    }

    // ¿Puede elegir este personaje? El que ya tiene elegido siempre se puede.
    function isUnlocked(id, level, currentId) {
        if (id === currentId) return true;
        return (Number(level) || 0) >= unlockLevel(id);
    }

    // ── Cariño ─────────────────────────────────────────────────────────────
    var BOND_LEVELS = Object.freeze([
        { min: 0,   name: "Recién conocidos" },
        { min: 20,  name: "Conocidos" },
        { min: 60,  name: "Amigos" },
        { min: 150, name: "Inseparables" }
    ]);
    var PATS_PER_DAY = 8;      // mimos que suman por día y personaje
    var DAILY_VISIT = 3;       // por pasar el día juntos (una vez por día)
    var DUEL_WIN_BOND = 5;     // por ganar un duelo

    function bondLevelFor(points) {
        var p = Number(points) || 0, lv = 0;
        for (var i = 0; i < BOND_LEVELS.length; i++) if (p >= BOND_LEVELS[i].min) lv = i;
        return lv;
    }

    function bondInfo(id) {
        var all = readJson(BOND_KEY, {});
        var e = all[id] || {};
        var points = Math.max(0, Number(e.p) || 0);
        var level = bondLevelFor(points);
        var cur = BOND_LEVELS[level];
        var next = BOND_LEVELS[level + 1] || null;
        var pct = next ? Math.round(((points - cur.min) / (next.min - cur.min)) * 100) : 100;
        return {
            id: id, points: points, level: level, name: cur.name,
            max: !next, next: next ? next.min : null, pct: Math.max(0, Math.min(100, pct))
        };
    }

    // Suma cariño. kind: 'pat' | 'visit' | 'duel'. Devuelve { gained, info,
    // leveledUp } (gained = 0 si ya alcanzó el tope del día).
    function addBond(id, kind, now) {
        if (!id) return { gained: 0, info: bondInfo(id), leveledUp: false };
        var all = readJson(BOND_KEY, {});
        var e = all[id] || {};
        var d = today(now);
        if (e.d !== d) { e.d = d; e.pd = 0; }
        var before = bondLevelFor(e.p);
        var gain = 0;
        if (kind === "pat") {
            if ((Number(e.pd) || 0) < PATS_PER_DAY) { gain = 1; e.pd = (Number(e.pd) || 0) + 1; }
        } else if (kind === "visit") {
            if (e.v !== d) { gain = DAILY_VISIT; e.v = d; }
        } else if (kind === "duel") {
            gain = DUEL_WIN_BOND;
        }
        if (gain) {
            e.p = (Number(e.p) || 0) + gain;
            all[id] = e;
            lsSet(BOND_KEY, JSON.stringify(all));
        }
        var info = bondInfo(id);
        return { gained: gain, info: info, leveledUp: info.level > before };
    }

    // Mayor nivel de cariño con cualquier personaje (para logros).
    function bestBondLevel() {
        var all = readJson(BOND_KEY, {});
        var best = 0;
        Object.keys(all).forEach(function (id) { best = Math.max(best, bondLevelFor(all[id] && all[id].p)); });
        return best;
    }

    // ── Duelos ─────────────────────────────────────────────────────────────
    var DUEL_HP = 100;

    // Ganador cuando se acaba el tiempo: el que tenga más vida. Igualdad: empate.
    function duelWinner(mascotHp, rivalHp) {
        var m = Number(mascotHp) || 0, r = Number(rivalHp) || 0;
        if (m <= 0 && r <= 0) return "draw";
        if (r <= 0) return "mascot";
        if (m <= 0) return "rival";
        if (m === r) return "draw";
        return m > r ? "mascot" : "rival";
    }

    function duelStats() {
        var s = readJson(DUEL_KEY, {});
        return { won: Number(s.won) || 0, lost: Number(s.lost) || 0, draw: Number(s.draw) || 0 };
    }

    // result: 'mascot' | 'rival' | 'draw'.
    function recordDuel(result) {
        var s = duelStats();
        if (result === "mascot") s.won++;
        else if (result === "rival") s.lost++;
        else s.draw++;
        lsSet(DUEL_KEY, JSON.stringify(s));
        return s;
    }

    window.MascotProgress = Object.freeze({
        UNLOCK_LEVEL: UNLOCK_LEVEL,
        BOND_LEVELS: BOND_LEVELS,
        DUEL_HP: DUEL_HP,
        unlockLevel: unlockLevel,
        knownLevel: knownLevel,
        rememberLevel: rememberLevel,
        isUnlocked: isUnlocked,
        bondInfo: bondInfo,
        addBond: addBond,
        bestBondLevel: bestBondLevel,
        duelWinner: duelWinner,
        duelStats: duelStats,
        recordDuel: recordDuel
    });
})(window);
