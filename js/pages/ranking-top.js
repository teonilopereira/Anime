/**
 * ranking-top.js — Ranking de titulos (ranking.html).
 *
 * Tres rankings separados (anime / manga / novelas), uno por pestaña, todos
 * ordenados por puntuacion de la comunidad. No confundir con ranking.js, que
 * es el ranking de JUGADORES de top.html.
 *
 * Los datos salen de los mismos helpers del catalogo (getTopAnimes/Mangas/
 * Novelas con browse:'puntuados'), asi que comparten cache: entrar al ranking
 * despues del catalogo no gasta cuota extra de AniList.
 */
(function () {
    "use strict";

    var lista = document.getElementById("rankingLista");
    if (!lista) return;

    var tabsEl = document.querySelector(".trk-tabs");
    var escapeHtml = window.escapeHtml || function (s) { return s == null ? "" : String(s); };

    // Traducción con fallback: si i18n aún no cargó, devolvemos el texto en español.
    function tr(key, fallback, args) {
        if (window.AppI18n && typeof window.AppI18n.t === "function") {
            var out = window.AppI18n.t(key, args);
            if (out && out.charAt(0) !== "[") return out;
        }
        return fallback;
    }

    var CATEGORIAS = {
        anime:   { api: "getTopAnimes",  label: "Anime" },
        manga:   { api: "getTopMangas",  label: "Manga" },
        novelas: { api: "getTopNovelas", label: "Novelas" }
    };

    // Un estado por pestaña y filtro: al volver a uno ya cargado se
    // re-renderiza de memoria, sin pedirle nada a la API.
    var estados = {};
    var filtros = { genero: "", anio: "" };

    function claveEstado(cat) {
        return cat + "|" + filtros.genero + "|" + filtros.anio;
    }

    function estadoDe(cat) {
        var k = claveEstado(cat);
        if (!estados[k]) estados[k] = { items: [], ids: new Set(), pagina: 0, hayMas: true, cargando: false, error: false };
        return estados[k];
    }

    function hayFiltro() { return !!(filtros.genero || filtros.anio); }

    // Opciones de los filtros: los géneros oficiales de AniList (los únicos
    // que acepta genre_in), con su nombre en español, y los años desde hoy.
    function llenarFiltros() {
        var G = window.AnimeDestiny && window.AnimeDestiny.Genres;
        var selG = document.getElementById("trkGenero");
        var selA = document.getElementById("trkAnio");
        if (selG && G && Array.isArray(G.OFICIALES) && selG.options.length <= 1) {
            G.OFICIALES
                .filter(function (g) { return g !== "Hentai"; })
                .map(function (g) { return { valor: g, texto: typeof G.etiqueta === "function" ? G.etiqueta(g) : g }; })
                .sort(function (a, b) { return a.texto.localeCompare(b.texto, "es"); })
                .forEach(function (o) {
                    var op = document.createElement("option");
                    op.value = o.valor;
                    op.textContent = o.texto;
                    selG.appendChild(op);
                });
        }
        if (selA && selA.options.length <= 1) {
            for (var y = new Date().getFullYear(); y >= 1970; y--) {
                var op = document.createElement("option");
                op.value = String(y);
                op.textContent = String(y);
                selA.appendChild(op);
            }
        }
        [selG, selA].forEach(function (sel) {
            if (!sel || sel.dataset.wired) return;
            sel.dataset.wired = "1";
            sel.addEventListener("change", function () {
                filtros.genero = selG ? selG.value : "";
                filtros.anio = selA ? selA.value : "";
                activarTab(catActual);
            });
        });
    }

    var catActual = "anime";

    function refrescarIconos() {
        if (window.lucide && typeof window.lucide.createIcons === "function") {
            try { window.lucide.createIcons(); } catch (_) { /* no bloquear el render */ }
        }
    }

    // Podio: corona para el 1 y medalla para 2 y 3, igual que el ranking de
    // jugadores. Del 4 en adelante, el numero pelado.
    function posHtml(pos) {
        var icono = pos === 1 ? "crown" : (pos === 2 || pos === 3 ? "medal" : "");
        return '<div class="trk-pos trk-pos--' + (pos <= 3 ? pos : "n") + '">' +
            (icono ? '<i data-lucide="' + icono + '"></i>' : "") +
            "<span>" + pos + "</span>" +
        "</div>";
    }

    function metaHtml(cat, item) {
        var partes = [];
        // AniList manda el formato como enum ("MOVIE", "TV_SHORT"): se muestra
        // con la misma etiqueta que las cards del catalogo ("Pelicula").
        if (item.type) {
            partes.push(typeof translateCatalogFormat === "function" ? translateCatalogFormat(item.type) : item.type);
        }
        if (item.startYear) partes.push(item.startYear);
        // Manga y novelas: capitulos si AniList los tiene, si no volumenes,
        // cada uno con su unidad (antes los volumenes salian como "cap").
        var unidad = null;
        var cantidad = 0;
        if (cat === "anime") {
            cantidad = item.episodes;
            unidad = cantidad === 1 ? tr("rank.unidad.ep", "episodio") : tr("rank.unidad.eps", "episodios");
        } else if (item.chapters) {
            cantidad = item.chapters;
            unidad = cantidad === 1 ? tr("rank.unidad.cap", "capítulo") : tr("rank.unidad.caps", "capítulos");
        } else if (item.volumes) {
            cantidad = item.volumes;
            unidad = cantidad === 1 ? tr("rank.unidad.vol", "tomo") : tr("rank.unidad.vols", "tomos");
        }
        if (cantidad) partes.push(cantidad + " " + unidad);
        return partes.map(function (p) { return escapeHtml(String(p)); }).join(" · ");
    }

    function generosHtml(item) {
        var generos = (item.genres || []).map(function (g) { return g && g.name; }).filter(Boolean).slice(0, 3);
        if (!generos.length) return "";
        return '<div class="trk-generos">' + generos.map(function (g) {
            var G = window.AnimeDestiny && window.AnimeDestiny.Genres;
            var nombre = (G && typeof G.etiqueta === "function" && G.etiqueta(g)) || g;
            return '<span class="trk-genero">' + escapeHtml(nombre) + "</span>";
        }).join("") + "</div>";
    }

    function puntajeHtml(item) {
        var tiene = typeof item.score === "number" && item.score > 0;
        return '<div class="trk-score' + (tiene ? "" : " trk-score--vacio") + '">' +
            '<span class="trk-score-num">' + (tiene ? item.score.toFixed(1) : "—") + "</span>" +
            '<span class="trk-score-label">' + escapeHtml(tr("rank.puntaje", "Puntaje")) + "</span>" +
        "</div>";
    }

    function filaHtml(cat, item, pos) {
        var titulo = item.title || tr("rank.sin_titulo", "Sin título");
        var poster = window.getApiPoster ? window.getApiPoster(item) : "";
        // Miniatura de 46 px: alcanza con la portada chica de AniList.
        if (window.anilistCover) poster = window.anilistCover(poster, 'small');
        var url = "detalle.html?cat=" + encodeURIComponent(cat) + "&id=" + encodeURIComponent(item.id);

        return '<a class="trk-fila' + (pos <= 3 ? " trk-fila--podio" : "") + '" href="' + url + '">' +
            posHtml(pos) +
            '<span class="trk-poster">' +
                '<img src="' + escapeHtml(window.safeUrl ? window.safeUrl(poster) : poster) + '" alt="" ' +
                    'width="46" height="66" loading="lazy" decoding="async" ' +
                    'data-fallback-catalog="1" data-title="' + escapeHtml(titulo) + '">' +
            "</span>" +
            '<div class="trk-info">' +
                '<span class="trk-titulo" title="' + escapeHtml(titulo) + '">' + escapeHtml(titulo) + "</span>" +
                '<span class="trk-meta">' + metaHtml(cat, item) + "</span>" +
                generosHtml(item) +
            "</div>" +
            puntajeHtml(item) +
        "</a>";
    }

    function esqueletoHtml() {
        var html = "";
        var filas = (window.AnimeDestiny && AnimeDestiny.Constants && AnimeDestiny.Constants.RANKING_SKELETON_ROWS) || 8;
        for (var i = 0; i < filas; i++) {
            html += '<div class="trk-fila trk-fila--skeleton">' +
                '<span class="skeleton" style="width:24px;height:20px;margin:0 auto;"></span>' +
                '<span class="skeleton" style="width:46px;height:66px;border-radius:8px;"></span>' +
                '<div class="trk-info">' +
                    '<span class="skeleton" style="width:60%;height:15px;"></span>' +
                    '<span class="skeleton" style="width:35%;height:12px;margin-top:8px;"></span>' +
                "</div>" +
                '<span class="skeleton" style="width:62px;height:44px;border-radius:12px;justify-self:end;"></span>' +
            "</div>";
        }
        return '<div class="trk-lista">' + html + "</div>";
    }

    function render() {
        var estado = estadoDe(catActual);

        if (estado.cargando && !estado.items.length) {
            lista.innerHTML = esqueletoHtml();
            return;
        }

        if (estado.error && !estado.items.length) {
            lista.innerHTML = '<div class="trk-estado">' +
                '<i data-lucide="wifi-off"></i>' +
                "<p>" + escapeHtml(tr("rank.error", "No se pudo cargar el ranking. Puede ser un límite temporal de la API.")) + "</p>" +
                '<button type="button" class="trk-btn" id="trkReintentar">' + escapeHtml(tr("rank.reintentar", "Reintentar")) + "</button>" +
            "</div>";
            refrescarIconos();
            return;
        }

        if (!estado.items.length) {
            var vacio = hayFiltro()
                ? tr("rank.filtro.sin_resultados", "No hay títulos con ese filtro.")
                : tr("rank.no_resultados", "Sin resultados.");
            lista.innerHTML = '<div class="trk-estado"><p>' + escapeHtml(vacio) + "</p></div>";
            return;
        }

        // Contenedor <div> y no <ol>: las filas son <a> y un <ol> solo admite
        // <li> como hijo directo (y el :nth-child del podio necesita que las
        // filas sean hijas directas).
        var html = '<div class="trk-lista">';
        for (var i = 0; i < estado.items.length; i++) {
            html += filaHtml(catActual, estado.items[i], i + 1);
        }
        html += "</div>";

        var catLabel = tr("rank.tab." + catActual, CATEGORIAS[catActual].label).toLowerCase();
        var totalTxt = tr("rank.en_ranking", estado.items.length + " " + catLabel + " en el ranking",
            { n: estado.items.length, cat: catLabel });
        html += '<div class="trk-pie">' +
            '<span class="trk-total"><i data-lucide="list-ordered"></i> ' + escapeHtml(totalTxt) + "</span>" +
            (estado.hayMas
                ? '<button type="button" class="trk-btn" id="trkCargarMas"' + (estado.cargando ? " disabled" : "") + ">" +
                    escapeHtml(estado.cargando ? tr("rank.cargando", "Cargando...") : (estado.error ? tr("rank.reintentar", "Reintentar") : tr("rank.cargar_mas", "Cargar más"))) + "</button>"
                : "") +
        "</div>";

        lista.innerHTML = html;
        refrescarIconos();
    }

    async function cargarPagina() {
        var estado = estadoDe(catActual);
        if (estado.cargando || !estado.hayMas) return;

        var cat = catActual;
        estado.cargando = true;
        estado.error = false;
        render();

        try {
            var fetcher = window[CATEGORIAS[cat].api];
            if (typeof fetcher !== "function") throw new Error("API no disponible");

            var pedido = { browse: "puntuados" };
            if (filtros.genero) pedido.genres = [filtros.genero];
            if (filtros.anio) pedido.year = Number(filtros.anio);
            var datos = await fetcher(estado.pagina + 1, pedido);

            if (!datos || !datos.length) {
                estado.hayMas = false;
            } else {
                estado.pagina++;
                datos.forEach(function (item) {
                    if (!item || item.id == null || estado.ids.has(item.id)) return;
                    estado.ids.add(item.id);
                    estado.items.push(item);
                });
                // getTopMangas intercala manga/manhwa/doujinshi, asi que lo que
                // llega NO viene en orden global de puntuacion. Se reordena
                // siempre para que el numero de posicion signifique lo mismo en
                // las tres pestañas.
                estado.items.sort(function (a, b) { return (b.score || 0) - (a.score || 0); });
            }
        } catch (e) {
            console.warn("Ranking: falló la carga de " + cat, e);
            estado.error = true;
        } finally {
            estado.cargando = false;
            // Si el usuario cambió de pestaña mientras cargaba, el render de la
            // pestaña nueva ya corrió: no le pisamos la vista con esta.
            if (estado === estadoDe(catActual)) render();
        }
    }

    function activarTab(cat) {
        if (!CATEGORIAS[cat]) return;
        catActual = cat;

        if (tabsEl) {
            tabsEl.querySelectorAll(".trk-tab").forEach(function (btn) {
                var activo = btn.dataset.cat === cat;
                btn.classList.toggle("is-active", activo);
                btn.setAttribute("aria-selected", activo ? "true" : "false");
            });
        }

        var estado = estadoDe(cat);
        if (!estado.items.length && !estado.cargando) {
            cargarPagina();
        } else {
            render();
        }
    }

    if (tabsEl) {
        tabsEl.addEventListener("click", function (e) {
            var btn = e.target.closest(".trk-tab");
            if (!btn || btn.dataset.cat === catActual) return;
            var cat = btn.dataset.cat;
            // El hash deja compartir/recargar la pestaña abierta.
            if (history.replaceState) history.replaceState(null, "", "#" + cat);
            activarTab(cat);
        });
    }

    lista.addEventListener("click", function (e) {
        if (e.target.closest("#trkCargarMas") || e.target.closest("#trkReintentar")) {
            cargarPagina();
        }
    });

    llenarFiltros();
    var inicial = (location.hash || "").replace("#", "");
    activarTab(CATEGORIAS[inicial] ? inicial : "anime");
})();
