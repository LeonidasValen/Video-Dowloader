@echo off
chcp 65001 >nul
cd /d "%~dp0"
python install_host.py --test
echo.
pause
