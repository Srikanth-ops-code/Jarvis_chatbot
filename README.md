# Jarvis_chatbot
local _chat_experience

# VEDIT JARVIS — voice assistant for laptop and phone

Say **"Hey Jarvis"** on your laptop at any time, even when no window is open, and JARVIS answers out loud.
On your phone, open the JARVIS web app, tap the orb (or turn on hands-free mode) and talk.

Answers come from **Ollama** (local, `qwen3:1.7b`) or **Gemini**, with automatic **web search**
for things like news, weather and prices.

| Part | File | What it does |
|---|---|---|
| Brain | `jarvis_core.py` | AI model, web search, safe actions (shared by everything) |
| Laptop voice | `voice_daemon.py` | Background "Hey Jarvis" listener, offline speech-to-text, spoken answers |
| Web / phone | `app.py` + `templates/` + `static/` | Chat + voice web app, installable on your phone's home screen |

Your original files are kept in `backup_original/`.

---

## 1. Install (once)

Open PowerShell in this folder:

```powershell
py -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
ollama pull qwen3:1.7b
```

The first time the voice assistant runs, it downloads the "Hey Jarvis" wake-word model and the
speech model (about 150 MB in total). After that everything voice-related works offline.

## 2. Laptop: "Hey Jarvis" in the background

Test it with a console window first, so you can see what it hears:

```powershell
python voice_daemon.py
```

Say **"Hey Jarvis"**. After the two beeps, ask your question ("what's the weather in Hyderabad?").
Once it has answered, you can ask a follow-up within 6 seconds without saying the wake word again.

**Start automatically with Windows:**

```powershell
python install_autostart.py            # voice assistant only
python install_autostart.py --server   # voice assistant + phone web app
python install_autostart.py --remove   # undo
```

- `start_jarvis.bat` starts it now with no window (`start_jarvis.bat server` also starts the phone app).
- `stop_jarvis.bat` stops it. You can also say "Jarvis, shut down".
- Log file: `%USERPROFILE%\.vedit_jarvis\voice.log`

Example commands: "open Chrome", "open VS Code", "play arijit singh songs on YouTube",
"search for flight prices to Delhi", "what's on my desktop", "create a note called ideas.txt saying buy milk".
Actions that write files always ask "Should I…?" first. Answer "yes" or "no".

### Voice settings: `voice_config.json`

| Setting | Meaning |
|---|---|
| `wake_mode` | `openwakeword` (say "Hey Jarvis") or `whisper` (say just "Jarvis"; uses more CPU) |
| `wake_threshold` | Lower = triggers more easily (0.3–0.7) |
| `whisper_model` | `base.en` (default), `small.en` (more accurate, slower), `base` + `language` for Hindi/Telugu etc. |
| `provider` | `auto`, `ollama` or `gemini` |
| `followup_seconds` | How long it keeps listening after answering (0 = off) |
| `voice_name` | Part of a Windows voice name, e.g. `"Zira"` or `"Heera"` |
| `input_device` | Microphone number from `python voice_daemon.py --list-mics` |
| `min_speech_level` | Raise this (e.g. 600) if fans or background noise start recordings |

## 3. Phone

Phone and laptop need to be on the **same Wi-Fi**.

1. On the laptop run `python app.py --lan` (or `start_jarvis.bat server`).
   The console shows an address like `https://192.168.1.7:5000` and a **6-digit PIN**.
   If Windows Firewall asks, allow **Private networks**.
2. On the phone, open that address in **Chrome** (Android) or **Safari** (iPhone).
   You'll see a certificate warning the first time. Tap *Advanced → Proceed*: phones only allow
   the microphone on `https://` pages, so JARVIS uses its own home certificate.
3. Enter the PIN. You stay logged in for 30 days.
4. **Install it:** Android Chrome menu → *Add to Home screen*; iPhone Share → *Add to Home Screen*.
5. Tap the orb or 🎤 and speak. Turn on **Hands-free** to just say "Jarvis …" while the app is open.

**Launching it by voice on the phone:** a phone browser can't listen while it is closed, so use your
phone's own assistant to open JARVIS:
- Android: "Hey Google, open Jarvis" (after adding it to the home screen). Long-press the icon for
  the **Talk to Jarvis** shortcut, which starts listening immediately.
- iPhone: in the Shortcuts app, create *Open URL* → `https://<laptop-ip>:5000/?talk=1` and name it
  "Jarvis". Then say "Hey Siri, Jarvis".

**Away from home:** install [Tailscale](https://tailscale.com) on the laptop and the phone, and use the
laptop's Tailscale address instead. Don't open port 5000 on your router.

Actions asked for from the phone ("open Chrome") run on the **laptop**.

## Messages, typing and documents

| Say | What happens |
|---|---|
| "Send a WhatsApp message to Amma saying I reached home" | Opens Amma's chat, types the message, asks **"Should I send…?"** and sends only after you say yes |
| "Open WhatsApp, select Ravi and send see you at 6" | Same |
| "Search iPhone 15 on Amazon" / "Search Flipkart for shoes" | Opens the site's search results |
| "Open Google Docs and write a leave letter to my manager for Monday" | Opens a new Google Doc, **writes** the letter with AI, types it in |
| "Open Notepad and type buy milk and eggs" | Types exactly what you said |
| "Type hello how are you" | Types into whatever window is in front |
| "Press enter" / "Press control S" | Presses that key (a safe list of keys only) |

**WhatsApp tips:**
- Needs **WhatsApp Desktop** installed and logged in on the laptop.
- For people you message often, add their number to `contacts.json` (`"amma": "+91 98xxxxxxxx"`).
  JARVIS then opens exactly the right chat. Anyone not listed is found with WhatsApp's search, so check the
  chat on screen before you say yes.
- On the **phone**, WhatsApp opens with the message typed in; tap **Send** yourself.

Typing works on the laptop only (a phone browser can't type into other apps).

## Speed (quick replies)

JARVIS answers in three ways, fastest first:
1. **Instant** (no AI): time, date, "open Chrome", "play … on YouTube", "search for …".
2. **Streaming**: questions are spoken sentence by sentence while the AI is still writing,
   so you hear the first words in about a second instead of waiting for the whole answer.
3. **Planner**: file tasks ("create a note…", "what's on my desktop") use the full planner. This is slower but can do actions.

Tips:
- Web search adds 1–2 seconds and only runs for questions about news, weather, prices and so on.
  Set Web search to *Off* in Settings for pure speed.
- A **Gemini key** (free from Google AI Studio) is usually faster than a local model on a laptop without
  an NVIDIA graphics card. Ollama stays as the offline backup.
- Voice log with timings: `%USERPROFILE%\.vedit_jarvis\voice.log` (look for `timing:` lines).
  In the web app, each answer shows how long it took.

## Security notes

- Requests from the laptop itself are trusted. Every other device needs the PIN
  (`%USERPROFILE%\.vedit_jarvis\access_pin.txt`; delete the file to generate a new one).
  10 wrong PINs block that device until restart.
- The Gemini key can only be changed from the laptop and is stored encrypted in `~/.vedit_jarvis`.
- JARVIS can only open the apps and sites on its allowlist and only touches Desktop, Documents and Downloads.
  It never runs shell commands or deletes files.
- Set the environment variable `JARVIS_CONFIRM_ALL=1` if you want a yes/no for every action, including opening apps.

