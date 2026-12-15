/**
 * comments.js
 * Sistema de comentarios para páginas de detalle (anime, manga, novelas).
 * Expone window.AnimeDestiny.Comments con la API pública.
 */
(function () {
    "use strict";

    var MAX_LENGTH = (window.AnimeDestiny?.Constants?.COMMENT_MAX_LENGTH) || 2000;
    var RATE_LIMIT  = (window.AnimeDestiny?.Constants?.COMMENT_RATE_LIMIT_MS) || 5000;
    var REF_TYPES   = (window.AnimeDestiny?.Constants?.COMMENT_REF_TYPES) || { EPISODE: 'episode', VOLUME: 'volume', CHAPTER: 'chapter' };

    var _category = "";
    var _itemId   = "";
    var _allComments = [];
    var _lastSubmit = 0;
    var _container  = null;

    var _activeRef = null;
    var _activeFilter = null;
    var _refCounts = {};
    var _sortedFilterKeys = null;

    var _cachedRefInfo = null;
    var _cachedCurrentUser = null;

    // Si la persona lleva progreso en esta obra, los comentarios de más
    // adelante se tapan solos. Se recalcula en cada renderAll().
    var _sigueLaObra = false;

    // Spoilers que el usuario ya destapó a mano en esta visita: sin esto, un
    // renderAll() (comentar, filtrar, borrar) los volvía a tapar todos.
    var _revelados = new Set();

    // IDs de comentarios que el usuario actual likeó (corazón lleno). Se carga
    // junto con los comentarios y se mantiene en memoria para pintar el estado.
    var _misLikes = new Set();
    // Guard anti doble-click mientras el like está en vuelo hacia la base.
    var _likesEnVuelo = new Set();
    // Comentarios que reporté en esta visita (para no ofrecer el botón dos veces).
    var _reportados = new Set();

    // ─── Helpers ──────────────────────────────────────────────────
    function esc(str) {
        return window.escapeHtml ? window.escapeHtml(String(str || "")) : String(str || "");
    }

    function isSignedIn() {
        return !!(window.AppSupabase?.isSignedIn?.() && window.AppSupabase?.getCurrentUserSync?.());
    }

    function getCurrentUser() {
        return window.AppSupabase?.getCurrentUserSync?.() || null;
    }

    function formatDate(iso) {
        if (!iso) return "";
        var d = new Date(iso);
        var now = new Date();
        var diffMs = now - d;
        var diffMin = Math.floor(diffMs / 60000);
        var diffHr  = Math.floor(diffMs / 3600000);
        var diffDay = Math.floor(diffMs / 86400000);

        if (diffMin < 1) return "ahora";
        if (diffMin < 60) return diffMin + " min";
        if (diffHr < 24) return diffHr + "h";
        if (diffDay < 7) return diffDay + "d";

        return d.toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });
    }

    function getInitials(name) {
        if (!name) return "?";
        var parts = name.trim().split(/\s+/);
        return ((parts[0] && parts[0][0]) || "") + (parts.length > 1 ? parts[1][0] : "").toUpperCase();
    }

    function showToast(msg, type) {
        if (window.Toast && window.Toast[type]) {
            window.Toast[type](msg);
        }
    }

    // ─── Referencia helpers ───────────────────────────────────────
    function getItemRefInfo() {
        if (_cachedRefInfo !== null) return _cachedRefInfo;

        var item = window.__lastRenderedItem;
        var cat = window.__lastRenderedCategory || _category;
        if (!item) { _cachedRefInfo = null; return null; }

        var isAnime = cat === 'anime';
        var isMangaOrNovela = cat === 'manga' || cat === 'novelas';

        if (isAnime) {
            var temporadas = (typeof parseTemporadas === 'function') ? parseTemporadas(item) : [];
            var globalEp = 0;
            var groups = [];
            temporadas.forEach(function (t, idx) {
                var eps = Number(t.episodios || t.episodes || 0);
                if (eps > 0) {
                    var start = globalEp + 1;
                    globalEp += eps;
                    groups.push({
                        label: t.nombre || ('Temporada ' + (idx + 1)),
                        start: start,
                        end: globalEp,
                        type: REF_TYPES.EPISODE
                    });
                }
            });
            if (groups.length === 0) {
                var totalEps = Number(item.episodios || item.episodes || item.capitulos || 0);
                if (totalEps > 0) {
                    groups.push({ label: 'Capítulos', start: 1, end: totalEps, type: REF_TYPES.EPISODE });
                }
            }
            _cachedRefInfo = groups.length > 0 ? { type: REF_TYPES.EPISODE, groups: groups } : null;
            return _cachedRefInfo;
        }

        if (isMangaOrNovela) {
            var volumenes = item.volumes ?? item.volumenes ?? item.volumen ?? item.vols ?? null;
            var totalVols = (typeof parseVolumenes === 'function') ? parseVolumenes(volumenes) : 0;
            if (totalVols > 0) {
                _cachedRefInfo = {
                    type: REF_TYPES.VOLUME,
                    groups: [{ label: 'Volúmenes', start: 1, end: totalVols, type: REF_TYPES.VOLUME }]
                };
                return _cachedRefInfo;
            }
        }

        _cachedRefInfo = null;
        return null;
    }

    function refLabel(type, number) {
        if (!type || !number) return null;
        if (type === REF_TYPES.EPISODE) return 'Ep. ' + number;
        if (type === REF_TYPES.VOLUME) return 'Vol. ' + number;
        if (type === REF_TYPES.CHAPTER) return 'Cap. ' + number;
        return type + ' ' + number;
    }

    // ─── Spoilers ─────────────────────────────────────────────────
    /**
     * Clave de progreso del episodio/volumen `refNumber`.
     *
     * `refNumber` es GLOBAL (el ep. 3 de la 2da temporada puede ser el 15), pero
     * el progreso se guarda por temporada: hay que ubicar el grupo y volver al
     * número local. Los grupos de getItemRefInfo() vienen en orden de temporada,
     * así que el índice del grupo es el índice de temporada de la clave.
     */
    function claveProgreso(refType, refNumber) {
        var refInfo = getItemRefInfo();
        if (!refInfo || !refNumber) return null;
        if (typeof getCurrentUserIdSafe !== 'function') return null;

        var userId = getCurrentUserIdSafe();
        if (!userId) return null;

        for (var i = 0; i < refInfo.groups.length; i++) {
            var g = refInfo.groups[i];
            if (refNumber < g.start || refNumber > g.end) continue;
            if (g.type === REF_TYPES.EPISODE) {
                if (typeof episodeStorageKey !== 'function') return null;
                return episodeStorageKey(userId, _itemId, i, refNumber - g.start + 1);
            }
            if (typeof volumeStorageKey !== 'function') return null;
            return volumeStorageKey(userId, _itemId, refNumber, _category);
        }
        return null;
    }

    function estaVisto(refType, refNumber) {
        var key = claveProgreso(refType, refNumber);
        return !!(key && window.UserStore && UserStore.getItem(key));
    }

    /**
     * ¿La persona está siguiendo esta obra? Se recalcula por render.
     *
     * De esto depende el tapado automático, y es a propósito: si alguien no
     * marcó nada, no sabemos por dónde va, y tapar TODOS los comentarios con
     * referencia deja la sección pareciendo rota. Sin progreso solo aplica la
     * marca manual; con progreso, además se tapa lo que está más adelante.
     *
     * UserStore es un Map en memoria, así que recorrer los episodios es barato
     * incluso en una obra de mil capítulos.
     */
    function calcularSigueLaObra() {
        var refInfo = getItemRefInfo();
        if (!refInfo) return false;
        for (var i = 0; i < refInfo.groups.length; i++) {
            var g = refInfo.groups[i];
            for (var n = g.start; n <= g.end; n++) {
                if (estaVisto(g.type, n)) return true;
            }
        }
        return false;
    }

    function esSpoiler(comment) {
        if (comment.spoiler) return true;
        if (!_sigueLaObra) return false;
        if (!comment.ref_type || !comment.ref_number) return false;
        return !estaVisto(comment.ref_type, comment.ref_number);
    }

    function buildRefCounts() {
        _refCounts = {};
        _allComments.forEach(function (c) {
            if (c.ref_type && c.ref_number) {
                var key = c.ref_type + ':' + c.ref_number;
                _refCounts[key] = (_refCounts[key] || 0) + 1;
            } else {
                _refCounts['general'] = (_refCounts['general'] || 0) + 1;
            }
        });
        _sortedFilterKeys = null;
    }

    function getSortedFilterKeys() {
        if (_sortedFilterKeys) return _sortedFilterKeys;
        var keys = Object.keys(_refCounts);
        keys.sort(function (a, b) {
            if (a === 'general') return -1;
            if (b === 'general') return 1;
            var pa = a.split(':');
            var pb = b.split(':');
            if (pa[0] !== pb[0]) return pa[0].localeCompare(pb[0]);
            return Number(pa[1]) - Number(pb[1]);
        });
        _sortedFilterKeys = keys;
        return keys;
    }

    // ─── Render ───────────────────────────────────────────────────
    function renderAll() {
        if (!_container) return;
        _cachedCurrentUser = getCurrentUser();
        // Se recalcula acá y no en load() porque el progreso puede cambiar
        // mientras la ficha está abierta: marcás el ep. 25 y al comentar los
        // comentarios de ese episodio ya se destapan solos.
        _sigueLaObra = calcularSigueLaObra();

        var html = '<div class="comments-header">' +
            '<h3 class="comments-title">Comentarios</h3>' +
            '<span class="comments-count">' + _allComments.length + '</span>' +
            '</div>';

        if (isSignedIn()) {
            html += buildFormHtml(null, null);
        } else {
            html += '<div class="comments-login-hint">' +
                '<a href="Login.html">Iniciá sesión</a> para comentar.' +
                '</div>';
        }

        html += buildFilterBarHtml();

        var displayComments;
        if (_activeFilter) {
            displayComments = _allComments.filter(function (c) {
                if (c.parent_id) return false;
                if (_activeFilter === 'general') return !c.ref_type;
                return (c.ref_type + ':' + c.ref_number) === _activeFilter;
            });
        } else {
            displayComments = _allComments.filter(function (c) { return !c.parent_id; });
        }

        if (displayComments.length === 0) {
            html += '<div class="comments-empty">Todavía no hay comentarios' + (_activeFilter ? ' para esta referencia' : '') + '. Sé el primero en comentar.</div>';
        } else {
            html += '<div class="comments-list">';
            displayComments.forEach(function (c) {
                html += renderComment(c, 0);
            });
            html += '</div>';
        }

        _container.innerHTML = html;
        _cachedCurrentUser = null;
        bindEvents();
    }

    function renderComment(comment, depth) {
        var author = comment.author || {};
        var name = esc(author.display_name || author.username || "Usuario");
        var photoUrl = author.photo_url || "";
        var body = esc(comment.body);
        var date = formatDate(comment.created_at);
        var user = _cachedCurrentUser || getCurrentUser();
        var isOwn = user && comment.user_id === user.id;
        var wasEdited = comment.updated_at !== comment.created_at;
        var initials = getInitials(author.display_name || author.username);
        // Enlace al perfil público si el autor tiene username (sin perfil
        // cargado queda el "Usuario" de siempre, sin enlace). Un perfil privado
        // abre el estado vacío de usuario.html.
        var authorUname = String(author.username || "").trim();
        var authorHtml = authorUname
            ? '<a class="comment-author" href="usuario.html?u=' + encodeURIComponent(authorUname) + '" style="color:inherit">' + name + '</a>'
            : '<span class="comment-author">' + name + '</span>';

        var avatarHtml;
        if (photoUrl) {
            avatarHtml = '<span class="comment-avatar comment-avatar-img">' +
                '<img src="' + esc(photoUrl) + '" alt="" loading="lazy" data-initials="' + esc(initials) + '">' +
                '</span>';
        } else {
            avatarHtml = '<span class="comment-avatar">' + esc(initials) + '</span>';
        }

        var refTag = '';
        if (comment.ref_type && comment.ref_number) {
            var label = refLabel(comment.ref_type, comment.ref_number);
            if (label) {
                refTag = '<span class="comment-ref-tag">' + esc(label) + '</span>';
            }
        }

        // El cuerpo se tapa, pero el encabezado (autor, "Ep. 25", fecha) queda a
        // la vista: es lo que deja decidir si destapar sin arruinar nada.
        var tapado = esSpoiler(comment) && !_revelados.has(comment.id);
        var bodyHtml = tapado
            ? '<div class="comment-body is-spoiler">' +
                  '<span class="comment-spoiler-text">' + body + '</span>' +
                  '<button type="button" class="comment-spoiler-reveal" data-action="reveal" data-comment-id="' + esc(comment.id) + '">' +
                      'Mostrar spoiler' +
                  '</button>' +
              '</div>'
            : '<div class="comment-body">' + body + '</div>';

        var html = '<div class="comment-card" data-comment-id="' + esc(comment.id) + '" data-depth="' + depth + '">' +
            '<div class="comment-header">' +
                avatarHtml +
                authorHtml +
                refTag +
                (comment.spoiler ? '<span class="comment-spoiler-tag">Spoiler</span>' : '') +
                '<span class="comment-date">' + date + '</span>' +
                (wasEdited ? '<span class="comment-edited">(editado)</span>' : '') +
            '</div>' +
            bodyHtml +
            '<div class="comment-actions">';

        // Like: visible para todos (invita a loguearse), corazón lleno si es propio.
        var likeCount = Number(comment.likes_count) || 0;
        var liked = _misLikes.has(comment.id);
        html += '<button class="comment-like-btn' + (liked ? ' is-liked' : '') + '"' +
            ' data-action="like" data-comment-id="' + esc(comment.id) + '"' +
            ' aria-pressed="' + (liked ? 'true' : 'false') + '"' +
            ' aria-label="Me gusta">' +
            '<span class="comment-like-icon" aria-hidden="true">' + (liked ? '♥' : '♡') + '</span>' +
            '<span class="comment-like-count"' + (likeCount ? '' : ' hidden') + '>' + likeCount + '</span>' +
            '</button>';

        if (isSignedIn()) {
            html += '<button class="comment-action-btn" data-action="reply" data-comment-id="' + esc(comment.id) + '">Responder</button>';
        }
        if (isSignedIn() && !isOwn) {
            var reportado = _reportados.has(comment.id);
            html += '<button class="comment-action-btn comment-action-report" data-action="report" data-comment-id="' + esc(comment.id) + '"' +
                (reportado ? ' disabled' : '') + '>' + (reportado ? 'Reportado' : 'Reportar') + '</button>';
        }
        if (isOwn) {
            html += '<button class="comment-action-btn" data-action="edit" data-comment-id="' + esc(comment.id) + '">Editar</button>' +
                    '<button class="comment-action-btn comment-action-delete" data-action="delete" data-comment-id="' + esc(comment.id) + '">Borrar</button>';
        }

        html += '</div>';

        html += '<div class="comment-reply-form" data-reply-to="' + esc(comment.id) + '"></div>';

        var replies = _allComments.filter(function (c) {
            return c.parent_id === comment.id;
        });
        if (replies.length > 0 && depth < 3) {
            html += '<div class="comment-replies">';
            replies.forEach(function (r) {
                html += renderComment(r, depth + 1);
            });
            html += '</div>';
        }

        html += '</div>';
        return html;
    }

    // "episode:12" ↔ { type: 'episode', number: 12 }. Cadena vacía = general.
    function parseRefValue(value) {
        var parts = String(value || '').split(':');
        if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
        var num = Number(parts[1]);
        return num > 0 ? { type: parts[0], number: num } : null;
    }

    function refValue(ref) {
        return ref ? (ref.type + ':' + ref.number) : '';
    }

    /**
     * Selector de referencia, en un <select> nativo.
     *
     * Antes esto era una grilla con un botón por episodio: en One Piece son más
     * de mil botones apilados ARRIBA del textarea, así que para escribir un
     * comentario suelto había que scrollear la grilla entera. El select ocupa
     * un renglón, el sistema operativo lo resuelve con su propia lista (con
     * búsqueda por teclado) y en el celular abre la rueda nativa.
     */
    function buildRefSelectHtml(seleccion) {
        var refInfo = getItemRefInfo();
        if (!refInfo) return '';

        var elegido = refValue(seleccion);
        var html = '<label class="comment-ref-picker">' +
            '<span class="comment-ref-picker-label">Sobre</span>' +
            '<select class="comment-ref-select">' +
            '<option value=""' + (elegido ? '' : ' selected') + '>Toda la obra</option>';

        refInfo.groups.forEach(function (group) {
            var conGrupos = refInfo.groups.length > 1;
            if (conGrupos) html += '<optgroup label="' + esc(group.label) + '">';
            for (var n = group.start; n <= group.end; n++) {
                var val = group.type + ':' + n;
                html += '<option value="' + esc(val) + '"' + (val === elegido ? ' selected' : '') + '>' +
                    esc(refLabel(group.type, n)) +
                    '</option>';
            }
            if (conGrupos) html += '</optgroup>';
        });

        html += '</select></label>';
        return html;
    }

    /**
     * El textarea va PRIMERO: escribir es la acción principal y el resto
     * (referencia, contador, botón) es un solo renglón debajo.
     *
     * Las respuestas no llevan selector: heredan la referencia del comentario
     * padre, que es lo único que tiene sentido. Va en data-ref-* del form.
     */
    function buildFormHtml(parentId, parentRef) {
        var placeholder = parentId ? "Escribí tu respuesta…" : "Escribí un comentario…";
        var idAttr = parentId ? ' data-parent-id="' + esc(parentId) + '"' : '';

        var refAttrs = '';
        var picker = '';
        if (parentId) {
            if (parentRef) {
                refAttrs = ' data-ref-type="' + esc(parentRef.type) + '" data-ref-number="' + esc(parentRef.number) + '"';
            }
        } else {
            // Si hay un filtro activo, el comentario nuevo arranca apuntando
            // ahí: es lo que la persona está mirando. Sin filtro se repite la
            // última referencia elegida.
            var porDefecto;
            if (_activeFilter === 'general') porDefecto = null;
            else if (_activeFilter) porDefecto = parseRefValue(_activeFilter);
            else porDefecto = _activeRef;
            picker = buildRefSelectHtml(porDefecto);
        }

        return '<div class="comment-form"' + idAttr + refAttrs + '>' +
            '<textarea class="comment-input" maxlength="' + MAX_LENGTH + '" placeholder="' + placeholder + '" rows="2"></textarea>' +
            '<div class="comment-form-footer">' +
                picker +
                '<label class="comment-spoiler-check">' +
                    '<input type="checkbox" class="comment-spoiler-input"> Spoiler' +
                '</label>' +
                '<span class="comment-char-count" hidden></span>' +
                '<button class="comment-submit-btn" data-action="submit"' + idAttr + '>' +
                    (parentId ? 'Responder' : 'Comentar') +
                '</button>' +
            '</div>' +
            '</div>';
    }

    function buildFilterBarHtml() {
        var keys = getSortedFilterKeys();
        if (keys.length <= 1 && keys[0] === 'general') return '';

        var html = '<div class="comment-filter-bar">';
        var allActive = !_activeFilter ? ' is-active' : '';
        html += '<button class="comment-filter-btn' + allActive + '" data-filter="all">Todos</button>';

        if (_refCounts['general']) {
            var genActive = _activeFilter === 'general' ? ' is-active' : '';
            html += '<button class="comment-filter-btn' + genActive + '" data-filter="general">General (' + _refCounts['general'] + ')</button>';
        }

        keys.forEach(function (key) {
            if (key === 'general') return;
            var parts = key.split(':');
            var label = refLabel(parts[0], Number(parts[1]));
            if (!label) return;
            var active = _activeFilter === key ? ' is-active' : '';
            html += '<button class="comment-filter-btn' + active + '" data-filter="' + esc(key) + '">' + esc(label) + ' (' + _refCounts[key] + ')</button>';
        });

        html += '</div>';
        return html;
    }

    // ─── Eventos (delegation) ─────────────────────────────────────
    function bindEvents() {
        if (!_container || _container._eventsBound) return;
        _container._eventsBound = true;

        _container.addEventListener("click", function (e) {
            var btn = e.target.closest("[data-action]");
            if (btn) {
                var action = btn.getAttribute("data-action");
                var commentId = btn.getAttribute("data-comment-id");

                if (action === "reply") {
                    toggleReplyForm(commentId);
                } else if (action === "edit") {
                    startEdit(commentId);
                } else if (action === "delete") {
                    confirmDelete(commentId);
                } else if (action === "report") {
                    toggleReportForm(commentId);
                } else if (action === "send-report") {
                    handleReport(commentId, btn);
                } else if (action === "submit") {
                    handleSubmit(btn);
                } else if (action === "like") {
                    handleLike(commentId, btn);
                } else if (action === "reveal") {
                    _revelados.add(commentId);
                    var card = _container.querySelector('.comment-card[data-comment-id="' + commentId + '"]');
                    var tapa = card && card.querySelector(".comment-body.is-spoiler");
                    if (tapa) tapa.classList.remove("is-spoiler");
                } else if (action === "cancel-edit") {
                    renderAll();
                } else if (action === "cancel-reply") {
                    var form = _container.querySelector('[data-reply-to="' + commentId + '"]');
                    if (form) form.innerHTML = "";
                }
                return;
            }

            var filterBtn = e.target.closest("[data-filter]");
            if (filterBtn) {
                var filterVal = filterBtn.getAttribute("data-filter");
                _activeFilter = filterVal === 'all' ? null : filterVal;
                renderAll();
                return;
            }
        });

        _container.addEventListener("input", function (e) {
            if (!e.target.classList.contains("comment-input")) return;
            autoGrow(e.target);
            updateCounter(e.target);
        });

        // Recordar la referencia elegida para el próximo comentario: cuando
        // alguien comenta el Ep. 5, casi siempre el que sigue también es del 5.
        _container.addEventListener("change", function (e) {
            if (e.target.classList.contains("comment-ref-select")) {
                _activeRef = parseRefValue(e.target.value);
            }
        });

        // Ctrl/Cmd+Enter envía, que es lo que espera cualquiera que escriba en
        // una caja de texto de internet. Enter solo sigue haciendo salto de
        // línea: un comentario de varios párrafos no se puede mandar sin querer.
        _container.addEventListener("keydown", function (e) {
            if (!e.target.classList.contains("comment-input")) return;
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
            var scope = e.target.closest(".comment-form") || e.target.closest(".comment-body");
            var btn = scope && scope.querySelector('[data-action="submit"], [data-action="save-edit"]');
            if (btn && !btn.disabled) {
                e.preventDefault();
                btn.click();
            }
        });

        if (!_container._imgErrBound) {
            _container._imgErrBound = true;
            _container.addEventListener("error", function (e) {
                if (e.target.tagName === "IMG") {
                    var span = e.target.parentNode;
                    if (span && span.classList.contains("comment-avatar-img")) {
                        span.classList.remove("comment-avatar-img");
                        span.textContent = e.target.getAttribute("data-initials") || "?";
                    }
                }
            }, true);
        }
    }

    // El textarea arranca en 2 renglones y crece con lo que se escribe, para no
    // tener que redimensionarlo a mano. El tope lo pone el max-height del CSS,
    // que a partir de ahí deja scrollear adentro.
    function autoGrow(textarea) {
        textarea.style.height = "auto";
        textarea.style.height = textarea.scrollHeight + "px";
    }

    // El contador aparece recién cerca del límite. Mostrar "0 / 2000" desde el
    // primer momento es ruido: nadie se acerca a 2000 caracteres.
    function updateCounter(textarea) {
        var scope = textarea.closest(".comment-form") || textarea.closest(".comment-body");
        var counter = scope && scope.querySelector(".comment-char-count");
        if (!counter) return;
        var restantes = MAX_LENGTH - textarea.value.length;
        if (restantes > 100) {
            counter.hidden = true;
            return;
        }
        counter.hidden = false;
        counter.textContent = restantes + " restantes";
        counter.classList.toggle("is-limit", restantes <= 0);
    }

    function toggleReplyForm(commentId) {
        if (!_container) return;
        var formContainer = _container.querySelector('[data-reply-to="' + commentId + '"]');
        if (!formContainer) return;

        if (formContainer.innerHTML) {
            formContainer.innerHTML = "";
        } else {
            var parentComment = _allComments.find(function (c) { return c.id === commentId; });
            var parentRef = parentComment && parentComment.ref_type
                ? { type: parentComment.ref_type, number: parentComment.ref_number }
                : null;

            formContainer.innerHTML = buildFormHtml(commentId, parentRef);
            var textarea = formContainer.querySelector(".comment-input");
            if (textarea) textarea.focus();
        }
    }

    // ─── Reportar ─────────────────────────────────────────────────
    // Usa el mismo hueco que el formulario de respuesta: un select con el
    // motivo y dos botones. Tres reportes de personas distintas ocultan el
    // comentario (lo hace la base, migración 021).
    var MOTIVOS = [
        ['spoiler', 'Spoiler sin marcar'],
        ['ofensivo', 'Ofensivo o agresivo'],
        ['spam', 'Spam o publicidad'],
        ['otro', 'Otro motivo']
    ];

    function toggleReportForm(commentId) {
        if (!_container) return;
        var hueco = _container.querySelector('[data-reply-to="' + commentId + '"]');
        if (!hueco) return;
        if (hueco.querySelector('.comment-report-form')) { hueco.innerHTML = ""; return; }
        var opciones = MOTIVOS.map(function (m) {
            return '<option value="' + m[0] + '">' + m[1] + '</option>';
        }).join('');
        hueco.innerHTML = '<div class="comment-report-form">' +
            '<label class="comment-report-label">¿Por qué lo reportás?' +
            '<select class="comment-report-select">' + opciones + '</select></label>' +
            '<div class="comment-form-actions">' +
            '<button class="comment-action-btn" data-action="cancel-reply" data-comment-id="' + esc(commentId) + '">Cancelar</button>' +
            '<button class="comment-submit-btn" data-action="send-report" data-comment-id="' + esc(commentId) + '">Enviar reporte</button>' +
            '</div></div>';
        var sel = hueco.querySelector('.comment-report-select');
        if (sel) sel.focus();
    }

    async function handleReport(commentId, btn) {
        if (!isSignedIn()) {
            showToast("Iniciá sesión para reportar un comentario.", "info");
            return;
        }
        var hueco = btn.closest('[data-reply-to]');
        var sel = hueco && hueco.querySelector('.comment-report-select');
        var motivo = sel ? sel.value : 'otro';
        btn.disabled = true;
        try {
            await window.AppSupabase.reportComment(commentId, motivo);
            _reportados.add(commentId);
            if (hueco) hueco.innerHTML = "";
            var boton = _container.querySelector('[data-action="report"][data-comment-id="' + commentId + '"]');
            if (boton) { boton.disabled = true; boton.textContent = 'Reportado'; }
            showToast("Gracias. Lo vamos a revisar.", "success");
        } catch (err) {
            console.error("Error reportando comentario:", err);
            btn.disabled = false;
            showToast(err.message || "No se pudo enviar el reporte.", "error");
        }
    }

    function startEdit(commentId) {
        var comment = _allComments.find(function (c) { return c.id === commentId; });
        if (!comment) return;

        var card = _container.querySelector('[data-comment-id="' + commentId + '"]');
        if (!card) return;

        var bodyEl = card.querySelector(".comment-body");
        if (!bodyEl) return;

        var originalText = comment.body;
        bodyEl.innerHTML = '<textarea class="comment-input comment-edit-input" maxlength="' + MAX_LENGTH + '" rows="2">' + esc(originalText) + '</textarea>' +
            '<div class="comment-form-footer">' +
                '<span class="comment-char-count" hidden></span>' +
                '<button class="comment-action-btn" data-action="cancel-edit" data-comment-id="' + esc(commentId) + '">Cancelar</button>' +
                '<button class="comment-submit-btn" data-action="save-edit" data-comment-id="' + esc(commentId) + '">Guardar</button>' +
            '</div>';

        var textarea = bodyEl.querySelector(".comment-edit-input");
        if (textarea) {
            autoGrow(textarea);
            updateCounter(textarea);
            textarea.focus();
            // El cursor al final, no al principio: se entra a editar para
            // agregar o corregir algo, no para reescribir desde cero.
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }

        var saveBtn = bodyEl.querySelector('[data-action="save-edit"]');
        if (saveBtn) {
            saveBtn.addEventListener("click", function () {
                handleEdit(commentId, textarea.value);
            });
        }

        var cancelBtn = bodyEl.querySelector('[data-action="cancel-edit"]');
        if (cancelBtn) {
            cancelBtn.addEventListener("click", function () {
                renderAll();
            });
        }

    }

    function confirmDelete(commentId) {
        if (!confirm("¿Borrar este comentario?")) return;
        handleDelete(commentId);
    }

    // ─── Acciones ─────────────────────────────────────────────────
    async function handleSubmit(btn) {
        var now = Date.now();
        if (now - _lastSubmit < RATE_LIMIT) {
            showToast("Esperá unos segundos antes de comentar de nuevo.", "info");
            return;
        }

        var form = btn.closest(".comment-form");
        var textarea = form.querySelector(".comment-input");
        var body = textarea.value.trim();
        var parentId = btn.getAttribute("data-parent-id") || null;

        if (!body) {
            showToast("Escribí algo antes de enviar.", "info");
            return;
        }
        if (body.length > MAX_LENGTH) {
            showToast("El comentario es demasiado largo (máximo " + MAX_LENGTH + " caracteres).", "error");
            return;
        }

        // En el form de arriba manda el select; en una respuesta, la referencia
        // que quedó heredada del comentario padre.
        var ref = null;
        var select = form.querySelector(".comment-ref-select");
        if (select) {
            ref = parseRefValue(select.value);
        } else if (form.getAttribute("data-ref-type")) {
            ref = {
                type: form.getAttribute("data-ref-type"),
                number: Number(form.getAttribute("data-ref-number"))
            };
        }

        var textoOriginal = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Enviando…";

        try {
            var spoilerInput = form.querySelector(".comment-spoiler-input");
            var esSpoilerNuevo = !!(spoilerInput && spoilerInput.checked);

            var newComment = await window.AppSupabase.addComment(
                _category, _itemId, body, parentId,
                ref ? ref.type : null,
                ref ? ref.number : null,
                esSpoilerNuevo
            );
            _lastSubmit = Date.now();

            // Lo que uno mismo acaba de escribir no se tapa: ya lo sabe.
            _revelados.add(newComment.id);

            _allComments.unshift(newComment);
            buildRefCounts();

            if (_activeFilter) {
                var matchesFilter = false;
                if (_activeFilter === 'general') {
                    matchesFilter = !newComment.ref_type;
                } else {
                    matchesFilter = (newComment.ref_type + ':' + newComment.ref_number) === _activeFilter;
                }
                if (!matchesFilter) _activeFilter = null;
            }

            renderAll();
            showToast("Comentario publicado.", "success");
            if (window.AppMissions) window.AppMissions.track('comment');
        } catch (err) {
            console.error("Error enviando comentario:", err);
            showToast(err.message || "No se pudo enviar el comentario.", "error");
        } finally {
            btn.disabled = false;
            btn.textContent = textoOriginal;
        }
    }

    async function handleEdit(commentId, newBody) {
        newBody = newBody.trim();
        if (!newBody) {
            showToast("El comentario no puede estar vacío.", "info");
            return;
        }
        if (newBody.length > MAX_LENGTH) {
            showToast("El comentario es demasiado largo.", "error");
            return;
        }

        try {
            await window.AppSupabase.editComment(commentId, newBody);

            var comment = _allComments.find(function (c) { return c.id === commentId; });
            if (comment) {
                comment.body = newBody;
                comment.updated_at = new Date().toISOString();
            }

            renderAll();
            showToast("Comentario editado.", "success");
        } catch (err) {
            console.error("Error editando comentario:", err);
            showToast(err.message || "No se pudo editar.", "error");
        }
    }

    async function handleDelete(commentId) {
        try {
            await window.AppSupabase.deleteComment(commentId);

            _allComments = _allComments.filter(function (c) {
                return c.id !== commentId && c.parent_id !== commentId;
            });
            buildRefCounts();

            renderAll();
            showToast("Comentario borrado.", "success");
        } catch (err) {
            console.error("Error borrando comentario:", err);
            showToast(err.message || "No se pudo borrar.", "error");
        }
    }

    // Repinta un botón de like sin re-renderizar toda la lista (así no se
    // pierden spoilers destapados ni el foco del textarea).
    function paintLikeButton(btn, liked, count) {
        if (!btn) return;
        btn.classList.toggle("is-liked", liked);
        btn.setAttribute("aria-pressed", liked ? "true" : "false");
        var icon = btn.querySelector(".comment-like-icon");
        if (icon) icon.textContent = liked ? "♥" : "♡";
        var counter = btn.querySelector(".comment-like-count");
        if (counter) {
            counter.textContent = count;
            counter.hidden = count <= 0;
        }
    }

    async function handleLike(commentId, btn) {
        if (!isSignedIn()) {
            showToast("Iniciá sesión para reaccionar a los comentarios.", "info");
            return;
        }
        if (_likesEnVuelo.has(commentId)) return;

        var comment = _allComments.find(function (c) { return c.id === commentId; });
        if (!comment) return;

        var estabaLikeado = _misLikes.has(commentId);
        var nuevoLikeado = !estabaLikeado;
        var countPrevio = Number(comment.likes_count) || 0;
        var countNuevo = Math.max(0, countPrevio + (nuevoLikeado ? 1 : -1));

        // Optimista: pinto ya y sincronizo con la base en segundo plano.
        if (nuevoLikeado) _misLikes.add(commentId); else _misLikes.delete(commentId);
        comment.likes_count = countNuevo;
        paintLikeButton(btn, nuevoLikeado, countNuevo);

        _likesEnVuelo.add(commentId);
        try {
            if (nuevoLikeado) {
                await window.AppSupabase.likeComment(commentId);
            } else {
                await window.AppSupabase.unlikeComment(commentId);
            }
        } catch (err) {
            console.error("Error al reaccionar:", err);
            // Revertir el estado optimista.
            if (estabaLikeado) _misLikes.add(commentId); else _misLikes.delete(commentId);
            comment.likes_count = countPrevio;
            paintLikeButton(btn, estabaLikeado, countPrevio);
            showToast(err.message || "No se pudo registrar la reacción.", "error");
        } finally {
            _likesEnVuelo.delete(commentId);
        }
    }

    // ─── Carga ────────────────────────────────────────────────────
    async function load(category, itemId) {
        _category = category || "";
        _itemId = String(itemId || "");
        _container = document.getElementById("comments-section");
        if (!_container || !_category || !_itemId) return;

        _container.innerHTML = '<div class="comments-loading">Cargando comentarios...</div>';

        try {
            _allComments = await window.AppSupabase.loadComments(_category, _itemId) || [];
            _activeRef = null;
            _activeFilter = null;
            _cachedRefInfo = null;
            _revelados.clear();

            // Likes propios: qué comentarios likeó el usuario actual (corazón
            // lleno). Sin sesión, o si la migración 009 no está aplicada, queda
            // un set vacío y los corazones se pintan todos vacíos.
            _misLikes = new Set();
            if (isSignedIn() && _allComments.length && window.AppSupabase.loadMyCommentLikes) {
                try {
                    var ids = _allComments.map(function (c) { return c.id; });
                    _misLikes = await window.AppSupabase.loadMyCommentLikes(ids) || new Set();
                } catch (e) {
                    console.warn("No se pudieron cargar los likes propios:", e);
                }
            }

            buildRefCounts();
            renderAll();
        } catch (err) {
            console.error("Error cargando comentarios:", err);
            _container.innerHTML = '<div class="comments-error">No se pudieron cargar los comentarios.</div>';
        }

        if (!_container._authBound) {
            _container._authBound = true;
            window.addEventListener("supabase-auth-changed", function () {
                if (_category && _itemId) {
                    load(_category, _itemId);
                }
            });
        }
    }

    // ─── API pública ──────────────────────────────────────────────
    window.AnimeDestiny = window.AnimeDestiny || {};
    window.AnimeDestiny.Comments = { load: load };
})();
