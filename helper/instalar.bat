@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Video Grabber - instalacion

where python >nul 2>nul
if errorlevel 1 goto nopython

echo [1/3] Instalando yt-dlp y ffmpeg...
python -m pip install -U --quiet "yt-dlp[default]" imageio-ffmpeg
if errorlevel 1 echo [aviso] No se pudo actualizar, se usa lo que ya este instalado.

echo [2/3] Registrando el ayudante en el navegador...
python install_host.py %*
if errorlevel 1 goto fallo

echo [3/3] Motor JavaScript para YouTube...
where deno >nul 2>nul
if not errorlevel 1 goto listo
where node >nul 2>nul
if not errorlevel 1 goto listo
where bun >nul 2>nul
if not errorlevel 1 goto listo
choice /c SN /m "No hay Deno/Node/Bun (YouTube lo necesita). Instalar Deno ahora con winget"
if errorlevel 2 goto listo
winget install -e --id DenoLand.Deno

:listo
echo.
echo ==================================================
echo  Listo. Reinicia el navegador (cerralo del todo y
echo  volvelo a abrir). Desde ahora el ayudante se inicia
echo  solo al abrir la extension y se cierra solo.
echo  Ya no necesitas dejar ninguna ventana abierta.
echo ==================================================
pause
exit /b

:fallo
echo Fallo el registro del ayudante.
pause
exit /b 1

:nopython
echo Python no esta instalado.
echo Bajalo de https://www.python.org/downloads/ y marca "Add python.exe to PATH".
pause
