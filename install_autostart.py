"""
Make VEDIT JARVIS start automatically when you log in to Windows.

  python install_autostart.py            -> voice assistant only ("Hey Jarvis")
  python install_autostart.py --server   -> voice assistant + web app for your phone
  python install_autostart.py --remove   -> stop starting automatically

It puts a small hidden launcher (VEDIT_JARVIS.vbs) in your Startup folder.
Nothing opens on screen; logs go to %USERPROFILE%\\.vedit_jarvis\\voice.log
"""
import os, sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
STARTUP = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
LAUNCHER = STARTUP / "VEDIT_JARVIS.vbs"


def pythonw():
    venv = BASE / "venv" / "Scripts" / "pythonw.exe"
    if venv.exists():
        return venv
    exe = Path(sys.executable)
    candidate = exe.with_name("pythonw.exe")
    return candidate if candidate.exists() else exe


def main():
    if os.name != "nt":
        sys.exit("Autostart setup is for Windows.")
    if "--remove" in sys.argv:
        LAUNCHER.unlink(missing_ok=True)
        print("Removed. JARVIS will no longer start with Windows.")
        return
    py = pythonw()
    lines = ['Set sh = CreateObject("WScript.Shell")',
             f'sh.CurrentDirectory = "{BASE}"',
             f'sh.Run """{py}"" ""{BASE / "voice_daemon.py"}""", 0, False']
    if "--server" in sys.argv:
        lines.append(f'sh.Run """{py}"" ""{BASE / "app.py"}"" --lan", 0, False')
    STARTUP.mkdir(parents=True, exist_ok=True)
    LAUNCHER.write_text("\r\n".join(lines) + "\r\n", encoding="utf-8")
    print(f"Installed: {LAUNCHER}")
    print("JARVIS will start every time you log in. To start it now, double-click start_jarvis.bat")


if __name__ == "__main__":
    main()
