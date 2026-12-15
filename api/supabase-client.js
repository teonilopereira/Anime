/**
 * supabase-config.js
 * Módulo de autenticación y datos con Supabase.
 * Expone window.AppSupabase con la API pública.
 */

// SDK auto-hospedado (lo empaqueta tools/build.js desde node_modules, version
// fijada en package.json). Antes se importaba desde jsDelivr, lo que exigia
// abrir el CSP a un CDN externo con acceso al JWT en localStorage.
import { createClient } from '../js/vendor/supabase.esm.js';

const runtimeConfig = window.AppConfig || {};

if (!runtimeConfig.supabaseUrl || !runtimeConfig.supabaseAnonKey) {
    console.error("[Supabase] No se encontró la configuración de Supabase. Revisa AppConfig o las variables de entorno.");
    window.AppSupabase = null;
    window.AppSupabaseReady = Promise.resolve(null);
    window.dispatchEvent(new CustomEvent("supabase-auth-changed", { detail: { user: null, username: "" } }));
    window.dispatchEvent(new CustomEvent("supabase-ready", { detail: null }));
} else {

const supabase = createClient(runtimeConfig.supabaseUrl, runtimeConfig.supabaseAnonKey, {
    auth: {
        persistSession:     true,
        autoRefreshToken:   true,
        detectSessionInUrl: true
    }
});
// ⚠ SEGURIDAD: persistSession=true guarda el token JWT en localStorage
// bajo la clave `sb-<url>-auth-token`. Esto es por diseño de Supabase.
// En un frontend estático (sin backend propio), no es posible usar
// httpOnly cookies. Cualquier script XSS en el mismo origen puede
// leer este token. La mitigación requeriría un proxy backend que
// maneje la sesión con cookies httpOnly.

// ─── Estado de sesión en memoria ──────────────────────────────────
let _currentUser  = null;
let _sessionReady = false;
let _profileCache = null;

// ─── Listener de sesión ────────────────────────────────────────────
// Registrado INMEDIATAMENTE después de createClient para no perder INITIAL_SESSION
const authListeners = new Set();

supabase.auth.onAuthStateChange(async (event, session) => {
    _currentUser  = session?.user ?? null;
    _sessionReady = true;
    if (!_currentUser) _profileCache = null;

    // NOTA: El perfil se crea automáticamente mediante el trigger handle_new_user()
    // en auth.users AFTER INSERT. No es necesario saveUserProfile() aquí.

    // `event` deja que Login distinga PASSWORD_RECOVERY (enlace de "olvidé mi
    // contraseña") de un inicio de sesión normal.
    const detail = { user: _currentUser, username: supabaseUserName(_currentUser), event };

    authListeners.forEach((fn) => fn(detail));

    window.dispatchEvent(new CustomEvent("supabase-auth-changed", { detail }));

    if (_currentUser) {
        queueMicrotask(() => ensureCurrentUserProfile(_currentUser, event));
    }

    if (event === "SIGNED_IN" && _currentUser) {
        var _m = document.getElementById("userModal");
        if (_m) _m.classList.remove("is-open");

        if (window.location.hash && window.location.hash.includes("access_token")) {
            const cleanUrl = window.location.origin + window.location.pathname + window.location.search;
            window.history.replaceState(null, "", cleanUrl);
        }
    }
});

// Recuperar sesión al cargar (getUser verifica con el servidor, no depende de cache local)
supabase.auth.getUser().then(({ data: { user } }) => {
    _currentUser  = user ?? null;
    _sessionReady = true;
    if (_currentUser) {
        queueMicrotask(() => ensureCurrentUserProfile(_currentUser, "getUser"));
        window.dispatchEvent(new CustomEvent("supabase-auth-changed", {
            detail: { user: _currentUser, username: supabaseUserName(_currentUser) }
        }));
    }
}).catch(() => {
    _sessionReady = true;
});

// ─── Helpers ──────────────────────────────────────────────────────
function supabaseUserName(user) {
    if (!user) return "";
    return (
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        (user.email ? user.email.split("@")[0] : "") ||
        user.id ||
        ""
    );
}

function profileUsername(user, fallback = "") {
    return (
        fallback ||
        user?.user_metadata?.username ||
        user?.user_metadata?.full_name ||
        user?.user_metadata?.name ||
        (user?.email ? user.email.split("@")[0] : "") ||
        user?.id ||
        ""
    );
}

async function getCurrentUserAsync() {
    if (!_sessionReady) {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            _currentUser  = user ?? null;
        } catch { _currentUser = null; }
        _sessionReady = true;
    }
    return _currentUser;
}

async function ensureCurrentUserProfile(user, source = "") {
    if (!user) return;
    try {
        // Si ya tenemos cache para este usuario, verificar si algo cambió
        if (_profileCache && _profileCache._userId === user.id) {
            const newUsername   = profileUsername(user);
            const newDisplay    = user.user_metadata?.full_name || user.user_metadata?.name || "";
            const newPhoto      = user.user_metadata?.avatar_url || user.user_metadata?.picture || "";
            if (_profileCache.username === newUsername &&
                _profileCache.display_name === newDisplay &&
                _profileCache.photo_url === newPhoto) {
                return; // Sin cambios, no escribir
            }
        }
        await saveUserProfile(user);
    } catch (error) {
        console.warn("No se pudo sincronizar el perfil" + (source ? " (" + source + ")" : "") + ":", error.message);
    }
}

// ─── Perfil de usuario ────────────────────────────────────────────
async function saveUserProfile(user, extra = {}) {
    if (!user) return null;
    const requestedUsername = String(extra.username || extra.display_name || "").trim();
    const requestedEmail = String(extra.email || user.email || "").trim();

    const profile = {
        ...extra,
        id:           user.id,
        username:     profileUsername(user, requestedUsername),
        display_name: requestedUsername || user.user_metadata?.full_name || user.user_metadata?.name || "",
        email:        requestedEmail,
        photo_url:    extra.photo_url || user.user_metadata?.avatar_url || user.user_metadata?.picture || "",
        provider:     extra.provider || user.app_metadata?.provider || "email",
        updated_at:   new Date().toISOString()
    };

    const { error } = await supabase
        .from("profiles")
        .upsert(profile, { onConflict: "id" });

    if (error) {
        console.error("Error guardando perfil en Supabase:", error);
        throw new Error("No se pudo guardar el perfil. Intentá de nuevo.");
    }

    // Actualizar cache después de escritura exitosa
    _profileCache = { ...profile, _userId: user.id };

    try {
        await supabase.auth.updateUser({
            data: {
                name: profile.display_name,
                full_name: profile.display_name,
                avatar_url: profile.photo_url,
                picture: profile.photo_url
            }
        });
    } catch (e) {
        console.warn("No se pudo actualizar metadata del auth:", e);
    }

    return profile;
}

// Adónde vuelve la persona después de un enlace de Supabase (Google, correo de
// confirmación, recuperar contraseña): la página actual del sitio donde está.
// Sin esto Supabase usa la "Site URL" del panel, que puede ser una copia vieja.
function authRedirectUrl() {
    return window.location.origin + window.location.pathname;
}

// ─── Auth con Google ──────────────────────────────────────────────
async function signInWithGoogle() {
    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
            queryParams:  { prompt: "select_account" },
            redirectTo:   authRedirectUrl()
        }
    });
    if (error) throw error;
    // signInWithOAuth redirige al usuario a Google.
    // Cuando vuelve, detectSessionInUrl lee el token de la URL
    // y onAuthStateChange dispara SIGNED_IN.
    return data;
}

async function signOutGoogle() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
}

// ─── Auth con Email / Contraseña ──────────────────────────────────
const USERNAME_TAKEN_MSG = "Ese nombre de usuario ya está en uso. Probá con otro.";

// ¿El nombre está libre? (username_disponible, migración 018: sin importar
// mayúsculas). true/false, o null si no se pudo saber (migración sin aplicar,
// sin red): en ese caso no se frena el registro.
async function isUsernameAvailable(username) {
    const uname = String(username || "").trim();
    if (!uname) return null;
    try {
        const { data, error } = await supabase
            .rpc("username_disponible", { p_username: uname });
        if (error) return null;
        return typeof data === "boolean" ? data : null;
    } catch {
        return null;
    }
}

async function signUpWithEmail(email, password, username) {
    if (await isUsernameAvailable(username) === false) {
        throw new Error(USERNAME_TAKEN_MSG);
    }
    const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
            emailRedirectTo: authRedirectUrl(),
            data: { username, name: username, full_name: username, email }
        }
    });
    if (error) {
        // Si dos personas se registran con el mismo nombre a la vez, el índice
        // único de profiles hace fallar el alta y Supabase solo dice esto.
        if (/database error saving new user/i.test(String(error.message || ""))) {
            throw new Error("No se pudo crear la cuenta. Si el nombre de usuario ya existe, probá con otro.");
        }
        throw error;
    }
    if (data?.user) {
        const profileData = {
            username: username || email.split("@")[0],
            display_name: username || "",
            email,
            provider: "email"
        };
        try {
            await saveUserProfile(data.user, profileData);
        } catch (profileError) {
            console.warn("Fallo no crítico al guardar perfil inicial en signUp:", profileError.message);
            // No propagamos el error para permitir que continúe el flujo;
            // la base de datos creará el perfil automáticamente mediante el trigger.
        }
    }
    return data;
}

// Reenvía el correo de confirmación de registro. Lanza el error de Supabase
// (p. ej. rate limit) para que la página lo muestre.
async function resendSignupEmail(email) {
    const clean = String(email || "").trim();
    if (!clean) throw new Error("Falta el correo");
    const { data, error } = await supabase.auth.resend({
        type: "signup",
        email: clean,
        options: { emailRedirectTo: authRedirectUrl() }
    });
    if (error) throw error;
    return data;
}

// "Olvidé mi contraseña": Supabase manda un enlace que vuelve a Login.html
// con una sesión de recuperación (evento PASSWORD_RECOVERY). Se usa la misma
// redirección que Google para no depender de otra URL permitida en Supabase.
async function sendPasswordReset(email) {
    const clean = String(email || "").trim();
    if (!clean) throw new Error("Falta el correo");
    const { data, error } = await supabase.auth.resetPasswordForEmail(clean, {
        redirectTo: authRedirectUrl()
    });
    if (error) throw error;
    return data;
}

// Guarda la contraseña nueva de la sesión de recuperación.
async function updatePassword(password) {
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return data;
}

async function signInWithEmail(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
    });
    if (error) throw error;
    if (data?.user) {
        const profileData = {
            username: data.user.user_metadata?.username || email.split("@")[0],
            email,
            provider: "email"
        };
        try {
            await saveUserProfile(data.user, profileData);
        } catch (profileError) {
            console.warn("Fallo no crítico al actualizar perfil en signIn:", profileError.message);
        }
    }
    return data;
}

// ─── Estados de ítems (fav / viewed) ─────────────────────────────
// save_item_state_v3 agrega watch_status (viendo/pendiente/pausado/abandonado).
// Si la función no existe en la base (migración no aplicada), cae a v2 y el
// estado de seguimiento queda solo en el almacenamiento local.
let _rpcV3Available = true;
// save_item_state_v4 (016) agrega p_total. Se usa solo si meta.total es un
// número > 0; si la base no la tiene, se marca y se sigue con v3/v2.
let _rpcV4Available = true;

// 42883 = undefined_function; PGRST202 = function not found en PostgREST
function isMissingRpc(error, name) {
    return !!error && (error.code === '42883' || error.code === 'PGRST202' ||
        new RegExp(name).test(String(error.message || '')));
}

async function saveItemState({ category, itemId, fav = false, viewed = false, meta = {}, watchStatus }) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Tenés que iniciar sesión.");

    // meta se pasa como p_item_data para que el RPC lo upsertee en catalog_items.
    // item_states.meta ya no se usa (la función SQL guarda '{}' directamente).
    const itemData = (meta && typeof meta === 'object' && meta.titulo) ? meta : null;

    const baseParams = {
        p_user_id:   user.id,
        p_category:  String(category || ""),
        p_item_id:   String(itemId   || ""),
        p_fav:       !!fav,
        p_viewed:    !!viewed,
        p_item_data: itemData
    };

    const total = Number(meta && meta.total);
    if (_rpcV4Available && Number.isFinite(total) && total > 0) {
        const { error } = await supabase.rpc('save_item_state_v4', {
            ...baseParams,
            // null = no tocar el estado guardado (ver 016_item_states_total.sql)
            p_watch_status: watchStatus === undefined ? null : String(watchStatus || ""),
            p_total: Math.floor(total)
        });
        if (!error) return;
        if (isMissingRpc(error, 'save_item_state_v4')) {
            _rpcV4Available = false;
        } else {
            throw error;
        }
    }

    if (_rpcV3Available && watchStatus !== undefined) {
        const { error } = await supabase.rpc('save_item_state_v3', {
            ...baseParams,
            p_watch_status: String(watchStatus || "")
        });
        if (!error) return;
        if (isMissingRpc(error, 'save_item_state_v3')) {
            _rpcV3Available = false;
        } else {
            throw error;
        }
    }

    const { error } = await supabase.rpc('save_item_state_v2', baseParams);
    if (error) throw error;
}

async function loadItemStates(category = "") {
    const user = await getCurrentUserAsync();
    if (!user) return [];

    // watch_status solo existe si se aplicó la migración; si la columna
    // no está en la vista, reintentar sin ella.
    // "*" en vez de una lista fija: así, si una migración agrega a la vista
    // watch_status, total o un JSON meta, llegan sin que la consulta falle
    // por pedir una columna que todavía no existe (hoy la vista de
    // 016_item_states_total.sql agrega total; sin 016 no viene y queda 0).
    let q = supabase.from("item_states_with_details").select("*");
    if (category) q = q.eq("category", category);

    const { data, error } = await q;
    if (error) { console.warn("loadItemStates:", error.message); return []; }

    return (data || []).map(mapItemStateRow);
}

// Total de episodios/volúmenes si la fila lo trae (columna total o meta.total).
// 0 = desconocido.
function itemStateTotal(row) {
    const meta = row && row.meta && typeof row.meta === "object" ? row.meta : null;
    const n = Number((row && row.total) ?? (meta && meta.total) ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function mapItemStateRow(row) {
    const meta = { titulo: row.titulo, img: row.img, info: row.info, status: row.status };
    const total = itemStateTotal(row);
    if (total) meta.total = total;
    return {
        item_id:   row.id,
        category:  row.category || '',
        fav:       row.fav    ? 1 : 0,
        viewed:    row.viewed ? 1 : 0,
        watch_status: row.watch_status || '',
        meta,
        updated_at: row.updated_at
    };
}

// XP por marcar progreso: la misma regla que maybeGrantProgressXp de
// js/detalle/render.js (XP_PROGRESS por marca activa + misión "progress"),
// expuesta para que la home no la duplique. Devuelve la XP otorgada.
function grantProgressXp(userId) {
    if (!userId || userId === "Invitado" || typeof window.addUserPoints !== "function") return 0;
    const C = (window.AnimeDestiny && window.AnimeDestiny.Constants) || {};
    const xp = C.XP_PROGRESS || 2;
    window.addUserPoints(userId, xp);
    if (window.AppMissions && typeof window.AppMissions.track === "function") window.AppMissions.track("progress");
    return xp;
}
 
async function addExperience(delta) {
    const user = await getCurrentUserAsync();
    if (!user) return;
    const { error } = await supabase.rpc('add_user_exp', {
        p_user_id: user.id,
        p_delta: Number(delta) || 0
    });
    if (error) console.warn('addExperience RPC falló:', error.message);
}
async function loadProfile() {
    const user = await getCurrentUserAsync();
    if (!user) return null;
    const { data, error } = await supabase
        .from('profiles').select('exp, level, total_likes, total_viewed').eq('id', user.id).single();
    if (error) { console.warn("loadProfile:", error.message); return null; }
    return data || null;
}

// ─── Apodo equipado ───────────────────────────────────────────────
// Consulta separada y resiliente: si la columna 'apodo' todavía no existe
// en la tabla, solo avisa por consola sin romper la carga del perfil.
async function loadApodo() {
    const user = await getCurrentUserAsync();
    if (!user) return null;
    const { data, error } = await supabase
        .from('profiles').select('apodo').eq('id', user.id).single();
    if (error) { console.warn("loadApodo:", error.message); return null; }
    return (data && data.apodo) || null;
}

// UPDATE, no upsert: la fila de profiles ya existe (la crea el trigger sobre
// auth.users) y username es NOT NULL. Postgres valida los NOT NULL ANTES de
// resolver el ON CONFLICT, así que un upsert con solo {id, apodo} falla siempre
// con 23502 y el apodo se perdía al recargar. Si por lo que sea todavía no hay
// fila, se cae a saveUserProfile, que sí manda el perfil completo.
async function saveApodo(apodo) {
    const user = await getCurrentUserAsync();
    if (!user) return;
    const value = String(apodo || '');

    const { data, error } = await supabase
        .from('profiles')
        .update({ apodo: value, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .select('apodo');

    if (error) {
        console.warn("saveApodo:", error.message);
        throw new Error("No se pudo guardar el apodo.");
    }
    if (data && data.length) return;

    await saveUserProfile(user, { apodo: value });
}
// ─── Mascota elegida (profiles.mascot, migración 022) ─────────────
// Resiliente como el apodo: si la columna o la función todavía no existen,
// avisa por consola y el sitio sigue igual (la mascota vive en el dispositivo).
const MASCOT_ID_RE = /^[a-z]{2,20}$/;

async function saveMascot(mascotId) {
    const id = String(mascotId || '');
    if (!MASCOT_ID_RE.test(id)) return;
    const user = await getCurrentUserAsync();
    if (!user) return;
    const { error } = await supabase
        .from('profiles')
        .update({ mascot: id, updated_at: new Date().toISOString() })
        .eq('id', user.id);
    if (error) console.warn("saveMascot:", error.message);
}

// Devuelve { [profileId]: mascotId } para hasta 100 perfiles. De un perfil
// privado solo viene la del propio usuario (lo filtra la función en la base).
async function loadProfileMascots(ids) {
    const list = Array.from(new Set((ids || []).filter(Boolean).map(String))).slice(0, 100);
    if (!list.length) return {};
    const { data, error } = await supabase.rpc('get_profile_mascots', { p_ids: list });
    if (error) { console.warn("loadProfileMascots:", error.message); return {}; }
    const out = {};
    (data || []).forEach((r) => {
        if (r && r.id && MASCOT_ID_RE.test(String(r.mascot || ''))) out[r.id] = r.mascot;
    });
    return out;
}

// Mascota de un perfil público (null si es privado, no existe o no eligió).
async function loadPublicMascot(username) {
    const uname = String(username || '').trim();
    if (!uname) return null;
    const { data, error } = await supabase.rpc('get_public_mascot', { p_username: uname });
    if (error) { console.warn("loadPublicMascot:", error.message); return null; }
    return MASCOT_ID_RE.test(String(data || '')) ? data : null;
}

// ─── Progreso (episodios / capítulos) ─────────────────────────────
async function setProgress({ category, itemId, key, value }) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Tenés que iniciar sesión.");

    if (value) {
        // onConflict coincide con la PK: (user_id, category, item_id, pkey)
        const { error } = await supabase
            .from("progress_keys")
            .upsert({
                user_id:    user.id,
                category:   String(category || ""),
                item_id:    String(itemId   || ""),
                pkey:       String(key      || ""),
                value:      true,
                updated_at: new Date().toISOString()
            }, { onConflict: "user_id,category,item_id,pkey" });
        if (error) throw error;
    } else {
        const { error } = await supabase
            .from("progress_keys")
            .delete()
            .eq("user_id",  user.id)
            .eq("category", String(category))
            .eq("item_id",  String(itemId))
            .eq("pkey",     String(key));
        if (error) console.warn("setProgress delete:", error.message);
    }
}

async function loadProgress(category, itemId) {
    const user = await getCurrentUserAsync();
    if (!user) return [];

    const { data, error } = await supabase
        .from("progress_keys")
        .select("pkey, value")
        .eq("user_id",  user.id)
        .eq("category", String(category || ""))
        .eq("item_id",  String(itemId   || ""))
        .eq("value",    true);

    if (error) { console.warn("loadProgress:", error.message); return []; }

    return (data || []).map((row) => ({ pkey: row.pkey, value: 1 }));
}

async function loadAllProgress() {
    const user = await getCurrentUserAsync();
    if (!user) return [];

    // Por páginas: PostgREST corta en 1000 filas por consulta y una lista
    // importada (AniList, MAL) suma miles de marcas. Sin paginar, lo que
    // pasaba de la fila 1000 no se veía en la biblioteca ni en la portada.
    const PAGE = 1000;
    const MAX_PAGES = 50;
    const rows = [];
    for (let page = 0; page < MAX_PAGES; page++) {
        const from = page * PAGE;
        const { data, error } = await supabase
            .from("progress_keys")
            // updated_at alimenta "seguir viendo" en inicio.js y el orden por
            // actividad en mis-listas.js (ambos lo usan solo si llega).
            .select("category, item_id, pkey, value, updated_at")
            .eq("user_id", user.id)
            .eq("value", true)
            .order("item_id", { ascending: true })
            .order("pkey", { ascending: true })
            .range(from, from + PAGE - 1);

        if (error) { console.warn("loadAllProgress:", error.message); return rows; }
        const batch = data || [];
        rows.push(...batch);
        if (batch.length < PAGE) break;
    }
    return rows;
}

// Varias marcas de progreso de un mismo título en una sola escritura (lo usa
// la importación de listas): una fila por clave, en tandas de 500.
async function setProgressBulk({ category, itemId, keys }) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Tenés que iniciar sesión.");
    const list = Array.isArray(keys) ? keys.filter(Boolean).map(String) : [];
    const now = new Date().toISOString();
    for (let i = 0; i < list.length; i += 500) {
        const rows = list.slice(i, i + 500).map((key) => ({
            user_id:    user.id,
            category:   String(category || ""),
            item_id:    String(itemId   || ""),
            pkey:       key,
            value:      true,
            updated_at: now
        }));
        const { error } = await supabase
            .from("progress_keys")
            .upsert(rows, { onConflict: "user_id,category,item_id,pkey" });
        if (error) throw error;
    }
}

// ─── Comentarios ────────────────────────────────────────────────
async function loadComments(category, itemId, refFilter) {
    // likes_count solo existe si se aplicó la migración 009; si la columna no
    // está, se reintenta sin ella (mismo patrón resiliente que loadItemStates).
    const buildQuery = (withLikes) => {
        const cols = "id, user_id, body, parent_id, ref_type, ref_number, spoiler, created_at, updated_at"
            + (withLikes ? ", likes_count" : "");
        let q = supabase
            .from("comments")
            .select(cols)
            .eq("category", category)
            .eq("item_id", String(itemId))
            .order("created_at", { ascending: false });
        if (refFilter && refFilter.type && refFilter.number) {
            q = q.eq("ref_type", refFilter.type).eq("ref_number", refFilter.number);
        }
        return q;
    };

    let { data, error } = await buildQuery(true);
    if (error && /likes_count/.test(String(error.message || ''))) {
        ({ data, error } = await buildQuery(false));
    }

    if (error) { console.warn("loadComments:", error.message); return []; }
    if (!data || !data.length) return [];

    // Obtener perfiles de autores (uno por usuario único)
    const userIds = [...new Set(data.map(c => c.user_id))];
    let profilesMap = {};
    if (userIds.length) {
        const { data: profiles } = await supabase
            .rpc("get_profiles_by_ids", { p_ids: userIds });
        if (profiles) {
            profiles.forEach(p => { profilesMap[p.id] = p; });
        }
    }

    return data.map(c => ({
        ...c,
        likes_count: Number(c.likes_count) || 0,
        author: profilesMap[c.user_id] || { username: "Usuario", display_name: "", photo_url: "" }
    }));
}

// ─── Likes de comentarios ────────────────────────────────────────
// like/unlike con RLS (insert/delete own). El contador comments.likes_count
// lo mantiene el trigger update_comment_likes_count en la base.
async function likeComment(commentId) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión para reaccionar");

    // Idempotente: la PK (comment_id, user_id) evita likes duplicados.
    const { error } = await supabase
        .from("comment_likes")
        .upsert(
            { comment_id: commentId, user_id: user.id },
            { onConflict: "comment_id,user_id", ignoreDuplicates: true }
        );

    if (error) {
        console.error("likeComment:", error);
        throw new Error("No se pudo registrar el like");
    }
}

async function unlikeComment(commentId) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión");

    const { error } = await supabase
        .from("comment_likes")
        .delete()
        .eq("comment_id", commentId)
        .eq("user_id", user.id);

    if (error) {
        console.error("unlikeComment:", error);
        throw new Error("No se pudo quitar el like");
    }
}

// Devuelve el conjunto de IDs (entre los pasados) que el usuario actual likeó,
// para pintar el corazón lleno al cargar. Sin sesión → set vacío.
async function loadMyCommentLikes(commentIds) {
    const user = await getCurrentUserAsync();
    if (!user || !commentIds || !commentIds.length) return new Set();

    const { data, error } = await supabase
        .from("comment_likes")
        .select("comment_id")
        .eq("user_id", user.id)
        .in("comment_id", commentIds);

    if (error) { console.warn("loadMyCommentLikes:", error.message); return new Set(); }
    return new Set((data || []).map(r => r.comment_id));
}

// ─── Muro de actividad ───────────────────────────────────────────
// La base (013) ya filtra a los perfiles con is_public = true: el opt-out se
// respeta en el servidor, no acá. El cliente igual devuelve solo los campos
// que pinta la UI (lista blanca) y descarta actor_id.
const FEED_FIELDS = ["username", "display_name", "photo_url", "action", "category", "item_id", "titulo", "img", "created_at"];

async function loadActivityFeed(limit = 30, offset = 0) {
    const { data, error } = await supabase
        .rpc("get_activity_feed", { p_limit: Number(limit) || 30, p_offset: Number(offset) || 0 });
    if (error) { console.warn("loadActivityFeed:", error.message); return []; }
    return (data || []).map((row) => {
        const out = {};
        FEED_FIELDS.forEach((k) => { out[k] = row[k] ?? null; });
        return out;
    });
}

// ─── Perfil público de otro usuario ──────────────────────────────
// get_public_profile devuelve 0 filas si el perfil es privado o no existe
// (013); los dos casos se ven igual a propósito. De lo que viene se queda
// solo con la lista blanca: nunca id, email, provider ni exp.
const PUBLIC_PROFILE_FIELDS = ["username", "display_name", "photo_url", "level", "apodo", "total_likes", "total_viewed"];

async function getPublicProfile(username) {
    const uname = String(username || "").trim();
    if (!uname) return null;
    const { data, error } = await supabase
        .rpc("get_public_profile", { p_username: uname });
    if (error) { console.warn("getPublicProfile:", error.message); return null; }
    const row = data && data[0];
    if (!row) return null;
    const out = {};
    PUBLIC_PROFILE_FIELDS.forEach((k) => { out[k] = row[k] ?? null; });
    return out;
}

// ─── Visibilidad del propio perfil (profiles.is_public, 013) ──────
// null = no se pudo saber (sin sesión o migración 013 sin aplicar).
async function getProfileVisibility() {
    const user = await getCurrentUserAsync();
    if (!user) return null;
    const { data, error } = await supabase
        .from("profiles").select("is_public").eq("id", user.id).maybeSingle();
    if (error) { console.warn("getProfileVisibility:", error.message); return null; }
    if (!data || typeof data.is_public !== "boolean") return null;
    return data.is_public;
}

async function setProfileVisibility(isPublic) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Tenés que iniciar sesión.");
    const { data, error } = await supabase
        .from("profiles")
        .update({ is_public: !!isPublic, updated_at: new Date().toISOString() })
        .eq("id", user.id)
        .select("is_public");
    if (error) {
        console.warn("setProfileVisibility:", error.message);
        throw new Error("No se pudo guardar la visibilidad del perfil.");
    }
    if (!data || !data.length) throw new Error("No se encontró tu perfil.");
    return !!data[0].is_public;
}

async function addComment(category, itemId, body, parentId, refType, refNumber, spoiler) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión para comentar");

    const { data, error } = await supabase
        .from("comments")
        .insert({
            user_id:   user.id,
            category:  category,
            item_id:   String(itemId),
            body:      body.trim(),
            parent_id: parentId || null,
            ref_type:  refType || null,
            ref_number: refNumber || null,
            spoiler:   !!spoiler
        })
        .select("id, user_id, body, parent_id, ref_type, ref_number, spoiler, created_at, updated_at")
        .single();

    if (error) {
        console.error("addComment:", error);
        throw new Error("No se pudo guardar el comentario");
    }

    // Obtener perfil del autor
    const { data: profiles } = await supabase
        .rpc("get_profiles_by_ids", { p_ids: [user.id] });
    const profile = profiles && profiles[0] ? profiles[0] : null;

    return {
        ...data,
        likes_count: 0,
        author: profile || { username: "Usuario", display_name: "", photo_url: "" }
    };
}

async function editComment(commentId, body) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión");

    const { error } = await supabase
        .from("comments")
        .update({ body: body.trim(), updated_at: new Date().toISOString() })
        .eq("id", commentId)
        .eq("user_id", user.id);

    if (error) {
        console.error("editComment:", error);
        throw new Error("No se pudo editar el comentario");
    }
}

async function deleteComment(commentId) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión");

    const { error } = await supabase
        .from("comments")
        .delete()
        .eq("id", commentId)
        .eq("user_id", user.id);

    if (error) {
        console.error("deleteComment:", error);
        throw new Error("No se pudo borrar el comentario");
    }
}

// Reportar un comentario ajeno (migración 021). Un mismo usuario reporta
// cada comentario una sola vez: si ya lo había hecho, se toma como enviado.
const MOTIVOS_REPORTE = ["spam", "ofensivo", "spoiler", "otro"];

async function reportComment(commentId, reason) {
    const user = await getCurrentUserAsync();
    if (!user) throw new Error("Debés iniciar sesión");
    const motivo = MOTIVOS_REPORTE.includes(reason) ? reason : "otro";

    const { error } = await supabase
        .from("comment_reports")
        .insert({ comment_id: commentId, reporter_id: user.id, reason: motivo });

    if (error && error.code !== "23505") {
        console.error("reportComment:", error);
        throw new Error("No se pudo enviar el reporte");
    }
    return { already: !!error };
}

// ─── API pública ──────────────────────────────────────────────────
const AppSupabase = Object.freeze({
    client: supabase,
    auth:   supabase.auth,
    db:     supabase,

    supabaseUserName: supabaseUserName,
    getCurrentUser:     () => getCurrentUserAsync(),
    getCurrentUserSync: () => _currentUser,
    isSignedIn:         () => !!_currentUser,

    loadItemStates,
    loadProfile,
    loadApodo,
    saveApodo,
    saveMascot,
    loadProfileMascots,
    loadPublicMascot,
    loadProgress,
    loadAllProgress,
    saveItemState,
    saveUserProfile,
    setProgress,
    setProgressBulk,
    addExperience,

    loadComments,
    addComment,
    editComment,
    deleteComment,
    reportComment,
    likeComment,
    unlikeComment,
    loadMyCommentLikes,
    loadActivityFeed,
    getPublicProfile,
    isUsernameAvailable,
    getProfileVisibility,
    setProfileVisibility,

    signInWithGoogle,
    signOutGoogle,
    signInWithEmail,
    signUpWithEmail,
    resendSignupEmail,
    sendPasswordReset,
    updatePassword,
    grantProgressXp,

    onAuthChange(listener) {
        if (typeof listener !== "function") return () => {};
        authListeners.add(listener);
        const detail = { user: _currentUser, username: supabaseUserName(_currentUser) };
        listener(detail);
        return () => authListeners.delete(listener);
    }
});

// ==================================================================
// ─── EXPOSICIÓN GLOBAL ────────────────────────────────────────────
// ==================================================================
window.AppSupabase = AppSupabase;
window.AppSupabaseReady = Promise.resolve(AppSupabase);
window.dispatchEvent(new CustomEvent('supabase-ready', { detail: AppSupabase }));
// Disparar evento de sesión inicial en el próximo macrotask,
// después de que los scripts defer hayan registrado sus listeners.
setTimeout(function () {
    window.dispatchEvent(new CustomEvent("supabase-auth-changed", {
        detail: { user: _currentUser, username: supabaseUserName(_currentUser) }
    }));
}, 0);

} // end else (configOk)


