/*
 * Configuracion.
 *
 * Todo se guarda solo: cada control escribe su preferencia apenas cambia y
 * aplica el efecto en el momento. Antes habia siete botones de guardar, uno por
 * panel, y como algunos ajustes estaban duplicados en dos paneles el boton de
 * uno pisaba lo que acababas de guardar en el otro.
 *
 * Regla para agregar un ajuste: solo va a esta pagina si algo del resto de la
 * app lee su clave. Se quitaron pais, zona horaria, tema, historial, badges,
 * barra de progreso y correo porque se guardaban y no los leia nadie: la
 * pagina prometia cosas que no pasaban.
 */

/* ── Helpers ── */
function r(key, def = '') { try { return localStorage.getItem(key) || def; } catch { return def; } }
function w(key, val) { try { localStorage.setItem(key, String(val)); } catch (e) { console.warn('config save failed:', key, e); } }
function rb(key, def = false) { const v = r(key, null); return v === null ? def : v === 'true'; }
function $(id) { return document.getElementById(id); }

function getCurrentUserName() {
    try {
        if (window.AppSupabase && window.AppSupabase.isSignedIn()) {
            var u = window.AppSupabase.getCurrentUserSync();
            if (u) return u.user_metadata?.username || u.user_metadata?.full_name || u.user_metadata?.name || u.email?.split('@')[0] || 'Usuario';
        }
    } catch (e) { console.warn('getCurrentUserName failed:', e); }
    return 'Invitado';
}

function toast(msg, isError = false) {
    const t = $('cfgToast');
    t.textContent = msg;
    t.className = 'cfg-toast' + (isError ? ' error' : '');
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2800);
}

// Con autoguardado el toast salta en cada cambio, y tocar tres toggles seguidos
// encadenaba tres avisos. Este agrupa: el ultimo cambio pisa al anterior.
let guardadoTimer = null;
function avisarGuardado(msg) {
    clearTimeout(guardadoTimer);
    guardadoTimer = setTimeout(() => toast(msg || '✅ Guardado'), 250);
}

/* ── Preferencias booleanas ──
 * Cada entrada asocia el id del control con su clave. Agregar un toggle es
 * sumar una linea aca y el <input> en el HTML: el wiring es automatico.
 */
const TOGGLES = {
    // def false: igual que profiles.is_public en la base (013). La fuente de
    // verdad con sesión es la base; esta clave es solo el cache local.
    prefPublic:       { key: 'pref:privacidad', def: false, onOff: ['publica', 'privada'] },
    prefNsfw:         { key: 'pref:nsfw',       def: false },
    prefContenido:    { key: 'pref:contenido',  def: true,  onOff: ['personalizado', 'general'] },
    // Solo la suscripcion push. Las categorias de avisos van por AppNotifPrefs
    // (ver "Notificaciones por categoria" mas abajo); pref:notif quedo de legado.
    prefNotif:        { key: 'pref:notif:push', def: false, onOff: ['on', 'off'] },
    prefCompact:      { key: 'pref:compactCards',  def: false },
    prefReduceMotion: { key: 'pref:reduceMotion',  def: false },
    prefMascot:       { key: 'pref:mascot',     def: true,  onOff: ['on', 'off'] },
    prefRoam:         { key: 'pref:mascotRoam', def: true,  onOff: ['on', 'off'] }
};

function leerToggle(cfg) {
    if (cfg.onOff) return r(cfg.key, cfg.def ? cfg.onOff[0] : cfg.onOff[1]) === cfg.onOff[0];
    return rb(cfg.key, cfg.def);
}

function escribirToggle(cfg, checked) {
    w(cfg.key, cfg.onOff ? (checked ? cfg.onOff[0] : cfg.onOff[1]) : checked);
}

/* ── Colores de la app ── */
const COLOR_KEYS = {
    clrNeonPurple: 'pref:color:neonPurple',
    clrNavAccent:  'pref:color:navAccent',
    clrCyan:       'pref:color:cyan',
    clrDarkBg:     'pref:color:darkBg',
    clrTextMain:   'pref:color:textMain',
    clrTextMuted:  'pref:color:textMuted'
};
const COLOR_DEFAULTS = {
    clrNeonPurple: '#a855f7',
    clrNavAccent:  '#a855f7',
    clrCyan:       '#22d3ee',
    clrDarkBg:     '#0b0b12',
    clrTextMain:   '#f4f2fa',
    clrTextMuted:  '#aaa6b8'
};

function applyCustomColors() {
    var vars = {
        '--neon-purple': COLOR_KEYS.clrNeonPurple,
        '--nav-accent':  COLOR_KEYS.clrNavAccent,
        '--accent-cyan': COLOR_KEYS.clrCyan,
        '--dark-bg':     COLOR_KEYS.clrDarkBg,
        '--text-main':   COLOR_KEYS.clrTextMain,
        '--text-muted':  COLOR_KEYS.clrTextMuted
    };
    var root = document.documentElement;
    // Solo se fija inline lo que el usuario personalizo, igual que common-ui.js.
    // Poner los defaults inline pisaba el tema claro: --text-main quedaba en
    // blanco y los textos de esta pagina eran invisibles sobre fondo claro.
    for (var name in vars) {
        if (!vars.hasOwnProperty(name)) continue;
        var val = r(vars[name]);
        if (val) root.style.setProperty(name, val);
        else root.style.removeProperty(name);
    }
    var navAccent = r(COLOR_KEYS.clrNavAccent);
    if (navAccent) root.style.setProperty('--nav-accent-soft', navAccent + '3d');
    else root.style.removeProperty('--nav-accent-soft');
}

/* ── Fondo ── */
function sanitizeBgUrl(url) {
    if (!url || typeof url !== 'string') return '';
    if (url.startsWith('data:image/')) return url;
    try {
        var parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch (_) {}
    return '';
}

function applyBgToPage() {
    const mode = r('pref:bgMode', 'default');
    const body = document.body;
    ['background','background-image','background-color','background-repeat','background-size','background-position','background-attachment']
        .forEach(p => body.style.removeProperty(p));
    if (mode === 'color') {
        const color = r('pref:bgColor', '#2b0a55');
        body.style.background = `linear-gradient(180deg, #000000 0%, ${color} 100%)`;
        body.style.backgroundAttachment = 'fixed';
    } else if (mode === 'image') {
        const url = sanitizeBgUrl(r('pref:bgImage', ''));
        if (url) {
            body.style.backgroundImage = `linear-gradient(rgba(0,0,0,.62),rgba(0,0,0,.76)),url("${url}")`;
            body.style.backgroundSize = 'cover';
            body.style.backgroundPosition = 'center';
            body.style.backgroundRepeat = 'no-repeat';
            body.style.backgroundAttachment = 'fixed';
        }
    }
}

function updateBgSections(mode) {
    $('bgColorSection').style.display = mode === 'color' ? 'block' : 'none';
    $('bgImageSection').style.display = mode === 'image' ? 'block' : 'none';
}

/* ── Tarjetas por fila ── */
const CPR_MIN = () => AnimeDestiny.Constants.CARDS_PER_ROW_MIN || 2;
const CPR_MAX = () => AnimeDestiny.Constants.CARDS_PER_ROW_MAX || 8;
const CPR_DEF = () => AnimeDestiny.Constants.CARDS_PER_ROW_DEFAULT || 4;

// Separado del guardado a proposito: al restablecer hay que dejar la grilla en
// automatico SIN volver a escribir la clave que se acaba de borrar.
function aplicarCprEnPagina(valor) {
    if (valor === 'auto') {
        document.body.classList.remove('fixed-cards-row');
        document.documentElement.style.removeProperty('--cards-per-row');
        return;
    }
    document.documentElement.style.setProperty('--cards-per-row', String(valor));
    document.body.classList.add('fixed-cards-row');
}

function aplicarCpr(valor) {
    w('pref:cardsPerRow', String(valor));
    aplicarCprEnPagina(valor);
}

/* ── Tamaño de los cuadrados de detalles ── */
const SQ_MIN = () => AnimeDestiny.Constants.DETAIL_SQUARE_MIN || 48;
const SQ_MAX = () => AnimeDestiny.Constants.DETAIL_SQUARE_MAX || 120;
const SQ_DEF = () => AnimeDestiny.Constants.DETAIL_SQUARE_DEFAULT || 70;

// Igual que con las tarjetas por fila: separado del guardado para poder volver
// al tamaño automático al restablecer sin reescribir la clave recién borrada.
function aplicarSqSizeEnPagina(valor) {
    if (valor === 'auto') {
        document.documentElement.style.removeProperty('--detail-square-size');
        return;
    }
    document.documentElement.style.setProperty('--detail-square-size', String(valor) + 'px');
}

function aplicarSqSize(valor) {
    w('pref:detailSquareSize', String(valor));
    aplicarSqSizeEnPagina(valor);
}

/* ── Pintar la UI con lo guardado ── */
function syncUI() {
    var user = getCurrentUserName();
    $('cfgUserName').textContent = user;
    $('cfgAvatar').textContent = user.slice(0, 2).toUpperCase();

    // El idioma vive en pref:lang, que es lo que lee i18n.js. Antes esta pagina
    // escribia pref:idioma, una clave que no leia nadie.
    $('cfgIdioma').value = r('pref:lang', 'es');

    // El tema vive en pref:theme, que lee theme.js (aplicado en <head>).
    if ($('cfgTema')) $('cfgTema').value = (window.AppTheme ? window.AppTheme.get() : r('pref:theme', 'auto'));

    for (var id in TOGGLES) {
        if (TOGGLES.hasOwnProperty(id)) $(id).checked = leerToggle(TOGGLES[id]);
    }

    for (var cid in COLOR_KEYS) {
        if (COLOR_KEYS.hasOwnProperty(cid)) $(cid).value = r(COLOR_KEYS[cid], COLOR_DEFAULTS[cid]);
    }

    const bgMode = r('pref:bgMode', 'default');
    document.querySelectorAll('.cfg-bg-mode-btn').forEach(b => b.classList.remove('active'));
    const activeBtn = $('bgBtn' + bgMode.charAt(0).toUpperCase() + bgMode.slice(1));
    if (activeBtn) activeBtn.classList.add('active');
    $('cfgBgColor').value = r('pref:bgColor', '#2b0a55');
    $('cfgBgUrl').value = r('pref:bgImage', '').startsWith('data:') ? '' : r('pref:bgImage', '');
    updateBgSections(bgMode);

    const cprSaved = r('pref:cardsPerRow', 'auto');
    const fijado = cprSaved !== 'auto';
    $('cprToggle').checked = fijado;
    $('cprSliderWrap').style.display = fijado ? 'block' : 'none';
    if (fijado) {
        var val = parseInt(cprSaved, 10);
        if (!(val >= CPR_MIN() && val <= CPR_MAX())) val = CPR_DEF();
        $('cprSlider').value = val;
        $('cprValue').textContent = val;
    }

    const sqSaved = parseInt(r('pref:detailSquareSize', ''), 10);
    const sqVal = (sqSaved >= SQ_MIN() && sqSaved <= SQ_MAX()) ? sqSaved : SQ_DEF();
    $('sqSizeSlider').value = sqVal;
    $('sqSizeValue').textContent = sqVal;

    syncNotifUI();
}

/* ── Wiring: cada control guarda al cambiar ── */

$('cfgIdioma').addEventListener('change', function () {
    if (window.AppI18n) window.AppI18n.setLang(this.value);
    avisarGuardado('✅ Idioma actualizado');
});

if ($('cfgTema')) {
    $('cfgTema').addEventListener('change', function () {
        if (window.AppTheme) window.AppTheme.set(this.value);
        else w('pref:theme', this.value);
        avisarGuardado('✅ Tema actualizado');
    });
}

for (const id in TOGGLES) {
    if (!TOGGLES.hasOwnProperty(id)) continue;
    // prefNotif se maneja aparte: además de guardar la preferencia, activa o
    // desactiva la suscripción push real (ver más abajo).
    if (id === 'prefNotif') continue;
    // prefPublic también va aparte: se guarda en profiles.is_public (ver abajo).
    if (id === 'prefPublic') continue;
    const cfg = TOGGLES[id];
    $(id).addEventListener('change', function () {
        escribirToggle(cfg, this.checked);
        avisarGuardado();
    });
}

// ── Notificaciones push de nuevos episodios ──
// El toggle refleja el estado real de la suscripción y la enciende/apaga. Si no
// se puede activar (permiso denegado, sin sesión, sin clave VAPID configurada),
// PushNotifs muestra el motivo y acá revertimos el switch.
(function wirePushToggle() {
    const el = $('prefNotif');
    if (!el) return;

    if (window.PushNotifs) {
        window.PushNotifs.getState().then(function (st) {
            if (st === 'on') el.checked = true;
            else if (st === 'off' || st === 'denied') el.checked = false;
        }).catch(function () { /* sin cambios: queda lo guardado */ });
    }

    el.addEventListener('change', async function () {
        const on = this.checked;
        if (!window.PushNotifs) { escribirToggle(TOGGLES.prefNotif, on); avisarGuardado(); return; }
        if (on) {
            const res = await window.PushNotifs.enable();
            if (res !== 'on') {
                this.checked = false;
                escribirToggle(TOGGLES.prefNotif, false);
                return;
            }
            escribirToggle(TOGGLES.prefNotif, true);
            // Push sin la categoria encendida no tiene sentido: se prende sola.
            if (window.AppNotifPrefs && !window.AppNotifPrefs.isEnabled('episodios')) {
                window.AppNotifPrefs.setCategory('episodios', true);
                syncNotifUI();
            }
        } else {
            await window.PushNotifs.disable();
            escribirToggle(TOGGLES.prefNotif, false);
        }
    });
})();

// ── Perfil público (profiles.is_public) ──
// El opt-in vive en la base: get_activity_feed() y get_public_profile() filtran
// por esa columna (server/migrations/013_*). pref:privacidad queda como cache
// local. Sin sesión no hay perfil que publicar; si la base falla (o 013 no está
// aplicada) se revierte el switch y se avisa.
(function wirePublicToggle() {
    const el = $('prefPublic');
    if (!el) return;
    const cfg = TOGGLES.prefPublic;

    async function cliente() {
        try {
            const sb = typeof window.waitForSupabase === 'function' ? await window.waitForSupabase() : window.AppSupabase;
            return sb && sb.isSignedIn && sb.isSignedIn() ? sb : null;
        } catch (e) { return null; }
    }

    async function sincronizar() {
        const sb = await cliente();
        if (!sb || !sb.getProfileVisibility) return;
        const remoto = await sb.getProfileVisibility();
        if (typeof remoto !== 'boolean') return;
        el.checked = remoto;
        escribirToggle(cfg, remoto);
    }
    sincronizar();
    window.addEventListener('supabase-auth-changed', function () { sincronizar(); });

    el.addEventListener('change', async function () {
        const on = this.checked;
        const sb = await cliente();
        if (!sb || !sb.setProfileVisibility) {
            if (on) {
                this.checked = false;
                escribirToggle(cfg, false);
                toast('Iniciá sesión para tener un perfil público', true);
            } else {
                escribirToggle(cfg, false);
                avisarGuardado();
            }
            return;
        }
        this.disabled = true;
        try {
            const guardado = await sb.setProfileVisibility(on);
            this.checked = guardado;
            escribirToggle(cfg, guardado);
            avisarGuardado(guardado ? '✅ Tu perfil ahora es público' : '✅ Tu perfil ahora es privado');
        } catch (e) {
            this.checked = !on;
            toast((e && e.message) || 'No se pudo guardar la visibilidad del perfil', true);
        } finally {
            this.disabled = false;
        }
    });
})();

// ── Notificaciones por categoria (retencion-notificaciones) ──
// Cada categoria, el limite diario, el silencio nocturno y la pausa se guardan
// en pref:notif:* via window.AppNotifPrefs (js/core/notif-prefs.js), que es lo
// que consultan reminders.js y push.js antes de avisar.
const NOTIF_CAT_IDS = {
    notifEpisodios: 'episodios',
    notifRacha:     'racha',
    notifRetos:     'retos',
    notifComunidad: 'comunidad'
};

function notifT(key, fallback, args) {
    var txt = window.AppI18n && window.AppI18n.t ? window.AppI18n.t(key, args) : null;
    if (!txt || txt === key) txt = fallback;
    if (args) txt = txt.replace(/\{(\w+)\}/g, function (m, k) { return args[k] != null ? String(args[k]) : m; });
    return txt;
}

function formatHora(h) { return (h < 10 ? '0' : '') + h + ':00'; }

function syncNotifUI() {
    var P = window.AppNotifPrefs;
    var box = $('cfgNotif');
    if (!box) return;
    if (!P) { box.hidden = true; return; }
    var st = P.get();
    for (var id in NOTIF_CAT_IDS) {
        if (NOTIF_CAT_IDS.hasOwnProperty(id) && $(id)) $(id).checked = !!st.categories[NOTIF_CAT_IDS[id]];
    }
    var sel = $('notifMaxPerDay');
    if (sel) {
        var v = String(st.maxPerDay);
        if (!Array.prototype.some.call(sel.options, function (o) { return o.value === v; })) {
            var opt = document.createElement('option');
            opt.value = v; opt.textContent = v;
            sel.appendChild(opt);
        }
        sel.value = v;
    }
    $('notifQuiet').checked = st.quiet.enabled;
    $('notifQuietHours').hidden = !st.quiet.enabled;
    $('notifQuietStart').value = String(st.quiet.start);
    $('notifQuietEnd').value = String(st.quiet.end);

    var status = $('notifPauseStatus');
    var paused = st.pausedUntil > 0;
    if (paused) {
        var hasta = new Date(st.pausedUntil).toLocaleString(r('pref:lang', 'es') === 'en' ? 'en-US' : 'es-AR',
            { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        status.textContent = notifT('config.notif.pausado', '⏸ Avisos pausados hasta el {fecha}', { fecha: hasta });
    }
    status.hidden = !paused;
    $('notifResume').hidden = !paused;
}

(function wireNotifPrefs() {
    var P = window.AppNotifPrefs;
    if (!$('cfgNotif') || !P) return;

    ['notifQuietStart', 'notifQuietEnd'].forEach(function (id) {
        var sel = $(id);
        for (var h = 0; h < 24; h++) {
            var opt = document.createElement('option');
            opt.value = String(h);
            opt.textContent = formatHora(h);
            sel.appendChild(opt);
        }
    });

    Object.keys(NOTIF_CAT_IDS).forEach(function (id) {
        $(id).addEventListener('change', async function () {
            var cat = NOTIF_CAT_IDS[id];
            P.setCategory(cat, this.checked);
            // Apagar episodios corta tambien el push, que solo avisa de eso.
            if (cat === 'episodios' && !this.checked && $('prefNotif') && $('prefNotif').checked) {
                $('prefNotif').checked = false;
                escribirToggle(TOGGLES.prefNotif, false);
                if (window.PushNotifs) await window.PushNotifs.disable();
            }
            avisarGuardado();
        });
    });

    $('notifMaxPerDay').addEventListener('change', function () {
        P.set({ maxPerDay: parseInt(this.value, 10) });
        avisarGuardado();
    });

    $('notifQuiet').addEventListener('change', function () {
        P.set({ quiet: { enabled: this.checked } });
        $('notifQuietHours').hidden = !this.checked;
        avisarGuardado();
    });
    $('notifQuietStart').addEventListener('change', function () {
        P.set({ quiet: { start: parseInt(this.value, 10) } });
        avisarGuardado();
    });
    $('notifQuietEnd').addEventListener('change', function () {
        P.set({ quiet: { end: parseInt(this.value, 10) } });
        avisarGuardado();
    });

    $('notifPause1').addEventListener('click', function () {
        P.pause(1); syncNotifUI();
        toast(notifT('config.notif.toast_pausa1', '⏸ Avisos pausados por 1 día'));
    });
    $('notifPause7').addEventListener('click', function () {
        P.pause(7); syncNotifUI();
        toast(notifT('config.notif.toast_pausa7', '⏸ Avisos pausados por 7 días'));
    });
    $('notifResume').addEventListener('click', function () {
        P.resume(); syncNotifUI();
        toast(notifT('config.notif.toast_reanudar', '🔔 Avisos reanudados'));
        $('notifPause1').focus();
    });

    syncNotifUI();
})();

// La mascota se enciende/apaga en vivo en esta misma página (además de guardar
// la preferencia arriba), para que el cambio se vea al instante.
$('prefMascot').addEventListener('change', function () {
    if (window.Mascot) window.Mascot.setEnabled(this.checked);
});

// El modo paseo también se enciende/apaga en vivo.
$('prefRoam').addEventListener('change', function () {
    if (window.Mascot && window.Mascot.setRoaming) window.Mascot.setRoaming(this.checked);
});

// Los colores se aplican en vivo mientras arrastras (input) pero solo avisan al
// soltar (change): con 'input' el toast se dispararia decenas de veces.
for (const id in COLOR_KEYS) {
    if (!COLOR_KEYS.hasOwnProperty(id)) continue;
    const key = COLOR_KEYS[id];
    $(id).addEventListener('input', function () { w(key, this.value); applyCustomColors(); });
    $(id).addEventListener('change', function () { avisarGuardado('✅ Colores aplicados'); });
}

$('resetColores').addEventListener('click', function () {
    for (var id in COLOR_DEFAULTS) {
        if (!COLOR_DEFAULTS.hasOwnProperty(id)) continue;
        localStorage.removeItem(COLOR_KEYS[id]);
        $(id).value = COLOR_DEFAULTS[id];
    }
    applyCustomColors();
    toast('↩ Colores restablecidos');
});

/* Fondo */
document.querySelectorAll('.cfg-bg-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.cfg-bg-mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        updateBgSections(mode);
        w('pref:bgMode', mode);
        if (mode === 'default') {
            localStorage.removeItem('pref:bgColor');
            localStorage.removeItem('pref:bgImage');
            $('cfgBgUrl').value = '';
        }
        applyBgToPage();
        avisarGuardado('✅ Fondo actualizado');
    });
});

$('cfgBgColor').addEventListener('input', function () {
    w('pref:bgColor', this.value);
    applyBgToPage();
});
$('cfgBgColor').addEventListener('change', () => avisarGuardado('✅ Fondo actualizado'));

$('cfgBgUrl').addEventListener('change', function () {
    const limpia = sanitizeBgUrl(this.value.trim());
    if (this.value.trim() && !limpia) { toast('Esa URL no es válida', true); return; }
    w('pref:bgImage', limpia);
    applyBgToPage();
    avisarGuardado('✅ Fondo actualizado');
});

$('cfgBgFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        document.querySelectorAll('.cfg-bg-mode-btn').forEach(b => b.classList.remove('active'));
        $('bgBtnImage').classList.add('active');
        updateBgSections('image');
        w('pref:bgMode', 'image');
        w('pref:bgImage', reader.result);
        applyBgToPage();
        toast('✅ Imagen de fondo aplicada');
    };
    reader.readAsDataURL(file);
});

/* Tarjetas por fila */
$('cprToggle').addEventListener('change', function () {
    $('cprSliderWrap').style.display = this.checked ? 'block' : 'none';
    if (this.checked) {
        const val = parseInt($('cprSlider').value, 10) || CPR_DEF();
        $('cprValue').textContent = val;
        aplicarCpr(val);
        avisarGuardado('✅ ' + val + ' tarjetas por fila');
    } else {
        aplicarCpr('auto');
        avisarGuardado('↩ Cantidad automática');
    }
});

$('cprSlider').addEventListener('input', function () {
    $('cprValue').textContent = this.value;
    const val = parseInt(this.value, 10);
    if (val >= CPR_MIN() && val <= CPR_MAX()) {
        aplicarCpr(val);
        avisarGuardado('✅ ' + val + ' tarjetas por fila');
    }
});

/* Tamaño de los cuadrados de detalles */
$('sqSizeSlider').addEventListener('input', function () {
    $('sqSizeValue').textContent = this.value;
    const val = parseInt(this.value, 10);
    if (val >= SQ_MIN() && val <= SQ_MAX()) {
        aplicarSqSize(val);
        avisarGuardado('✅ Cuadrados de ' + val + ' px');
    }
});

/* Preferencias locales de visualizacion. Se usan para exportar y para
 * restablecer. Las listas y el progreso viven en Supabase: no estan aca. */
const PREF_KEYS = [
    'pref:bgMode', 'pref:bgColor', 'pref:bgImage',
    'pref:compactCards', 'pref:reduceMotion', 'pref:nsfw',
    'pref:notif', 'pref:contenido', 'pref:privacidad', 'pref:cardsPerRow',
    'pref:detailSquareSize', 'pref:mascot', 'pref:mascotRoam',
    ...Object.values(COLOR_KEYS)
];

/* ── Exportar datos ── */
$('exportData').addEventListener('click', async () => {
    const supaUser = await window.AppSupabase?.getCurrentUser?.();
    if (!supaUser) { toast('Iniciá sesión primero', true); return; }
    const username = supaUser.user_metadata?.username || supaUser.user_metadata?.full_name || supaUser.user_metadata?.name || supaUser.email?.split('@')[0] || supaUser.id;
    const data = { user: username, exportedAt: new Date().toISOString(), prefs: {}, lists: {} };

    PREF_KEYS.concat(window.AppNotifPrefs ? window.AppNotifPrefs.KEYS : [], ['pref:notif:push']).forEach(k => {
        const v = localStorage.getItem(k);
        if (v !== null) data.prefs[k] = v;
    });

    try {
        const client = window.AppSupabase;
        if (client?.loadItemStates) {
            const categorias = ['anime', 'manga', 'novelas'];
            const all = await Promise.all(categorias.map(cat =>
                client.loadItemStates(cat).then(states => ({ cat, states }))
            ));
            all.forEach(({ cat, states }) => {
                if (!Array.isArray(states)) return;
                states.forEach(s => {
                    if (!data.lists[cat]) data.lists[cat] = [];
                    data.lists[cat].push({ id: s.item_id, fav: s.fav, viewed: s.viewed });
                });
            });
        }
    } catch (e) { console.warn('Error exportando desde Supabase:', e); }

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `anime-destiny-${username}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('✅ Datos exportados');
});

/* ── Restablecer apariencia ── */
$('resetAll').addEventListener('click', () => {
    if (!confirm('¿Restablecer la apariencia a los valores por defecto? Tus listas y tu progreso no se tocan.')) return;
    PREF_KEYS.forEach(k => localStorage.removeItem(k));
    aplicarCprEnPagina('auto');
    aplicarSqSizeEnPagina('auto');
    applyCustomColors();
    applyBgToPage();
    syncUI();
    toast('✅ Apariencia restablecida');
});

/* ── Cerrar sesión ── */
$('logoutBtn').addEventListener('click', async () => {
    const supaUser = await window.AppSupabase?.getCurrentUser?.();
    if (!supaUser) { toast('No hay usuario activo', true); return; }
    const username = supaUser.user_metadata?.username || supaUser.email?.split('@')[0] || 'usuario';
    if (!confirm(`¿Cerrar sesión de "${username}"? Tus datos quedan guardados en tu cuenta.`)) return;
    try {
        await window.logoutUser?.();
        toast('✅ Sesión cerrada');
        setTimeout(() => window.location.href = 'index.html', AnimeDestiny.Constants.PROFILE_REDIRECT_DELAY_MS || 1000);
    } catch (e) {
        toast('Error al cerrar sesión: ' + e.message, true);
    }
});

/* ── Eliminar cuenta ──
   Llama a delete_my_account (migración 019), que borra la cuenta y, en
   cascada, todo lo que cuelga de ella. Las fotos subidas al bucket avatars
   se borran antes con la API de Storage: desde SQL Storage no lo permite.
   Pide escribir BORRAR para que no se dispare con un clic suelto. */
(function wireDeleteAccount() {
    const box = $('cfgDelete');
    const btn = $('deleteAccountBtn');
    if (!box || !btn) return;

    async function cliente() {
        try {
            const sb = typeof window.waitForSupabase === 'function' ? await window.waitForSupabase() : window.AppSupabase;
            return sb && sb.client && sb.isSignedIn && sb.isSignedIn() ? sb : null;
        } catch (e) { return null; }
    }

    function mostrar() { cliente().then((sb) => { box.hidden = !sb; }); }
    mostrar();
    window.addEventListener('supabase-auth-changed', mostrar);

    btn.addEventListener('click', async () => {
        const sb = await cliente();
        const user = sb && await sb.getCurrentUser();
        if (!sb || !user) { toast('Iniciá sesión primero', true); return; }

        const texto = prompt('Esto borra tu cuenta, tus listas, tu progreso, tus comentarios y tu foto de perfil. No se puede deshacer.\n\nPara confirmar, escribí BORRAR:');
        if (texto === null) return;
        if (texto.trim().toUpperCase() !== 'BORRAR') {
            toast('No se borró nada: el texto no coincide', true);
            return;
        }

        btn.disabled = true;
        try {
            try {
                const bucket = sb.client.storage.from('avatars');
                const { data: files } = await bucket.list(user.id, { limit: 100 });
                const paths = (files || []).map((f) => user.id + '/' + f.name);
                if (paths.length) await bucket.remove(paths);
            } catch (e) {
                console.warn('[cuenta] No se pudieron borrar las fotos subidas:', e);
            }

            const { error } = await sb.client.rpc('delete_my_account');
            if (error) throw error;

            // La cuenta ya no existe: cerrar solo la sesión local (pedirle al
            // servidor que cierre la de un usuario borrado da error).
            try { await sb.client.auth.signOut({ scope: 'local' }); } catch (_) { /* sin sesión */ }
            toast('✅ Tu cuenta se borró');
            setTimeout(() => window.location.href = 'index.html', AnimeDestiny.Constants.PROFILE_REDIRECT_DELAY_MS || 1000);
        } catch (e) {
            btn.disabled = false;
            toast('No se pudo borrar la cuenta: ' + (e && e.message ? e.message : e), true);
        }
    });
})();

/* ── Init ── */
applyCustomColors();
applyBgToPage();
syncUI();

window.addEventListener('supabase-ready', () => {
    const nameEl = $('cfgUserName');
    if (nameEl) nameEl.textContent = getCurrentUserName();
    if (typeof window.refreshUserUi === 'function') window.refreshUserUi();
}, { once: true });

/* ── Sincronización (retencion-engagement) ──
   Muestra la cola de cambios sin guardar en la cuenta y el último error, leídos
   de window.AppSyncMetrics (js/catalog/states.js, solo lectura). "Reintentar"
   llama a AppSyncMetrics.drain(). Sin sesión el bloque queda oculto: la cola
   solo se manda con una cuenta. Si states.js no cargó, también se oculta. */
(function wireSyncStatus() {
    const box = $('cfgSync');
    if (!box) return;
    const pendingEl = $('cfgSyncPending');
    const errorEl = $('cfgSyncError');
    const btn = $('cfgSyncRetry');
    let draining = false;

    function metrics() {
        const m = window.AppSyncMetrics;
        return m && typeof m.get === 'function' && typeof m.pending === 'function' ? m : null;
    }

    // Episodios y capítulos marcados sin conexión van a otra cola
    // (progressSyncQueue, js/core/progreso.js). Se suman acá para que
    // "Todo sincronizado" no aparezca mientras queda progreso por guardar.
    function progreso() {
        const p = window.AppProgreso;
        return p && typeof p.readQueue === 'function' ? p : null;
    }

    function progresoPendiente() {
        const p = progreso();
        if (!p) return 0;
        try {
            const owner = p.queueOwner(window.AppSupabase);
            return p.readQueue().filter(function (op) { return op && p.ownsOp(op, owner); }).length;
        } catch (e) { return 0; }
    }

    function pendientes(m) {
        let n = 0;
        try { n = Number(m.pending()) || 0; } catch (e) { n = 0; }
        return n + progresoPendiente();
    }

    function signedIn() {
        try { return !!(window.AppSupabase && window.AppSupabase.isSignedIn && window.AppSupabase.isSignedIn()); }
        catch (e) { return false; }
    }

    function formatFecha(ms) {
        try {
            const lang = window.AppI18n && window.AppI18n.getLang ? window.AppI18n.getLang() : 'es';
            return new Date(ms).toLocaleString(lang === 'en' ? 'en' : 'es', { dateStyle: 'short', timeStyle: 'short' });
        } catch (e) { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); }
    }

    function render() {
        const m = metrics();
        if (!m || !signedIn()) { box.hidden = true; return; }
        box.hidden = false;

        const n = pendientes(m);
        let data = null;
        try { data = m.get(); } catch (e) { data = null; }

        pendingEl.textContent = n === 0
            ? notifT('config.sync.al_dia', 'Todo sincronizado.')
            : n === 1
                ? notifT('config.sync.pendiente_uno', '1 cambio pendiente')
                : notifT('config.sync.pendientes', '{n} cambios pendientes', { n: n });
        pendingEl.classList.toggle('has-pending', n > 0);

        const code = data && data.lastCode ? String(data.lastCode) : '';
        const at = data && Number(data.lastAt) > 0 ? Number(data.lastAt) : 0;
        if (code && at) {
            errorEl.textContent = notifT('config.sync.ultimo_error', 'Último error: {code} ({fecha})', { code: code, fecha: formatFecha(at) });
            errorEl.hidden = false;
        } else {
            errorEl.textContent = '';
            errorEl.hidden = true;
        }

        btn.disabled = draining || n === 0;
    }

    btn.addEventListener('click', async function () {
        const m = metrics();
        if (!m || typeof m.drain !== 'function' || draining) return;
        draining = true;
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        try { await m.drain(); }
        catch (e) { console.warn('[config] sync drain:', e); }
        const p = progreso();
        if (p && typeof p.drain === 'function') {
            try { await p.drain(); }
            catch (e) { console.warn('[config] progreso drain:', e); }
        }
        draining = false;
        btn.removeAttribute('aria-busy');
        render();
        const left = pendientes(m);
        if (left === 0) toast(notifT('config.sync.ok', '✅ Todo sincronizado'));
        else toast(notifT('config.sync.quedan', 'Quedan {n} cambios pendientes. Se reintentan solos.', { n: left }), true);
    });

    render();
    window.addEventListener('supabase-auth-changed', render);
    window.addEventListener('online', function () { setTimeout(render, 1500); });
    window.addEventListener('i18n:changed', render);
    window.addEventListener('progress-updated', render);
    window.addEventListener('storage', function (e) {
        if (!e.key || e.key === 'syncQueue' || e.key === 'progressSyncQueue' || e.key === 'ad:metrics:sync') render();
    });
    // states.js y supabase-config cargan defer/async: repintar cuando ya estén.
    window.addEventListener('load', render);
    if (typeof window.waitForSupabase === 'function') {
        Promise.resolve().then(() => window.waitForSupabase()).then(render, function () { /* sin Supabase: queda oculto */ });
    }

    window.CfgSync = Object.freeze({ render: render });
})();

/* ── Menú lateral: muestra una sección a la vez ──
   La sección activa va en el hash (#colores, #datos...) para poder volver
   directo a ella o compartir el enlace. */
(function initSectionNav() {
    const buttons = Array.from(document.querySelectorAll('.cfg-nav-btn'));
    const sections = Array.from(document.querySelectorAll('[data-cfg-section]'));
    if (!buttons.length || !sections.length) return;
    const names = sections.map(sec => sec.dataset.cfgSection);

    function show(name, { scroll = false } = {}) {
        if (!names.includes(name)) name = names[0];
        sections.forEach(sec => { sec.hidden = sec.dataset.cfgSection !== name; });
        buttons.forEach(btn => {
            const on = btn.dataset.section === name;
            btn.classList.toggle('active', on);
            if (on) btn.setAttribute('aria-current', 'true');
            else btn.removeAttribute('aria-current');
        });
        centerActive();
        if (scroll) {
            const content = document.querySelector('.cfg-content');
            if (content && content.getBoundingClientRect().top < 0) content.scrollIntoView({ block: 'start' });
        }
    }

    // En el celular el menú es una fila deslizable: centra el botón activo.
    // Sin scrollIntoView para no mover la página en vertical.
    function centerActive() {
        const nav = document.querySelector('.cfg-nav');
        const btn = nav && nav.querySelector('.cfg-nav-btn.active');
        if (!btn || nav.scrollWidth <= nav.clientWidth) return;
        nav.scrollLeft = btn.offsetLeft - nav.offsetLeft - (nav.clientWidth - btn.offsetWidth) / 2;
    }

    buttons.forEach(btn => btn.addEventListener('click', () => {
        const name = btn.dataset.section;
        history.replaceState(null, '', '#' + name);
        show(name, { scroll: true });
    }));
    window.addEventListener('hashchange', () => show(location.hash.slice(1)));
    show(location.hash.slice(1));
    // Los íconos y las fuentes cambian el ancho de los botones al cargar.
    window.addEventListener('load', centerActive);
})();
