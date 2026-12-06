@echo off
REM Starts the "Hey Jarvis" voice assistant in the background (no window).
REM Add  server  as an argument to also start the web app for your phone:  start_jarvis.bat server
cd /d "%~dp0"
set PYW=venv\Scripts\pythonw.exe
if not exist "%PYW%" set PYW=pythonw
start "" "%PYW%" voice_daemon.py
if /i "%1"=="server" start "" "%PYW%" app.py --lan
echo JARVIS voice assistant started. Say "Hey Jarvis".
echo Log file: %USERPROFILE%\.vedit_jarvis\voice.log
timeout /t 3 >nul
