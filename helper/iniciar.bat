@echo off
rem Modo manual (solo para diagnostico): deja el ayudante abierto en esta ventana y NO se cierra solo.
chcp 65001 >nul
cd /d "%~dp0"
title Video Grabber - ayudante (manual)
python -m pip install -U --quiet "yt-dlp[default]" imageio-ffmpeg
python server.py --keep
pause
