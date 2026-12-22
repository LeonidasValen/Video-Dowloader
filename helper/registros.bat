@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%1"=="" goto menu
python install_host.py --logs %1
goto fin
:menu
python install_host.py --logs estado
echo.
echo Uso:  registros.bat on   (activar)    registros.bat off   (desactivar)
:fin
echo.
pause
