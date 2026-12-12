(() => {
    "use strict";

    const path = window.location.pathname.toLowerCase();

    /**
     * Nombre del archivo actual, sin carpeta ni extension ("manga", "index").
     *
     * Todo lo que depende de "en que pagina estoy" se resuelve con esto y no
     * con path.includes(...): el substring encendia el item equivocado apenas
     * el nombre de una pagina aparecia dentro del de otra o de una carpeta del
     * deploy. Ademas "ranking.html" no contenia ninguno de los nombres
     * buscados, asi que la pagina quedaba sin marcar en la barra.
     */
    const archivo = (path.split("/").pop() || "index.html").replace(/\.html?$/, "") || "index";

    const t = (clave, porDefecto) => (window.AppI18n ? window.AppI18n.t(clave) : porDefecto);

    /**
     * Destinos de la barra, partidos en dos niveles.
     *
     * Los primarios son los cuatro que se usan todo el tiempo; el resto vive en
     * el desplegable "Mas". Con todo suelto la barra de arriba se apretaba en
     * pantallas medianas y el bottom nav de mobile no da para siete pestañas,
     * asi que comparar.html y top.html habian quedado fuera de la navegacion:
     * solo se llegaba a ellas desde una card del index.
     */
    const NAV_PRIMARIOS = [
        { id: "anime", href: "anime.html", icon: "clapperboard", i18n: "nav.anime", corto: "nav.anime", def: "Anime" },
        { id: "manga", href: "manga.html", icon: "book-open", i18n: "nav.manga", corto: "nav.manga", def: "Manga" },
        { id: "novelas", href: "novelas.html", icon: "book", i18n: "nav.novelas", corto: "nav.novelas", def: "Novelas" },
        // "Mis Listas" no entra en una linea en el tab de mobile y desalinea el
        // icono, asi que ahi se rotula con la clave corta.
        { id: "mis-listas", href: "mis-listas.html", icon: "heart", i18n: "nav.mis_listas", corto: "nav.listas", def: "Mis Listas", defCorto: "Listas" }
    ];

    const NAV_SECUNDARIOS = [
        { id: "retos", href: "retos.html", icon: "target", i18n: "nav.retos", def: "Retos" },
        { id: "calendario", href: "calendario.html", icon: "calendar-days", i18n: "nav.calendario", def: "Calendario" },
        { id: "ranking", href: "ranking.html", icon: "trophy", i18n: "nav.ranking", def: "Ranking de títulos" },
        { id: "comparar", href: "comparar.html", icon: "columns-2", i18n: "nav.comparar", def: "Comparar" },
        { id: "escena", href: "escena.html", icon: "scan-search", i18n: "nav.escena", def: "\u00BFQu\u00E9 anime es?" },
        // El ranking de jugadores (top.html) esta oculto desde el 12-12-2026:
        // con pocos jugadores se veia vacio. Para mostrarlo de nuevo, volver a
        // agregar { id: "top", href: "top.html", icon: "crown",
        // i18n: "nav.top_jugadores", def: "Ranking de jugadores" }, el link de
        // ranking.html, y sacar top.html de NO_INDEXABLES en tools/build.js.
        { id: "configuracion", href: "configuracion.html", icon: "settings", i18n: "nav.configuracion", def: "Configuración" }
    ];

    const paginaActiva = NAV_PRIMARIOS.some((l) => l.id === archivo) ? archivo : null;
    // Estando en una pagina del desplegable, el que se marca es el boton "Mas":
    // si no, la barra queda sin ningun item encendido y no se sabe donde uno esta.
    const secundarioActivo = NAV_SECUNDARIOS.some((l) => l.id === archivo) ? archivo : null;

    // Paginas con texto propio en el pie; el resto (404, privacidad, terminos)
    // cae al generico de index.
    const PAGINAS_CON_PIE = [
        "mis-listas", "anime", "manga", "novelas", "comparar",
        "detalle", "configuracion", "usuario", "login", "ranking", "top"
    ];
    const pageKey = PAGINAS_CON_PIE.indexOf(archivo) !== -1 ? archivo : "index";


    const ensureMainTarget = () => {
        if (document.getElementById('main-content')) return;
        const candidates = [
            document.querySelector('main'),
            document.querySelector('.login-shell'),
            document.querySelector('.profile-dashboard'),
            document.querySelector('.catalog-layout'),
            document.querySelector('.menu-container'),
            document.querySelector('.featured'),
            document.querySelector('.hero-menu')
        ].filter(Boolean);
        if (!candidates.length) return;
        const target = candidates[0];
        if (target.id) return; // no sobrescribir id existente (ej: main-container)
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    };

    // ── NAV BRAND ──
    const injectNavBrand = () => {
        const el = document.getElementById("nav-brand-container");
        if (!el) return;
        el.innerHTML = `<a class="nav-brand" href="index.html" aria-label="Mirudoku">
<span class="nav-brand-mark"><img src="images/brand/mirudoku-mark.svg" alt="" aria-hidden="true"></span>
<span class="nav-brand-copy">
<span class="nav-brand-name"><span class="nav-brand-anime">Miru</span><span class="nav-brand-destiny">doku</span></span>
<span class="nav-brand-jp">&gt; \u898B\u308B\u30FB\u8AAD\u3080 &lt;</span>
</span>
</a>`;
    };

    // ── NAV LINKS ──
    const injectNavLinks = () => {
        const el = document.getElementById("nav-links-container");
        if (!el) return;

        const isDetail = archivo === "detalle";

        let html = "";
        for (let i = 0; i < NAV_PRIMARIOS.length; i++) {
            const l = NAV_PRIMARIOS[i];
            let cls = "nav-btn";
            let current = "";
            let dataCat = "";
            if (l.id === paginaActiva) {
                cls += " active";
                current = ' aria-current="page"';
            }
            if (isDetail && i < 3) {
                dataCat = ` data-nav-cat="${l.id}"`;
            }
            html += `<a href="${l.href}" class="${cls}"${current}${dataCat}>
<span class="nav-icon" aria-hidden="true"><i data-lucide="${l.icon}"></i></span><span data-i18n="${l.i18n}">${t(l.i18n, l.def)}</span>
</a>`;
        }

        // Saliendo de un catálogo (anime/manga/novelas) hacia una página del
        // "Más", se guarda la posición del scroll para devolverla al volver.
        // Solo ahí tiene sentido: es donde vive rememberCatalogPosition y donde
        // hay una lista larga que perder. data-remember-catalog guarda la
        // posición al click; data-restore-catalog pide restaurarla al volver
        // (ambos los maneja installSecurityHandlers + restoreCatalogPosition).
        const enCatalogo = archivo === "anime" || archivo === "manga" || archivo === "novelas";
        const detourAttrs = enCatalogo ? ' data-remember-catalog="1" data-restore-catalog="1"' : '';

        const itemsMas = NAV_SECUNDARIOS.map((l) => {
            const current = l.id === secundarioActivo ? ' aria-current="page"' : '';
            const cls = l.id === secundarioActivo ? ' is-active' : '';
            return `<a href="${l.href}" class="nav-more-item${cls}"${current}${detourAttrs}>
<span class="nav-more-icon" aria-hidden="true"><i data-lucide="${l.icon}"></i></span><span data-i18n="${l.i18n}">${t(l.i18n, l.def)}</span>
</a>`;
        }).join("");

        html += `<div class="nav-more">
<button class="nav-btn nav-more-btn${secundarioActivo ? " active" : ""}" type="button" aria-expanded="false" aria-haspopup="true" aria-controls="nav-more-menu">
<span class="nav-icon" aria-hidden="true"><i data-lucide="chevron-down"></i></span><span data-i18n="nav.mas">${t("nav.mas", "Más")}</span>
</button>
<div class="nav-more-menu" id="nav-more-menu" hidden>${itemsMas}</div>
</div>`;

        // Un solo landmark de navegación: si el contenedor ya está dentro de
        // <nav class="destiny-navbar"> (todas las páginas), la etiqueta va en
        // ese <nav>; si no, el div hace de navegación. Nunca <nav> anidados.
        const navLabel = t("nav.aria_principal", "Navegación principal");
        const outerNav = el.closest("nav");
        if (outerNav) {
            if (!outerNav.hasAttribute("aria-label")) outerNav.setAttribute("aria-label", navLabel);
            el.innerHTML = `<div class="nav-links">${html}</div>`;
        } else {
            el.innerHTML = `<div class="nav-links" role="navigation" aria-label="${navLabel}">${html}</div>`;
        }
        wireNavMore(el);
    };

    // ── DESPLEGABLE "MÁS" ──
    const wireNavMore = (scope) => {
        const wrap = scope.querySelector(".nav-more");
        if (!wrap) return;
        const btn = wrap.querySelector(".nav-more-btn");
        const menu = wrap.querySelector(".nav-more-menu");
        if (!btn || !menu) return;

        const abrir = (estado) => {
            menu.hidden = !estado;
            wrap.classList.toggle("is-open", estado);
            btn.setAttribute("aria-expanded", String(estado));
        };

        // Solo por click. Antes tambien abria con hover, y como el panel esta
        // pegado a "Más", con solo rozar el boton se desplegaba y quedaba
        // tapando el contenido de abajo sin que nadie lo pidiera. Ahora se abre
        // al tocarlo y se contrae al volver a tocarlo (o al clickear afuera, con
        // Escape, o al scrollear).
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            abrir(menu.hidden);
        });

        // Cerrar al clickear afuera o con Escape: sin esto el panel queda
        // abierto tapando el contenido despues de navegar con el teclado.
        document.addEventListener("click", (e) => {
            if (!menu.hidden && !wrap.contains(e.target)) abrir(false);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !menu.hidden) {
                abrir(false);
                btn.focus();
            }
        });

        // Los usa el botón "Más" del bottom nav, que vive en otro contenedor.
        window.__navMoreOpen = () => abrir(true);
        window.__navMoreClose = () => abrir(false);
    };

    /**
     * Retraer la navbar al bajar y devolverla al subir.
     *
     * La barra mide 76px y esta sticky: en una ficha larga o en el catalogo se
     * come esa franja de pantalla todo el tiempo. Ahora se esconde cuando el
     * lector va hacia abajo y vuelve apenas hace el gesto de subir, que es
     * cuando la va a necesitar.
     *
     * `is-scrolled` (compactar el padding) ya estaba escrita en el CSS pero
     * nadie la encendia: la barra se veia siempre igual de alta.
     *
     * Solo en desktop: por debajo de 700px la navbar de arriba ya vive fuera de
     * pantalla y la maneja el boton "Mas" del bottom nav, asi que meterle un
     * translate por scroll la dejaria peleando consigo misma.
     */
    const wireNavAutoHide = () => {
        const nav = document.querySelector('.destiny-navbar');
        if (!nav) return;

        const esMobile = () => window.matchMedia('(max-width: 700px)').matches;

        // Umbral de arranque: por debajo de esto la barra no se esconde nunca.
        // Sin el, el rebote elastico del final de la pagina o un scroll de dos
        // pixeles ya la hacian parpadear.
        const INICIO = 120;
        const MINIMO_GESTO = 8;

        let ultimo = window.scrollY;
        let pendiente = false;

        const evaluar = () => {
            pendiente = false;
            const y = Math.max(0, window.scrollY);
            const delta = y - ultimo;

            if (esMobile()) {
                nav.classList.remove('is-hidden', 'is-scrolled');
                ultimo = y;
                return;
            }

            nav.classList.toggle('is-scrolled', y > 10);

            if (Math.abs(delta) < MINIMO_GESTO) return;

            // El desplegable "Más" abierto tapa el contenido de abajo. Al hacer
            // scroll se cierra: asi deja de cubrir lo que se esta leyendo y la
            // barra puede retraerse sin arrastrarlo puesto.
            if (nav.querySelector('.nav-more.is-open') && typeof window.__navMoreClose === 'function') {
                window.__navMoreClose();
            }

            const bajando = delta > 0 && y > INICIO;
            nav.classList.toggle('is-hidden', bajando);

            ultimo = y;
        };

        // El handler corre en cada frame como mucho: el evento de scroll se
        // dispara muchisimo mas seguido que eso y no hace falta.
        window.addEventListener('scroll', () => {
            if (pendiente) return;
            pendiente = true;
            requestAnimationFrame(evaluar);
        }, { passive: true });

        // Con el teclado el foco puede caer en un item tapado por la barra
        // retraida; si el foco entra a la navbar, se muestra.
        nav.addEventListener('focusin', () => nav.classList.remove('is-hidden'));

        // Arranca visible: solo se retrae cuando el lector baja.
        evaluar();
    };

    // ── MOBILE BOTTOM NAV ──
    const injectMobileBottomNav = () => {
        if (document.querySelector('.mobile-bottom-nav')) return;

        // No inyectar en páginas de auth ni en el 404 (en el resto siempre debe
        // haber navegación visible: en mobile la navbar superior queda oculta)
        if (archivo === "login" || archivo === "404") return;

        // Las mismas cuatro pestañas que la barra de arriba; el resto queda
        // detrás del botón "Más", que despliega la navbar superior (en mobile
        // hace de hoja) con el menú secundario ya abierto.
        let html = '';
        for (let i = 0; i < NAV_PRIMARIOS.length; i++) {
            const tab = NAV_PRIMARIOS[i];
            const activeClass = tab.id === paginaActiva ? ' active' : '';
            const currentAttr = tab.id === paginaActiva ? ' aria-current="page"' : '';
            const clave = tab.corto || tab.i18n;
            html += `<a href="${tab.href}" class="bottom-tab${activeClass}"${currentAttr}>
<span class="bottom-tab-icon" aria-hidden="true"><i data-lucide="${tab.icon}"></i></span>
<span data-i18n="${clave}">${t(clave, tab.defCorto || tab.def)}</span>
</a>`;
        }

        html += `<button class="bottom-tab-more${secundarioActivo ? " active" : ""}" aria-label="${t("nav.mas", "Más")}" type="button">
<span class="bottom-tab-icon" aria-hidden="true"><i data-lucide="menu"></i></span>
<span data-i18n="nav.mas">${t("nav.mas", "Más")}</span>
</button>`;

        // Barra superior mínima en celular: la navbar de arriba se esconde (hace
        // de hoja del botón "Más"), así que sin esto no había marca ni forma
        // visible de entrar. No es fija: se va con el scroll y no tapa nada.
        // auth.js (refreshUserUi) actualiza el enlace de cuenta.
        if (!document.querySelector('.mobile-topbar')) {
            const topbar = document.createElement('div');
            topbar.className = 'mobile-topbar';
            topbar.innerHTML = `<a class="mobile-topbar-brand" href="index.html" aria-label="Mirudoku, ${t("nav.inicio", "Inicio")}">
<img src="images/brand/mirudoku-mark.svg" alt="" aria-hidden="true" width="26" height="26">
<span class="mobile-topbar-name">Miru<span>doku</span></span>
</a>
<a id="mobile-account-link" class="mobile-topbar-account" href="Login.html" data-i18n="nav.ingresar">${t("nav.ingresar", "Ingresar")}</a>`;
            const navbarTop = document.querySelector('.destiny-navbar');
            if (navbarTop && navbarTop.parentNode === document.body) document.body.insertBefore(topbar, navbarTop);
            else document.body.insertBefore(topbar, document.body.firstChild);
        }

        const nav = document.createElement('nav');
        nav.className = 'mobile-bottom-nav';
        nav.setAttribute('aria-label', 'Navegación móvil');
        nav.innerHTML = html;
        document.body.appendChild(nav);
        document.body.classList.add('has-bottom-nav');

        // "Más": sube la navbar desde abajo como hoja, con el usuario y los
        // destinos secundarios a la vista (las cuatro principales ya están en
        // esta barra, así que la hoja no las repite).
        const moreBtn = nav.querySelector('.bottom-tab-more');
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.setAttribute('aria-controls', 'nav-more-menu');

        const backdrop = document.createElement('div');
        backdrop.className = 'nav-sheet-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');
        document.body.appendChild(backdrop);

        // En celular la hoja cerrada vive fuera de pantalla pero sus links seguían
        // en el orden de tabulación: los primeros Tab caían en lugares invisibles.
        // `inert` la saca del foco y de los lectores de pantalla mientras está cerrada.
        const mqMobile = window.matchMedia('(max-width: 700px)');
        const sincronizarInert = () => {
            const navbar = document.querySelector('.destiny-navbar');
            if (navbar) navbar.inert = mqMobile.matches && !moreBtn.classList.contains('is-open');
        };

        const abrirHoja = (estado) => {
            const navbar = document.querySelector('.destiny-navbar');
            if (!navbar) return;
            navbar.classList.toggle('is-open', estado);
            moreBtn.classList.toggle('is-open', estado);
            moreBtn.setAttribute('aria-expanded', String(estado));
            document.body.classList.toggle('nav-sheet-open', estado);
            sincronizarInert();
        };
        const hojaAbierta = () => moreBtn.classList.contains('is-open');
        sincronizarInert();
        mqMobile.addEventListener('change', sincronizarInert);

        moreBtn.addEventListener('click', (e) => {
            // Sin esto el click sigue subiendo hasta el listener que cierra
            // el desplegable al tocar afuera.
            e.stopPropagation();
            abrirHoja(!hojaAbierta());
        });

        // Tocar una pestaña, el fondo o apretar Escape cierra la hoja.
        nav.addEventListener('click', (e) => {
            if (e.target.closest('.bottom-tab')) abrirHoja(false);
        });
        backdrop.addEventListener('click', () => abrirHoja(false));
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && hojaAbierta()) {
                abrirHoja(false);
                moreBtn.focus();
            }
        });

        // Al volver con el botón "atrás" el navegador puede restaurar la
        // página desde caché con la hoja todavía abierta.
        window.addEventListener('pageshow', () => abrirHoja(false));
    };

    // ── LOGIN / USER AREA ──
    const injectLoginButton = () => {
        const el = document.getElementById("nav-login-container");
        if (!el) return;
        if (archivo === "login") return;

        const ingresarText = window.AppI18n ? window.AppI18n.t("nav.ingresar") : "Ingresar";
        const invitadoText = window.AppI18n ? window.AppI18n.t("nav.usuario_invitado") : "...";
        el.innerHTML = `<div class="nav-user" id="nav-user">
<div class="nav-user-info">
<span id="nav-user-name" class="nav-user-name" data-i18n="nav.usuario_invitado">${invitadoText}</span>
<span id="nav-user-grade" class="nav-user-grade" hidden></span>
<a id="nav-user-btn" href="Login.html" class="nav-user-btn" data-i18n="nav.ingresar">${ingresarText}</a>
</div>
<div id="nav-user-avatar" class="nav-user-avatar"></div>
</div>`;

        // Refrescar la UI del usuario si auth.js ya cargó
        if (typeof window.refreshUserUi === 'function') {
            window.refreshUserUi();
        }

        // Cuando Supabase cargue, actualizar la UI del usuario
        window.addEventListener('supabase-ready', () => {
            if (typeof window.refreshUserUi === 'function') {
                window.refreshUserUi();
            }
        }, { once: true });
    };

    // ── FOOTER ──
    const FOOTER_DATA = {
        anime: {
            col1: { title: "Tips", text: 'Us\u00E1 la b\u00FAsqueda para filtrar r\u00E1pido y abr\u00ED "Detalle" para marcar cap\u00EDtulos.' },
            col2: { title: "Cuenta", text: 'Toc\u00E1 <strong>Ingresar</strong> para guardar tus listas.' }
        },
        manga: {
            col1: { title: "Tips", text: 'Entr\u00E1 a "Detalle" para marcar vol\u00FAmenes en verde y llevar progreso.' },
            col2: { title: "Cuenta", text: 'Si quer\u00E9s guardar tus listas, toc\u00E1 <strong>Ingresar</strong>.' }
        },
        novelas: {
            col1: { title: "Tips", text: "Us\u00E1 la b\u00FAsqueda para filtrar por t\u00EDtulo." },
            col2: { title: "Cuenta", text: 'Inici\u00E1 sesi\u00F3n para guardar tus "Me gusta" y "Vistos".' }
        },
        index: {
            col1: { title: "Mirudoku", text: "Cat\u00E1logo de anime, manga y novelas con detalle, progreso y listas por usuario." },
            col2: { title: "Cuenta", text: 'Toc\u00E1 <strong>Ingresar</strong> para guardar tu progreso y verlo en cualquier dispositivo.' }
        },
        comparar: {
            col1: { title: "Tip", text: "Pod\u00E9s comparar t\u00EDtulos de distintas categor\u00EDas." },
            col2: { title: "Detalle", text: "Desde la comparaci\u00F3n pod\u00E9s abrir el detalle de cada uno." }
        },
        detalle: {
            col1: { title: "PROGRESO", text: "Toc\u00E1 los cuadrados (vol\u00FAmenes/cap\u00EDtulos) para marcarlos en verde." },
            col2: { title: "LISTAS", text: "Us\u00E1 \u2764 y \uD83D\uDC41 en las cards para armar tus listas." }
        },
        configuracion: {
            col1: { title: "Configuraci\u00F3n", text: "Tus cambios se guardan localmente en este navegador." },
            col2: { title: "Consejo", text: "Activ\u00E1 cards compactas si quer\u00E9s ver m\u00E1s t\u00EDtulos sin hacer tanto scroll." },
            col3: { title: "Seguridad", text: "Si elimin\u00E1s el usuario, se borra su sesi\u00F3n y progreso local." }
        },
        usuario: {
            col1: { title: "Perfil", text: "Gestion\u00E1 tu informaci\u00F3n, preferencias y estad\u00EDsticas de uso." },
            col2: { title: "Acciones", text: "Us\u00E1 Mis listas para revisar guardados y el comparador para analizar dos t\u00EDtulos." }
        },
        "mis-listas": {
            col1: { title: "Tus listas", text: "Revis\u00E1 tus Me gusta, Vistos y progreso de cap\u00EDtulos/vol\u00FAmenes." },
            col2: { title: "Cuenta", text: "Todo se guarda en tu cuenta, as\u00ED no perd\u00E9s tu progreso." }
        },
        top: {
            col1: { title: "Ranking de jugadores", text: "Jugadores ordenados por nivel y experiencia total acumulada." },
            col2: { title: "Sub\u00ED de nivel", text: "Gan\u00E1s experiencia jugando los retos y siguiendo tus series." }
        },
        ranking: {
            col1: { title: "Ranking de t\u00EDtulos", text: "Anime, manga y novelas ordenados por la puntuaci\u00F3n de la comunidad." },
            col2: { title: "Detalle", text: "Toc\u00E1 cualquier fila para abrir la ficha completa del t\u00EDtulo." }
        }
    };

    const injectFooter = () => {
        const el = document.getElementById("footer-container");
        if (!el) return;

        const lang = window.AppI18n ? window.AppI18n.getLang() : "es";

        // Translate static footer titles/links
        const privacidadText = lang === "en" ? "Privacy" : "Privacidad";
        const terminosText = lang === "en" ? "Terms" : "Términos";

        const data = FOOTER_DATA[pageKey];
        if (!data) return;

        let cols = "";
        const entries = data.col3 ? [data.col1, data.col2, data.col3] : [data.col1, data.col2];

        for (let i = 0; i < entries.length; i++) {
            const c = entries[i];
            let title = c.title;
            let text = c.text;

            // Apply translations dynamically for footer if language is set to English
            if (lang === "en") {
                if (title === "Tips" || title === "Tip" || title === "Consejo") title = "Tips";
                else if (title === "Cuenta") title = "Account";
                else if (title === "Contacto") title = "Contact";
                else if (title === "PROGRESO") title = "PROGRESS";
                else if (title === "LISTAS") title = "LISTS";
                else if (title === "Configuraci\u00F3n" || title === "Configuracion") title = "Settings";
                else if (title === "Seguridad") title = "Security";
                else if (title === "Perfil") title = "Profile";
                else if (title === "Acciones") title = "Actions";
                else if (title === "Tus listas") title = "Your lists";
                else if (title === "Ranking de jugadores") title = "Player ranking";
                else if (title === "Ranking de t\u00EDtulos") title = "Title ranking";
                else if (title === "Sub\u00ED de nivel") title = "Level up";

                if (text.includes("b\u00FAsqueda para filtrar")) {
                    text = "Use search to filter quickly and open \"Detail\" to track chapters.";
                } else if (text.includes("para guardar tus listas.") && text.includes("Ingresar")) {
                    text = "Tap <strong>Log In</strong> to save your lists.";
                } else if (text.includes("marcar vol\u00FAmenes")) {
                    text = "Open \"Detail\" to mark green volumes and track progress.";
                } else if (text.includes("Si quer\u00E9s guardar tus listas")) {
                    text = "If you want to save your lists, tap <strong>Log In</strong>.";
                } else if (text.includes("filtrar por t\u00EDtulo")) {
                    text = "Use search to filter by title.";
                } else if (text.includes("guardar tus \"Me gusta\"")) {
                    text = "Log in to save your \"Likes\" and \"Watched\" items.";
                } else if (text.includes("Cat\u00E1logo de anime")) {
                    text = "Anime, manga and novel catalog with detail, progress and lists per user.";
                } else if (text.includes("cualquier dispositivo")) {
                    text = "Tap <strong>Log In</strong> to save your progress and see it on any device.";
                } else if (text.includes("comparar t\u00EDtulos de distintas")) {
                    text = "You can compare titles of different categories.";
                } else if (text.includes("comparaci\u00F3n pod\u00E9s abrir")) {
                    text = "From the comparison you can open the detail of each.";
                } else if (text.includes("cuadrados (vol\u00FAmenes")) {
                    text = "Tap the squares (volumes/chapters) to mark them green.";
                } else if (text.includes(" cards para armar")) {
                    text = "Use \u2764 and \uD83D\uDC41 on cards to build your lists.";
                } else if (text.includes("guardan localmente")) {
                    text = "Your changes are saved locally in this browser.";
                } else if (text.includes("cards compactas si quer\u00E9s")) {
                    text = "Enable compact cards if you want to see more titles without scrolling.";
                } else if (text.includes("elimin\u00E1s el usuario")) {
                    text = "If you delete the user, their session and local progress are deleted.";
                } else if (text.includes("Gestion\u00E1 tu informaci\u00F3n")) {
                    text = "Manage your info, preferences, and usage statistics.";
                } else if (text.includes("comparador para analizar")) {
                    text = "Use My lists to review saved items and comparison to analyze two titles.";
                } else if (text.includes("Revis\u00E1 tus Me gusta")) {
                    text = "Review your Likes, Watched and progress of chapters/volumes.";
                } else if (text.includes("as\u00ED no perd\u00E9s tu progreso")) {
                    text = "Everything is saved to your account, so you never lose your progress.";
                } else if (text.includes("nivel y experiencia total acumulada")) {
                    text = "Players sorted by level and total accumulated experience.";
                } else if (text.includes("experiencia jugando los retos")) {
                    text = "You earn experience by playing the challenges and following your series.";
                }
            }

            cols += `<div class="app-footer-col">
<div class="app-footer-title">${title}</div>
<p class="app-footer-text">${text}</p>
</div>`;
        }

        el.innerHTML = `<footer class="app-footer">
<div class="app-footer-inner">${cols}</div>
<div class="app-footer-bottom">
    <span>© 2026 Mirudoku</span>
    <span style="margin: 0 10px;">•</span>
    <a class="app-footer-link app-footer-link-cyan" href="privacidad.html">${privacidadText}</a>
    <span style="margin: 0 10px;">•</span>
    <a class="app-footer-link app-footer-link-purple" href="terminos.html">${terminosText}</a>
</div>
</footer>`;
    };

    // ── Custom colors (leer desde localStorage y aplicar en :root) ──
    (() => {
        const colorKeys = {
            '--neon-purple':  'pref:color:neonPurple',
            '--nav-accent':   'pref:color:navAccent',
            '--accent-cyan':  'pref:color:cyan',
            '--dark-bg':      'pref:color:darkBg',
            '--text-main':    'pref:color:textMain',
            '--text-muted':   'pref:color:textMuted'
        };
        const root = document.documentElement;
        let navAccentPref = null;
        for (const name in colorKeys) {
            if (!colorKeys.hasOwnProperty(name)) continue;
            let val = null;
            try { val = localStorage.getItem(colorKeys[name]); } catch { val = null; }
            // Sólo forzamos el color inline si el usuario lo personalizó. Aplicar
            // los defaults inline pisaba las variables del tema claro (los estilos
            // inline ganan a la hoja de estilos), dejando p. ej. --text-main en
            // blanco sobre fondos claros: texto invisible en todo el sitio,
            // incluido el desplegable de sugerencias del buscador. Sin preferencia
            // dejamos decidir al tema (claro/oscuro) del CSS.
            if (val) {
                root.style.setProperty(name, val);
                if (name === '--nav-accent') navAccentPref = val;
            }
        }
        if (navAccentPref) {
            root.style.setProperty('--nav-accent-soft', `${navAccentPref}3d`);
        }
    })();

    // ── Cards per row (localStorage → body class) ──
    (() => {
        try {
            const cpr = localStorage.getItem('pref:cardsPerRow');
            if (cpr && cpr !== 'auto') {
                const n = parseInt(cpr, 10);
                if (n >= (AnimeDestiny.Constants.CARDS_PER_ROW_MIN || 2) && n <= (AnimeDestiny.Constants.CARDS_PER_ROW_MAX || 8)) {
                    document.documentElement.style.setProperty('--cards-per-row', String(n));
                    document.body.classList.add('fixed-cards-row');
                }
            }
        } catch { /* no-op (prefs) */ }
    })();

    // ── Tamaño de los cuadrados de detalle (localStorage → CSS var) ──
    (() => {
        try {
            const sq = localStorage.getItem('pref:detailSquareSize');
            if (sq) {
                const n = parseInt(sq, 10);
                if (n >= (AnimeDestiny.Constants.DETAIL_SQUARE_MIN || 48) && n <= (AnimeDestiny.Constants.DETAIL_SQUARE_MAX || 120)) {
                    document.documentElement.style.setProperty('--detail-square-size', String(n) + 'px');
                }
            }
        } catch { /* no-op (prefs) */ }
    })();

    // ── RUN ──
    const installSecurityHandlers = () => {
        if (window.__adSecurityHandlersInstalled) return;
        window.__adSecurityHandlersInstalled = true;

        document.addEventListener('click', function (event) {
            var target = event.target instanceof Element ? event.target : null;
            if (!target) return;

            var rememberLink = target.closest('a[data-remember-catalog="1"]');
            if (rememberLink) {
                if (typeof window.rememberCatalogPosition === 'function') {
                    window.rememberCatalogPosition();
                }
                // Los items del "Más" desde un catálogo llevan ambos data-attrs:
                // como este `return` corta la rama de restore de más abajo, se
                // marca acá que al volver al catálogo hay que restaurar.
                if (rememberLink.getAttribute('data-restore-catalog') === '1') {
                    try { sessionStorage.setItem('shouldRestoreCatalog', '1'); } catch (_) {}
                }
                return;
            }

            var restoreLink = target.closest('a[data-restore-catalog="1"]');
            if (restoreLink) {
                try { sessionStorage.setItem('shouldRestoreCatalog', '1'); } catch (_) {}
                return;
            }

            var activityLink = target.closest('a[data-open-tab="actividad"]');
            if (activityLink) {
                event.preventDefault();
                var tab = document.querySelector('.sidebar-link[data-tab="actividad"]');
                if (tab) tab.click();
                return;
            }

            var closeResumen = target.closest('button[data-close-modal="resumen"]');
            if (closeResumen) {
                var modal = document.getElementById('resumenModal');
                if (modal) modal.style.display = 'none';
            }
        }, true);

        document.addEventListener('error', function (event) {
            var target = event.target;
            if (!(target instanceof HTMLImageElement)) return;

            if (target.dataset.fallbackCatalog === '1') {
                if (typeof window.fallbackCatalogImage === 'function') {
                    window.fallbackCatalogImage(target);
                }
                return;
            }

            if (target.dataset.avatarFallback === '1') {
                target.style.display = 'none';
                var sibling = target.nextElementSibling;
                if (sibling) sibling.style.display = 'flex';
            }
        }, true);
    };
    // ── MODAL #resumenModal (ficha) ──
    // interactions.js lo abre/cierra con style.display; acá se suma lo que
    // pide un diálogo: foco al abrir, Escape, Tab atrapado y foco de vuelta
    // al botón que lo abrió. Observa el atributo style para no tocar quien abre.
    const wireResumenModal = () => {
        const modal = document.getElementById("resumenModal");
        if (!modal || modal.dataset.a11yBound === "1") return;
        modal.dataset.a11yBound = "1";
        const dialog = modal.querySelector('[role="dialog"]') || modal;
        const isOpen = () => !!modal.style.display && modal.style.display !== "none" && !modal.hidden;
        const focusables = () => Array.from(dialog.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
        ));
        let opener = null;
        let wasOpen = isOpen();
        const onChange = () => {
            const open = isOpen();
            if (open === wasOpen) return;
            wasOpen = open;
            if (open) {
                const active = document.activeElement;
                opener = active && active !== document.body && !modal.contains(active) ? active : null;
                const closeBtn = dialog.querySelector(".modal-close-btn");
                try { (closeBtn || dialog).focus(); } catch (_) {}
            } else if (opener) {
                const back = opener;
                opener = null;
                if (document.contains(back)) { try { back.focus(); } catch (_) {} }
            }
        };
        if (typeof MutationObserver === "function") {
            new MutationObserver(onChange).observe(modal, { attributes: true, attributeFilter: ["style", "hidden"] });
        }
        const close = () => { modal.style.display = "none"; };
        document.addEventListener("keydown", (e) => {
            if (!isOpen()) return;
            if (e.key === "Escape" || e.key === "Esc") {
                e.preventDefault();
                close();
                return;
            }
            if (e.key !== "Tab") return;
            const items = focusables();
            if (!items.length) { e.preventDefault(); dialog.focus(); return; }
            const first = items[0];
            const last = items[items.length - 1];
            const inside = modal.contains(document.activeElement);
            if (e.shiftKey && (document.activeElement === first || !inside)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
                e.preventDefault();
                first.focus();
            }
        });
        // Tocar el fondo oscuro también cierra.
        modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    };

    ensureMainTarget();
    injectNavBrand();
    injectNavLinks();
    wireNavAutoHide();
    injectMobileBottomNav();
    injectLoginButton();
    injectFooter();
    installSecurityHandlers();
    wireResumenModal();

})();