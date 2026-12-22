#!/usr/bin/env bash
cd "$(dirname "$0")"
python3 -m pip install -U --quiet "yt-dlp[default]" imageio-ffmpeg || echo "[aviso] no se pudo actualizar"
python3 install_host.py "$@"
command -v deno >/dev/null || command -v node >/dev/null || command -v bun >/dev/null || \
  echo "Aviso: instalá Deno o Node para que YouTube funcione (https://deno.com)"
echo "Listo. Reiniciá el navegador."
