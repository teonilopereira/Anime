(function () {
    "use strict";

    var translations = {
        es: {
            // ── Navegación ──────────────────────────────────────────────────
            "nav.inicio":         "Inicio",
            "nav.anime":          "Anime",
            "nav.manga":          "Manga",
            "nav.novelas":        "Novelas",
            "nav.comparar":       "Comparar",
            "nav.escena":         "¿Qué anime es?",
            "nav.top":            "Top",
            "nav.top_jugadores":  "Ranking de jugadores",
            "nav.ranking":        "Ranking de títulos",
            "nav.calendario":     "Calendario",
            "nav.retos":          "Retos",
            "nav.mis_listas":     "Mis Listas",
            "nav.listas":         "Listas",
            "nav.mas":            "Más",
            // ── mejora (experiencia y accesibilidad) ──
            "nav.aria_principal": "Navegación principal",
            "nav.configuracion":  "Configuración",
            "nav.cuenta":         "Cuenta",
            "nav.ingresar":       "Ingresar",
            "nav.perfil":         "Perfil",
            "nav.cerrar_sesion":  "Cerrar Sesión",
            "nav.menu":           "Menú",
            "nav.usuario_invitado": "Invitado",
            "nav.usuario": "Usuario",

            // ── Index / Inicio ───────────────────────────────────────────────
            "index.eyebrow":       "Base de datos • v2026",
            "index.subtitle":      "Explorá el catálogo, guardá tu progreso y construí tus listas.",
            "index.card.anime":    "Series y películas",
            "index.card.manga":    "Cómics y tankobon",
            "index.card.novelas":  "Light novels y más",
            "index.card.listas":   "Favoritos y vistos",
            "index.card.ranking":  "Los títulos mejor puntuados",
            "index.card.comparar": "Dos títulos lado a lado",
            "index.card.retos":    "Adiviná el anime del día",
            "index.reto":          "Reto del día",
            "index.destacados":    "Destacados",
            "index.populares":     "Más populares",
            "index.continuar":     "Continuar viendo",
            "index.recomendado":   "Recomendado para vos",
            "index.h1":            "Mirudoku: anime, manga y novelas con tu progreso guardado",
            "index.populares_en":  "Lo más popular en",
            "index.dock.listas":   "Mis listas",
            "index.dock.ranking":  "Ranking",
            "index.dock.comparar": "Comparar",
            "index.join.title":    "Guardá por dónde vas",
            "index.join.body":     "Marcá lo que ves aunque no tengas cuenta: queda guardado en este navegador. Con una cuenta lo tenés en todos tus dispositivos.",
            "index.join.cta":      "Crear cuenta",
            "index.join.login": "Ya tengo cuenta",
            "index.join.sin_titulo": "Sin cuenta",
            "index.join.sin_1": "Explorar anime, manga y novelas",
            "index.join.sin_2": "Marcar lo que ves, guardado en este navegador",
            "index.join.sin_3": "Jugar el reto del día",
            "index.join.con_titulo": "Con una cuenta gratis",
            "index.join.con_1": "Lo que marcaste sin cuenta pasa a tu cuenta",
            "index.join.con_2": "Tus listas en el celular y en la compu",
            "index.join.con_3": "Aviso cuando sale un episodio de lo que seguís",
            "index.hero.why": "¿Qué ganás con una cuenta?",
            "index.hero.sub":      "Anotá por qué episodio vas, mirá cuándo sale el próximo y adiviná el anime del día.",
            "index.hero.reto":     "Jugar el reto del día",
            "index.hero.explorar": "Explorar el catálogo",

            // ── Catálogo (anime / manga / novelas) ───────────────────────────
            "catalog.title.anime":    "CATÁLOGO DE ANIME",
            "catalog.title.manga":    "CATÁLOGO DE MANGA",
            "catalog.title.novelas":  "CATÁLOGO DE NOVELAS",
            "catalog.subtitle.anime": "Explorá, descubrí y guardá tus animes favoritos.",
            "catalog.subtitle.manga": "Explorá, descubrí y guardá tus mangas favoritos.",
            "catalog.subtitle.novelas": "Explorá, descubrí y guardá tus novelas favoritas.",
            "catalog.buscar":         "Buscar...",
            "catalog.buscar.anime":   "Buscar anime...",
            "catalog.buscar.manga":   "Buscar manga...",
            "catalog.buscar.novelas": "Buscar novela...",
            "catalog.sin_resultados": "No se encontraron resultados.",
            "catalog.cargando":       "Cargando...",
            "catalog.error":          "Error al cargar el catálogo.",
            "catalog.continuar_viendo": "Continuar viendo",
            "catalog.favoritos":      "Favoritos",
            "catalog.vistos":         "Vistos",
            "catalog.filtrar_estado": "Filtrar por estado",
            "catalog.filtros":        "FILTROS ADICIONALES",
            "catalog.limpiar":        "Limpiar Filtros",
            "catalog.nsfw.titulo":    "Mostrar NSFW",
            "catalog.nsfw.desc":      "Activa para mostrar contenido para adultos.",
            "catalog.genero":         "GÉNERO",
            "catalog.buscar_genero":  "Buscar género...",
            "catalog.generos_todos":  "Ver todos · {n} géneros ▼",
            "catalog.generos_menos":  "Ver menos ▲",
            "catalog.generos_activos": "Géneros elegidos",
            "catalog.quitar_genero":  "Quitar {genero}",
            "catalog.quitar_todos":   "Quitar todos",
            "catalog.generos_vacio":  "Sin géneros que coincidan.",
            "catalog.abrir_filtros":  "Abrir filtros",
            "catalog.refinar":        "REFINAR",
            "catalog.orden":          "Orden",
            "catalog.orden.popularidad": "Popularidad",
            "catalog.orden.tendencia":   "Tendencia",
            "catalog.orden.puntuados":   "Mejor puntuados",
            "catalog.orden.recientes":   "Más recientes",
            "catalog.orden.az":          "A – Z",
            "catalog.anio":           "Año",
            "catalog.todos":          "Todos",
            "catalog.todas":          "Todas",
            "catalog.temporada":      "Temporada",
            "catalog.temporada.invierno":  "Invierno",
            "catalog.temporada.primavera": "Primavera",
            "catalog.temporada.verano":    "Verano",
            "catalog.temporada.otono":     "Otoño",
            "catalog.formato":        "Formato",
            "catalog.formato.pelicula":  "Película",
            "catalog.formato.especial":  "Especial",
            "catalog.formato.tvcorta":   "TV corta",
            "catalog.formato.musical":   "Musical",

            // ── Tarjetas del catálogo (cards.js, texto dinámico) ─────────────
            "card.type.anime":          "Anime",
            "card.type.novela_ligera":  "Novela ligera",
            "card.type.novela":         "Novela",
            "card.type.manga":          "Manga",
            "card.unit.eps":            "eps",
            "card.unit.vol":            "vol.",
            "card.unit.cap":            "cap.",
            "card.label.capitulos":     "capítulos",
            "card.label.volumenes":     "volúmenes",
            "card.progreso_libre":      "Progreso libre",
            "card.progreso_libre_sub":  "Marcá como visto completo usando el botón 👁",
            "card.pct_visto":           "{pct}% VISTO",
            "card.status.releasing":    "En emisión",
            "card.status.publishing":   "Publicándose",
            "card.status.finished":     "Finalizado",
            "card.status.upcoming":     "Próximamente",
            "card.status.cancelled":    "Cancelado",
            "card.status.hiatus":       "En pausa",
            // -- agente descubrimiento-contenido (catálogo): estado y total desconocidos --
            "card.status.unknown":      "Sin estado",
            "card.unit.sin_total":      "sin total",
            "card.unit.eps_aired":      "eps emitidos",
            // -- fin agente descubrimiento-contenido --
            "card.btn.detalle":         "DETALLE",
            "card.btn.ver_episodios":   "Ver episodios",
            "card.btn.ver_vols":        "Ver volúmenes y capítulos",
            "card.btn.episodios":       "EPISODIOS",
            "card.btn.volumenes":       "VOLÚMENES",
            "card.aria.ver_info":       "Ver información de {title}",
            "card.aria.ver_info_short": "Ver info",
            "card.aria.volver":         "Volver al frente",
            "card.aria.volver_short":   "Volver",
            "card.aria.seguimiento":    "Estado de seguimiento",
            "card.aria.favorito":       "Favorito",
            "card.aria.visto":          "Visto",
            "card.seguimiento.placeholder": "— Seguimiento —",
            "card.seguimiento.viendo":      "Viendo",
            "card.seguimiento.leyendo":     "Leyendo",
            "card.seguimiento.pendiente":   "Pendiente",
            "card.seguimiento.pausado":     "En pausa",
            "card.seguimiento.abandonado":  "Abandonado",
            "card.aria.nota":           "Nota",
            "card.format.tv":           "TV",
            "card.format.tv_short":     "TV corta",
            "card.format.movie":        "Película",
            "card.format.special":      "Especial",
            "card.format.ova":          "OVA",
            "card.format.ona":          "ONA",
            "card.format.music":        "Musical",
            "catalog.descubrir":        "DESCUBRIR",
            "catalog.filtros_btn":      "Filtros y géneros",
            "catalog.browse.populares":  "Populares",
            "catalog.browse.tendencias": "Tendencias",
            "catalog.browse.puntuados":  "Mejor puntuados",
            "catalog.browse.temporada":  "Temporada actual",
            "catalog.browse.aria":      "Modo de descubrimiento",
            "catalog.vista":            "Vista",
            "catalog.vista.fichas":     "Ver como fichas",
            "catalog.vista.portadas":   "Ver como portadas",
            "catalog.aside":            "Filtros",
            "card.sin_titulo":          "Sin título",
            "card.err.sin_conexion.kicker":  "Sin conexión",
            "card.err.sin_conexion.detalle": "Parece que te quedaste sin internet. Reconectate y tocá Reintentar.",
            "card.err.rate.kicker":     "Demasiadas peticiones",
            "card.err.rate.detalle":    "AniList está limitando las peticiones por exceso de uso. Esperá un minuto y tocá Reintentar, no es un problema de tu conexión.",
            "card.err.timeout.kicker":  "La API tardó demasiado",
            "card.err.timeout.detalle": "AniList no respondió a tiempo. Puede estar saturada; probá de nuevo en unos segundos.",
            "card.err.generico.kicker": "API no disponible",
            "card.err.generico.detalle": "Revisá tu conexión y tocá Reintentar.",
            "card.err.reintentar":      "Reintentar",
            "card.err.reintentando":    "Cargando…",
            "card.err.mis_listas":      "Ver mis listas",
            "card.loader.animes":       "animes",
            "card.loader.novelas":      "novelas",
            "card.loader.mangas":       "mangas",
            "card.empty.kicker":        "Sin resultados",
            "card.empty.titulo":        "La API no devolvió {tipo} para esta página.",
            "card.empty.detalle":       "Posible límite de velocidad (rate limit). Esperá unos segundos y recargá.",
            "card.err.titulo":          "No se pudo cargar el catálogo de {tipo}.",
            "card.respaldo.kicker":     "AniList no responde",
            "card.respaldo.detalle":    "Te mostramos las {tipo} más populares mientras tanto. Tocá Reintentar para ver el catálogo completo.",

            // ── Detalle ──────────────────────────────────────────────────────
            "detail.cargando":        "Buscando detalle en la API...",
            "detail.no_encontrado":   "No se encontró este título.",
            "detail.sin_sinopsis":    "Sin sinopsis disponible.",
            "detail.sinopsis":        "SINOPSIS",
            "detail.generos":         "GÉNEROS",
            "detail.capitulos":       "CAPÍTULOS",
            "detail.episodios":       "EPISODIOS",
            "detail.volumenes":       "VOLÚMENES",
            "detail.estado":          "Estado",
            "detail.puntaje":         "Puntaje",
            "detail.sin_capitulos":   "Sin capítulos especificados en la API.",
            "detail.progreso_general": "PROGRESO GENERAL",
            "detail.completados":     "{vistos}/{total} completados",
            "detail.volver":          "Volver al catálogo",
            "detail.compartir":       "Compartir con conocidos o amigos",
            "detail.favorito":        "Agregar a favoritos",
            "detail.marcar_visto":    "Marcar como visto",
            "detail.ver_mas":         "Ver más",
            "detail.perfil":          "PERFIL",
            "detail.abrir":           "ABRIR",
            "detail.configuracion":   "CONFIGURACIÓN",
            "detail.cargando_kicker": "Cargando",
            "detail.no_encontrado_kicker": "No encontrado",
            "detail.err_conexion":    "No se pudo cargar",
            "detail.err_conexion_kicker": "Error de conexión",
            "detail.err_conexion_msg": "Hubo un problema al conectar con AniList. Revisá tu conexión y tocá Reintentar.",
            "detail.reintentar":      "Reintentar",
            "detail.sinopsis_h3":     "SINOPSIS",
            "detail.generos_h3":      "GÉNEROS",
            "detail.capitulos_h3":    "CAPÍTULOS",
            "detail.episodios_h3":    "EPISODIOS",
            "detail.volumenes_h3":    "VOLÚMENES",
            "detail.barra_capitulos": "CAPÍTULOS GENERAL",
            "detail.barra_episodios": "EPISODIOS GENERAL",
            "detail.barra_volumenes": "VOLÚMENES GENERAL",
            "detail.modal.info":      "Información",
            "detail.modal.cerrar":    "Cerrar",

            // ── Top / Ranking ────────────────────────────────────────────────
            "rank.titulo":       "RANKING DE TÍTULOS",
            "rank.subtitulo":    "Los mejor puntuados en AniList.",
            "rank.filtro.genero": "Género",
            "rank.filtro.anio": "Año",
            "rank.filtro.todos": "Todos",
            "rank.filtro.sin_resultados": "No hay títulos con ese filtro.",
            "rank.puntaje":      "Puntaje",
            "rank.unidad.ep":    "episodio",
            "rank.unidad.eps":   "episodios",
            "rank.unidad.cap":   "capítulo",
            "rank.unidad.caps":  "capítulos",
            "rank.unidad.vol":   "tomo",
            "rank.unidad.vols":  "tomos",
            "rank.cargando":     "Cargando ranking...",
            "rank.cargar_mas":   "Cargar más",
            "rank.no_resultados": "Sin resultados.",
            "top.rank.title":    "RANKING DE JUGADORES",
            "top.rank.subtitle": "Jugadores ordenados por nivel y experiencia total.",

            // ── Mis Listas ───────────────────────────────────────────────────
            "lists.cargando":    "Cargando tus listas...",
            "lists.titulo":      "MIS LISTAS",
            "lists.subtitulo":   "Tus \"Me gusta\" y \"Vistos\" separados por categoría.",
            "lists.vacio":       "No tenés elementos en esta categoría.",
            "lists.sidebar.mis_listas": "Mis Listas",
            "lists.sidebar.actividad": "Actividad",
            "lists.sidebar.logros": "Logros",
            "lists.sidebar.estadisticas": "Estadísticas",
            "lists.card.anime": "ANIME",
            "lists.card.manga": "MANGA",
            "lists.card.novelas": "NOVELAS",
            "lists.card.sublabel": "Títulos guardados",
            "lists.card.ver_catalogo": "Ver catálogo ➜",
            "lists.card.actividad_reciente": "ACTIVIDAD RECIENTE",
            "lists.card.ver_todo": "Ver todo ➜",
            "lists.card.sin_actividad": "Sin actividad reciente.",
            "lists.filter.todo": "Todo",
            "lists.filter.me_gusta": "Me gusta",
            "lists.filter.vistos": "Vistos",
            "lists.filter.exportar": "Exportar JSON",
            "lists.results.titulo": "RESULTADOS",
            "lists.results.todos": "Todos",
            "lists.results.anime": "Anime",
            "lists.results.manga": "Manga",
            "lists.results.novelas": "Novelas",
            "lists.recommend.titulo": "Para vos",
            "lists.guest.titulo": "Guardá tus series en un solo lugar",
            "lists.guest.texto": "Marcá lo que ves desde el catálogo o la ficha y aparece acá: queda guardado en este navegador. Con una cuenta gratis lo ves en todos tus dispositivos.",
            "lists.guest.guardado": "Esto está guardado en este navegador. Creá una cuenta gratis y lo pasamos a tu cuenta para verlo en todos tus dispositivos.",
            "lists.guest.crear": "Crear cuenta",
            "lists.guest.entrar": "Ya tengo cuenta",
            "lists.guest.semana": "Acá vas a ver cuándo salen los episodios de lo que seguís.",
            "lists.guest.stats_titulo": "Todavía no hay números",
            "lists.guest.stats": "Cuando marques series con tu cuenta, acá vas a ver tus estadísticas.",
            "lists.guest.recs_sub": "Se arman con lo que marcás en tus listas.",
            "lists.guest.recs": "Marcá algunas series y te recomendamos otras parecidas.",
            "lists.recommend.subtitulo": "Basado en lo que marcaste como visto.",
            "lists.activity.titulo": "ACTIVIDAD RECIENTE",
            "lists.activity.subtitulo": "Tus últimos animes, mangas y novelas marcados.",
            "lists.activity.sin_actividad": "Sin actividad",
            "lists.activity.no_actividad_desc": "No hay actividad reciente.",
            "lists.achievements.titulo": "LOGROS",
            "lists.achievements.subtitulo": "Desbloqueá logros marcando Me gusta, Visto y registrando progreso.",
            "lists.stats.titulo": "ESTADÍSTICAS",
            "lists.stats.subtitulo": "Resumen de tu actividad en la app.",

            // ── Login ────────────────────────────────────────────────────────
            "login.kicker":      "Tu cuenta",
            "login.copy":        "Entrá para guardar favoritos, progreso y listas en tu perfil.",
            "login.titulo":      "Iniciar sesión",
            "login.tab.login":   "Iniciar",
            "login.tab.crear":   "Crear cuenta",
            "login.usuario":     "Usuario",
            "login.email":       "Correo",
            "login.contrasena":  "Contraseña",
            "login.ingresar":    "Entrar",
            "login.crear":       "Crear Cuenta",
            "login.google":      "Continuar con Google",
            "login.cerrar":      "Cerrar sesión",
            "login.volver":      "Volver al inicio",
            "login.mis_listas":  "Ver mis listas",
            "login.placeholder.usuario":   "Ej: NarutoFan",
            "login.placeholder.email":     "tuusuario@gmail.com",
            "login.placeholder.password":  "********",

            // ── Auth (auth.js: mensajes de sesión y racha) ───────────────────
            "auth.iniciar_sesion":     "Iniciar sesión",
            "auth.creando":            "Creando cuenta...",
            "auth.iniciando":          "Iniciando sesión...",
            "auth.err.falta_usuario":  "Escribí un nombre de usuario o correo.",
            "auth.err.usuario_corto":  "El usuario debe tener al menos 3 caracteres.",
            "auth.err.gmail":          "Usá un correo @gmail.com válido.",
            "auth.err.pass_corta":     "La contraseña debe tener al menos 6 caracteres.",
            "auth.err.sin_servidor":   "No se pudo conectar con el servidor. Revisá tu conexión e intentá de nuevo.",
            "auth.err.ya_existe":      "Ese correo ya tiene una cuenta. Iniciá sesión en cambio.",
            "auth.err.email_invalido": "El correo ingresado no es válido.",
            "auth.err.pass_debil":     "La contraseña es muy débil. Usá al menos 6 caracteres.",
            "auth.err.crear":          "Error al crear cuenta. Intentá de nuevo.",
            "auth.ok.confirmar":       "✅ Cuenta creada. Revisá tu correo para confirmarla.",
            "auth.ok.creada":          "✅ Cuenta creada exitosamente.",
            "auth.ok.creada_login":    "Cuenta creada. Iniciá sesión para continuar.",
            "auth.err.sin_conexion":   "Sin conexión al servidor. Revisá tu internet e intentá de nuevo.",
            "auth.err.falta_email":    "Ingresá tu correo electrónico para iniciar sesión.",
            "auth.err.credenciales":   "Correo o contraseña incorrectos.",
            "auth.err.no_confirmado":  "Confirmá tu correo antes de iniciar sesión.",
            "auth.err.login":          "Error al iniciar sesión. Intentá de nuevo.",
            "auth.err.no_login":       "No se pudo iniciar sesión. Intentá de nuevo.",
            "auth.racha":              "¡Racha de {count} días! (+{delta} EXP)",
            "auth.bienvenido":         "¡Bienvenido! (+{delta} EXP por login diario)",

            // ── Login page (login.js: mensajes dinámicos) ────────────────────
            "login.msg.crear_cuenta":    "Crear cuenta",
            "login.msg.iniciar_sesion":  "Iniciar sesión",
            "login.msg.entrar":          "Entrar",
            "login.msg.tu_cuenta":       "Tu cuenta",
            "login.msg.conectado":       "Conectado como {name}.",
            "login.msg.file_protocol":   "Abrí la página con un servidor local (node tools/serve.cjs). Supabase no funciona bien desde file://.",
            "login.msg.falta_config":    "Falta la configuración de Supabase en js/core/config.js.",
            "login.msg.sin_red":         "No hay conexión de red.",
            "login.msg.no_cargo":        "No se cargó Supabase. Revisá la conexión o abrí la app desde un servidor local.",
            "login.msg.no_disponible":   "Supabase no está disponible. Revisá la conexión y recargá la página.",
            "login.msg.correo_invalido": "Ingresá un correo válido.",
            "login.msg.pass_corta":      "La contraseña debe tener al menos 6 caracteres.",
            "login.msg.usuario_corto":   "El usuario debe tener al menos 3 caracteres.",
            "login.msg.creando":         "Creando cuenta...",
            "login.msg.iniciando":       "Iniciando sesión...",
            "login.msg.cuenta_entrando": "Cuenta creada. Entrando...",
            "login.msg.cuenta_confirmar": "Cuenta creada. Revisá tu correo para confirmarla.",
            "login.msg.sesion_iniciada": "Sesión iniciada.",
            "login.msg.credenciales":    "Correo o contraseña incorrectos.",
            "login.msg.no_confirmado":   "Confirmá tu correo antes de iniciar sesión.",
            "login.msg.error":           "Error: {message}",
            "login.msg.google_no":       "El inicio con Google no está habilitado en esta configuración.",
            "login.msg.abriendo_google": "Abriendo Google...",
            "login.msg.google_error":    "No se pudo iniciar con Google: {message}",
            "login.msg.sesion_cerrada":  "Sesión cerrada.",
            "login.msg.file_warn":       "⚠️ Estás usando file://. Usá un servidor local: node tools/serve.cjs",
            "login.msg.volviendo":       "Sesión iniciada. Volviendo...",
            // ── Login: reenvío del correo de confirmación (agente continuidad / Seguir viendo) ──
            "login.resend.nota":         "¿No te llegó? Mirá en spam o correo no deseado.",
            "login.resend.boton":        "Reenviar correo",
            "login.resend.espera":       "Reenviar en {s} s",
            "login.resend.enviando":     "Reenviando...",
            "login.resend.ok":           "Te reenviamos el correo de confirmación a {email}.",
            "login.resend.error":        "No se pudo reenviar el correo: {message}",
            // ── Login: olvidé mi contraseña ──
            "login.olvide":              "¿Olvidaste tu contraseña?",
            "login.olvide.falta_correo": "Escribí tu correo arriba y tocá de nuevo \"¿Olvidaste tu contraseña?\".",
            "login.olvide.enviando":     "Enviando el enlace...",
            "login.olvide.ok":           "Si hay una cuenta con {email}, te mandamos un enlace para elegir una contraseña nueva. Mirá también en spam.",
            "login.reset.titulo":        "Elegí una contraseña nueva",
            "login.reset.label":         "Contraseña nueva",
            "login.reset.guardar":       "Guardar contraseña",
            "login.reset.guardando":     "Guardando...",
            "login.reset.ok":            "Listo, ya podés usar tu contraseña nueva.",

            // ── Configuración ────────────────────────────────────────────────
            "config.titulo":         "CONFIGURACIÓN",
            "config.subtitulo":      "Personalizá tu experiencia, información y preferencias de la app.",
            "config.usuario_activo": "Usuario activo",
            "config.volver_perfil":  "← Volver al perfil",
            "config.mascota.elegir":     "🐾 Elegí tu personaje",
            "personajes.titulo":         "ELEGÍ TU PERSONAJE",
            "personajes.subtitulo":      "Tocá un personaje para que te acompañe por la app.",
            "personajes.nota":           "El cambio se aplica al instante y se guarda en este dispositivo.",
            "personajes.volver":         "← Volver a configuración",
            "config.idioma":         "Idioma",
            "config.tema":           "Tema",
            "config.tema.auto":      "🌗 Automático (sistema)",
            "config.tema.oscuro":    "🌙 Oscuro",
            "config.tema.claro":     "☀️ Claro",
            "config.notif.titulo":   "Notificaciones",
            "config.notif.desc":     "Recibir alertas y novedades de la app.",
            // ── Notificaciones por categoría (retencion-notificaciones) ──
            "config.notif.lead": "Elegí qué avisos recibís, cuántos por día y cuándo no molestar.",
            "config.notif.episodios.titulo": "Episodios nuevos",
            "config.notif.episodios.desc": "Cuando sale un episodio de un anime que seguís.",
            "config.notif.racha.titulo": "Racha en riesgo",
            "config.notif.racha.desc": "Te avisa cuando tu racha diaria lleva un día sin actividad. Faltar un día no la corta.",
            "config.notif.retos.titulo": "Retos y misiones",
            "config.notif.retos.desc": "Misiones completadas y retos disponibles.",
            "config.notif.comunidad.titulo": "Comunidad",
            "config.notif.comunidad.desc": "Likes y respuestas de otros usuarios, cuando estén disponibles.",
            "config.notif.push.titulo": "Avisos push del navegador",
            "config.notif.push.desc": "Episodios nuevos aunque la app esté cerrada. Requiere sesión y permiso.",
            "config.notif.limite": "Máximo de avisos por día",
            "config.notif.silencio.titulo": "Silencio nocturno",
            "config.notif.silencio.desc": "No mostrar avisos en el horario que elijas.",
            "config.notif.silencio.desde": "Desde",
            "config.notif.silencio.hasta": "Hasta",
            "config.notif.pausa1": "Pausar todo 1 día",
            "config.notif.pausa7": "Pausar todo 7 días",
            "config.notif.reanudar": "Reanudar avisos",
            "config.notif.pausado": "⏸ Avisos pausados hasta el {fecha}",
            "config.notif.toast_pausa1": "⏸ Avisos pausados por 1 día",
            "config.notif.toast_pausa7": "⏸ Avisos pausados por 7 días",
            "config.notif.toast_reanudar": "🔔 Avisos reanudados",
            // ── fin retencion-notificaciones ──
            "config.mascota.titulo": "Personaje Rimuru",
            "config.mascota.desc":   "Rimuru, el slime, anuncia las notificaciones hablando en pantalla.",
            "config.roam.titulo":    "Rimuru en movimiento",
            "config.roam.desc":      "Rimuru pasea por la pantalla y se posa sobre las cards y la barra.",
            "config.sugerido.titulo": "Contenido sugerido personalizado",
            "config.sugerido.desc":  "Recomendaciones basadas en tus gustos.",
            "config.compact.titulo": "Cards compactas",
            "config.compact.desc":   "Reduce el tamaño de las cards para ver más contenido.",
            "config.motion.titulo":  "Reducir animaciones",
            "config.motion.desc":     "Menos efectos visuales para navegación más suave.",
            "config.public.titulo":  "Perfil público",
            "config.public.desc":    "Si lo activás, otras personas ven tu nombre, tu foto, tu nivel, tu apodo y cuántos títulos viste, y lo que marcás aparece en el muro de la comunidad. Tu email nunca se muestra. Con el perfil privado, en el ranking solo figuran tu usuario, tu nivel y tu apodo.",
            "config.nsfw.titulo":    "Mostrar contenido NSFW",
            "config.nsfw.desc":      "Activar para ver contenido para adultos en el catálogo.",
            "config.fondo":          "FONDO DE PANTALLA",
            "config.autoguardado":   "Los cambios se guardan solos.",
            "config.cuenta":         "CUENTA",
            "config.nav.cuenta":     "Cuenta",
            "config.nav.privacidad": "Privacidad",
            "config.nav.personaje":  "Personaje",
            "config.nav.apariencia": "Apariencia",
            "config.nav.colores":    "Colores",
            "config.nav.fondo":      "Fondo",
            "config.nav.datos":      "Tus datos",
            "config.privacidad":     "PRIVACIDAD",
            "config.personaje":      "PERSONAJE",
            "config.lead.cuenta":     "Idioma y tema de la app.",
            "config.lead.privacidad": "Quién ve tu perfil, qué contenido aparece y qué avisos recibís.",
            "config.lead.personaje":  "El personaje que te acompaña por la app.",
            "config.lead.apariencia": "Tamaño de las cards y efectos visuales.",
            "config.lead.colores":    "Los colores de acento, fondo y texto de toda la app.",
            "config.lead.fondo":      "El fondo de todas las páginas: el de siempre, un color o una imagen.",
            "config.lead.datos":      "Exportá tus datos, restablecé la apariencia o cerrá sesión.",
            "config.cuenta_nota":    "Tu correo y tu contraseña se gestionan desde la cuenta con la que iniciás sesión.",
            "config.contenido_privacidad": "CONTENIDO Y PRIVACIDAD",
            "config.apariencia":     "APARIENCIA",
            "config.cpr.titulo":     "Fijar tarjetas por fila",
            "config.cpr.desc":       "Sin esto se ajustan solas al ancho de la pantalla.",
            "config.cpr.nota":       "Solo aplica en pantallas grandes; en el celular se mantiene el diseño responsive.",
            "config.sqsize.titulo":  "Tamaño de los cuadrados de detalles",
            "config.sqsize.desc":    "Cambia el tamaño de los cuadrados de capítulos, episodios y volúmenes en cada ficha.",
            "config.colores":        "COLORES",
            "config.color.principal":   "Acento principal",
            "config.color.navbar":      "Acento navbar",
            "config.color.secundario":  "Acento secundario",
            "config.color.fondo":       "Fondo oscuro",
            "config.color.texto":       "Texto principal",
            "config.color.texto2":      "Texto secundario",
            "config.color.reset":       "🔄 RESTABLECER COLORES",
            "config.fondo.default":     "POR DEFECTO",
            "config.fondo.color":       "COLOR",
            "config.fondo.imagen":      "IMAGEN",
            "config.fondo.color_label": "Color de fondo",
            "config.fondo.url":         "URL de imagen",
            "config.fondo.archivo":     "O subir imagen desde tu dispositivo",
            "config.datos":          "TUS DATOS",
            "config.exportar":       "📥 EXPORTAR MIS DATOS (JSON)",
            "config.restablecer":    "🔄 RESTABLECER LA APARIENCIA",
            "config.cerrar_sesion":  "🚪 CERRAR SESIÓN",
            "config.datos_nota":     "Restablecer solo afecta cómo se ve la app en este dispositivo. Tus listas y tu progreso están guardados en tu cuenta y no se tocan.",
            "notification.levelup":   "¡Subiste de Nivel! 🎉 ¡Ahora eres Nivel {level}! 🌟",

            // ── Usuario / Perfil ─────────────────────────────────────────────
            "user.perfil":     "Perfil",
            "user.puntos":     "Puntos",
            "user.nivel":      "Nivel",
            "user.vistos":     "Vistos",
            "user.favoritos":  "Favoritos",

            // ── Comparar ─────────────────────────────────────────────────────
            "calendar.titulo":         "CALENDARIO DE ESTRENOS",
            "calendar.desc":           "Los episodios que salen esta semana. Seguí un anime para verlo destacado.",
            "calendar.solo_seguidos":  "Solo lo que sigo",
            "retos.titulo":            "RETOS DEL DÍA",
            "retos.desc":              "Un anime nuevo para adivinar cada día, misiones que dan EXP y tu resumen del mes.",
            "retos.quiz":              "Adiviná el anime",
            "retos.cargando":          "Cargando el reto de hoy…",
            "retos.misiones":          "Misiones",
            "retos.personajes":        "Adiviná el personaje",
            "retos.tab_anime":         "Del día",
            "retos.tab_personajes":    "Personajes",
            "retos.tab_popular":       "Más popular",
            "retos.tab_deque":         "¿De qué anime?",
            "retos.tab_misiones":      "Misiones",
            "retos.versus":            "¿Cuál es más popular?",
            "retos.deque":             "¿De qué anime es?",
            "retos.cargando_juego":    "Cargando…",
            "retos.resumen":           "Tu mes en Mirudoku",
            "retos.este_mes":          "Este mes",
            "retos.mes_pasado":        "Mes pasado",
            "retos.push":              "¿Querés que te avisemos cuando salga un episodio de lo que estás viendo?",
            "retos.push_btn":          "Activar avisos",

            "compare.titulo":  "COMPARAR",
            "compare.desc":    "Compará dos títulos lado a lado.",

            // ── Estados ──────────────────────────────────────────────────────
            "state.visto":     "Visto",
            "state.favorito":  "Favorito",
            "state.pendiente": "Pendiente",

            // ── Toasts / avisos (states.js) ──────────────────────────────────
            "toast.session.pending":  "Sesión expirada. Los cambios pendientes se reintentarán automáticamente.",
            "toast.session.progress": "Sesión expirada. Tu progreso se guardó y se sincronizará al reconectar.",
            "toast.session.exp":      "Sesión expirada. La experiencia se sincronizará al reconectar.",
            "toast.estado":           "Estado: {label}",
            "toast.estado_quitado":   "Estado de seguimiento quitado",
            "toast.fav_add":          "¡Agregado a Favoritos! ❤️ (+{xp} EXP)",
            "toast.visto_add":        "¡Marcado como Visto! 👁️ (+{xp} EXP)",
            "toast.fav_remove":       "Quitado de Favoritos (-{xp} EXP)",
            "toast.visto_remove":     "Marcado como no visto (-{xp} EXP)",

            // ── Errores ──────────────────────────────────────────────────────
            "error.generico":        "Algo salió mal. Intentá de nuevo en unos minutos.",
            "error.conexion":        "Sin conexión al servidor. Revisá tu internet.",
            "error.online":          "¡Conexión restablecida!",
            "error.no_encontrado":   "No encontrado.",
            "error.404.title":       "Ruta perdida en la Red",
            "error.404.text":        "El enlace que ingresaste no existe, fue movido o se cayó temporalmente.",
            "error.sesion_expirada": "Sesión expirada. Tus cambios se guardaron y se sincronizarán al reconectar.",
            "error.volver_inicio":   "Volver al inicio",
            "privacy.title":         "Política de Privacidad",
            "privacy.updated":       "Última actualización: Diciembre 2026",
            "terms.title":           "Términos de Servicio",
            "terms.updated":         "Última actualización: Julio 2026",

            // ── Comparar (comparar.html) ─────────────────────────────────────
            "compare.label.catalogo": "Catálogo",
            "compare.label.primero":  "Primer título",
            "compare.label.segundo":  "Segundo título",
            "compare.buscar_ph":      "Buscá un título...",
            "compare.boton":          "Comparar",
            "compare.rapidas.titulo": "Probá con una comparación lista:",
            "compare.cara.titulo": "Cara a cara",
            "compare.cara.gana": "gana",
            "compare.opt.anime":      "Anime",
            "compare.opt.manga":      "Manga",
            "compare.opt.novelas":    "Novelas",
            "compare.aria.form":      "Elegir títulos a comparar",
            "compare.aria.resultado": "Resultado comparación",
            "compare.sin_portada":    "Sin portada",
            "compare.sin_sinopsis":   "Sin sinopsis disponible.",
            "compare.sin_titulo":     "Sin título",
            "compare.stat.puntaje":    "Puntaje",
            "compare.stat.episodios":  "Episodios",
            "compare.stat.por_ep":     "Por episodio",
            "compare.stat.duracion":   "Duración",
            "compare.stat.usuarios":   "Usuarios",
            "compare.stat.volumenes":  "Volúmenes",
            "compare.stat.capitulos":  "Capítulos",
            "compare.det.estudio":     "Estudio",
            "compare.det.basado":      "Basado en",
            "compare.det.emision":     "Emisión",
            "compare.det.favoritos":   "Favoritos",
            "compare.det.autor":       "Autor",
            "compare.det.origen":      "Origen",
            "compare.det.publicacion": "Publicación",
            "compare.kind.anime":      "Anime",
            "compare.kind.manga":      "Manga",
            "compare.kind.novela":     "Novela",
            "compare.abrir":           "Abrir detalle",
            "compare.vacio":           "Seleccioná un ítem para comparar",
            "compare.buscando":        "Buscando…",
            "compare.sin_resultados":  "Sin resultados",
            "compare.error_busqueda":  "No se pudo buscar. Probá de nuevo.",
            "compare.link_copiado":    "Enlace copiado",
            "compare.intercambiar":    "Intercambiar",
            "compare.copiar":          "Copiar enlace",
            "compare.aria.intercambiar": "Intercambiar los dos lados",
            "compare.aria.copiar":     "Copiar enlace de la comparación",

            // ── Ranking de títulos (ranking.html) ────────────────────────────
            "rank.tab.anime":         "Anime",
            "rank.tab.manga":         "Manga",
            "rank.tab.novelas":       "Novelas",
            "rank.aria.categoria":    "Categoría del ranking",
            "rank.ver_jugadores":     "Ver el ranking de jugadores",
            "rank.error":             "No se pudo cargar el ranking. Puede ser un límite temporal de la API.",
            "rank.reintentar":        "Reintentar",
            "rank.en_ranking":        "{n} {cat} en el ranking",
            "rank.sin_titulo":        "Sin título",

            // ── Privacidad (privacidad.html) ─────────────────────────────────
            "privacy.intro":    "En Mirudoku valoramos y respetamos tu privacidad. Esta política describe cómo recopilamos, utilizamos y protegemos la información personal que nos proporcionas al usar nuestra plataforma.",
            "privacy.h1":       "1. Información que recopilamos",
            "privacy.s1.intro": "Al registrarte y utilizar nuestra plataforma, recopilamos la siguiente información:",
            "privacy.s1.li1.k": "Información de registro:",
            "privacy.s1.li1.v": "Correo electrónico y nombre de usuario provisto a través del sistema de autenticación de Supabase.",
            "privacy.s1.li2.k": "Datos de actividad:",
            "privacy.s1.li2.v": "Tu progreso de lectura o visualización, tus listas de favoritos («Me gusta») y marcados como «Vistos».",
            "privacy.s1.li3.k": "Estadísticas básicas:",
            "privacy.s1.li3.v": "Puntajes y niveles ganados por interacción de experiencia (XP).",
            "privacy.h2":       "2. Uso de la información",
            "privacy.s2.intro": "Utilizamos los datos recopilados únicamente para:",
            "privacy.s2.li1":   "Permitir el acceso seguro a tu cuenta y sincronizar tu progreso entre múltiples dispositivos.",
            "privacy.s2.li2":   "Mostrar tus estadísticas personalizadas de perfil y ranking global de usuarios.",
            "privacy.s2.li3":   "Mejorar el sistema de recomendaciones locales basado en tu historial.",
            "privacy.h3":       "3. Almacenamiento y protección de datos",
            "privacy.s3.p":     "Todos tus datos de autenticación y listas se almacenan de manera segura en las bases de datos de Supabase. Nosotros no vendemos ni compartimos tu información personal con terceros bajo ningún concepto.",
            "privacy.h4":       "4. Cookies y almacenamiento local",
            "privacy.s4.p":     "No usamos cookies de seguimiento. Usamos el almacenamiento local del navegador (localStorage) para guardar tus preferencias visuales (como el color del tema o el tamaño de las cards) y para mantener tu sesión activa mediante el token de autenticación de Supabase.",
            "privacy.h5":       "5. Tus derechos",
            "privacy.s5.p":     "Tienes derecho en cualquier momento a solicitar la eliminación completa de tu cuenta y todos tus datos asociados. Puedes hacerlo directamente desde la sección de configuración de perfil en nuestra aplicación.",
            "privacy.h6":       "6. Contacto",
            "privacy.s6.p":     "Si tienes alguna consulta sobre nuestra política de privacidad, puedes contactarnos en:",
            // ── mejora-comunidad: perfil público y muro (privacidad.html) ──
            "privacy.social.h":  "Perfil público y muro de la comunidad",
            "privacy.social.p1": "Tu perfil es privado por defecto. Solo si activás «Perfil público» en Configuración → Privacidad, otras personas pueden ver en usuario.html?u=tu-usuario tu nombre, foto, apodo, nivel y la cantidad de favoritos y vistos, y tus «Me gusta» y «Vistos» aparecen en el muro de la comunidad.",
            "privacy.social.p2": "Nunca se muestran tu correo ni el proveedor con el que iniciás sesión. Podés volver a privado cuando quieras: desde ese momento tu perfil y tu actividad dejan de mostrarse, porque el filtro se aplica en la base de datos.",
            // ── fin mejora-comunidad ──
            // ── retencion-engagement: privacidad (#3), sincronización en Configuración (#6), perfil público y muro (#19) ──
            "privacy.s1.li4.k":          "Registro de actividad:",
            "privacy.s1.li4.v":          "Las acciones que hacés en tu cuenta (por ejemplo marcar «Me gusta» o «Visto») con su fecha. Se guardan 90 días como máximo y se usan para el muro de la comunidad y tus estadísticas; lo más viejo se borra automáticamente.",
            "privacy.s1.li5.k":          "Estadísticas de visitas:",
            "privacy.s1.li5.v":          "Usamos Umami para contar visitas y acciones generales (por ejemplo cuántas personas juegan el reto del día). No usa cookies, no guarda tu dirección IP y no se cruza con tu cuenta.",
            "privacy.social.p3":         "El ranking global muestra tu nombre, foto, nivel, EXP y apodo aunque tu perfil sea privado. Lo que el perfil privado oculta es tu página de perfil (usuario.html?u=…) y tu actividad en el muro.",
            "privacy.s4.intro":          "Además, guardamos en este dispositivo datos que la app necesita para funcionar:",
            "privacy.s4.li1":            "Racha diaria (ad:streak:*) y misiones y retos (ad:mis:*): contadores de días activos y de lo que hiciste cada día, semana y mes.",
            "privacy.s4.li2":            "Cola de sincronización (syncQueue, progressSyncQueue): cambios que todavía no se pudieron guardar en tu cuenta, hasta que se envían.",
            "privacy.s4.li3":            "Métricas de sincronización (ad:metrics:sync): solo cuántos guardados salieron bien o fallaron y el código y la fecha del último error; sin tu usuario ni mensajes.",
            "privacy.s4.li4":            "Preferencias de notificación (pref:notif:*): qué categorías de avisos tenés activas, el límite diario, el horario silencioso, las pausas y cuántos avisos se mostraron hoy.",
            "privacy.s4.li5":            "Recordatorios (ad:remind:*): los títulos con recordatorio y los avisos ya mostrados, para no repetirlos.",
            "privacy.s4.li6":            "Calendario (ad:cal:onlyMine): si elegiste ver solo lo que seguís.",
            "privacy.s4.p2":             "Todo esto es por dispositivo y navegador: no se sincroniza entre dispositivos ni lo usamos para otra cosa (la cola solo existe para mandar tus cambios a tu cuenta). Se borra al eliminar los datos del sitio en tu navegador.",
            "config.sync.titulo":        "Sincronización",
            "config.sync.al_dia":        "Todo sincronizado.",
            "config.sync.pendiente_uno": "1 cambio pendiente",
            "config.sync.pendientes":    "{n} cambios pendientes",
            "config.sync.ultimo_error":  "Último error: {code} ({fecha})",
            "config.sync.reintentar":    "Reintentar",
            "config.sync.ok":            "✅ Todo sincronizado",
            "config.sync.quedan":        "Quedan {n} cambios pendientes. Se reintentan solos.",
            "config.sync.nota":          "Si un cambio no se pudo guardar en tu cuenta, queda en este dispositivo y se reintenta solo al volver la conexión o la sesión.",
            "perfil.pub.usuario":        "USUARIO",
            "perfil.pub.nivel":          "NIVEL",
            "perfil.pub.favoritos":      "FAVORITOS",
            "perfil.pub.me_gusta":       "Me gusta",
            "perfil.pub.vistos":         "VISTOS",
            "perfil.pub.obras":          "Obras marcadas",
            "perfil.pub.no_disponible":  "ESTE PERFIL NO ESTÁ DISPONIBLE",
            "perfil.pub.ir_mi_perfil":   "← IR A MI PERFIL",
            "muro.titulo":               "MURO DE LA COMUNIDAD",
            "muro.aparecer":             "¿Querés aparecer? Hacé público tu perfil →",
            "muro.nota":                 "Solo se muestra la actividad de quienes activaron \"Perfil público\" en Configuración.",
            "muro.mas":                  "CARGAR MÁS",
            // ── fin retencion-engagement ──

            // ── Términos (terminos.html) ─────────────────────────────────────
            "terms.intro":  "Bienvenido a Mirudoku. Al acceder y utilizar este sitio web, aceptas cumplir con los siguientes términos y condiciones de uso.",
            "terms.h1":     "1. Uso de la Plataforma",
            "terms.s1.p":   "Mirudoku es un catálogo informativo de anime, manga y novelas ligeras que permite a los usuarios registrar de forma personal su progreso e interactuar con listas. Queda prohibido cualquier uso indebido del sitio, como intentos de vulnerar los sistemas de seguridad de la base de datos o el uso de bots para alterar el ranking de experiencia (XP).",
            "terms.h2":     "2. Propiedad Intelectual e Información de Terceros",
            "terms.s2.p":   "Las portadas, sinopsis y datos de los títulos provienen de APIs públicas de terceros (principalmente AniList y MangaDex). Mirudoku no se adjudica la propiedad de dichos materiales y reconoce los derechos de autor de las respectivas productoras y creadores. Los datos del sitio se proveen únicamente con fines educativos y de entretenimiento personal.",
            "terms.h3":     "3. Limitación de Responsabilidad",
            "terms.s3.p":   "La plataforma se proporciona «tal cual» y «según disponibilidad». No garantizamos que el servicio sea ininterrumpido o libre de errores. Mirudoku no será responsable por la pérdida temporal de datos de progreso que pueda ocurrir debido a problemas de conexión o fallos en las APIs externas.",
            "terms.h4":     "4. Cuentas de Usuario y Modificaciones",
            "terms.s4.p":   "Nos reservamos el derecho de dar de baja o suspender cuentas de usuario que realicen prácticas abusivas o fraudulentas en el sistema. Asimismo, nos reservamos el derecho de modificar estos términos de servicio en cualquier momento, informando de los cambios en esta página.",
            "terms.h5":     "5. Legislación Aplicable",
            "terms.s5.p":   "Estos términos se regirán e interpretarán de acuerdo con las leyes vigentes del territorio desde donde se hostea la aplicación principal.",

            // ── Sin conexión (offline.html) ──────────────────────────────────
            "offline.title": "Sin conexión",
            "offline.text":  "No pudimos cargar esta página. Revisá tu conexión a internet e intentá de nuevo.",
            "offline.retry": "Reintentar",
            "offline.home":  "Ir al inicio",

            // ── Recomendaciones (retencion-recomendaciones · js/core/recommend.js) ──
            "reco.motivo.origen": "Porque te gustó {titulo}",
            "reco.motivo.estudio": "Del estudio de {titulo}",
            "reco.motivo.genero": "{genero}, como {titulo}",
            "reco.motivo.genero_solo": "Por tu gusto por {genero}",
            "reco.vacio": "Marcá algo como visto para recibir sugerencias.",

            // ── Importar desde AniList (importar.html · js/pages/import-anilist.js) ──
            "importar.titulo": "TRAÉ TU LISTA",
            "importar.desc": "Escribí tu usuario de AniList y traé tu anime, manga y novelas con su estado y por dónde vas.",
            "importar.form.titulo": "Desde AniList",
            "importar.form.label": "Tu usuario de AniList o el link de tu perfil",
            "importar.form.ph": "Kenji_22 o anilist.co/user/Kenji_22",
            "importar.form.boton": "Ver mi lista",
            "importar.form.hint": "Tu lista tiene que ser pública en AniList. No hace falta tu contraseña.",
            "importar.mal.texto": "¿Venís de MyAnimeList?",
            "importar.mal.link": "Subí tu archivo XML desde tu perfil",
            "importar.estado.viendo": "Viendo",
            "importar.estado.pendiente": "Pendiente",
            "importar.estado.pausado": "Pausado",
            "importar.estado.abandonado": "Abandonado",
            "importar.estado.visto": "Visto",
            "importar.estado.sin": "Sin estado",
            "importar.prog.ep": "Ep. {n}",
            "importar.prog.vol": "Vol. {n}",
            "importar.prog.cap": "Cap. {n}",
            "importar.error.no_existe": "No encontramos a \"{u}\" en AniList. Revisá que esté bien escrito.",
            "importar.error.privada": "La lista de \"{u}\" es privada. En AniList, andá a Configuración › Listas y desmarcá \"Lista privada\", o hacé tu perfil público, y probá de nuevo.",
            "importar.error.limite": "AniList está recibiendo muchas consultas. Esperá un minuto y probá de nuevo.",
            "importar.error.red": "No pudimos conectar con AniList. Revisá tu conexión y probá de nuevo.",
            "importar.error.otro": "AniList no respondió como esperábamos. Probá de nuevo en un rato.",
            "importar.error.usuario": "Escribí tu usuario de AniList (por ejemplo, Kenji_22) o pegá el link de tu perfil.",
            "importar.error.guardar": "No se pudo guardar la importación. Probá de nuevo.",
            "importar.buscando": "Leyendo la lista de {u} en AniList...",
            "importar.esperando": "AniList pidió esperar un poco. Seguimos en {s} segundos...",
            "importar.vacia": "La lista de {u} en AniList está vacía.",
            "importar.prev.titulo": "La lista de {u}",
            "importar.prev.nuevos": "nuevos para tu biblioteca",
            "importar.prev.iguales": "ya están igual en Mirudoku",
            "importar.prev.distintos": "están distinto en Mirudoku",
            "importar.prev.ver": "Ver las diferencias",
            "importar.prev.mas": "y {n} más",
            "importar.cat.anime": "Anime",
            "importar.cat.manga": "Manga",
            "importar.cat.novelas": "Novelas",
            "importar.choice.legend": "Con los que están distinto:",
            "importar.choice.mantener": "Dejarlos como están en Mirudoku",
            "importar.choice.anilist": "Actualizarlos con lo de AniList",
            "importar.nota": "No se borra nada: tus favoritos y el progreso que ya marcaste se quedan. Los puntajes de AniList no se importan porque Mirudoku no guarda puntajes.",
            "importar.boton": "Importar {n} títulos",
            "importar.boton_nada": "No hay nada nuevo para importar",
            "importar.guest.texto": "Creá una cuenta gratis para guardar estos {n} títulos con su progreso. Volvés acá y se importan con un toque.",
            "importar.guest.crear": "Crear cuenta y guardarla",
            "importar.guest.entrar": "Ya tengo cuenta",
            "importar.importando": "Importando...",
            "importar.guardando": "Guardando {d} de {n}...",
            "importar.res.parcial": "Importamos {n} títulos",
            "importar.res.ok": "Listo: {n} títulos en tu biblioteca",
            "importar.res.errores": "{n} no se pudieron guardar. Podés importar de nuevo: lo que ya está no se duplica.",
            "importar.res.ver": "Ver mi biblioteca",
            "importar.res.exp": "¡Lista importada! (+{n} EXP)",
            "index.join.importar_txt": "¿Ya llevás tu lista en AniList?",
            "index.join.importar": "Traela con tu usuario",
            "lists.importar": "¿Tenés tu lista en AniList? Traela con tu usuario",
            "lists.importar_btn": "Traer mi lista de AniList",

            // ── General ──────────────────────────────────────────────────────
            "general.cargando":  "Cargando...",
            "general.guardando": "Guardando...",
            "general.hecho":     "Hecho",
            "general.cancelar":  "Cancelar",
            "general.cerrar":    "Cerrar",

            // ── Novedades para vos (retencion-novedades · js/core/novedades.js) ──
            "novedades.titulo": "Novedades para vos",
            "novedades.episodios": "Episodios nuevos",
            "novedades.estrenos": "Estrenos de la temporada",
            "novedades.motivo.salio": "Ya salió el ep. {ep}",
            "novedades.motivo.sale_hoy": "Ep. {ep} sale hoy",
            "novedades.motivo.sale": "Ep. {ep} sale el {dia}",
            "novedades.motivo.genero": "Estreno · {generos}",
            "novedades.badge.nuevo": "Nuevo",
            "novedades.badge.pronto": "Pronto",
            "novedades.badge.estreno": "Estreno"
        }
    };

    function resolveKey(obj, key) {
        // Soporte para claves planas ("nav.inicio") y anidadas
        if (obj[key] != null) return obj[key];
        var parts = key.split(".");
        var current = obj;
        for (var i = 0; i < parts.length && current != null; i++) {
            current = current[parts[i]];
        }
        return current != null ? current : null;
    }

    function interpolate(text, args) {
        if (!args) return text;
        return text.replace(/\{(\w+)\}/g, function (_, k) {
            return args[k] != null ? String(args[k]) : _;
        });
    }

    function getCurrentLang() {
        return localStorage.getItem("pref:lang") || "es";
    }

    // ── Idiomas que no son el español ────────────────────────────────────
    // Viven en su propio archivo (js/core/i18n-<lang>.min.js) y se piden solo
    // si hacen falta: el español siempre esta porque es el fallback, y es lo
    // que usa casi todo el mundo. El build reemplaza __I18N_EN_VERSION__ por el
    // hash del diccionario para que el cache no sirva uno viejo.
    var LAZY_LANGS = { en: "__I18N_EN_VERSION__" };
    var scriptSrc = (document.currentScript && document.currentScript.src) || "";

    function langUrl(lang) {
        var base = scriptSrc ? scriptSrc.replace(/i18n(\.min)?\.js(\?.*)?$/, "") : "js/core/";
        return base + "i18n-" + lang + ".min.js?v=" + LAZY_LANGS[lang];
    }

    // Toma un diccionario que ya se cargo (window.__i18nDicts, lo llena el
    // archivo del idioma) y repinta.
    function registerLang(lang) {
        var dicts = window.__i18nDicts || {};
        if (!dicts[lang]) return;
        translations[lang] = dicts[lang];
        if (getCurrentLang() !== lang) return;
        if (document.readyState !== "loading") window.applyTranslations(lang);
        try {
            window.dispatchEvent(new CustomEvent("i18n:changed", { detail: { lang: lang } }));
        } catch (e) { /* sin CustomEvent: sin repintado en vivo */ }
    }

    function loadLang(lang) {
        if (translations[lang] || !LAZY_LANGS[lang]) return;
        if (window.__i18nDicts && window.__i18nDicts[lang]) { registerLang(lang); return; }
        var url = langUrl(lang);
        if (document.readyState === "loading" && document.currentScript) {
            // Mientras se parsea la pagina, document.write lo carga en orden,
            // antes que los scripts defer: las paginas pintan en el idioma
            // correcto desde el primer render, igual que cuando venia todo junto.
            document.write('<script src="' + url + '"><\/script>');
            return;
        }
        var el = document.createElement("script");
        el.src = url;
        document.head.appendChild(el);
    }

    var isTranslating = false;
    window.applyTranslations = function (lang) {
        if (isTranslating) return;
        isTranslating = true;
        try {
            lang = lang || getCurrentLang();
            var dict = translations[lang];
            if (!dict) {
                if (lang !== "es") { window.applyTranslations("es"); return; }
                return;
            }

            // Actualizar atributo lang del documento
            document.documentElement.setAttribute("lang", lang);

            var elements = document.querySelectorAll("[data-i18n]");
            for (var i = 0; i < elements.length; i++) {
                var el = elements[i];
                var key = el.getAttribute("data-i18n");
                if (!key) continue;

                var value = resolveKey(dict, key);
                // Fallback al español si la clave no está traducida
                if (value == null) value = resolveKey(translations["es"], key);
                if (value == null) value = "[" + key + "]";

                var argsAttr = el.getAttribute("data-i18n-args");
                var args = null;
                if (argsAttr) { try { args = JSON.parse(argsAttr); } catch (e) { args = null; } }

                var text = interpolate(value, args);
                var attrList = el.getAttribute("data-i18n-attr");

                if (attrList) {
                    var attrs = attrList.split(",");
                    for (var j = 0; j < attrs.length; j++) {
                        var attr = attrs[j].trim();
                        if (attr) el.setAttribute(attr, text);
                    }
                } else {
                    el.textContent = text;
                }
            }
            if (window.lucide) {
                window.lucide.createIcons();
            }
        } finally {
            isTranslating = false;
        }
    };

    // API pública
    window.AppI18n = {
        _translations: translations,
        setLang: function (lang) {
            if (!translations[lang] && !LAZY_LANGS[lang]) return;
            localStorage.setItem("pref:lang", lang);
            // Si el diccionario todavia no bajo, registerLang repinta y avisa
            // cuando llegue.
            if (!translations[lang]) { loadLang(lang); return; }
            window.applyTranslations(lang);
            // Aviso para el contenido que las paginas pintan por JS (no via
            // data-i18n): esos no los alcanza applyTranslations y necesitan
            // repintarse. Ej: las cards de comparar.
            try {
                window.dispatchEvent(new CustomEvent("i18n:changed", { detail: { lang: getCurrentLang() } }));
            } catch (e) { /* CustomEvent no disponible: sin repintado en vivo */ }
        },
        getLang: getCurrentLang,
        _register: registerLang,
        t: function (key, args) {
            var lang = getCurrentLang();
            var dict = translations[lang] || translations["es"];
            var value = resolveKey(dict, key);
            if (value == null) value = resolveKey(translations["es"], key);
            if (value == null) return "[" + key + "]";
            return interpolate(value, args);
        }
    };

    loadLang(getCurrentLang());

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { window.applyTranslations(); });
    } else {
        window.applyTranslations();
    }

    // Observador de cambios para traducir elementos inyectados dinámicamente
    if (typeof MutationObserver !== 'undefined') {
        var observer = new MutationObserver(function (mutations) {
            if (isTranslating) return;
            var needsTranslation = false;
            for (var i = 0; i < mutations.length; i++) {
                var addedNodes = mutations[i].addedNodes;
                for (var j = 0; j < addedNodes.length; j++) {
                    var node = addedNodes[j];
                    if (node.nodeType === 1) { // ELEMENT_NODE
                        if (node.hasAttribute("data-i18n") || node.querySelector("[data-i18n]")) {
                            needsTranslation = true;
                            break;
                        }
                    }
                }
                if (needsTranslation) break;
            }
            if (needsTranslation) {
                window.applyTranslations();
            }
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
    }
})();
