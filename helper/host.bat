@echo off
setlocal
set "VG=%~dp0"
set "LOGF=nul"
if exist "%VG%logs.on" set "LOGF=%VG%host_launch.log"
echo [%date% %time%] host.bat args=%* >> "%LOGF%"
if not exist "C:\Python315\python.exe" goto trypath
"C:\Python315\python.exe" "%VG%host.py" %* 2>> "%LOGF%"
goto fin
:trypath
python "%VG%host.py" %* 2>> "%LOGF%"
:fin
echo [%date% %time%] host.bat fin codigo=%errorlevel% >> "%LOGF%"
