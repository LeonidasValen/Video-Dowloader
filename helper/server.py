#!/usr/bin/env python3
"""Video Grabber - ayudante local.
Descarga con yt-dlp (YouTube, Instagram, X/Twitter, Twitch, Kick, VK y ~1000 sitios más).
- Solo escucha en 127.0.0.1 y solo acepta pedidos de extensiones del navegador.
- Lo inicia la extensión cuando hace falta y se CIERRA SOLO tras un rato sin uso
  (nunca mientras haya una descarga en curso). Con --keep se queda abierto siempre."""
import base64, importlib.util, json, os, re, shutil, subprocess, sys, threading, time, uuid, platform
import urllib.request
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse

# pythonw.exe no tiene consola: evitar errores al imprimir
if sys.stdout is None:
    sys.stdout = open(os.devnull, 'w')
if sys.stderr is None:
    sys.stderr = open(os.devnull, 'w')

HOST, PORT = '127.0.0.1', 8765
API_VERSION = 4
HERE = os.path.dirname(os.path.abspath(__file__))

# ---------- configuración ----------
CFG = {
    'download_dir': os.path.join(os.path.expanduser('~'), 'Downloads', 'VideoGrabber'),
    'cookies_from_browser': None,   # ej: "firefox"  (ver README)
    'idle_seconds': 90,             # se cierra tras estos segundos sin uso (0 = nunca)
}
_cfg_path = os.path.join(HERE, 'config.json')
if os.path.exists(_cfg_path):
    try:
        with open(_cfg_path, encoding='utf-8') as f:
            CFG.update(json.load(f))
    except Exception as e:
        print('config.json inválido, se ignora:', e)
DL_DIR = os.path.abspath(os.path.expanduser(CFG['download_dir']))
os.makedirs(DL_DIR, exist_ok=True)
COOKIES_TXT = os.path.join(HERE, 'cookies.txt')
LOGS_FLAG = os.path.join(HERE, 'logs.on')     # existe = registros de diagnóstico activados

def logs_enabled():
    return os.path.exists(LOGS_FLAG)

def set_logs(on):
    try:
        if on:
            open(LOGS_FLAG, 'a').close()
        elif os.path.exists(LOGS_FLAG):
            os.remove(LOGS_FLAG)
    except OSError:
        pass
    return logs_enabled()

# ---------- yt-dlp: se carga SOLO cuando hace falta (ahorra memoria en reposo) ----------
HAS_YTDLP = importlib.util.find_spec('yt_dlp') is not None
_YT = {}

def ytdlp():
    if 'm' not in _YT:
        import yt_dlp
        _YT['m'] = yt_dlp
    return _YT['m']

class _Cancelled(Exception):
    pass

def cancelled_exc():
    try:
        return ytdlp().utils.DownloadCancelled
    except Exception:
        return _Cancelled

def ytdlp_version():
    try:
        from importlib.metadata import version
        return version('yt-dlp')
    except Exception:
        return '?'

# ---------- herramientas externas ----------
def ffmpeg_location():
    if shutil.which('ffmpeg'):
        return None           # yt-dlp lo encuentra solo
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return False          # no hay ffmpeg

FFMPEG = ffmpeg_location()

def js_runtimes():
    rt = {}
    for n in ('deno', 'node', 'bun'):
        p = shutil.which(n)
        if p:
            rt[n] = {'path': p}
    return rt

JS_RT = js_runtimes()

# ---------- actividad / auto-cierre ----------
LAST = [time.time()]

def touch():
    LAST[0] = time.time()

def watchdog(idle):
    while True:
        time.sleep(3)
        with LOCK:
            busy = any(j['status'] == 'running' for j in JOBS.values())
        if busy:
            touch()
        elif time.time() - LAST[0] > idle:
            print('Sin actividad: cerrando para liberar memoria.', flush=True)
            os._exit(0)

# ---------- utilidades de yt-dlp ----------
def common_opts():
    o = {'quiet': True, 'no_warnings': True, 'noplaylist': True, 'playlist_items': '1', 'socket_timeout': 20}
    if FFMPEG:
        o['ffmpeg_location'] = FFMPEG
    if JS_RT:
        o['js_runtimes'] = JS_RT
    if os.path.exists(COOKIES_TXT):
        o['cookiefile'] = COOKIES_TXT
    elif CFG.get('cookies_from_browser'):
        o['cookiesfrombrowser'] = (CFG['cookies_from_browser'],)
    return o

def normalize_url(url):
    """m.vkvideo.ru -> vkvideo.ru (la versión de escritorio es más confiable)."""
    u = urlparse(url)
    if (u.hostname or '').lower() == 'm.vkvideo.ru':
        return u._replace(netloc='vkvideo.ru').geturl()
    return url

def fetch_thumb(url):
    """Baja la miniatura desde acá y la devuelve embebida (evita bloqueos de hotlink)."""
    if urlparse(url).scheme not in ('http', 'https'):
        return ''
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=10) as r:
            ctype = r.headers.get_content_type()
            data = r.read(1_500_001)
        if len(data) > 1_500_000 or not ctype.startswith('image/'):
            return url
        return f'data:{ctype};base64,' + base64.b64encode(data).decode()
    except Exception:
        return url

INFO_CACHE = {}

def get_info(url):
    c = INFO_CACHE.get(url)
    if c and time.time() - c[0] < 600:
        return c[1]
    yt = ytdlp()
    opts = common_opts()
    opts.update(skip_download=True, ignore_no_formats_error=True)
    with yt.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    if info.get('_type') == 'playlist':
        entries = info.get('entries') or []
        info = next(iter(entries), None) or info
    thumb = info.get('thumbnail') or ''
    if not thumb:
        ths = [t for t in (info.get('thumbnails') or []) if t.get('url')]
        thumb = ths[-1]['url'] if ths else ''
    v = {'title': info.get('title') or '', 'uploader': info.get('uploader') or info.get('channel') or '',
         'duration': info.get('duration'), 'site': info.get('extractor_key') or '',
         'thumb': fetch_thumb(thumb) if thumb else ''}
    INFO_CACHE[url] = (time.time(), v)
    while len(INFO_CACHE) > 40:                    # acotar memoria
        INFO_CACHE.pop(next(iter(INFO_CACHE)))
    return v

# ---------- trabajos ----------
JOBS = {}
LOCK = threading.Lock()
ANSI = re.compile(r'\x1b\[[0-9;]*m')

def build_format(q):
    if q == 'audio':
        return 'bestaudio/best'
    if q.isdigit():
        h = int(q)
        return f'bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b'
    return 'bv*+ba/b'

def hint_for(msg):
    m = msg.lower()
    if 'javascript runtime' in m or 'js runtime' in m or 'n challenge' in m:
        return 'YouTube necesita un motor JavaScript: instalá Deno (winget install DenoLand.Deno) y volvé a abrir la extensión.'
    if re.search(r'name or service not known|getaddrinfo|timed out|connection (reset|refused)', m):
        return 'Problema de conexión a internet.'
    if re.search(r'log ?in|sign in|cookies|private|age-restricted|confirm your age|rate-limit|requires authentication', m):
        return 'Probablemente pide iniciar sesión: poné un cookies.txt en la carpeta helper o configurá cookies_from_browser (ver README).'
    if 'ffmpeg' in m:
        return 'Falta ffmpeg. Ejecutá instalar.bat de nuevo para que se instale.'
    return ''

def run_job(job):
    try:
        yt = ytdlp()
        Cancelled = cancelled_exc()
    except Exception:
        job.update(status='error', stage='error', hint='Ejecutá instalar.bat para instalar yt-dlp.',
                   error='Falta yt-dlp (python -m pip install -U "yt-dlp[default]")')
        touch()
        return

    def hook(d):
        if job['cancel']:
            raise Cancelled()
        info = d.get('info_dict') or {}
        if info.get('title') and not job['title']:
            job['title'] = info['title']
        if d['status'] == 'downloading':
            total = d.get('total_bytes') or d.get('total_bytes_estimate') or 0
            done = d.get('downloaded_bytes') or 0
            job.update(stage='descargando', percent=round(done * 100 / total, 1) if total else 0,
                       speed=d.get('speed'), eta=d.get('eta'))
        elif d['status'] == 'finished':
            job.update(stage='procesando', percent=100, speed=None, eta=None)

    opts = common_opts()
    opts.update({
        'format': build_format(job['quality']),
        'format_sort': ['res', 'ext:mp4:m4a'],     # prefiere mp4/m4a: se une sin recodificar
        'outtmpl': os.path.join(DL_DIR, '%(title).150B [%(id)s].%(ext)s'),
        'noprogress': True,
        'windowsfilenames': True,
        'retries': 5, 'fragment_retries': 5,
        'concurrent_fragment_downloads': 4,
        'progress_hooks': [hook],
    })

    try:
        with yt.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(job['url'], download=True)
        job['title'] = info.get('title') or job['title']
        rd = info.get('requested_downloads') or []
        job['file'] = (rd[0].get('filepath') if rd else None) or info.get('_filename') or ''
        job.update(status='done', stage='listo', percent=100, speed=None, eta=None)
    except Cancelled:
        job.update(status='cancelled', stage='cancelado')
    except Exception as e:
        msg = ANSI.sub('', str(e)).strip()
        job.update(status='error', stage='error', error=msg[-400:], hint=hint_for(msg))
    finally:
        touch()

def new_job(url, quality):
    job = {'id': uuid.uuid4().hex[:8], 'url': url, 'quality': quality, 'title': '', 'status': 'running',
           'stage': 'iniciando', 'percent': 0, 'speed': None, 'eta': None, 'file': '', 'error': '',
           'hint': '', 'cancel': False, 'ts': time.time()}
    with LOCK:
        JOBS[job['id']] = job
        for old in sorted(JOBS.values(), key=lambda j: j['ts'])[:-20]:
            if old['status'] != 'running':
                JOBS.pop(old['id'], None)
    threading.Thread(target=run_job, args=(job,), daemon=True).start()
    return job

# ---------- HTTP ----------
class H(BaseHTTPRequestHandler):
    server_version = 'VideoGrabberHelper'

    def log_message(self, *a):
        pass

    def _host_ok(self):          # protege contra DNS rebinding
        return (self.headers.get('Host') or '').split(':')[0] in ('127.0.0.1', 'localhost')

    def _origin(self):
        o = self.headers.get('Origin') or ''
        return o if o.startswith('chrome-extension://') else None

    def _cors(self):
        o = self._origin()
        if o:
            self.send_header('Access-Control-Allow-Origin', o)
            self.send_header('Vary', 'Origin')
            self.send_header('Access-Control-Allow-Private-Network', 'true')

    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        touch()
        if not (self._host_ok() and self._origin()):
            return self._send(403, {'error': 'prohibido'})
        self.send_response(204)
        self._cors()
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '600')
        self.end_headers()

    def do_GET(self):
        touch()
        if not self._host_ok():
            return self._send(403, {'error': 'prohibido'})
        path = urlparse(self.path).path
        if path == '/ping':
            return self._send(200, {'ok': True, 'api': API_VERSION, 'ytdlp': ytdlp_version() if HAS_YTDLP else None,
                                    'ffmpeg': FFMPEG is not False, 'js': list(JS_RT), 'dir': DL_DIR,
                                    'idle': IDLE_SECONDS, 'logs': logs_enabled()})
        if path == '/jobs':
            with LOCK:
                jobs = sorted(JOBS.values(), key=lambda j: -j['ts'])
                out = [{k: v for k, v in j.items() if k != 'cancel'} for j in jobs]
            return self._send(200, out)
        self._send(404, {'error': 'no existe'})

    def do_POST(self):
        touch()
        # Los POST cambian cosas: solo desde una extensión (una página web no puede falsificar Origin)
        if not (self._host_ok() and self._origin()):
            return self._send(403, {'error': 'prohibido'})
        try:
            n = min(int(self.headers.get('Content-Length') or 0), 10000)
            data = json.loads(self.rfile.read(n) or b'{}')
        except Exception:
            return self._send(400, {'error': 'JSON inválido'})
        path = urlparse(self.path).path

        if path == '/download':
            url = normalize_url(str(data.get('url') or '').strip())
            q = str(data.get('quality') or 'best')
            u = urlparse(url)
            if u.scheme not in ('http', 'https') or not u.netloc or len(url) > 2000:
                return self._send(400, {'error': 'Link inválido'})
            if q not in ('best', 'audio') and not q.isdigit():
                q = 'best'
            return self._send(200, {'id': new_job(url, q)['id']})

        if path == '/info':          # vista previa: título, miniatura, duración
            url = normalize_url(str(data.get('url') or '').strip())
            u = urlparse(url)
            if u.scheme not in ('http', 'https') or not u.netloc or len(url) > 2000:
                return self._send(400, {'error': 'Link inválido'})
            try:
                return self._send(200, {'ok': True, **get_info(url)})
            except Exception as e:
                msg = ANSI.sub('', str(e)).strip()
                return self._send(200, {'ok': False, 'error': msg[-300:], 'hint': hint_for(msg)})
            finally:
                touch()

        if path == '/config':        # por ahora solo: activar/desactivar registros
            if 'logs' in data:
                set_logs(bool(data['logs']))
            return self._send(200, {'ok': True, 'logs': logs_enabled()})

        if path == '/cancel':
            with LOCK:
                j = JOBS.get(str(data.get('id')))
            if j:
                j['cancel'] = True
            return self._send(200, {'ok': True})

        if path == '/open':          # abre la carpeta de descargas (ruta fija)
            try:
                if platform.system() == 'Windows':
                    os.startfile(DL_DIR)
                elif platform.system() == 'Darwin':
                    subprocess.Popen(['open', DL_DIR])
                else:
                    subprocess.Popen(['xdg-open', DL_DIR])
            except Exception as e:
                return self._send(500, {'error': str(e)})
            return self._send(200, {'ok': True})

        self._send(404, {'error': 'no existe'})

# ---------- arranque ----------
def _idle_seconds():
    if '--keep' in sys.argv:
        return 0
    try:
        return float(os.environ.get('VG_IDLE_SECONDS') or CFG.get('idle_seconds') or 0)
    except ValueError:
        return 90

IDLE_SECONDS = _idle_seconds()

def main():
    print('=' * 56)
    print(' Video Grabber - ayudante local')
    print(f' yt-dlp {ytdlp_version() if HAS_YTDLP else "NO INSTALADO"}  |  ffmpeg: {"sí" if FFMPEG is not False else "NO"}  |  JS: {", ".join(JS_RT) or "NINGUNO (YouTube puede fallar)"}')
    print(f' Las descargas se guardan en: {DL_DIR}')
    print(f' Escuchando en http://{HOST}:{PORT}')
    print(f' Cierre automático: {"tras %ds sin uso" % IDLE_SECONDS if IDLE_SECONDS else "desactivado (modo --keep)"}')
    print('=' * 56, flush=True)
    try:
        srv = ThreadingHTTPServer((HOST, PORT), H)
    except OSError:
        print(f'No se pudo usar el puerto {PORT}: ya hay un ayudante abierto.', flush=True)
        sys.exit(1)
    if IDLE_SECONDS:
        threading.Thread(target=watchdog, args=(IDLE_SECONDS,), daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass

if __name__ == '__main__':
    main()
