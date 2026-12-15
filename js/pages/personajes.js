/*
 * personajes.js — Selector de personaje.
 *
 * Lee la lista de personajes de window.Mascot.listCharacters() (Rimuru + los de
 * window.MascotRegistry y window.CharacterRegistry), pinta una tarjeta por cada
 * uno y, al tocar, cambia el personaje activo al instante con
 * Mascot.setCharacter(). La preferencia vive en localStorage 'pref:mascotChar'
 * (lo persiste el propio mascot.js).
 *
 * Con js/ui/mascot-progress.js (en el mismo bundle): algunos personajes se
 * desbloquean por nivel de cuenta, cada uno muestra su cariño y arriba se ve
 * cuántos duelos ganó tu mascota. El nivel sale del perfil en Supabase.
 */
(function () {
    "use strict";

    function $(id) { return document.getElementById(id); }

    function toast(msg) {
        var t = $("mscToast");
        if (!t) return;
        t.textContent = msg;
        t.classList.add("show");
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
    }

    // Estilo de la miniatura según el modo del personaje.
    function paintThumb(el, c) {
        if (!c.thumb) return;
        el.style.backgroundImage = 'url("' + String(c.thumb).replace(/"/g, "%22") + '")';
        if (c.mode === "sheet") {
            // Mostrar solo la primera celda de la hoja (cols×rows).
            el.style.backgroundSize = (c.cols * 100) + "% " + (c.rows * 100) + "%";
            el.style.backgroundPosition = "0 0";
        } else {
            el.style.backgroundSize = "contain";
            el.style.backgroundPosition = "center bottom";
        }
    }

    function MP() { return window.MascotProgress || null; }
    var userId = null;     // id de la cuenta de Supabase (null = sin sesión)
    var level = 0;         // nivel de la cuenta (0 = no se sabe todavía)

    // Resumen arriba de la grilla: nivel y duelos.
    function renderSummary() {
        var el = $("mscSummary");
        var mp = MP();
        if (!el || !mp) return;
        var parts = [];
        if (userId && level > 0) parts.push("Tu nivel: " + level);
        else if (!userId) parts.push("Iniciá sesión para desbloquear más personajes subiendo de nivel.");
        var d = mp.duelStats();
        if (d.won || d.lost || d.draw) {
            parts.push("Duelos: " + d.won + " ganados, " + d.lost + " perdidos" + (d.draw ? ", " + d.draw + " empates" : ""));
        }
        el.textContent = parts.join(" · ");
        el.hidden = !parts.length;
    }

    function bondBlock(id) {
        var mp = MP();
        var info = mp.bondInfo(id);
        var wrap = document.createElement("div");
        wrap.className = "msc-bond";
        var label = document.createElement("div");
        label.className = "msc-bond-label";
        label.textContent = "❤ " + info.name;
        var bar = document.createElement("div");
        bar.className = "msc-bond-bar";
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-label", "Cariño");
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(Math.round(info.pct)));
        bar.setAttribute("aria-valuetext", info.name + (info.max ? "" : ", " + info.points + " de " + info.next));
        var fill = document.createElement("div");
        fill.className = "msc-bond-fill";
        fill.style.width = info.pct + "%";
        bar.appendChild(fill);
        wrap.appendChild(label);
        wrap.appendChild(bar);
        return wrap;
    }

    function render() {
        var grid = $("mscGrid");
        if (!grid || !window.Mascot || !window.Mascot.listCharacters) return;

        var chars = window.Mascot.listCharacters();
        var current = window.Mascot.getCharacter ? window.Mascot.getCharacter() : "rimuru";
        var mp = MP();
        grid.innerHTML = "";
        renderSummary();

        chars.forEach(function (c) {
            var card = document.createElement("button");
            card.type = "button";
            var need = mp ? mp.unlockLevel(c.id) : 0;
            var locked = mp ? !mp.isUnlocked(c.id, level, current) : false;
            card.className = "msc-card" + (c.id === current ? " is-selected" : "") + (locked ? " is-locked" : "");
            if (locked) card.setAttribute("aria-disabled", "true");
            card.setAttribute("data-id", c.id);
            card.setAttribute("aria-pressed", c.id === current ? "true" : "false");

            var badge = document.createElement("span");
            badge.className = "msc-badge";
            badge.textContent = "✓";
            badge.setAttribute("aria-hidden", "true");

            var thumb = document.createElement("div");
            thumb.className = "msc-thumb";
            paintThumb(thumb, c);

            var name = document.createElement("div");
            name.className = "msc-name";
            name.textContent = c.name;

            var anime = document.createElement("div");
            anime.className = "msc-anime";
            // Los personajes propios de Mirudoku vienen marcados como "Personaje".
            anime.textContent = c.anime === "Personaje" ? "Original" : (c.anime || "");

            card.appendChild(badge);
            card.appendChild(thumb);
            card.appendChild(name);
            card.appendChild(anime);
            if (locked) {
                var lock = document.createElement("div");
                lock.className = "msc-lock";
                lock.textContent = "🔒 Nivel " + need;
                card.appendChild(lock);
                card.setAttribute("aria-label", c.name + ", se desbloquea en el nivel " + need);
            } else if (mp) {
                card.appendChild(bondBlock(c.id));
            }

            card.addEventListener("click", function () {
                if (card.classList.contains("is-locked")) {
                    toast(userId
                        ? c.name + " se desbloquea en el nivel " + need + ". Subí con misiones y retos."
                        : "Iniciá sesión y llegá al nivel " + need + " para desbloquear a " + c.name + ".");
                    return;
                }
                choose(c);
            });
            grid.appendChild(card);
        });
    }

    function choose(c) {
        if (!window.Mascot || !window.Mascot.setCharacter) return;
        if (window.Mascot.setCharacter(c.id) !== c.id) return; // bloqueado

        // Marcar la seleccionada sin re-render (mantiene el scroll).
        var cards = document.querySelectorAll(".msc-card");
        for (var i = 0; i < cards.length; i++) {
            var sel = cards[i].getAttribute("data-id") === c.id;
            cards[i].classList.toggle("is-selected", sel);
            cards[i].setAttribute("aria-pressed", sel ? "true" : "false");
        }

        // Si la mascota está apagada, avisamos que se activa al verla.
        if (window.Mascot.isEnabled && !window.Mascot.isEnabled()) {
            toast("Elegiste a " + c.name + ". Activá la mascota en Configuración para verla.");
        } else {
            toast("¡Ahora te acompaña " + c.name + "!");
        }
    }

    // Nivel de la cuenta: primero el guardado en este dispositivo y después el
    // del perfil en Supabase (la fuente de verdad).
    function loadLevel() {
        var ready = window.AppSupabaseReady;
        if (!ready || typeof ready.then !== "function") return;
        ready.then(function (api) {
            if (!api || typeof api.getCurrentUser !== "function") return null;
            return api.getCurrentUser().then(function (user) {
                if (!user || !user.id) { userId = null; level = 0; render(); return null; }
                userId = String(user.id);
                var mp = MP();
                if (mp) level = mp.knownLevel(userId);
                render();
                if (typeof api.loadProfile !== "function") return null;
                return api.loadProfile().then(function (p) {
                    var lv = p && Number(p.level);
                    if (!lv || !mp) return;
                    mp.rememberLevel(userId, lv);
                    level = Math.max(lv, mp.knownLevel(userId));
                    render();
                });
            });
        }).catch(function () { /* sin conexión: queda el nivel guardado */ });
    }

    // mascot.js se carga con defer y puede terminar después de este script.
    function boot() {
        loadLevel();
        if (window.Mascot && window.Mascot.listCharacters) { render(); return; }
        // Reintento corto hasta que mascot.js exponga su API.
        var tries = 0;
        var iv = setInterval(function () {
            if ((window.Mascot && window.Mascot.listCharacters) || tries++ > 40) {
                clearInterval(iv);
                render();
            }
        }, 50);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();
