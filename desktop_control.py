"""
VEDIT JARVIS - typing and window control on the Windows laptop.

Lets JARVIS type what you say into any app (WhatsApp, Notepad, Word, Google Docs,
a website's search box...), press keys, and bring windows to the front.
Uses only Windows' own SendInput API - no extra packages.
"""
import os, re, json, time, ctypes, platform, subprocess, webbrowser, urllib.parse
from pathlib import Path

IS_WINDOWS = platform.system() == "Windows"
BASE_DIR = Path(__file__).resolve().parent
CONTACTS_FILE = BASE_DIR / "contacts.json"

if IS_WINDOWS:
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    ULONG_PTR = ctypes.c_size_t

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD), ("wParamH", wintypes.WORD)]

    class _INPUTUNION(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT), ("hi", HARDWAREINPUT)]

    class INPUT(ctypes.Structure):
        _anonymous_ = ("u",)
        _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]

    user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
    user32.SendInput.restype = wintypes.UINT
    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

INPUT_KEYBOARD, KEYUP, UNICODE, EXTENDED = 1, 0x0002, 0x0004, 0x0001

VK = {"ctrl": 0x11, "control": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B, "windows": 0x5B,
      "enter": 0x0D, "return": 0x0D, "tab": 0x09, "esc": 0x1B, "escape": 0x1B, "backspace": 0x08,
      "delete": 0x2E, "del": 0x2E, "space": 0x20, "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
      "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22,
      **{f"f{i}": 0x6F + i for i in range(1, 13)}}
EXTENDED_KEYS = {0x26, 0x28, 0x25, 0x27, 0x24, 0x23, 0x21, 0x22, 0x2E}

# Keys and shortcuts JARVIS may press when asked ("press enter", "press control s").
ALLOWED_KEYS = {"enter", "escape", "tab", "backspace", "delete", "space", "up", "down", "left", "right",
                "home", "end", "pageup", "pagedown", "ctrl+s", "ctrl+z", "ctrl+y", "ctrl+a", "ctrl+c",
                "ctrl+v", "ctrl+x", "ctrl+f", "ctrl+n", "ctrl+t", "ctrl+w", "ctrl+b", "ctrl+i", "ctrl+u",
                "ctrl+p", "ctrl+enter", "shift+enter", "alt+tab", "f5", "f11", "win+d"}


def _need_windows():
    if not IS_WINDOWS:
        raise RuntimeError("Typing into apps works only on the Windows laptop.")


def _ki(vk=0, scan=0, flags=0):
    inp = INPUT(type=INPUT_KEYBOARD)
    inp.ki = KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=0)
    return inp


def _send(inputs):
    if not inputs:
        return
    arr = (INPUT * len(inputs))(*inputs)
    sent = user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT))
    if sent != len(inputs):
        raise RuntimeError("Windows blocked the key presses (is an admin window in front?).")


def normalize_keys(spoken):
    """'control s' / 'Ctrl + S' / 'hit enter' -> 'ctrl+s' / 'enter'."""
    k = str(spoken).lower().strip(" .!")
    k = re.sub(r"^(the\s+)?", "", k)
    k = re.sub(r"\s*(key|button)$", "", k)
    k = k.replace("control", "ctrl").replace("escape", "esc").replace("page up", "pageup") \
         .replace("page down", "pagedown").replace("return", "enter")
    k = re.sub(r"\s*(\+|plus|and)\s*", "+", k)
    k = re.sub(r"\s+", "+", k)
    return k.replace("esc", "escape") if k == "esc" else k


def press(keys):
    """Press a key or shortcut such as 'enter' or 'ctrl+s'."""
    _need_windows()
    parts = [p for p in normalize_keys(keys).split("+") if p]
    codes = []
    for p in parts:
        if p in VK:
            codes.append(VK[p])
        elif len(p) == 1 and p.isalnum():
            codes.append(ord(p.upper()))
        else:
            raise ValueError(f"I don't know the key '{p}'.")
    down = [_ki(c, flags=EXTENDED if c in EXTENDED_KEYS else 0) for c in codes]
    up = [_ki(c, flags=KEYUP | (EXTENDED if c in EXTENDED_KEYS else 0)) for c in reversed(codes)]
    _send(down + up)
    time.sleep(0.05)


def type_text(text, chunk=150):
    """Types text into whatever box has focus. Any language and emoji work."""
    _need_windows()
    text = str(text).replace("\r\n", "\n")
    for line_no, line in enumerate(text.split("\n")):
        if line_no:
            press("shift+enter")  # new line without "sending" in chat apps
        units = line.encode("utf-16-le")
        codes = [int.from_bytes(units[i:i + 2], "little") for i in range(0, len(units), 2)]
        for i in range(0, len(codes), chunk):
            batch = []
            for c in codes[i:i + chunk]:
                batch += [_ki(scan=c, flags=UNICODE), _ki(scan=c, flags=UNICODE | KEYUP)]
            _send(batch)
            time.sleep(0.02)


# ---------------------------------------------------------------- windows
def list_windows():
    _need_windows()
    found = []

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            n = user32.GetWindowTextLengthW(hwnd)
            if n:
                buf = ctypes.create_unicode_buffer(n + 1)
                user32.GetWindowTextW(hwnd, buf, n + 1)
                found.append((hwnd, buf.value))
        return True
    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return found


def find_window(match):
    """match: exact title, or a function(title) -> bool."""
    test = match if callable(match) else (lambda t: t == match)
    for hwnd, title in list_windows():
        if test(title):
            return hwnd
    return None


def focus(hwnd):
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)  # restore if minimised
    # Windows only lets the active app change focus; a quick Alt tap gets around that.
    _send([_ki(VK["alt"]), _ki(VK["alt"], flags=KEYUP)])
    user32.SetForegroundWindow(hwnd)
    time.sleep(0.25)
    return user32.GetForegroundWindow() == hwnd


def wait_for_window(match, timeout=12.0):
    end = time.time() + timeout
    while time.time() < end:
        hwnd = find_window(match)
        if hwnd:
            return hwnd
        time.sleep(0.3)
    return None


def foreground_title():
    hwnd = user32.GetForegroundWindow()
    n = user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(hwnd, buf, n + 1)
    return buf.value


# ---------------------------------------------------------------- WhatsApp
def load_contacts():
    """
    contacts.json: {"amma": "+91 98765 43210", "ravi": "919876543210"}
    In the cloud, put the same JSON in the JARVIS_CONTACTS environment variable instead
    (so phone numbers never go into GitHub).
    """
    data = {}
    for source in (lambda: CONTACTS_FILE.read_text(encoding="utf-8"),
                   lambda: os.environ.get("JARVIS_CONTACTS", "")):
        try:
            data.update(json.loads(source() or "{}"))
        except Exception:
            pass
    return {str(k).lower().strip(): str(v) for k, v in data.items() if not str(k).startswith("_") and v}


def contact_number(name):
    """Phone number (digits only, with country code) for a saved contact, or None."""
    import difflib
    contacts = load_contacts()
    key = str(name).lower().strip()
    if key not in contacts:
        close = difflib.get_close_matches(key, list(contacts), n=1, cutoff=0.8)
        if not close:
            return None
        key = close[0]
    digits = re.sub(r"\D", "", contacts[key])
    if len(digits) == 10:  # Indian mobile number without country code
        digits = "91" + digits
    return digits or None


def whatsapp_phone_link(name, message):
    """For the phone: opens WhatsApp with the message ready (you tap Send)."""
    number = contact_number(name)
    text = urllib.parse.quote(message)
    return f"https://wa.me/{number}?text={text}" if number else f"https://wa.me/?text={text}"


def _is_whatsapp(title):
    return title.strip() == "WhatsApp" or title.startswith("WhatsApp") and "Chrome" not in title \
        and "Edge" not in title and "Firefox" not in title


def whatsapp_draft(name, message):
    """
    Opens the chat with `name` in WhatsApp Desktop and types `message` WITHOUT sending.
    Returns a description of what is on screen. Sending is a separate, confirmed step.
    """
    _need_windows()
    number = contact_number(name)
    if number:
        # Exact chat from contacts.json, message pre-filled by WhatsApp itself.
        os.startfile(f"whatsapp://send?phone={number}&text={urllib.parse.quote(message)}")
        hwnd = wait_for_window(_is_whatsapp, 15)
        if not hwnd:
            raise RuntimeError("WhatsApp didn't open. Is WhatsApp Desktop installed and logged in?")
        time.sleep(2.5)
        focus(hwnd)
        return f"Message to {name} is ready in WhatsApp."
    # Not in contacts.json: search for the chat by name.
    os.startfile("whatsapp:")
    hwnd = wait_for_window(_is_whatsapp, 15)
    if not hwnd:
        raise RuntimeError("WhatsApp didn't open. Is WhatsApp Desktop installed and logged in?")
    time.sleep(2.0)
    focus(hwnd)
    press("escape")
    press("ctrl+f")
    time.sleep(0.6)
    press("ctrl+a")
    type_text(name)
    time.sleep(1.8)          # let the search results appear
    press("enter")           # open the top result
    time.sleep(1.5)
    type_text(message)
    return f"I searched WhatsApp for {name} and typed the message. Please check it's the right chat."


def whatsapp_send():
    """Presses Enter in WhatsApp to send the message typed by whatsapp_draft."""
    _need_windows()
    hwnd = find_window(_is_whatsapp)
    if not hwnd:
        raise RuntimeError("WhatsApp isn't open any more, so nothing was sent.")
    if not focus(hwnd) and not _is_whatsapp(foreground_title()):
        raise RuntimeError("I couldn't bring WhatsApp to the front, so nothing was sent. Press Enter in WhatsApp yourself.")
    press("enter")
    return "Sent."


# ---------------------------------------------------------------- documents
DOC_TARGETS = {
    "notepad": "notepad", "note pad": "notepad", "text file": "notepad",
    "word": "word", "microsoft word": "word", "ms word": "word", "word document": "word",
    "google docs": "gdocs", "google doc": "gdocs", "docs": "gdocs", "doc": "gdocs",
    "google document": "gdocs", "document": "gdocs", "new document": "gdocs",
}


def doc_target(name):
    key = re.sub(r"^(a|an|the|my|new)\s+", "", str(name).lower().strip())
    key = re.sub(r"^(new|blank)\s+", "", key)
    return DOC_TARGETS.get(key)


def write_document(target, text):
    """Opens a new Notepad / Word / Google Docs document and types the text into it."""
    _need_windows()
    kind = doc_target(target) or "notepad"
    if kind == "notepad":
        subprocess.Popen(["notepad.exe"])
        hwnd = wait_for_window(lambda t: t.endswith("Notepad") or "Notepad" in t, 10)
        wait = 0.8
    elif kind == "word":
        subprocess.Popen(["cmd.exe", "/c", "start", "", "winword", "/w"],
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        hwnd = wait_for_window(lambda t: t.endswith(" - Word") or t == "Word", 25)
        wait = 2.5
    else:
        webbrowser.open("https://docs.new")
        hwnd = wait_for_window(lambda t: "Google Docs" in t, 25)
        wait = 3.0
    if not hwnd:
        raise RuntimeError("The document didn't open in time. If Google Docs asks you to sign in, sign in once and try again.")
    time.sleep(wait)
    focus(hwnd)
    type_text(text)
    return {"notepad": "Typed it in Notepad.", "word": "Typed it in Word.", "gdocs": "Typed it in Google Docs."}[kind]
