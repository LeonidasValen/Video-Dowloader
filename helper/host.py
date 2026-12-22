#!/usr/bin/env python3
"""Lanzador (Native Messaging). El navegador lo inicia cuando abrís la extensión,
le pide "start", y este programa levanta el ayudante si no está corriendo y termina.
No queda nada residente: el ayudante se cierra solo cuando no se usa."""
import json, os, struct, subprocess, sys, tempfile, threading, time, traceback, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(HERE, 'server.py')
LOG = os.path.join(HERE, 'helper.log')
LAUNCH_LOG = os.path.join(HERE, 'host_launch.log')
ERR_LOG = os.path.join(HERE, 'host_error.log')
FLAG = os.path.join(HERE, 'logs.on')           # existe = registros de diagnóstico activados

PING = 'http://127.0.0.1:8765/ping'
_NOPROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def logs_on():
    return os.path.exists(FLAG)

def rotate(path, limit=100_000):
    """Si un registro pasa de ~100 KB, se descarta lo viejo (queda solo un .old)."""
    try:
        if os.path.getsize(path) > limit:
            os.replace(path, path + '.old')
    except OSError:
        pass

def dbg(text):
    """Registro de diagnóstico: solo si está activado y nunca debe romper el lanzador."""
    if not logs_on():
        return
    try:
        with open(LAUNCH_LOG, 'a', encoding='utf-8') as f:
            f.write(time.strftime('[%Y-%m-%d %H:%M:%S] ') + 'host.py: ' + text + '\n')
    except Exception:
        pass

def read_message():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    n = struct.unpack('<I', raw)[0]
    return json.loads(sys.stdin.buffer.read(n).decode('utf-8'))

def send_message(obj):
    data = json.dumps(obj).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('<I', len(data)) + data)
    sys.stdout.buffer.flush()

def server_up():
    try:
        with _NOPROXY.open(PING, timeout=1.5) as r:
            return json.loads(r.read()).get('ok') is True
    except Exception:
        return False

def start_server():
    exe = sys.executable
    if os.name == 'nt':                       # pythonw = sin ventana de consola
        pw = os.path.join(os.path.dirname(exe), 'pythonw.exe')
        if os.path.exists(pw):
            exe = pw
    log = subprocess.DEVNULL
    if logs_on():
        for path in (LOG, os.path.join(tempfile.gettempdir(), 'videograbber-helper.log')):
            try:
                log = open(path, 'wb')
                break
            except OSError:
                continue
    kw = dict(stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=HERE, close_fds=True)
    cmd = [exe, SERVER]
    try:
        if os.name == 'nt':
            flags = 0x00000008 | 0x00000200   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
            try:                               # salir del "job" del navegador para sobrevivir al lanzador
                subprocess.Popen(cmd, creationflags=flags | 0x01000000, **kw)   # CREATE_BREAKAWAY_FROM_JOB
            except OSError:
                subprocess.Popen(cmd, creationflags=flags, **kw)
        else:
            subprocess.Popen(cmd, start_new_session=True, **kw)
    except Exception as e:
        return False, str(e)
    for _ in range(40):                       # hasta ~12 s
        if server_up():
            return True, ''
        time.sleep(0.3)
    return False, 'El ayudante no respondió. Mirá helper.log'

def wait_for_close():
    """Después de responder, esperar a que el navegador cierre la conexión (evita cortar la
    respuesta justo antes de que la lea). Tope de 5 s por seguridad."""
    t = threading.Timer(5.0, lambda: os._exit(0))
    t.daemon = True
    t.start()
    try:
        while sys.stdin.buffer.read(4096):
            pass
    except Exception:
        pass

def main():
    if logs_on():
        rotate(LAUNCH_LOG)
    dbg(f'iniciado (python {sys.version.split()[0]}, {sys.executable}) args={sys.argv[1:]}')
    if os.name == 'nt':
        try:
            import msvcrt
            msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
            msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
        except Exception as e:
            dbg(f'no pude fijar modo binario: {e!r}')
    msg = read_message()
    if msg is None:
        dbg('stdin cerrado sin mensaje')
        return
    cmd = msg.get('cmd')
    dbg(f'cmd={cmd}')
    if cmd == 'ping':
        send_message({'ok': True, 'host': 1})
    elif cmd == 'start':
        if server_up():
            send_message({'ok': True, 'started': False})
        else:
            ok, err = start_server()
            dbg(f'start_server -> ok={ok} err={err}')
            send_message({'ok': ok, 'started': ok, 'error': err})
    else:
        send_message({'ok': False, 'error': 'comando desconocido'})
    dbg('respuesta enviada')
    wait_for_close()

if __name__ == '__main__':
    try:
        main()
    except Exception:
        tb = traceback.format_exc()
        if logs_on():
            try:
                rotate(ERR_LOG)
                with open(ERR_LOG, 'a', encoding='utf-8') as f:
                    f.write(time.strftime('[%Y-%m-%d %H:%M:%S]\n') + tb + '\n')
            except Exception:
                pass
        try:
            send_message({'ok': False, 'error': 'Error interno del lanzador: ' + tb.strip().splitlines()[-1]})
        except Exception:
            pass
