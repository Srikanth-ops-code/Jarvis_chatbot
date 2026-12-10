@echo off
REM Installs the FULL JARVIS app on your phone over Wi-Fi (no USB cable).
REM Phone and laptop must be on the same Wi-Fi. A log is written to install_log.txt.
setlocal EnableDelayedExpansion
cd /d "%~dp0"
set "ADB=%~dp0platform-tools\adb.exe"
set "LOG=%~dp0install_log.txt"
echo JARVIS Wi-Fi install - %date% %time% > "%LOG%"

echo ================= JARVIS - install over Wi-Fi =================
echo On your phone:
echo  1. Settings ^> Developer options ^> Wireless debugging ^> turn ON
echo  2. Tap "Wireless debugging" (the words) to open it.
echo  3. Tap "Pair device with pairing code".
echo     The phone shows a 6-digit code and an address like 192.168.1.5:41234
echo ===============================================================
echo.
set /p PAIRADDR=Type the PAIRING address shown under the code (e.g. 192.168.1.5:41234):
set /p PAIRCODE=Type the 6-digit pairing code:
"%ADB%" pair %PAIRADDR% %PAIRCODE% >> "%LOG%" 2>&1
findstr /i "Successfully" "%LOG%" >nul
if errorlevel 1 (
  echo.
  echo Pairing did not work. Check the address and code ^(they change each time^) and try again.
  goto end
)
echo Paired!
echo.
echo Now look at the main Wireless debugging screen on the phone (go back one step).
echo It shows "IP address ^& Port", for example 192.168.1.5:37555 - this is a DIFFERENT port.
set /p CONNADDR=Type that IP address and port:
"%ADB%" connect %CONNADDR% >> "%LOG%" 2>&1
"%ADB%" devices -l >> "%LOG%" 2>&1
"%ADB%" devices | findstr /r /c:"	device$" >nul
if errorlevel 1 (
  echo Could not connect to the phone. Check the IP address and port and try again.
  goto end
)
echo Connected. Installing JARVIS...
"%ADB%" -s %CONNADDR% install -r "JARVIS.apk" >> "%LOG%" 2>&1
if errorlevel 1 (
  echo.
  echo The install did not finish. Last lines of the log:
  powershell -NoProfile -Command "Get-Content '%LOG%' -Tail 4"
) else (
  echo.
  echo Done! The full JARVIS is installed. You can turn Wireless debugging off again.
  echo Done. >> "%LOG%"
)
"%ADB%" disconnect >nul 2>&1

:end
echo.
echo (Log saved to install_log.txt)
pause
