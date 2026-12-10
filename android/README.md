# JARVIS Android app

A small Android app that shows your online JARVIS and lets it open **any app on your phone**:
calls, messages, calendar, mail, contacts, calculator, settings, clock, gallery, camera,
WhatsApp, YouTube, Instagram, PhonePe, and any other app by its name.
It uses your phone's own speech recognition and voice.

## Install on your phone

**Easiest - JARVIS Lite (installs straight from the phone):**
https://github.com/Srikanth-ops-code/Jarvis_chatbot/releases/download/android-latest/JARVIS-lite.apk
Everything except WhatsApp auto-send and reading messages aloud.

**Full JARVIS:** Play Protect blocks installing it from a browser, so install it from a laptop with
`install_over_wifi.bat` (Wireless debugging, no cable) or `install_jarvis_on_phone.bat` (USB).

**If the phone says the app "can request access to sensitive data" and blocks it:** that's Play Protect's
fraud protection, which blocks apps downloaded in a browser if they use accessibility or notification access.
Install from your laptop over USB instead: run `install_jarvis_on_phone.bat` (steps are at the top of the file).

Otherwise:
1. On the phone, open:
   https://github.com/Srikanth-ops-code/Jarvis_chatbot/releases/download/android-latest/JARVIS.apk
2. Open the downloaded `JARVIS.apk`. If asked, allow **Install unknown apps** for your browser.
3. Tap **Install**, then **Open**.
4. Allow the **microphone**.
5. Enter your JARVIS address (the `.onrender.com` link from Render) and tap **Connect**.
6. Enter your PIN.

Say "Hey Google, open JARVIS" to start it hands-free; it starts listening as soon as it opens.

## Updates
Every change pushed to `android/` builds a new APK at the same link.
Install it over the old app; your settings stay.

## How it's built
GitHub Actions (`.github/workflows/android.yml`) builds and signs the APK.
The signing key is made from the `JARVIS_SIGNING_SEED` repository secret, so it is never stored in this repository.
