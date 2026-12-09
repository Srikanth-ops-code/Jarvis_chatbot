@echo off
REM ------------------------------------------------------------------
REM  Installs (or updates) the JARVIS app on your Android phone over USB.
REM  Installing over USB is not blocked by Play Protect's
REM  "internet sideloading" protection, which blocks browser downloads.
REM
REM  Before running:
REM   1. Phone: Settings > About phone > Software information >
REM      tap "Build number" 7 times (turns on Developer options).
REM   2. Phone: Settings > Developer options > turn on "USB debugging".
REM   3. Samsung: Settings > Security and privacy > Auto Blocker > Off
REM      (it blocks USB installs while on; you can turn it back on after).
REM   4. Connect the phone to this laptop with a USB cable.
REM ------------------------------------------------------------------
setlocal
cd /d "%~dp0"
set "ADB=%~dp0platform-tools\adb.exe"

if not exist "%ADB%" (
  echo Downloading Android platform tools from Google ^(about 7 MB^)...
  powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' -OutFile 'platform-tools.zip'; Expand-Archive -Force 'platform-tools.zip' '.'; Remove-Item 'platform-tools.zip'"
  if not exist "%ADB%" (
    echo Could not download the platform tools. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo Downloading the latest JARVIS app...
powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://github.com/Srikanth-ops-code/Jarvis_chatbot/releases/download/android-latest/JARVIS.apk' -OutFile 'JARVIS.apk'"
if not exist "JARVIS.apk" (
  echo Could not download JARVIS.apk. Check your internet connection and try again.
  pause
  exit /b 1
)

"%ADB%" start-server >nul 2>&1
echo.
echo Connect your phone with a USB cable.
echo If the phone asks "Allow USB debugging?", tick "Always allow" and tap Allow.
"%ADB%" wait-for-device

echo Installing JARVIS on your phone...
"%ADB%" install -r "JARVIS.apk"
if errorlevel 1 (
  echo.
  echo The install did not finish. Read the message above:
  echo  - INSTALL_FAILED_UPDATE_INCOMPATIBLE: uninstall JARVIS on the phone, then run this again.
  echo  - "unauthorized": tap Allow on the phone's USB debugging prompt, then run this again.
  echo  - Blocked by Auto Blocker: turn Auto Blocker off ^(step 3 at the top of this file^).
) else (
  echo.
  echo Done! JARVIS is installed. You can unplug the phone.
  echo You can turn USB debugging and Auto Blocker back to how they were.
)
pause
