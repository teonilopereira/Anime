/**
 * mascot-lines.js — Lo que dice cada personaje.
 *
 * Antes todas las mascotas usaban las frases de Rimuru ("Soy Rimuru",
 * "¡Blop!"). Ahora cada una tiene su voz. mascot.js las lee de
 * window.MascotLines; si un personaje no está acá, usa GENERIC.
 *
 * Grupos:
 *   hi      saludos al tocarla
 *   love    cuando la mimás varias veces seguidas
 *   friend  frases extra que se abren con el cariño (nivel "Amigos" o más)
 *   win     cuando acertás un reto, cumplís una misión o gana un duelo
 *   lose    cuando pierde un duelo
 *   hurt    cuando le pega un rival
 *   level   cuando subís de nivel
 */
(function (window) {
    "use strict";

    var GENERIC = {
        hi: ["¡Hola! ¿Qué vas a ver hoy?", "Estoy acá si me necesitás.", "¿Sumamos algo a tus listas?", "¡Ánimo con tu maratón! ✨", "Tocá una noti y te la leo."],
        love: ["¡Me hacés cosquillas! 😆", "¡Te quiero! ❤", "¡Más mimos, más! 🥰"],
        friend: ["Me gusta acompañarte ✨", "Ya somos un buen equipo 🤝"],
        win: ["¡Bien ahí! 🎉", "¡Eso! ✨", "¡Lo lograste! 🏆"],
        lose: ["La próxima gano yo 😤", "Uff... casi."],
        hurt: ["¡Auch! 😖", "¡Ey! 😵", "¡No vale! 😤"],
        level: ["¡Subiste de nivel! 🌟", "¡Más fuerte que ayer! 💪"]
    };

    var BY_CHAR = {
        rimuru: {
            hi: ["¡Hola! Soy Rimuru. ¿Qué vas a ver hoy?", "¡Blop! Estoy aquí si me necesitás.", "¡Soy Rimuru, tu slime de confianza!", "¿Sumamos algo a tus listas?"],
            love: ["¡Me hacés cosquillas! 😆", "¡Blop blop! 💕", "¡Más mimos, más! 🥰"],
            friend: ["Con vos, Tempest crece un poquito más 💧", "Gran Sabio dice que sos buena compañía ✨"],
            win: ["¡Blop! ¡Ganamos! 🎉", "¡Eso merece un festejo slime! 💧"],
            lose: ["Blop... me absorbieron 💧", "La próxima uso Predator 😤"],
            hurt: ["¡Auch! 😖", "¡Blop! 💥"]
        },
        ichigo: {
            hi: ["Soy Ichigo. ¿Qué vemos hoy?", "Si hay un hollow cerca, yo me encargo.", "No soy un shinigami cualquiera."],
            love: ["Ey, pará con eso... 😳", "¡No soy un peluche!", "Bueno... un poco está bien."],
            friend: ["Te voy a proteger, como a mis amigos.", "Con vos al lado no me rindo."],
            win: ["¡Getsuga Tenshō! Ganamos ⚔️", "Nada mal, ¿eh?"],
            lose: ["Tch... entreno y vuelvo.", "Esto no termina acá."],
            hurt: ["¡Tch!", "¿Eso es todo?"]
        },
        kenpachi: {
            hi: ["¿Hay alguien fuerte por acá?", "Esto se pone divertido.", "Soy Zaraki. ¿Peleamos?"],
            love: ["Je... no está mal.", "¿Me estás desafiando? 😏"],
            friend: ["Sos más dura de lo que parecés.", "Me caés bien. Raro."],
            win: ["¡JA! ¡Eso fue divertido! ⚔️", "Quiero otra pelea."],
            lose: ["Je... por fin alguien fuerte.", "Otra vez. Ahora."],
            hurt: ["¿Eso es un golpe?", "¡Más fuerte!"]
        },
        hikari: {
            hi: ["¡Hikari lista! ¿Qué maratoneamos?", "Que hoy brille tu lista ✨", "Mi espada está afilada y mi lista también."],
            love: ["¡Jeje, gracias! ✨", "¡Me das energía! ⚡"],
            friend: ["Con vos, todo es más luminoso ☀️", "Sos mi compañera de aventuras."],
            win: ["¡Brillante! ✨", "¡Victoria luminosa! ☀️"],
            lose: ["Me encandilé un poco...", "La luz vuelve mañana."],
            hurt: ["¡Ay!", "¡Eso dolió!"]
        },
        luna: {
            hi: ["Las estrellas dicen que hoy toca un buen anime 🌙", "Hola. Traje mi varita y mis recomendaciones.", "¿Un capítulo más? La luna aprueba."],
            love: ["Mmm... un hechizo de cariño 💜", "¡Las estrellas brillan más! ✨"],
            friend: ["Leí tu destino: muchas temporadas por delante 🔮", "Sos mi aprendiz favorita."],
            win: ["¡Hechizo cumplido! 🌙", "Lo predije 🔮"],
            lose: ["Mi magia se agotó...", "Era luna menguante."],
            hurt: ["¡Mi sombrero!", "¡Ay!"]
        },
        aurora: {
            hi: ["Que tu maratón florezca 🌸", "Hola, soy Aurora. ¿Algo bonito para ver?", "Cada capítulo es un pétalo nuevo."],
            love: ["¡Qué dulzura! 🌸", "Me sonrojo... 💗"],
            friend: ["Florecemos juntas 🌷", "Tu lista es mi jardín favorito."],
            win: ["¡Florece la victoria! 🌸", "¡Qué belleza!"],
            lose: ["Se me cayeron unos pétalos...", "Vuelvo a florecer pronto."],
            hurt: ["¡Mis pétalos!", "¡Ay!"]
        },
        corvina: {
            hi: ["Graznido... digo, ¡hola!", "Vi algo brillante en tu lista.", "Corvina vigila tus estrenos desde arriba."],
            love: ["¡Kraa! 🖤", "Bueno, bueno... gracias."],
            friend: ["Te guardo la mejor rama del árbol.", "Sos de mi bandada."],
            win: ["¡Kraa! ¡Ganamos! ⚡", "Directo al blanco."],
            lose: ["Me desplumaron...", "Vuelo y vuelvo."],
            hurt: ["¡Kraa!", "¡Mis plumas!"]
        },
        diablilla: {
            hi: ["Un capítulo más no le hace mal a nadie 😈", "¿Saltamos el opening? Yo no digo nada.", "Hola, soy tu tentación de maratón."],
            love: ["Jiji, ¿me estás malcriando? 😈", "¡Más, más! 💕"],
            friend: ["Sos mi cómplice favorita 😈", "Contigo, hasta el relleno es divertido."],
            win: ["¡Travesura cumplida! 😈", "¡Jiji, ganamos!"],
            lose: ["Hmph. Hice trampa y igual perdí.", "Mi cola está triste."],
            hurt: ["¡Ay, mis cuernitos!", "¡Grosera!"]
        },
        escarlata: {
            hi: ["¡Rumbo al próximo episodio!", "Capitana Escarlata, a sus órdenes.", "Hay tesoros escondidos en tu lista."],
            love: ["¡Ja! Buena tripulante.", "Me ablandás el corazón pirata 💗"],
            friend: ["Tenés lugar en mi barco para siempre.", "Navegamos juntas cualquier temporada."],
            win: ["¡Botín asegurado! 🏴‍☠️", "¡Viento a favor!"],
            lose: ["Naufragamos... por ahora.", "Volveremos a puerto."],
            hurt: ["¡Arrr!", "¡Golpe bajo!"]
        },
        infernal: {
            hi: ["Las llamas no se apagan hasta el final de temporada 🔥", "Hola. Hace calor acá, ¿no?", "Elegí algo intenso para ver."],
            love: ["...Está bien. Un poco. 🔥", "Me derretís."],
            friend: ["Sos la única que no se quema conmigo.", "Arde, pero lindo."],
            win: ["¡Todo arde! 🔥", "Nadie apaga este fuego."],
            lose: ["Brasas... nada más.", "Me reavivo pronto."],
            hurt: ["¡Grr!", "Eso me enciende más."]
        },
        kazuha: {
            hi: ["Mi espada está lista, ¿y tu lista?", "El viento trae un estreno.", "Kazuha, rápida como un corte."],
            love: ["Hm. Gracias.", "Ligera como una hoja 🍃"],
            friend: ["Corto lo que te moleste 🍃", "Entrenemos juntas mañana también."],
            win: ["Un corte limpio 🍃", "Victoria en un suspiro."],
            lose: ["Me faltó filo.", "Vuelvo a afilar."],
            hurt: ["¡Tsk!", "Rápido... pero no tanto."]
        },
        kitsune: {
            hi: ["Kon kon 🦊", "Un zorrito dorado te saluda.", "Tengo nueve recomendaciones... y una cola."],
            love: ["¡Kon! 💛", "¡Rascame detrás de la oreja! 🦊"],
            friend: ["Te comparto mi tofu frito 🦊", "Ya sos parte de mi santuario."],
            win: ["¡Kon kon! ¡Ganamos! 🦊", "¡Fuego zorruno!"],
            lose: ["Kon... 😿", "Me escondo en mi cola."],
            hurt: ["¡Kyan!", "¡Mi cola!"]
        },
        kurenai: {
            hi: ["En silencio... como una buena escena.", "Kurenai. Te cuido la lista.", "Las mejores peleas son en silencio."],
            love: ["...", "Hm. Gracias. 🌹"],
            friend: ["Confío en vos.", "Mi espada es tuya."],
            win: ["Terminado. 🌹", "Un corte carmesí."],
            lose: ["Hoy no.", "Vuelvo de las sombras."],
            hurt: ["...", "¡Tsk!"]
        },
        marea: {
            hi: ["¡Plaf! Me dejé llevar por la corriente 🌊", "Hola, soy Marea. ¿Algo fresquito para ver?", "Tu lista está creciendo como la marea."],
            love: ["¡Plic plic! 💙", "¡Me hacés burbujas! 🫧"],
            friend: ["Fluimos juntas 🌊", "Sos mi ola favorita."],
            win: ["¡Ola de victoria! 🌊", "¡Splash!"],
            lose: ["Marea baja...", "Me evaporé un poquito."],
            hurt: ["¡Plaf!", "¡Me salpicaste!"]
        },
        nix: {
            hi: ["Brr... ¿un anime para entrar en calor? ❄️", "Nix reportándose.", "Fría por fuera, fan por dentro."],
            love: ["¡Ey! Estoy helada... ❄️", "Bueno... me derretís un poco."],
            friend: ["Te cubro la espalda.", "Con vos no siento frío."],
            win: ["¡Blanco perfecto! ❄️", "Misión cumplida."],
            lose: ["Me congelé...", "Recargo y vuelvo."],
            hurt: ["¡Ey!", "¡Brr!"]
        },
        valkiria: {
            hi: ["Sistemas listos para la batalla 🛡️", "Valkiria en línea. ¿Objetivo?", "Escaneando tu lista... excelente."],
            love: ["Afecto detectado 💜", "Error... demasiada ternura."],
            friend: ["Sos mi piloto de confianza.", "Protocolo amistad: activado 🛡️"],
            win: ["Objetivo neutralizado 🛡️", "Victoria registrada."],
            lose: ["Daños críticos...", "Reiniciando sistemas."],
            hurt: ["¡Escudo dañado!", "¡Impacto!"]
        },
        vampi: {
            hi: ["Prefiero maratonear de noche 🦇", "Buenas noches... aunque sea de día.", "Vampi. Sin ajo, por favor."],
            love: ["Mmm, qué cálida 🦇", "Me vas a malcriar."],
            friend: ["Te doy mi capa si tenés frío.", "Sos mi humana favorita 🦇"],
            win: ["¡Victoria nocturna! 🦇", "Delicioso."],
            lose: ["Salió el sol...", "Me vuelvo al ataúd."],
            hurt: ["¡Ay!", "¡Eso no fue elegante!"]
        }
    };

    // Frases de un grupo para un personaje: las suyas o, si no tiene, las
    // genéricas. 'friend' se suma solo cuando el cariño llegó a "Amigos".
    function linesFor(id, group) {
        var own = BY_CHAR[id] && BY_CHAR[id][group];
        return (own && own.length) ? own : (GENERIC[group] || []);
    }

    window.MascotLines = Object.freeze({
        GENERIC: GENERIC,
        BY_CHAR: BY_CHAR,
        linesFor: linesFor
    });
})(window);
