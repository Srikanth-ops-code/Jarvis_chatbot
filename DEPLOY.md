# Put JARVIS online (free) and install it as a phone app

You'll end up with:
- **JARVIS Cloud**: your own web address (like `https://vedit-jarvis.onrender.com`) that works on any phone or
  laptop, anywhere, 24/7, using your Gemini key.
- **JARVIS app on your Samsung**: an installable Android app made from that address.
- **Laptop JARVIS** keeps working exactly as before ("Hey Jarvis", opening laptop apps, typing, WhatsApp Desktop).
  The two are independent.

Time needed: about 20 minutes. Cost: ₹0.

---

## Step 1 — Upload the code to GitHub

1. Go to https://github.com/new
   - Repository name: `vedit-jarvis`
   - Choose **Private** (recommended).
   - Click **Create repository**.
2. On the new repository page, click **"uploading an existing file"**.
3. Open the folder `vedit_jarvis_flask\github_upload` on your laptop. Select **everything inside it**
   (Ctrl+A) and drag it into the GitHub page. Folders `static` and `templates` must be included.
4. Click **Commit changes**.

> The upload folder has no personal data: no `contacts.json`, no keys, no `venv`.
> Your Gemini key, PIN and contacts go into Render's settings (Step 2), never into GitHub.

## Step 2 — Deploy on Render

1. Go to https://render.com and **Sign up with GitHub** (no credit card needed).
2. Click **New +** → **Blueprint**.
3. Connect your GitHub account if asked, then pick the **vedit-jarvis** repository. Render finds the
   `render.yaml` file and sets everything up automatically.
4. Render asks for three values:
   | Name | What to put |
   |---|---|
   | `GEMINI_API_KEY` | Your Gemini key (from https://aistudio.google.com/apikey) |
   | `JARVIS_PIN` | A PIN you choose, **at least 6 digits**. Anyone with your link needs it. |
   | `JARVIS_CONTACTS` | Optional, for WhatsApp, e.g. `{"amma": "+91 98xxxxxxxx", "ravi": "+91 91xxxxxxxx"}` |
5. Click **Apply**. The first build takes 3–5 minutes.
6. When it says **Live**, open the address shown at the top (ends with `.onrender.com`).
   Enter your PIN, then tap the orb and talk.

**Free plan notes:**
- After 15 minutes with nobody using it, Render puts JARVIS to sleep. The next time you open it, the first
  load takes about a minute, then it's fast again.
- To change the PIN or key later: Render dashboard → vedit-jarvis → **Environment**.
- To update JARVIS later: upload the changed files to GitHub again. Render redeploys by itself.

## Step 3 — Make it an Android app

1. Go to https://www.pwabuilder.com
2. Paste your Render address and click **Start**. If it's asleep, wait a minute and try again.
3. Click **Package for stores** → **Android** → **Generate package**. The defaults are fine.
4. Download the zip and copy the **`.apk`** file from it to your phone (WhatsApp it to yourself, USB or Google Drive).
5. On the phone, open the `.apk` and allow **Install unknown apps** when asked. Then install it.
6. Open **JARVIS** from your app drawer, enter your PIN and allow the microphone.

**Optional: hide the address bar at the top of the app**
1. In the PWABuilder zip, open `assetlinks.json` with Notepad and copy everything in it.
2. Render → vedit-jarvis → **Environment** → **Add** `ASSETLINKS_JSON` → paste → **Save**.
3. After the redeploy, reopen the app. The address bar is gone.

## What works where

| Command | Laptop JARVIS | Cloud / phone app |
|---|---|---|
| Questions, news, weather (with web search) | ✅ | ✅ |
| "Play kesariya" | ✅ plays on laptop | ✅ plays on phone |
| "Open WhatsApp / Instagram / camera / PhonePe…" | ✅ laptop apps | ✅ phone apps |
| "Search iPhone on Amazon" | ✅ | ✅ |
| "Send a WhatsApp message to Amma saying…" | ✅ sends after your "yes" | ✅ opens it ready, you tap Send |
| "Open Google Docs and write a leave letter…" | ✅ types it in | ✅ writes it, copies it, opens Docs; you paste |
| "Type…", "Press enter", open Word / VS Code | ✅ | ❌ laptop only |
| "Hey Jarvis" while the app is closed | ✅ | ❌ (phone apps can't listen in the background) |

If an app doesn't open by itself on the phone, tap the **Open ↗** button under JARVIS's reply.
Some phones only let apps open other apps after a tap.
