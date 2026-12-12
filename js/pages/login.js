(function () {
    "use strict";

    // Traducción con fallback al español si i18n aún no cargó.
    function loginTr(key, fallback, args) {
        if (window.AppI18n && typeof window.AppI18n.t === 'function') {
            const out = window.AppI18n.t(key, args);
            if (out && out.charAt(0) !== '[') return out;
        }
        return fallback;
    }

    const form = document.getElementById("loginForm");
    const title = document.getElementById("loginTitle");
    const tabLogin = document.getElementById("tabLogin");
    const tabRegister = document.getElementById("tabRegister");
    const usernameField = document.getElementById("usernameField");
    const usernameInput = document.getElementById("usernameInput");
    const emailInput = document.getElementById("emailInput");
    const passwordInput = document.getElementById("passwordInput");
    const submitBtn = document.getElementById("submitBtn");
    const googleBtn = document.getElementById("googleBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const status = document.getElementById("loginStatus");
    const forgotBtn = document.getElementById("forgotBtn");
    const passwordLabel = document.getElementById("passwordLabel");
    function isFileProtocol() { return window.location.protocol === "file:"; }
    let mode = "login";

    // ── Volver a la página desde donde se abrió el login ───────────────
    // Guardamos la URL de origen para regresar ahí después de iniciar sesión
    // (incluido el rodeo de Google OAuth, que recarga Login.html al volver).
    const RETURN_KEY = "ad-login-return";
    // ¿Volvemos de Google/confirmación de correo? La URL trae tokens/código.
    // El enlace de "olvidé mi contraseña" también trae tokens, pero no hay
    // que redirigir: primero se elige la contraseña nueva (modo "reset").
    const returningFromRecovery = /type=recovery/.test(window.location.hash + window.location.search);
    const returningFromOAuth = !returningFromRecovery && /access_token=|refresh_token=|[?&]code=/.test(
        window.location.hash + window.location.search
    );
    let oauthRedirectDone = false;

    // Devuelve una ruta interna segura (mismo origen y distinta de login), o "".
    function sanitizeReturnUrl(url) {
        if (!url) return "";
        try {
            const u = new URL(url, window.location.href);
            if (u.origin !== window.location.origin) return "";
            const file = (u.pathname.split("/").pop() || "").toLowerCase();
            if (file === "login.html") return "";
            return u.pathname + u.search + u.hash;
        } catch (_) {
            return "";
        }
    }

    function storeReturnUrl(url) {
        const clean = sanitizeReturnUrl(url);
        if (!clean) return;
        try { sessionStorage.setItem(RETURN_KEY, clean); } catch (_) {}
        try { localStorage.setItem(RETURN_KEY, clean); } catch (_) {}
    }

    function clearReturnUrl() {
        try { sessionStorage.removeItem(RETURN_KEY); } catch (_) {}
        try { localStorage.removeItem(RETURN_KEY); } catch (_) {}
    }

    function getStoredReturnUrl() {
        try {
            const s = sessionStorage.getItem(RETURN_KEY);
            if (s) return s;
        } catch (_) {}
        try {
            return localStorage.getItem(RETURN_KEY) || "";
        } catch (_) {
            return "";
        }
    }

    // Ruta a la que volver tras iniciar sesión (fallback: inicio).
    function resolveReturnUrl() {
        return getStoredReturnUrl() || "index.html";
    }

    function redirectToReturn() {
        const target = resolveReturnUrl();
        clearReturnUrl();
        window.location.href = target;
    }

    // En una llegada nueva a login (no volviendo de OAuth), recordamos la
    // página de origen. Prioridad: ?return=..., luego el referente.
    if (!returningFromOAuth) {
        let origin = "";
        try {
            origin = new URLSearchParams(window.location.search).get("return") || "";
        } catch (_) {}
        origin = sanitizeReturnUrl(origin) || sanitizeReturnUrl(document.referrer);
        if (origin) storeReturnUrl(origin);
        else clearReturnUrl(); // evitar quedarnos con un destino viejo
    }

    function setStatus(message) {
        status.textContent = message || "";
    }

    // ── Reenvío del correo de confirmación ─────────────────────────────
    // Tras registrarse sin sesión (hay que confirmar el correo) aparece un
    // botón "Reenviar correo" con espera entre intentos y la nota de spam.
    const RESEND_WAIT_S = 60;
    let resendBox = null;
    let resendTimer = null;
    let resendEmail = "";

    function notify(kind, message) {
        if (window.Toast && typeof window.Toast[kind] === "function") window.Toast[kind](message);
        else setStatus(message);
    }

    function stopResendTimer() {
        if (resendTimer) { clearInterval(resendTimer); resendTimer = null; }
    }

    function hideResend() {
        stopResendTimer();
        if (resendBox) resendBox.hidden = true;
    }

    function startResendWait(btn) {
        stopResendTimer();
        let left = RESEND_WAIT_S;
        const paint = () => {
            btn.disabled = left > 0;
            btn.textContent = left > 0
                ? loginTr('login.resend.espera', "Reenviar en {s} s", { s: left }).replace('{s}', String(left))
                : loginTr('login.resend.boton', "Reenviar correo");
        };
        paint();
        resendTimer = setInterval(() => {
            left -= 1;
            paint();
            if (left <= 0) stopResendTimer();
        }, 1000);
    }

    function ensureResendBox() {
        if (resendBox) return resendBox;
        resendBox = document.createElement("div");
        resendBox.className = "login-resend";
        resendBox.id = "loginResend";
        resendBox.hidden = true;
        const note = document.createElement("p");
        note.className = "login-resend-note";
        note.textContent = loginTr('login.resend.nota', "¿No te llegó? Mirá en spam o correo no deseado.");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "login-btn login-resend-btn";
        btn.id = "resendBtn";
        btn.addEventListener("click", () => resendConfirmation(btn));
        resendBox.appendChild(note);
        resendBox.appendChild(btn);
        status.insertAdjacentElement("afterend", resendBox);
        return resendBox;
    }

    function showResend(email) {
        resendEmail = email;
        const box = ensureResendBox();
        box.hidden = false;
        // El correo recién se mandó: la primera espera arranca ya.
        startResendWait(box.querySelector("button"));
    }

    async function resendConfirmation(btn) {
        if (!resendEmail || btn.disabled) return;
        const client = await getClient();
        if (!client || typeof client.resendSignupEmail !== "function") {
            notify("error", describeSupabaseUnavailableReason());
            return;
        }
        btn.disabled = true;
        btn.textContent = loginTr('login.resend.enviando', "Reenviando...");
        try {
            await client.resendSignupEmail(resendEmail);
            notify("success", loginTr('login.resend.ok', "Te reenviamos el correo de confirmación a {email}.", { email: resendEmail })
                .replace('{email}', resendEmail));
        } catch (error) {
            const message = String(error?.message || "");
            notify("error", loginTr('login.resend.error', "No se pudo reenviar el correo: {message}", { message: message })
                .replace('{message}', message));
        } finally {
            // Con éxito o con error (p. ej. límite de envíos), otra espera.
            startResendWait(btn);
        }
    }

    function setMode(nextMode) {
        mode = nextMode;
        hideResend();
        if (mode === "reset") {
            applyResetLayout();
            title.textContent = loginTr('login.reset.titulo', "Elegí una contraseña nueva");
            submitBtn.textContent = loginTr('login.reset.guardar', "Guardar contraseña");
            if (passwordLabel) passwordLabel.textContent = loginTr('login.reset.label', "Contraseña nueva");
            passwordInput.autocomplete = "new-password";
            passwordInput.value = "";
            setStatus("");
            return;
        }
        if (passwordLabel) passwordLabel.textContent = loginTr('login.contrasena', "Contraseña");
        if (forgotBtn) forgotBtn.hidden = mode === "register";
        const isRegister = mode === "register";
        tabLogin.classList.toggle("is-active", !isRegister);
        tabRegister.classList.toggle("is-active", isRegister);
        tabLogin.setAttribute("aria-pressed", isRegister ? "false" : "true");
        tabRegister.setAttribute("aria-pressed", isRegister ? "true" : "false");
        usernameField.classList.toggle("is-hidden", !isRegister);
        usernameInput.required = isRegister;
        passwordInput.autocomplete = isRegister ? "new-password" : "current-password";
        title.textContent = isRegister ? loginTr('login.msg.crear_cuenta', "Crear cuenta") : loginTr('login.msg.iniciar_sesion', "Iniciar sesión");
        submitBtn.textContent = isRegister ? loginTr('login.msg.crear_cuenta', "Crear cuenta") : loginTr('login.msg.entrar', "Entrar");
        setStatus("");
    }

    function userDisplayName(user) {
        if (!user) return "";
        return user.user_metadata?.username
            || user.user_metadata?.name
            || user.user_metadata?.full_name
            || (user.email ? user.email.split("@")[0] : "")
            || loginTr('nav.usuario', "Usuario");
    }

    // Adapta el panel según haya sesión o no: invitado ve el formulario y
    // NO ve "Cerrar sesión"; logueado ve solo su estado + "Cerrar sesión".
    // Modo "reset": solo el campo de contraseña nueva y el botón de guardar.
    function applyResetLayout() {
        const tabsEl = document.querySelector(".login-tabs");
        const emailField = emailInput ? emailInput.closest(".login-field") : null;
        const passField = passwordInput ? passwordInput.closest(".login-field") : null;
        if (tabsEl) tabsEl.style.display = "none";
        if (usernameField) usernameField.style.display = "none";
        if (emailField) emailField.style.display = "none";
        if (passField) passField.style.display = "";
        if (forgotBtn) forgotBtn.hidden = true;
        emailInput.required = false;
        usernameInput.required = false;
        submitBtn.style.display = "";
        googleBtn.style.display = "none";
        logoutBtn.style.display = "none";
    }

    function applyAuthState(user) {
        if (mode === "reset") { applyResetLayout(); return; }
        const loggedIn = !!user;
        const tabsEl = document.querySelector(".login-tabs");
        const emailField = emailInput ? emailInput.closest(".login-field") : null;
        const passField = passwordInput ? passwordInput.closest(".login-field") : null;

        if (tabsEl) tabsEl.style.display = loggedIn ? "none" : "";
        if (usernameField) usernameField.style.display = loggedIn ? "none" : "";
        if (emailField) emailField.style.display = loggedIn ? "none" : "";
        if (passField) passField.style.display = loggedIn ? "none" : "";
        emailInput.required = !loggedIn;
        submitBtn.style.display = loggedIn ? "none" : "";
        googleBtn.style.display = loggedIn ? "none" : "";
        logoutBtn.style.display = loggedIn ? "" : "none";

        if (loggedIn) {
            hideResend();
            title.textContent = loginTr('login.msg.tu_cuenta', "Tu cuenta");
            setStatus(loginTr('login.msg.conectado', "Conectado como {name}.", { name: userDisplayName(user) }));
        } else {
            title.textContent = mode === "register" ? loginTr('login.msg.crear_cuenta', "Crear cuenta") : loginTr('login.msg.iniciar_sesion', "Iniciar sesión");
        }
    }

    async function getClient() {
        if (window.AppSupabase) return window.AppSupabase;
        if (window.AppSupabaseReady) {
            const ready = await window.AppSupabaseReady;
            if (ready) return ready;
            // Login necesita el cliente sí o sí: si el cargador decidió no
            // bajarlo (por ejemplo, no reconoció la dirección de esta página),
            // se carga ahora.
            if (typeof window.__loadSupabase === 'function') return await window.__loadSupabase();
            return null;
        }
        if (typeof window.waitForSupabase === 'function') return await window.waitForSupabase();
        return new Promise((resolve) => {
            let waited = 0;
            const t = setInterval(() => {
                waited += AnimeDestiny.Constants.POLL_INTERVAL_MS || 100;
                if (window.AppSupabase) { clearInterval(t); resolve(window.AppSupabase); return; }
                if (waited >= (AnimeDestiny.Constants.SUPABASE_WAIT_TIMEOUT_MS || 8000)) { clearInterval(t); resolve(null); }
            }, 100);
        });
    }

    function saveLocalUser() {
        if (typeof window.refreshUserUi === "function") window.refreshUserUi();
    }

    function describeSupabaseUnavailableReason() {
        if (window.location.protocol === "file:") {
            return loginTr('login.msg.file_protocol', "Abrí la página con un servidor local (node tools/serve.cjs). Supabase no funciona bien desde file://.");
        }
        if (!window.AppConfig?.supabaseUrl || !window.AppConfig?.supabaseAnonKey) {
            return loginTr('login.msg.falta_config', "Falta la configuración de Supabase en js/core/config.js.");
        }
        if (navigator.onLine === false) {
            return loginTr('login.msg.sin_red', "No hay conexión de red.");
        }
        if (!window.AppSupabase && !window.AppSupabaseReady) {
            return loginTr('login.msg.no_cargo', "No se cargó Supabase. Revisá la conexión o abrí la app desde un servidor local.");
        }
        return loginTr('login.msg.no_disponible', "Supabase no está disponible. Revisá la conexión y recargá la página.");
    }

    function goHomeSoon() {
        let redirected = false;
        function doRedirect() {
            if (redirected) return;
            redirected = true;
            redirectToReturn();
        }
        window.addEventListener("supabase-auth-changed", function handler(e) {
            if (e.detail?.user) {
                window.removeEventListener("supabase-auth-changed", handler);
                setTimeout(doRedirect, AnimeDestiny.Constants.LOGIN_REDIRECT_DELAY_MS || 200);
            }
        });
        setTimeout(doRedirect, AnimeDestiny.Constants.LOGIN_FALLBACK_REDIRECT_MS || 1500);
    }

    tabLogin.addEventListener("click", () => setMode("login"));
    tabRegister.addEventListener("click", () => setMode("register"));

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const client = await getClient();
        if (!client) {
            setStatus(describeSupabaseUnavailableReason());
            return;
        }

        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const username = usernameInput.value.trim();

        if (mode === "reset") {
            if (password.length < (AnimeDestiny.Constants.MIN_PASSWORD_LENGTH || 6)) {
                setStatus(loginTr('login.msg.pass_corta', "La contraseña debe tener al menos 6 caracteres."));
                return;
            }
            if (typeof client.updatePassword !== "function") {
                setStatus(describeSupabaseUnavailableReason());
                return;
            }
            submitBtn.disabled = true;
            setStatus(loginTr('login.reset.guardando', "Guardando..."));
            try {
                await client.updatePassword(password);
                setStatus(loginTr('login.reset.ok', "Listo, ya podés usar tu contraseña nueva."));
                goHomeSoon();
            } catch (error) {
                setStatus(loginTr('login.msg.error', "Error: {message}", { message: String(error?.message || "") }));
            } finally {
                submitBtn.disabled = false;
            }
            return;
        }

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setStatus(loginTr('login.msg.correo_invalido', "Ingresá un correo válido."));
            return;
        }
        if (password.length < (AnimeDestiny.Constants.MIN_PASSWORD_LENGTH || 6)) {
            setStatus(loginTr('login.msg.pass_corta', "La contraseña debe tener al menos 6 caracteres."));
            return;
        }
        if (mode === "register" && username.length < (AnimeDestiny.Constants.MIN_USERNAME_LENGTH || 3)) {
            setStatus(loginTr('login.msg.usuario_corto', "El usuario debe tener al menos 3 caracteres."));
            return;
        }

        submitBtn.disabled = true;
        setStatus(mode === "register" ? loginTr('login.msg.creando', "Creando cuenta...") : loginTr('login.msg.iniciando', "Iniciando sesión..."));

        try {
            if (mode === "register") {
                const data = await client.signUpWithEmail(email, password, username);
                saveLocalUser();
                if (window.AnimeDestiny && AnimeDestiny.track) AnimeDestiny.track('registro');
                if (data?.session) {
                    setStatus(loginTr('login.msg.cuenta_entrando', "Cuenta creada. Entrando..."));
                    goHomeSoon();
                } else {
                    setStatus(loginTr('login.msg.cuenta_confirmar', "Cuenta creada. Revisá tu correo para confirmarla."));
                    showResend(email);
                }
            } else {
                const data = await client.signInWithEmail(email, password);
                saveLocalUser();
                setStatus(loginTr('login.msg.sesion_iniciada', "Sesión iniciada."));
                goHomeSoon();
            }
        } catch (error) {
            const message = String(error?.message || "");
            if (message.toLowerCase().includes("invalid login")) {
                setStatus(loginTr('login.msg.credenciales', "Correo o contraseña incorrectos."));
            } else if (message.toLowerCase().includes("email not confirmed")) {
                setStatus(loginTr('login.msg.no_confirmado', "Confirmá tu correo antes de iniciar sesión."));
            } else {
                setStatus(loginTr('login.msg.error', "Error: {message}", { message: message }));
            }
        } finally {
            submitBtn.disabled = false;
        }
    });

    googleBtn.addEventListener("click", async () => {
        const client = await getClient();
        if (!client) {
            setStatus(describeSupabaseUnavailableReason());
            return;
        }
        if (typeof client.signInWithGoogle !== 'function') {
            setStatus(loginTr('login.msg.google_no', "El inicio con Google no está habilitado en esta configuración."));
            return;
        }
        setStatus(loginTr('login.msg.abriendo_google', "Abriendo Google..."));
        try {
            await client.signInWithGoogle();
        } catch (error) {
            setStatus(loginTr('login.msg.google_error', "No se pudo iniciar con Google: {message}", { message: error?.message || "" }));
        }
    });

    // ── Olvidé mi contraseña ───────────────────────────────────────────
    // Usa el correo ya escrito; si falta, lo pide sin salir del formulario.
    const FORGOT_WAIT_S = 60;
    if (forgotBtn) forgotBtn.addEventListener("click", async () => {
        const email = emailInput.value.trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setStatus(loginTr('login.olvide.falta_correo', "Escribí tu correo arriba y tocá de nuevo \"¿Olvidaste tu contraseña?\"."));
            emailInput.focus();
            return;
        }
        const client = await getClient();
        if (!client || typeof client.sendPasswordReset !== "function") {
            setStatus(describeSupabaseUnavailableReason());
            return;
        }
        forgotBtn.disabled = true;
        setStatus(loginTr('login.olvide.enviando', "Enviando el enlace..."));
        try {
            await client.sendPasswordReset(email);
            setStatus(loginTr('login.olvide.ok', "Si hay una cuenta con {email}, te mandamos un enlace para elegir una contraseña nueva. Mirá también en spam.", { email: email })
                .replace('{email}', email));
        } catch (error) {
            setStatus(loginTr('login.msg.error', "Error: {message}", { message: String(error?.message || "") }));
        } finally {
            // Supabase limita los envíos: una espera evita errores de "rate limit".
            setTimeout(() => { forgotBtn.disabled = false; }, FORGOT_WAIT_S * 1000);
        }
    });

    logoutBtn.addEventListener("click", async () => {
        const client = await getClient();
        try {
            if (client?.signOutGoogle) await client.signOutGoogle();
        } finally {
            if (typeof window.refreshUserUi === "function") window.refreshUserUi();
            applyAuthState(null);
            setStatus(loginTr('login.msg.sesion_cerrada', "Sesión cerrada."));
        }
    });

    if (isFileProtocol()) {
        setStatus(loginTr('login.msg.file_warn', "⚠️ Estás usando file://. Usá un servidor local: node tools/serve.cjs"));
    }

    // Reaccionar al estado de sesión (se dispara de inmediato con el estado actual)
    getClient().then((client) => {
        if (client?.onAuthChange) {
            client.onAuthChange((detail) => {
                if (detail?.event === "PASSWORD_RECOVERY" && mode !== "reset") setMode("reset");
                applyAuthState(detail?.user || null);
                if (detail?.user && mode !== "reset") {
                    saveLocalUser();
                    // Volvimos de Google (o confirmación de correo) y ya hay
                    // sesión: regresamos a la página desde donde se abrió login.
                    if (returningFromOAuth && !oauthRedirectDone) {
                        oauthRedirectDone = true;
                        setStatus(loginTr('login.msg.volviendo', "Sesión iniciada. Volviendo..."));
                        setTimeout(
                            redirectToReturn,
                            AnimeDestiny.Constants.LOGIN_REDIRECT_DELAY_MS || 200
                        );
                    }
                }
            });
        }
    });

    // Login.html?modo=registro (CTA "Crear cuenta" de la home) abre directo en registro.
    let initialMode = returningFromRecovery ? "reset" : "login";
    try {
        const modo = new URLSearchParams(window.location.search).get("modo") || "";
        if (!returningFromRecovery && (modo === "registro" || modo === "register")) initialMode = "register";
    } catch { /* URL rara: queda en login */ }
    setMode(initialMode);
    // i18n reescribe título y botón en DOMContentLoaded con los textos de
    // "Iniciar sesión": reaplicar el modo después para no mezclar.
    if (initialMode !== "login" && document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => setMode(initialMode), { once: true });
    }
    applyAuthState(null); // por defecto: vista de invitado (oculta "Cerrar sesión")

    // Para tests: estado del bloque de reenvío.
    window.__loginResend = { show: showResend, hide: hideResend, waitSeconds: RESEND_WAIT_S };
})();




