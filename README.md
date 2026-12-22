## VIDEO GRABBER v5
================
Carpetas:
  extension/  -> la extensión (Chrome / Opera GX)
  helper/     -> el ayudante (YouTube, TikTok, Instagram, X, Twitch, Kick, VK Video y más)

### COMO FUNCIONA AHORA
  Ya NO hay que dejar ningún .bat abierto. El ayudante:
    - se inicia SOLO cuando abrís la extensión (la inicia el navegador),
    - se cierra SOLO tras ~90 s sin uso, y NUNCA mientras haya una descarga en curso,
    - en reposo no existe: 0 MB. Mientras descarga usa ~60 MB y después se libera.
  Las descargas siguen aunque cierres la ventana de la extensión.

### 1) INSTALAR (una sola vez)
   a) Instalá Python 3 (https://www.python.org/downloads/) tildando "Add python.exe to PATH".
   b) Ejecutá helper\instalar.bat. Instala yt-dlp y ffmpeg, registra el ayudante en el navegador
      y, si falta, te ofrece instalar Deno (motor JavaScript que YouTube necesita).
   c) Cargá la extensión: chrome://extensions u opera://extensions -> Modo desarrollador ->
      "Cargar descomprimida" -> carpeta "extension".
   d) Cerrá el navegador del todo y volvelo a abrir.
   Listo: abrí la extensión; arriba a la derecha dirá "iniciando ayudante…" y luego "ayudante activo".

### 2) USO
   - En una página de YouTube/TikTok/Instagram/X/Twitch/Kick/VK: abrí la extensión -> "Descargar este video".
   - Con un link: pegalo en la extensión; aparece la vista previa; elegí calidad -> "Bajar".
   - Links directos (.mp4, .m3u8) y los videos que la extensión detecta en cualquier página
     se bajan sin necesitar el ayudante.
   - TikTok: sirven los links de video (tiktok.com/@usuario/video/…) y los cortos (vm./vt.tiktok.com).
     En el feed "Para ti" la dirección no cambia: la extensión detecta el video que estás viendo
     (puede fallar si TikTok cambia su página; en ese caso copiá el link del video y pegalo).
     No sirven las publicaciones de fotos (/photo/) ni los perfiles.
   - La barra de abajo muestra la carpeta de descargas; un clic la abre.

### SIN RECOMPRESIÓN
   Se baja la mejor calidad publicada y, si audio y video vienen separados, se unen con ffmpeg
   copiando los streams (sin recodificar). "Solo audio" guarda el audio original.

### SI LA EXTENSIÓN DICE "ayudante apagado"
   - "no está instalado": ejecutá helper\instalar.bat y reiniciá el navegador.
   - "no autoriza esta extensión (ID ...)": ejecutá  helper\instalar.bat <ese ID>  y reiniciá.
     (Pasa si Opera GX le asignara otro ID a la extensión.)
   - "el lanzador falló al arrancar" / "Error when communicating...": ejecutá
     helper\probar_lanzador.bat. Imita al navegador y muestra el error real (y deja los detalles en
     helper\host_launch.log, host_error.log y helper.log si falla).
     Causas típicas: carpeta con ñ, & % ^ ! o acentos en la ruta (mové todo a C:\VideoGrabber y volvé a
     ejecutar instalar.bat), o un Python distinto al que se usó al instalar (volvé a ejecutar instalar.bat).
   - Plan B: helper\iniciar.bat deja el ayudante abierto a mano (modo diagnóstico, no se cierra solo).

### REGISTROS DE DIAGNÓSTICO (apagados por defecto)
   Se activan/desactivan desde la extensión (⚙ Ajustes) o con helper\registros.bat on / off.
   Con registros apagados no se escribe ningún .log. Encendidos, host_launch.log se mantiene
   chico solo (pasados ~100 KB guarda lo viejo como .old) y helper.log se reescribe en cada arranque.
   helper\probar_lanzador.bat los enciende solo mientras dura la prueba y después los deja como estaban.
   (El botón "Probar ayudante" de ⚙ Ajustes hace una prueba rápida desde la propia extensión.)

**AJUSTES (opcional): copiá helper\config.example.json como config.json**
   "idle_seconds": segundos sin uso antes de cerrarse (por defecto 90; 0 = nunca)
   "download_dir": carpeta de descargas        "cookies_from_browser": "firefox"

### INSTAGRAM / X / VK / VIDEOS PRIVADOS O CON EDAD
   Muchos requieren estar logueado. En la carpeta helper:
   a) Poné un "cookies.txt" exportado del navegador (extensión "Get cookies.txt LOCALLY"), o
   b) en config.json poné "cookies_from_browser": "firefox" (Chrome/Opera GX suelen fallar por el
      cifrado de cookies).

**SI ALGO FALLA**
   - Los sitios cambian seguido: ejecutá instalar.bat de nuevo para actualizar yt-dlp.
   - YouTube con error de JavaScript/403: instalá Deno (winget install DenoLand.Deno).
   - Contenido con DRM (Netflix, Disney+, etc.): no se puede descargar.

### DESINSTALAR
   helper\desinstalar.bat quita el registro del ayudante del navegador.

### SEGURIDAD
   El ayudante solo escucha en 127.0.0.1 y rechaza pedidos que no vengan de una extensión del
   navegador. El lanzador solo puede ser invocado por esta extensión (ID fijo).

**USO RESPONSABLE**
   Descargá solo contenido tuyo o que tengas permiso de guardar. Bajar videos de estas plataformas
   puede ir contra sus términos de uso.
