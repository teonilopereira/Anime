/**
 * resumen.js — "Tu año en Mirudoku" (resumen.html).
 *
 * Arma el resumen del año con lo que la cuenta marcó en Supabase:
 *   - progress_keys (episodios "s:N|ep:M", capítulos "ch:N", tomos "vol:N"),
 *     cada marca con su updated_at;
 *   - item_states (visto, favorito, estado de seguimiento) con su updated_at.
 *
 * Lo que trajo "Traé tu lista" no se cuenta: setProgressBulk guarda todas las
 * marcas de un título con el MISMO updated_at, mientras que marcar a mano
 * escribe una por una. Un título con 3 o más marcas idénticas en el mismo
 * instante se toma como importado, y su estado guardado en esos minutos
 * también.
 *
 * Las horas son una estimación: 24 minutos por episodio de anime.
 * La racha récord sale de AppStreak (se guarda en este navegador).
 *
 * Expone window.ResumenAnual para los tests.
 */
(function (window, document) {
    'use strict';

    var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
        'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var MIN_POR_EPISODIO = 24;
    var MARCAS_IMPORTADAS = 3;
    var VENTANA_IMPORTACION_MS = 10 * 60 * 1000;

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function fmt(n) {
        return Number(n || 0).toLocaleString('es-AR');
    }

    // Año que se resume: en enero, el que terminó; el resto del año, el actual.
    // ?anio=2025 elige otro (entre 2024 y el actual).
    function anioDelResumen(now, search) {
        var d = now || new Date();
        var actual = d.getFullYear();
        var m = /[?&]anio=(\d{4})\b/.exec(search || '');
        if (m) {
            var pedido = Number(m[1]);
            if (pedido >= 2024 && pedido <= actual) return pedido;
        }
        return d.getMonth() === 0 ? actual - 1 : actual;
    }

    function fecha(v) {
        var t = new Date(v);
        return isNaN(t) ? null : t;
    }

    function diaLocal(t) {
        return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    }

    function tipoDeMarca(pkey) {
        var k = String(pkey || '');
        if (/\|ep:\d+$/.test(k)) return 'ep';
        if (/^ch:/.test(k)) return 'ch';
        if (/^vol:/.test(k)) return 'vol';
        return '';
    }

    function etiquetaGenero(g) {
        var G = (window.AnimeDestiny && window.AnimeDestiny.Genres) || window.Genres;
        if (G && typeof G.etiqueta === 'function') {
            try { return G.etiqueta(g) || g; } catch (_) { return g; }
        }
        return g;
    }

    /**
     * input: { progress: [{category,item_id,pkey,updated_at}], states: [{item_id,category,fav,viewed,watch_status,meta,updated_at}],
     *          year, streakBest }
     */
    function calcular(input) {
        var year = input.year;
        var progress = Array.isArray(input.progress) ? input.progress : [];
        var states = Array.isArray(input.states) ? input.states : [];

        // 1) Marcas del año y detección de importaciones.
        var delAnio = [];
        var grupos = {};
        progress.forEach(function (r) {
            var t = fecha(r && r.updated_at);
            if (!t || t.getFullYear() !== year) return;
            var tipo = tipoDeMarca(r.pkey);
            if (!tipo) return;
            var item = String(r.category || '') + '|' + String(r.item_id || '');
            var g = item + '|' + String(r.updated_at);
            grupos[g] = (grupos[g] || 0) + 1;
            delAnio.push({ item: item, itemId: String(r.item_id || ''), tipo: tipo, t: t, grupo: g });
        });
        var importados = {}; // item → [ms de cada importación]
        var marcas = delAnio.filter(function (m) {
            if (grupos[m.grupo] >= MARCAS_IMPORTADAS) {
                (importados[m.item] = importados[m.item] || []).push(m.t.getTime());
                return false;
            }
            return true;
        });

        function esImportado(item, t) {
            var lista = importados[item];
            if (!lista) return false;
            var ms = t.getTime();
            return lista.some(function (x) { return Math.abs(x - ms) <= VENTANA_IMPORTACION_MS; });
        }

        // 2) Estados guardados en el año (sin los de una importación).
        var porId = {};
        states.forEach(function (st) { if (st && st.item_id != null) porId[String(st.item_id)] = st; });
        var estadosAnio = states.filter(function (st) {
            var t = fecha(st && st.updated_at);
            if (!t || t.getFullYear() !== year) return false;
            return !esImportado(String(st.category || '') + '|' + String(st.item_id), t);
        });

        // 3) Números.
        var ep = 0, ch = 0, vol = 0;
        var porMes = new Array(12).fill(0);
        var dias = {};
        var porTitulo = {};
        var titulos = {};
        marcas.forEach(function (m) {
            if (m.tipo === 'ep') ep++;
            else if (m.tipo === 'ch') ch++;
            else vol++;
            porMes[m.t.getMonth()]++;
            dias[diaLocal(m.t)] = 1;
            porTitulo[m.itemId] = (porTitulo[m.itemId] || 0) + 1;
            titulos[m.itemId] = 1;
        });
        var terminados = 0;
        estadosAnio.forEach(function (st) {
            var t = fecha(st.updated_at);
            dias[diaLocal(t)] = 1;
            titulos[String(st.item_id)] = 1;
            if (st.viewed) terminados++;
        });

        // Título del año: el que más marcas tuvo (con nombre conocido); si no
        // hay marcas, un favorito guardado en el año.
        var tituloAnio = null;
        Object.keys(porTitulo).sort(function (a, b) { return porTitulo[b] - porTitulo[a]; }).some(function (id) {
            var st = porId[id];
            if (st && st.meta && st.meta.titulo) {
                tituloAnio = { id: id, titulo: String(st.meta.titulo), img: st.meta.img || '', category: st.category || '', marcas: porTitulo[id] };
                return true;
            }
            return false;
        });
        if (!tituloAnio) {
            var fav = estadosAnio.filter(function (st) { return st.fav && st.meta && st.meta.titulo; })[0];
            if (fav) tituloAnio = { id: String(fav.item_id), titulo: String(fav.meta.titulo), img: fav.meta.img || '', category: fav.category || '', marcas: 0 };
        }

        // Género del año: el que más se repite entre los títulos del año.
        var cuenta = {};
        Object.keys(titulos).forEach(function (id) {
            var st = porId[id];
            var info = st && st.meta && st.meta.info;
            if (!info) return;
            var vistos = {};
            String(info).split(/[|,]/).forEach(function (raw) {
                var g = raw.trim();
                // info a veces trae "TV / 12 eps": eso no es un género.
                if (!g || g.length > 30 || /\d|\//.test(g) || vistos[g]) return;
                vistos[g] = 1;
                cuenta[g] = (cuenta[g] || 0) + 1;
            });
        });
        var genero = '';
        var max = 0;
        Object.keys(cuenta).forEach(function (g) { if (cuenta[g] > max) { max = cuenta[g]; genero = g; } });

        var mesTop = -1;
        var mesMax = 0;
        porMes.forEach(function (n, i) { if (n > mesMax) { mesMax = n; mesTop = i; } });

        return {
            year: year,
            episodios: ep,
            capitulos: ch,
            tomos: vol,
            horas: Math.round(ep * MIN_POR_EPISODIO / 60),
            titulos: Object.keys(titulos).length,
            terminados: terminados,
            diasActivos: Object.keys(dias).length,
            mesTop: mesTop >= 0 ? MESES[mesTop] : '',
            porMes: porMes,
            genero: genero ? etiquetaGenero(genero) : '',
            tituloAnio: tituloAnio,
            rachaRecord: Number(input.streakBest) || 0,
            importadosOmitidos: Object.keys(importados).length,
            vacio: marcas.length === 0 && estadosAnio.length === 0
        };
    }

    function datosPrincipales(r) {
        var lectura = r.capitulos + r.tomos;
        return [
            { n: fmt(r.horas), l: r.horas === 1 ? 'hora de anime' : 'horas de anime' },
            { n: fmt(r.episodios), l: r.episodios === 1 ? 'episodio' : 'episodios' },
            { n: fmt(lectura), l: lectura === 1 ? 'capítulo o tomo' : 'capítulos y tomos' },
            { n: fmt(r.titulos), l: r.titulos === 1 ? 'título' : 'títulos' },
            { n: fmt(r.diasActivos), l: r.diasActivos === 1 ? 'día activo' : 'días activos' },
            { n: fmt(r.rachaRecord), l: r.rachaRecord === 1 ? 'día de racha récord' : 'días de racha récord' }
        ];
    }

    // ─────────────────────────────────────────────────────────────
    // Página
    // ─────────────────────────────────────────────────────────────
    var estado = { resumen: null, usuario: null, cargando: false };

    function host() { return document.getElementById('resumenBody'); }

    function icons() {
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }

    function usuario() {
        var uid = typeof window.getCurrentUserIdSafe === 'function' ? window.getCurrentUserIdSafe() : 'Invitado';
        return uid && uid !== 'Invitado' ? uid : null;
    }

    function pintarSinCuenta(year) {
        var h = host();
        if (!h) return;
        h.innerHTML =
            '<div class="resumen-vacio">' +
                '<p>Tu resumen de ' + year + ' sale de lo que marcás con tu cuenta: episodios, tomos, vistos y favoritos.</p>' +
                '<div class="resumen-acciones">' +
                    '<a class="resumen-btn" href="Login.html?return=' + encodeURIComponent('resumen.html') + '">Iniciar sesión</a>' +
                    '<a class="resumen-btn resumen-btn--ghost" href="Login.html?modo=registro">Crear cuenta gratis</a>' +
                '</div>' +
            '</div>';
    }

    function pintarVacio(r) {
        var h = host();
        if (!h) return;
        h.innerHTML =
            '<div class="resumen-vacio">' +
                '<p>Todavía no hay nada marcado en ' + r.year + '. Marcá los episodios o tomos que vas viendo y acá aparece tu año.</p>' +
                (r.importadosOmitidos ? '<p class="resumen-nota">Lo que trajiste con Traé tu lista no cuenta como visto este año.</p>' : '') +
                '<div class="resumen-acciones"><a class="resumen-btn" href="anime.html">Ir al catálogo</a></div>' +
            '</div>';
    }

    function pintarResumen(r) {
        var h = host();
        if (!h) return;
        var t = r.tituloAnio;
        var detalle = t ? 'detalle.html?cat=' + encodeURIComponent(t.category || 'anime') + '&id=' + encodeURIComponent(t.id) : '';
        var maxMes = Math.max.apply(null, r.porMes) || 1;
        h.innerHTML =
            '<p class="resumen-lead">' + (estado.usuario ? '@' + esc(estado.usuario) + ', así' : 'Así') + ' fue tu ' + r.year + ' en Mirudoku.</p>' +
            '<div class="resumen-grid">' + datosPrincipales(r).map(function (s) {
                return '<div class="resumen-dato"><strong>' + esc(s.n) + '</strong><span>' + esc(s.l) + '</span></div>';
            }).join('') + '</div>' +
            '<div class="resumen-destacados">' +
                (t ? '<a class="resumen-titulo" href="' + esc(detalle) + '">' +
                    (t.img ? '<img src="' + esc(t.img) + '" alt="" loading="lazy" width="96" height="136">' : '') +
                    '<span><small>Título del año</small><strong>' + esc(t.titulo) + '</strong>' +
                    (t.marcas ? '<em>' + fmt(t.marcas) + (t.marcas === 1 ? ' marca' : ' marcas') + '</em>' : '') + '</span></a>' : '') +
                (r.genero ? '<div class="resumen-chip"><small>Género del año</small><strong>' + esc(r.genero) + '</strong></div>' : '') +
                (r.mesTop ? '<div class="resumen-chip"><small>Tu mes más activo</small><strong>' + esc(r.mesTop) + '</strong></div>' : '') +
            '</div>' +
            '<div class="resumen-meses" aria-label="Marcas por mes">' + r.porMes.map(function (n, i) {
                var alto = Math.round((n / maxMes) * 100);
                return '<div class="resumen-mes" title="' + esc(MESES[i] + ': ' + n) + '"><span style="height:' + alto + '%"></span><small>' + esc(MESES[i].charAt(0).toUpperCase()) + '</small></div>';
            }).join('') + '</div>' +
            '<p class="resumen-nota">Las horas calculan 24 minutos por episodio. La racha récord es la de este navegador.' +
                (r.importadosOmitidos ? ' Lo que trajiste con Traé tu lista no se cuenta como visto este año.' : '') + '</p>' +
            '<div class="resumen-acciones"><button type="button" class="resumen-btn" id="resumenImagen"><i data-lucide="share-2"></i> Crear imagen para historias</button></div>' +
            '<div id="resumenImagenHost" class="resumen-imagen" hidden></div>';
        icons();
        document.getElementById('resumenImagen').addEventListener('click', crearImagen);
    }

    // ─────────────────────────────────────────────────────────────
    // Imagen 1080×1920 para historias
    // ─────────────────────────────────────────────────────────────
    function cargarImagen(src) {
        return new Promise(function (resolve) {
            if (!src) return resolve(null);
            var img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = function () { resolve(img); };
            img.onerror = function () { resolve(null); };
            img.src = src;
        });
    }

    function rect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    // Corta el texto con "…" si no entra en el ancho.
    function ajustar(ctx, texto, ancho) {
        var s = String(texto || '');
        if (ctx.measureText(s).width <= ancho) return s;
        while (s.length > 1 && ctx.measureText(s + '…').width > ancho) s = s.slice(0, -1);
        return s + '…';
    }

    async function dibujar(r) {
        var W = 1080, H = 1920, M = 80;
        var c = document.createElement('canvas');
        c.width = W; c.height = H;
        var ctx = c.getContext('2d');
        try {
            await Promise.all([document.fonts.load('700 64px Orbitron'), document.fonts.load('500 40px Rajdhani')]);
        } catch (_) { /* sin fuentes: usa las del sistema */ }

        var bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#12051f');
        bg.addColorStop(0.5, '#2a0b45');
        bg.addColorStop(1, '#063a4a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);
        var glow = ctx.createRadialGradient(W * 0.85, 160, 20, W * 0.85, 160, 620);
        glow.addColorStop(0, 'rgba(168,85,247,0.45)');
        glow.addColorStop(1, 'rgba(168,85,247,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = '#00f2ff';
        ctx.font = '700 36px Orbitron, sans-serif';
        ctx.fillText('MIRUDOKU', M, 150);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 120px Orbitron, sans-serif';
        ctx.fillText('MI ' + r.year, M, 290);
        if (estado.usuario) {
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.font = '500 44px Rajdhani, sans-serif';
            ctx.fillText(ajustar(ctx, '@' + estado.usuario, W - 2 * M), M, 355);
        }

        // Datos: grilla de 2 × 3.
        var top = 430;
        var colW = (W - 2 * M - 40) / 2;
        var filaH = 210;
        datosPrincipales(r).forEach(function (s, i) {
            var x = M + (i % 2) * (colW + 40);
            var y = top + Math.floor(i / 2) * filaH;
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            rect(ctx, x, y, colW, filaH - 30, 24);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 72px Orbitron, sans-serif';
            ctx.fillText(ajustar(ctx, String(s.n), colW - 60), x + 32, y + 92);
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.font = '500 36px Rajdhani, sans-serif';
            ctx.fillText(ajustar(ctx, s.l, colW - 60), x + 32, y + 142);
        });

        // Título del año con su portada.
        var y = top + 3 * filaH + 30;
        var t = r.tituloAnio;
        if (t) {
            var portada = await cargarImagen(t.img);
            var tx = M;
            if (portada) {
                var cw = 220, ch = 312;
                ctx.save();
                rect(ctx, M, y, cw, ch, 20);
                ctx.clip();
                var k = Math.max(cw / portada.width, ch / portada.height);
                ctx.drawImage(portada, M + (cw - portada.width * k) / 2, y + (ch - portada.height * k) / 2, portada.width * k, portada.height * k);
                ctx.restore();
                tx = M + cw + 40;
            }
            var ancho = W - M - tx;
            ctx.fillStyle = '#bc13fe';
            ctx.font = '500 38px Rajdhani, sans-serif';
            ctx.fillText('Título del año', tx, y + 60);
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 50px Orbitron, sans-serif';
            // Hasta dos renglones.
            var palabras = t.titulo.split(/\s+/);
            var linea = '', lineas = [];
            palabras.forEach(function (p) {
                var prueba = linea ? linea + ' ' + p : p;
                if (ctx.measureText(prueba).width > ancho && linea) { lineas.push(linea); linea = p; } else { linea = prueba; }
            });
            if (linea) lineas.push(linea);
            if (lineas.length > 2) { lineas = [lineas[0], ajustar(ctx, lineas.slice(1).join(' '), ancho)]; }
            lineas.forEach(function (l, i) { ctx.fillText(ajustar(ctx, l, ancho), tx, y + 130 + i * 62); });
            y += (portada ? 312 : 150) + 60;
        }

        var extras = [];
        if (r.genero) extras.push(['Género del año', r.genero]);
        if (r.mesTop) extras.push(['Mes más activo', r.mesTop]);
        extras.forEach(function (e, i) {
            var x = M + i * (colW + 40);
            if (y + 120 > H - 120) return;
            ctx.fillStyle = '#bc13fe';
            ctx.font = '500 36px Rajdhani, sans-serif';
            ctx.fillText(e[0], x, y + 40);
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 46px Orbitron, sans-serif';
            ctx.fillText(ajustar(ctx, String(e[1]).toUpperCase(), colW), x, y + 100);
        });

        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '500 34px Rajdhani, sans-serif';
        ctx.fillText(location.host + '/resumen.html', M, H - 90);
        return c;
    }

    async function crearImagen() {
        var r = estado.resumen;
        if (!r) return;
        var btn = document.getElementById('resumenImagen');
        var destino = document.getElementById('resumenImagenHost');
        btn.disabled = true;
        var canvas = await dibujar(r);
        var nombre = 'mirudoku-' + r.year + '.png';
        canvas.toBlob(function (blob) {
            btn.disabled = false;
            if (!blob) return;
            // data: y no blob: el CSP (img-src) permite data: pero no blob:.
            var url = canvas.toDataURL('image/png');
            var file = new File([blob], nombre, { type: 'image/png' });
            var puedeCompartir = !!(navigator.canShare && navigator.canShare({ files: [file] }));
            destino.hidden = false;
            destino.innerHTML = '<img src="' + url + '" alt="Tu ' + r.year + ' en Mirudoku">' +
                '<div class="resumen-acciones">' +
                    (puedeCompartir ? '<button type="button" class="resumen-btn" id="resumenCompartir"><i data-lucide="share-2"></i> Compartir</button>' : '') +
                    '<a class="resumen-btn resumen-btn--ghost" href="' + url + '" download="' + nombre + '"><i data-lucide="download"></i> Descargar</a>' +
                '</div>';
            icons();
            var share = document.getElementById('resumenCompartir');
            if (share) {
                share.addEventListener('click', function () {
                    navigator.share({ files: [file], text: 'Mi ' + r.year + ' en Mirudoku' }).catch(function () { /* cancelado */ });
                });
            }
            destino.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 'image/png');
    }

    // ─────────────────────────────────────────────────────────────
    // Carga
    // ─────────────────────────────────────────────────────────────
    async function cargar() {
        var year = anioDelResumen(new Date(), location.search);
        var titulo = document.getElementById('resumenAnio');
        if (titulo) titulo.textContent = String(year);
        var client = window.AppSupabase;
        if (!client || !client.isSignedIn || !client.isSignedIn()) return false;
        if (estado.cargando) return true;
        estado.cargando = true;
        estado.usuario = usuario();
        try {
            var res = await Promise.all([
                typeof client.loadAllProgress === 'function' ? client.loadAllProgress() : [],
                typeof client.loadItemStates === 'function' ? client.loadItemStates('') : []
            ]);
            var uid = estado.usuario;
            var best = 0;
            if (uid && window.AppStreak && typeof window.AppStreak.getStreak === 'function') {
                best = window.AppStreak.getStreak(uid).best || 0;
            }
            var r = calcular({ progress: res[0] || [], states: res[1] || [], year: year, streakBest: best });
            estado.resumen = r;
            if (r.vacio) pintarVacio(r); else pintarResumen(r);
        } catch (e) {
            console.warn('resumen:', e);
            var h = host();
            if (h) h.innerHTML = '<div class="resumen-vacio"><p>No pudimos traer tus datos. Probá de nuevo en un rato.</p></div>';
        } finally {
            estado.cargando = false;
        }
        return true;
    }

    var SIN_SESION_MS = 2500;

    function start() {
        var year = anioDelResumen(new Date(), location.search);
        var titulo = document.getElementById('resumenAnio');
        if (titulo) titulo.textContent = String(year);
        if (!host()) return;
        window.addEventListener('supabase-auth-changed', function () {
            if (window.AppSupabase && window.AppSupabase.isSignedIn && window.AppSupabase.isSignedIn()) cargar();
            else pintarSinCuenta(year);
        });
        if (window.AppSupabaseReady && typeof window.AppSupabaseReady.then === 'function') {
            window.AppSupabaseReady.then(cargar).catch(function () { /* sin supabase */ });
        }
        // Si en un rato no apareció la sesión, se muestra el pedido de cuenta.
        setTimeout(function () {
            if (!estado.resumen && !estado.cargando && !(window.AppSupabase && window.AppSupabase.isSignedIn && window.AppSupabase.isSignedIn())) {
                pintarSinCuenta(year);
            }
        }, SIN_SESION_MS);
    }

    window.ResumenAnual = Object.freeze({ calcular: calcular, anioDelResumen: anioDelResumen, tipoDeMarca: tipoDeMarca });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})(window, document);
