#!/usr/bin/env python3
"""Registra (o quita con --uninstall) el lanzador de Video Grabber en el navegador.
Uso:  python install_host.py [ID_extra ...]      python install_host.py --uninstall"""
import base64, hashlib, json, os, stat, sys

NAME = 'com.videograbber.host'
HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST_DIR = os.path.join(HERE, 'native')
MANIFEST = os.path.join(MANIFEST_DIR, NAME + '.json')
EXT_MANIFEST = os.path.join(HERE, '..', 'extension', 'manifest.json')

def ext_id_from_manifest():
    """El ID sale de la clave pública fija que lleva manifest.json (mismo ID en cada PC)."""
    try:
        with open(EXT_MANIFEST, encoding='utf-8') as f:
            key = json.load(f)['key']
        h = hashlib.sha256(base64.b64decode(key)).hexdigest()[:32]
        return ''.join(chr(ord('a') + int(c, 16)) for c in h)
    except Exception:
        return None

# Opera / Opera GX / Vivaldi leen la clave de Chrome; las demás se agregan por si acaso.
WIN_ROOTS = [
    r'Software\Google\Chrome\NativeMessagingHosts',
    r'Software\Chromium\NativeMessagingHosts',
    r'Software\Microsoft\Edge\NativeMessagingHosts',
    r'Software\BraveSoftware\Brave-Browser\NativeMessagingHosts',
    r'Software\Opera Software\NativeMessagingHosts',
]
HOME = os.path.expanduser('~')
POSIX_DIRS = [
    os.path.join(HOME, '.config/google-chrome/NativeMessagingHosts'),
    os.path.join(HOME, '.config/chromium/NativeMessagingHosts'),
    os.path.join(HOME, '.config/BraveSoftware/Brave-Browser/NativeMessagingHosts'),
    os.path.join(HOME, '.config/microsoft-edge/NativeMessagingHosts'),
    os.path.join(HOME, 'Library/Application Support/Google/Chrome/NativeMessagingHosts'),
    os.path.join(HOME, 'Library/Application Support/Chromium/NativeMessagingHosts'),
    os.path.join(HOME, 'Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts'),
    os.path.join(HOME, 'Library/Application Support/Microsoft Edge/NativeMessagingHosts'),
]

def wrapper_path():
    return os.path.join(HERE, 'host.bat' if os.name == 'nt' else 'host.sh')

def write_wrapper():
    p = wrapper_path()
    py = sys.executable
    host = os.path.join(HERE, 'host.py')
    if os.name == 'nt':
        lines = [
            '@echo off',
            'setlocal',
            'set "VG=%~dp0"',
            'set "LOGF=nul"',
            'if exist "%VG%logs.on" set "LOGF=%VG%host_launch.log"',
            'echo [%date% %time%] host.bat args=%* >> "%LOGF%"',
            f'if not exist "{py}" goto trypath',
            f'"{py}" "%VG%host.py" %* 2>> "%LOGF%"',
            'goto fin',
            ':trypath',
            'python "%VG%host.py" %* 2>> "%LOGF%"',
            ':fin',
            'echo [%date% %time%] host.bat fin codigo=%errorlevel% >> "%LOGF%"',
        ]
        txt = '\r\n'.join(lines) + '\r\n'
    else:
        txt = f'#!/bin/sh\nexec "{py}" "{host}" "$@"\n'
    with open(p, 'w', newline='') as f:
        f.write(txt)
    if os.name != 'nt':
        os.chmod(p, os.stat(p).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return p

FLAG = os.path.join(HERE, 'logs.on')

def logs_cmd(arg):
    arg = (arg or 'estado').lower()
    if arg in ('on', 'si', 'activar'):
        open(FLAG, 'a').close()
    elif arg in ('off', 'no', 'desactivar'):
        if os.path.exists(FLAG):
            os.remove(FLAG)
    print('Registros de diagnóstico:', 'ACTIVADOS' if os.path.exists(FLAG) else 'desactivados')
    return 0

def path_warnings():
    bad = [c for c in '&%^!' if c in HERE]
    out = []
    if bad:
        out.append('La ruta de esta carpeta tiene caracteres que complican al navegador (' + ' '.join(bad) +
                   '). Mové todo a una ruta simple como C:\\VideoGrabber y volvé a instalar.')
    if any(ord(c) > 127 for c in HERE):
        out.append('La ruta tiene acentos o caracteres especiales; mejor mover la carpeta a C:\\VideoGrabber.')
    return out

def install(extra_ids):
    ids = [i for i in [ext_id_from_manifest()] + extra_ids if i]
    if not ids:
        print('No pude determinar el ID de la extensión.'); return 1
    manifest = {
        'name': NAME,
        'description': 'Video Grabber: inicia el ayudante de descargas bajo demanda',
        'path': write_wrapper(),
        'type': 'stdio',
        'allowed_origins': [f'chrome-extension://{i}/' for i in dict.fromkeys(ids)],
    }
    os.makedirs(MANIFEST_DIR, exist_ok=True)
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2)
    done = []
    if os.name == 'nt':
        import winreg
        for root in WIN_ROOTS:
            try:
                with winreg.CreateKey(winreg.HKEY_CURRENT_USER, root + '\\' + NAME) as k:
                    winreg.SetValueEx(k, '', 0, winreg.REG_SZ, MANIFEST)
                done.append('HKCU\\' + root)
            except OSError as e:
                print('  (no se pudo escribir', root, e, ')')
    else:
        for d in POSIX_DIRS:
            try:
                os.makedirs(d, exist_ok=True)
                with open(os.path.join(d, NAME + '.json'), 'w', encoding='utf-8') as f:
                    json.dump(manifest, f, indent=2)
                done.append(d)
            except OSError as e:
                print('  (no se pudo escribir', d, e, ')')
    print('Lanzador registrado para la extensión:', ', '.join(manifest['allowed_origins']))
    for d in done:
        print('  ok ->', d)
    print('Python usado:', sys.executable)
    for w in path_warnings():
        print('  [AVISO]', w)
    print()
    print('Probando el lanzador igual que lo hace el navegador...')
    return selftest()

def uninstall():
    if os.name == 'nt':
        import winreg
        for root in WIN_ROOTS:
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, root + '\\' + NAME)
                print('  quitado:', root)
            except OSError:
                pass
    else:
        for d in POSIX_DIRS:
            p = os.path.join(d, NAME + '.json')
            if os.path.exists(p):
                os.remove(p); print('  quitado:', p)
    for p in (MANIFEST, wrapper_path()):
        if os.path.exists(p):
            os.remove(p)
    print('Desinstalado.')
    return 0

def _tail(path, n=12):
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            lines = f.read().splitlines()[-n:]
        return '\n'.join('    ' + l for l in lines)
    except OSError:
        return '    (no existe)'

def _talk(wrapper, origin, msg, timeout=15):
    """Lanza el lanzador como el navegador (stdin/stdout con mensajes de 4 bytes + JSON)."""
    import subprocess, threading, struct
    cmd = ['cmd.exe', '/d', '/c', wrapper, origin] if os.name == 'nt' else [wrapper, origin]
    flags = 0x08000000 if os.name == 'nt' else 0     # CREATE_NO_WINDOW
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=flags)
    res = {}
    def talk():
        try:
            data = json.dumps(msg).encode()
            p.stdin.write(struct.pack('<I', len(data)) + data)
            p.stdin.flush()
            head = p.stdout.read(4)
            if len(head) < 4:
                res['error'] = 'el lanzador se cerró sin responder'
                return
            n = struct.unpack('<I', head)[0]
            res['reply'] = json.loads(p.stdout.read(n))
        except Exception as e:
            res['error'] = repr(e)
    t = threading.Thread(target=talk, daemon=True)
    t.start()
    t.join(timeout)
    if t.is_alive():
        res['error'] = f'sin respuesta en {timeout} s'
    try:
        p.stdin.close()
    except Exception:
        pass
    try:
        p.wait(timeout=8)
    except Exception:
        p.kill()
    try:
        res['stderr'] = p.stderr.read().decode('utf-8', 'replace').strip()
    except Exception:
        res['stderr'] = ''
    res['code'] = p.returncode
    return res

def selftest():
    w = wrapper_path()
    if not os.path.exists(w):
        print('FALLA: no existe', w); return 1
    had_flag = os.path.exists(FLAG)
    if not had_flag:                       # durante la prueba se registra todo para poder diagnosticar
        open(FLAG, 'a').close()
    try:
        origin = 'chrome-extension://' + (ext_id_from_manifest() or 'x') + '/'
        ok = True
        for msg in ({'cmd': 'ping'}, {'cmd': 'start'}):
            r = _talk(w, origin, msg)
            good = bool(r.get('reply', {}).get('ok'))
            ok &= good
            print(f"  {msg['cmd']:<6}: {'OK' if good else 'FALLA'}  -> {r.get('reply') or r.get('error')}")
            if r.get('stderr'):
                print('    stderr:', r['stderr'][:400])
        print()
        if ok:
            print('Todo bien: el lanzador responde. (El ayudante de prueba se cierra solo en ~90 s.)')
            if not had_flag:               # registros apagados: no dejar archivos de la prueba
                for n in ('host_launch.log', 'host_launch.log.old', 'host_error.log', 'helper.log'):
                    try:
                        os.remove(os.path.join(HERE, n))
                    except OSError:
                        pass
            return 0
        print('El lanzador NO funciona. Detalle para diagnosticar:')
        print('  host_launch.log:'); print(_tail(os.path.join(HERE, 'host_launch.log')))
        print('  host_error.log:');  print(_tail(os.path.join(HERE, 'host_error.log')))
        print('  helper.log:');      print(_tail(os.path.join(HERE, 'helper.log')))
        print('  contenido de', os.path.basename(w) + ':'); print(_tail(w, 20))
        for wmsg in path_warnings():
            print('  [AVISO]', wmsg)
        return 1
    finally:
        if not had_flag and os.path.exists(FLAG):
            os.remove(FLAG)

if __name__ == '__main__':
    args = sys.argv[1:]
    if '--uninstall' in args:
        sys.exit(uninstall())
    if '--test' in args:
        sys.exit(selftest())
    if '--logs' in args:
        i = args.index('--logs')
        sys.exit(logs_cmd(args[i + 1] if i + 1 < len(args) else 'estado'))
    sys.exit(install([a for a in args if not a.startswith('-')]))
