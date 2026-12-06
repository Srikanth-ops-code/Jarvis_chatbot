@echo off
REM Stops the background JARVIS voice assistant and web app.
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'voice_daemon\.py|vedit_jarvis_flask.*app\.py' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo JARVIS stopped.
timeout /t 2 >nul
