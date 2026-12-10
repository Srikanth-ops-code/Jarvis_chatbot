// VEDIT JARVIS web app: chat + voice (laptop and phone).
const $ = id => document.getElementById(id);
let history = [], pendingActions = [], busy = false, isLaptop = false;

// ---------------------------------------------------------------- settings memory
const PREFS_KEY = "jarvisPrefs";
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    for (const id of ["provider", "web", "lang", "pause"]) if (p[id]) $(id).value = p[id];
    if (typeof p.speakReplies === "boolean") $("speakReplies").checked = p.speakReplies;
  } catch {}
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      provider: $("provider").value, web: $("web").value, lang: $("lang").value, pause: $("pause").value,
      speakReplies: $("speakReplies").checked }));
  } catch {}
}
["provider", "web", "lang", "pause", "speakReplies"].forEach(id => $(id).addEventListener("change", savePrefs));

// ---------------------------------------------------------------- UI helpers
function addMessage(role, text) {
  const el = document.createElement("div"); el.className = "message " + role;
  const label = document.createElement("b"); label.textContent = role === "assistant" ? "JARVIS" : "YOU";
  const body = document.createElement("div"); body.textContent = text;
  el.append(label, body); $("messages").append(el); $("messages").scrollTop = $("messages").scrollHeight;
  return el;
}
function addSources(el, sources) {
  if (!sources || !sources.length) return;
  const box = document.createElement("div"); box.className = "sources";
  sources.slice(0, 4).forEach(s => {
    const a = document.createElement("a"); a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.textContent = s.title; box.append(a);
  });
  el.append(box);
}
function setState(state, caption) {
  // state: idle | wake | listening | thinking | speaking
  document.body.dataset.state = state;
  const defaults = {
    idle: $("handsFree").checked ? "SAY “JARVIS”…" : "TAP THE ORB AND SPEAK",
    wake: "SAY “JARVIS”…", listening: "LISTENING…", thinking: "THINKING…", speaking: "SPEAKING…" };
  $("orbCaption").textContent = caption || defaults[state] || "";
}
function chime(freq = 880) {
  try {
    const ctx = chime.ctx || (chime.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.2);
  } catch {}
}

// ---------------------------------------------------------------- API
async function api(path, body) {
  const opts = body === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, { credentials: "same-origin", ...opts });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && d.needPin) { showPin(); throw Error("PIN required"); }
  if (!r.ok) throw Error(d.error || `Request failed (${r.status})`);
  return d;
}

async function refreshStatus() {
  try {
    const d = await api("/api/status");
    if (d.needPin) return showPin();
    isLaptop = !!d.isLaptop;
    if (d.cloud) document.querySelector("footer").textContent = "JARVIS cloud · links and apps open on this device.";
    $("keyRow").classList.toggle("hidden", !isLaptop);
    if (d.cloud) {
      // Online version: there is no Ollama here (it only runs on the laptop).
      $("statusDot").className = d.geminiConfigured ? "good" : "bad";
      $("statusText").textContent = d.geminiConfigured ? "Online · Gemini ready" : "Online · Gemini key missing";
      return;
    }
    const good = d.local.running || d.geminiConfigured;
    $("statusDot").className = good ? "good" : "bad";
    $("statusText").textContent =
      `Laptop · Ollama: ${d.local.running ? (d.local.modelInstalled ? "ready" : "model missing") : "off"} · ` +
      `Gemini: ${d.geminiConfigured ? "on" : "off"}`;
  } catch (e) { if (e.message !== "PIN required") $("statusText").textContent = "Server unavailable"; }
}

// ---------------------------------------------------------------- PIN (phones)
function showPin() { $("pinOverlay").classList.remove("hidden"); setTimeout(() => $("pin").focus(), 50); }
$("pinForm").onsubmit = async e => {
  e.preventDefault(); $("pinError").textContent = "";
  try {
    await api("/api/login", { pin: $("pin").value.trim() });
    $("pinOverlay").classList.add("hidden"); $("pin").value = ""; refreshStatus();
  } catch (err) { $("pinError").textContent = err.message; }
};

$("saveKey").onclick = async () => {
  try {
    const d = await api("/api/key", { key: $("geminiKey").value });
    $("geminiKey").value = "";
    alert(d.configured ? "Gemini key saved securely on this computer." : "Gemini key cleared.");
    refreshStatus();
  } catch (e) { alert(e.message); }
};

// ---------------------------------------------------------------- text to speech
let voicesReady = false;
function pickVoice(lang) {
  const voices = speechSynthesis.getVoices();
  return voices.find(v => v.lang === lang) || voices.find(v => v.lang.startsWith(lang.slice(0, 2))) || null;
}
function speak(text) {
  return new Promise(resolve => {
    if (!$("speakReplies").checked || !("speechSynthesis" in window) || !text) return resolve();
    const clean = text.replace(/https?:\/\/\S+/g, "").replace(/[*_#`>|]/g, "").slice(0, 1500);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = $("lang").value; const v = pickVoice(u.lang); if (v) u.voice = v;
    u.rate = 1.05;
    u.onend = u.onerror = () => resolve();
    setState("speaking"); speechSynthesis.speak(u);
    // Safety net: some mobile browsers never fire onend.
    setTimeout(resolve, 2000 + clean.length * 90);
  });
}
function unlockSpeech() {
  // iOS only allows speech after a tap; speaking an empty utterance unlocks it.
  if (voicesReady || !("speechSynthesis" in window)) return;
  voicesReady = true; const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u);
}

// ---------------------------------------------------------------- speech to text
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let wakeRec = null, wakeWanted = false;

// Listens until you have really finished speaking:
//  - waits up to `firstWaitMs` for you to start,
//  - then keeps listening through short pauses and only stops after `pauseMs` of silence
//    (setting "Pause before I reply"), or when you tap the orb / mic again.
const IS_ANDROID = /Android/i.test(navigator.userAgent);
let activeListen = null;   // lets a tap on the orb finish listening early
function pauseSetting() { return Number($("pause").value) || 2000; }

function listenOnce({ firstWaitMs = 8000, pauseMs = pauseSetting(), maxMs = 90000, prefix = "" } = {}) {
  return new Promise((resolve, reject) => {
    if (!SR) return reject(Error("Voice input isn't supported in this browser. Use Chrome (Android/PC) or Safari (iPhone)."));
    let committed = prefix ? prefix + " " : "";  // text from finished recognition sessions
    let session = "";                               // text from the current session
    let heard = !!prefix, lastHeard = Date.now(), done = false, rec = null;
    const t0 = Date.now();
    const show = () => { $("liveText").textContent = (committed + session).trim(); };
    const finish = () => {
      if (done) return; done = true; activeListen = null; clearInterval(timer);
      if (rec) { rec.onend = null; try { rec.stop(); } catch {} }
      $("liveText").textContent = "";
      resolve((committed + session).replace(/\s+/g, " ").trim());
    };
    activeListen = finish;
    const startSession = () => {
      rec = new SR();
      rec.lang = $("lang").value; rec.interimResults = true; rec.maxAlternatives = 1;
      // Android Chrome repeats words in continuous mode, so there we restart short sessions instead.
      rec.continuous = !IS_ANDROID;
      session = "";
      rec.onresult = e => {
        let txt = "";
        for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript + " ";
        session = txt.trim(); heard = true; lastHeard = Date.now(); show();
      };
      rec.onerror = e => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          done = true; activeListen = null; clearInterval(timer);
          const err = Error(!window.__jarvisNative
            ? "Microphone permission was blocked. Allow the mic for this site and try again."
            : e.error === "service-not-allowed"
              ? "JARVIS has the microphone, but your phone's speech service (the Google app) doesn't. Tap Fix microphone, then Permissions > Microphone > Allow."
              : "JARVIS needs the microphone. Tap Fix microphone and choose Allow.");
          err.micReason = e.error;
          reject(err);
        }
      };
      rec.onend = () => {
        // The browser stopped by itself (e.g. after a breath) - keep going unless you're finished.
        committed += session ? session + " " : ""; session = "";
        if (!done) setTimeout(() => { if (!done) { try { startSession(); } catch { finish(); } } }, 60);
      };
      try { rec.start(); } catch (err) { finish(); }
    };
    const timer = setInterval(() => {
      const now = Date.now();
      if (heard && now - lastHeard > pauseMs) finish();
      else if (!heard && now - t0 > firstWaitMs) finish();
      else if (now - t0 > maxMs) finish();
    }, 150);
    setState("listening", "LISTENING… TAP TO FINISH");
    startSession();
  });
}

function micProblem(e) {
  const el = addMessage("assistant", e.message);
  if (window.__jarvisNative && e.micReason) {
    const b = document.createElement("button"); b.type = "button"; b.className = "secondary copy-btn";
    b.textContent = "Fix microphone"; b.onclick = () => window.AndroidJarvis.fixMic(e.micReason);
    el.append(b);
  }
}

// Hands-free: keep listening for the word "Jarvis" while this page is open.
function startWake() {
  if (!SR) { alert("Hands-free mode needs Chrome (Android/PC) or Safari (iPhone)."); $("handsFree").checked = false; return; }
  wakeWanted = true; if (wakeRec || busy) return;
  const rec = new SR(); wakeRec = rec;
  rec.lang = $("lang").value; rec.continuous = true; rec.interimResults = false;
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal) continue;
      const heard = e.results[i][0].transcript;
      const m = heard.match(/\b(?:hey |ok |okay |hi )?(jarvis|jervis)\b[\s,.!?]*(.*)$/i);
      if (m) {
        stopWake(false);
        onWake(m[2].trim());
        return;
      }
    }
  };
  rec.onerror = e => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      $("handsFree").checked = false; wakeWanted = false;
      const err = Error(window.__jarvisNative && e.error === "service-not-allowed"
        ? "JARVIS has the microphone, but your phone's speech service (the Google app) doesn't. Tap Fix microphone."
        : "Microphone permission was blocked." + (window.__jarvisNative ? " Tap Fix microphone." : ""));
      err.micReason = e.error; micProblem(err);
    }
  };
  rec.onend = () => { wakeRec = null; if (wakeWanted && !busy) setTimeout(startWake, 250); };
  try { rec.start(); setState("wake"); } catch { wakeRec = null; }
}
function stopWake(forever = true) {
  if (forever) wakeWanted = false;
  const r = wakeRec; wakeRec = null;
  if (r) { r.onend = null; try { r.abort(); } catch {} }
}
async function onWake(command) {
  chime(1100);
  // Keep listening after "Jarvis …" so a longer request isn't cut off at the first pause.
  try { command = await listenOnce({ firstWaitMs: command ? 1500 : 7000, prefix: command }); }
  catch (e) { micProblem(e); }
  if (command) await ask(command, true);
  else { setState("idle"); resumeWake(); }
}
function resumeWake() { if ($("handsFree").checked && !busy) { wakeWanted = true; startWake(); } else setState("idle"); }

// Screen wake lock keeps the phone awake in hands-free mode (mic stops when the screen sleeps).
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch {}
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && $("handsFree").checked) { keepAwake(true); resumeWake(); }
});

$("handsFree").onchange = () => {
  unlockSpeech();
  if ($("handsFree").checked) { startWake(); keepAwake(true); } else { stopWake(); keepAwake(false); setState("idle"); }
};

// ---------------------------------------------------------------- talk / ask
async function talk() {
  if (activeListen) { activeListen(); return; }        // tap again = "I'm done, answer now"
  if (busy) { speechSynthesis.cancel(); return; }
  unlockSpeech(); stopWake(false); chime(1100);
  try {
    const text = await listenOnce();
    if (text) await ask(text, true); else { setState("idle"); resumeWake(); }
  } catch (e) { micProblem(e); setState("idle"); }
}
$("orb").onclick = talk;
$("micBtn").onclick = talk;

// Speak sentence by sentence while the answer is still arriving.
function queueSpeak(text) {
  if (!$("speakReplies").checked || !("speechSynthesis" in window)) return;
  const clean = text.replace(/https?:\/\/\S+/g, "").replace(/[*_#`>|]/g, "").trim();
  if (!clean) return;
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = $("lang").value; const v = pickVoice(u.lang); if (v) u.voice = v;
  u.rate = 1.05; setState("speaking"); speechSynthesis.speak(u);
}
function speechDone(maxMs = 60000) {
  return new Promise(resolve => {
    if (!("speechSynthesis" in window)) return resolve();
    const t0 = Date.now();
    const tick = () => (!speechSynthesis.speaking && !speechSynthesis.pending) || Date.now() - t0 > maxMs
      ? resolve() : setTimeout(tick, 150);
    setTimeout(tick, 150);
  });
}
function takeSentences(buf, first) {
  // Returns [sentences ready to speak, remaining text]
  const out = []; let m;
  const re = /^([\s\S]{8,}?[.!?])["')\]]*\s+/;
  while ((m = buf.match(re))) { out.push(m[1]); buf = buf.slice(m[0].length); }
  if (!out.length && first && buf.length > 120 && buf.indexOf(",", 50) > 0) {
    const cut = buf.indexOf(",", 50) + 1; out.push(buf.slice(0, cut)); buf = buf.slice(cut);
  }
  return [out, buf];
}

let lastQuestion = "";
async function ask(q, viaVoice = false) {
  if (busy) return;
  lastQuestion = q; hideOpenBar();
  busy = true; stopWake(false);
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  addMessage("user", q); history.push({ role: "user", content: q });
  $("sendBtn").disabled = true; setState("thinking");
  const t0 = performance.now();
  let el = null, body = null, full = "", toSpeak = "", spokeAny = false, done = null;
  try {
    const r = await fetch("/api/stream", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q, history: history.slice(-9, -1), provider: $("provider").value,
                             web: $("web").value, voice: viaVoice || $("speakReplies").checked }) });
    if (r.status === 401) { showPin(); throw Error("PIN required"); }
    if (!r.ok || !r.body) { const d = await r.json().catch(() => ({})); throw Error(d.error || `Request failed (${r.status})`); }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let pending = "";
    while (true) {
      const { value, done: end } = await reader.read();
      if (end) break;
      pending += dec.decode(value, { stream: true });
      let nl;
      while ((nl = pending.indexOf("\n")) >= 0) {
        const raw = pending.slice(0, nl).trim(); pending = pending.slice(nl + 1);
        if (!raw) continue;
        const msg = JSON.parse(raw);
        if (msg.type === "error") throw Error(msg.error);
        if (msg.type === "text") {
          if (!el) { el = addMessage("assistant", ""); body = el.lastChild; console.log(`JARVIS first words after ${Math.round(performance.now() - t0)} ms`); }
          full += msg.text; body.textContent = full; $("messages").scrollTop = $("messages").scrollHeight;
          toSpeak += msg.text;
          const [ready, rest] = takeSentences(toSpeak, !spokeAny);
          ready.forEach(queueSpeak); if (ready.length) spokeAny = true; toSpeak = rest;
        }
        if (msg.type === "done") done = msg;
      }
    }
    if (toSpeak.trim()) queueSpeak(toSpeak);
    if (!el) el = addMessage("assistant", full || "(no answer)");
    if (done) {
      addSources(el, done.sources);
      const tag = document.createElement("small"); tag.className = "meta";
      tag.textContent = `${done.provider || ""} · ${((performance.now() - t0) / 1000).toFixed(1)}s`;
      el.append(tag);
    }
    history.push({ role: "assistant", content: full });
    await speechDone();
    await showResults(done && done.results, viaVoice);
    await handleActions((done && done.actions) || [], viaVoice);
  } catch (err) {
    addMessage("assistant", "Error: " + err.message);
    if (err.message !== "PIN required") await speak("Sorry, something went wrong.");
  } finally {
    busy = false; $("sendBtn").disabled = false; setState("idle");
    resumeWake();
  }
}

$("chatForm").onsubmit = e => {
  e.preventDefault(); unlockSpeech();
  const q = $("question").value.trim(); if (!q) return;
  $("question").value = ""; ask(q, false);
};

// ---------------------------------------------------------------- actions
// ---- Opening apps on the phone / in the browser
// Browsers only open another app straight after a tap. A voice command finishes too late for that,
// so JARVIS tries once if you tapped very recently and always shows a big "Tap to open" button.
const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
let lastGesture = 0;
["pointerdown", "keydown", "touchstart"].forEach(ev => addEventListener(ev, () => { lastGesture = Date.now(); }, true));

function targetHref(t) {
  if (IS_ANDROID) return t.android || t.scheme || t.url;
  if (IS_IOS) return t.scheme || t.url;
  // Laptop browser: real web pages, except e-mail / WhatsApp Desktop links.
  if (t.scheme && /^(mailto:|whatsapp:)/.test(t.scheme) && !t.url) return t.scheme;
  return t.url || t.scheme;
}
function openTarget(t) {
  if (window.__jarvisNative) {
    // Inside the JARVIS Android app: the phone opens it directly (any installed app).
    try { return !!window.AndroidJarvis.open(JSON.stringify(t)); } catch (e) { return false; }
  }
  if (t.device) return pickMedia(t.device);
  const href = targetHref(t);
  if (!href) return;
  if (/^https?:/.test(href) && !IS_ANDROID && !IS_IOS) {
    const w = window.open(href, "_blank");
    if (w) { try { w.opener = null; } catch {} }
    return;
  }
  location.href = href;  // app link / intent / mailto: / tel: - the phone hands it to the app
}
function showOpenBar(t) {
  // Big button: one tap always works, even when the browser blocked the automatic open.
  let bar = $("openBar");
  if (!bar) { bar = document.createElement("div"); bar.id = "openBar"; document.body.append(bar); }
  bar.replaceChildren();
  const href = t.device ? null : targetHref(t);
  const btn = document.createElement(href ? "a" : "button");
  btn.className = "open-bar-btn";
  btn.textContent = `Tap to open ${t.label || "it"} ↗`;
  if (href) {
    btn.href = href;
    if (/^https?:/.test(href) && !IS_ANDROID && !IS_IOS) { btn.target = "_blank"; btn.rel = "noopener"; }
  } else {
    btn.type = "button";
  }
  btn.addEventListener("click", e => { if (!href) { e.preventDefault(); openTarget(t); } setTimeout(hideOpenBar, 300); });
  const close = document.createElement("button"); close.type = "button"; close.className = "open-bar-close";
  close.textContent = "✕"; close.setAttribute("aria-label", "Close"); close.onclick = hideOpenBar;
  bar.append(btn, close); bar.classList.add("show");
  clearTimeout(showOpenBar.timer); showOpenBar.timer = setTimeout(hideOpenBar, 25000);
}
function hideOpenBar() { const b = $("openBar"); if (b) b.classList.remove("show"); }

// Camera and Gallery: the page asks the phone itself (no app link needed).
function pickMedia(kind) {
  const input = document.createElement("input");
  input.type = "file"; input.accept = kind === "camera" ? "image/*" : "image/*,video/*";
  if (kind === "camera") input.capture = "environment"; else input.multiple = true;
  input.onchange = () => {
    const files = [...(input.files || [])].slice(0, 6);
    if (!files.length) return;
    const el = addMessage("assistant", kind === "camera" ? "Here's your photo:" : `You picked ${files.length} item(s):`);
    const box = document.createElement("div"); box.className = "media-row";
    files.forEach(f => {
      const url = URL.createObjectURL(f);
      const m = document.createElement(f.type.startsWith("video") ? "video" : "img");
      m.src = url; if (m.tagName === "VIDEO") m.controls = true; box.append(m);
    });
    el.append(box);
  };
  input.click();
}

// ---- Messages, calls and SMS in the JARVIS Android app
const nativeWaiters = {};
window.__nativeEvent = (kind, a, b) => {
  const key = kind === "permission" ? "permission:" + a : kind;
  const w = nativeWaiters[key];
  if (w) w({ a: kind === "permission" ? b : a, b });
};
function nativeEvent(key, timeoutMs) {
  return new Promise(resolve => {
    const t = setTimeout(() => { delete nativeWaiters[key]; resolve(null); }, timeoutMs);
    nativeWaiters[key] = v => { clearTimeout(t); delete nativeWaiters[key]; resolve(v); };
  });
}
async function nativePermission(kind) {
  const N = window.AndroidJarvis;
  if (N.hasPermission(kind)) return true;
  const wait = nativeEvent("permission:" + kind, 90000);
  N.requestPermission(kind);
  const r = await wait;
  return !!(r && r.a);
}
async function say(text) { addMessage("assistant", text); await speak(text); }

// Yes / no by voice or by the buttons.
async function askYesNo(question, viaVoice) {
  const panel = confirmByPanel([{ label: question, args: {} }]);
  $("actionWhere").textContent = "Say yes or no, or tap a button.";
  await speak(question);
  let ok;
  if (viaVoice && SR) {
    const spoken = listenOnce({ firstWaitMs: 6000, pauseMs: 1200 })
      .then(t => /\b(yes|yeah|yep|yup|sure|ok(ay)?|send( it)?|call( him| her)?|do it|go ahead|haan|ha|ji)\b/i.test(t || "") ? true
             : (t ? false : null))
      .catch(() => null);
    ok = await Promise.race([panel, spoken.then(v => v === null ? panel : v)]);
  } else {
    ok = await panel;
  }
  $("actionPanel").classList.add("hidden");
  return ok;
}

// Several contacts match: "I found Ravi Kumar and Ravi Teja. Which one?"
async function chooseContact(list, viaVoice) {
  list = list.slice(0, 4);
  const names = list.map(c => c.name);
  const q = `I found ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}. Which one?`;
  const el = addMessage("assistant", q);
  let pick;
  const clicked = new Promise(resolve => {
    pick = resolve;
    list.forEach(c => {
      const b = document.createElement("button"); b.type = "button"; b.className = "secondary copy-btn";
      b.textContent = c.name; b.onclick = () => resolve(c); el.append(b);
    });
  });
  await speak(q);
  if (!(viaVoice && SR)) return clicked;
  const ordinals = ["first", "second", "third", "fourth"];
  const spoken = listenOnce({ firstWaitMs: 7000, pauseMs: 1300 }).then(t => {
    t = (t || "").toLowerCase();
    if (!t) return null;
    const o = ordinals.findIndex(w => t.includes(w));
    if (o >= 0 && list[o]) return list[o];
    let best = null, score = 0;
    list.forEach(c => {
      const sc = c.name.toLowerCase().split(/\s+/).filter(w => w.length > 1 && t.includes(w)).length;
      if (sc > score) { score = sc; best = c; }
    });
    return best;
  }).catch(() => null);
  const r = await Promise.race([clicked, spoken.then(v => v || clicked)]);
  pick(r);
  return r;
}

// Finds the person in the phone's contacts (asks for the Contacts permission the first time).
async function findPerson(n, viaVoice) {
  const N = window.AndroidJarvis;
  if (!(await nativePermission("contacts"))) {
    if (n.number) return { name: n.contact, number: n.number, message: n.message };
    await say("I need permission to read your contacts to find people. Please allow Contacts and try again.");
    return null;
  }
  const lookup = name => { try { const r = JSON.parse(N.findContact(name)); return Array.isArray(r) ? r : []; } catch (e) { return []; } };
  let contact = n.contact, message = n.message, list = [];
  if (n.split) {
    // "Ravi Kumar hii how are you": the longest start that matches a contact is the name.
    const words = n.split.split(/\s+/);
    for (let k = Math.min(3, words.length - 1); k >= 1 && !list.length; k--) {
      const found = lookup(words.slice(0, k).join(" "));
      if (found.length) { list = found; contact = words.slice(0, k).join(" "); message = words.slice(k).join(" "); }
    }
    message = (message || "").replace(/^(saying|that|message|a message|the message)\s+/i, "");
  }
  if (!list.length) list = lookup(contact);
  if (!list.length && n.number) return { name: contact, number: n.number, message };
  if (!list.length) { await say(`I couldn't find ${contact} in your contacts.`); return null; }
  const exact = list.filter(c => c.name.toLowerCase() === contact.toLowerCase());
  const person = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : await chooseContact(list, viaVoice);
  return person ? { ...person, message } : null;
}

// "Read my WhatsApp messages", "who sent me reels": reads new message notifications aloud.
async function readMessages(n) {
  const N = window.AndroidJarvis;
  const names = { whatsapp: "WhatsApp", instagram: "Instagram", telegram: "Telegram", sms: "SMS", all: "" };
  if (N.edition && N.edition() === "lite") {
    return say("Reading your messages needs the full JARVIS app. JARVIS Lite can't do that, because Play Protect only allows it when JARVIS is installed from a laptop.");
  }
  if (!N.notificationsReady()) {
    const el = addMessage("assistant", "To read your messages, turn on Notification access for JARVIS (JARVIS message reader). Then ask me again.");
    const b = document.createElement("button"); b.type = "button"; b.className = "secondary copy-btn";
    b.textContent = "Turn on message reading"; b.onclick = () => N.openNotificationAccess(); el.append(b);
    return speak("To read your messages, turn on notification access for JARVIS, then ask me again.");
  }
  let list = [];
  try { list = JSON.parse(N.readNotifications(n.app || "all", n.filter || "")); } catch (e) { list = []; }
  const appName = names[n.app] || "";
  if (!list.length) {
    return say(n.filter ? `No new ${n.filter}s${appName ? " on " + appName : ""}.` : `You have no new ${appName ? appName + " " : ""}messages.`);
  }
  const lines = list.slice(0, 8).map(m => {
    const who = m.sender && m.sender !== m.chat && m.chat ? `${m.sender} in ${m.chat}` : (m.sender || m.chat || "Someone");
    const where = n.app === "all" && names[m.app] ? ` on ${names[m.app]}` : "";
    return `${who}${where}: ${m.text}`;
  });
  const head = `You have ${list.length} new ${appName ? appName + " " : ""}message${list.length === 1 ? "" : "s"}.`;
  addMessage("assistant", head + "\n" + lines.join("\n"));
  await speak(head);
  for (const l of lines) await speak(l.replace(/:/, " says,"));
}

async function nativeComm(n, viaVoice) {
  const N = window.AndroidJarvis;
  if (n.kind === "media") {
    const r = N.playMedia(n.pkg || "", n.query, n.url || "", !!n.music);
    if (r === "playing") return say(`Playing ${n.query} on ${n.label}.`);
    if (r === "search") return say(`Here's ${n.query} on ${n.label}. Tap it to play.`);
    if (r === "web") return say(`I found ${n.query}. Tap "Watch on ${n.label}" or the top result to play it.`);
    return say(`I couldn't open ${n.label}. Is it installed?`);
  }
  if (n.kind === "read") return readMessages(n);
  if (n.kind === "alarm" || n.kind === "timer") {
    const ok = n.kind === "alarm" ? N.setAlarm(n.hour, n.minute, n.label || "") : N.setTimer(n.seconds, n.label || "");
    return say(ok ? n.say : "I couldn't reach your Clock app.");
  }
  const person = await findPerson(n, viaVoice);
  if (!person) return;
  let message = (person.message || n.message || "").trim();

  if (n.kind === "call") {
    if (!(await askYesNo(`Call ${person.name}?`, viaVoice))) return say("Okay, I won't call.");
    await nativePermission("call");
    const r = N.call(person.number);
    return say(r === "calling" ? `Calling ${person.name}.` : r === "dialer" ? "I opened the dialer - tap the call button." : "I couldn't start the call.");
  }

  if (!message) {
    await say("What should the message say?");
    try { message = viaVoice && SR ? await listenOnce({ firstWaitMs: 8000 }) : ""; } catch (e) { message = ""; }
    if (!message) return say("Okay, cancelled.");
  }

  if (n.kind === "sms") {
    if (!(await askYesNo(`Send SMS "${message}" to ${person.name}?`, viaVoice))) return say("Okay, I won't send it.");
    await nativePermission("sms");
    const r = N.sendSms(person.number, message);
    return say(r === "sent" ? `Sent to ${person.name}.` : r === "composer" ? "Your text is ready in Messages - tap Send." : "I couldn't send the SMS.");
  }

  // WhatsApp
  if (!(await askYesNo(`Send "${message}" to ${person.name} on WhatsApp?`, viaVoice))) return say("Okay, I won't send it.");
  const auto = N.autoSendReady();
  const done = auto ? nativeEvent("whatsapp", 20000) : null;
  const r = N.sendWhatsApp(person.number, message, auto);
  if (r === "error") return say("I couldn't open WhatsApp. Is it installed?");
  if (r === "auto") {
    const res = await done;
    return say(res && res.a ? `Sent to ${person.name}.` : "I typed the message but couldn't press Send. Please tap Send in WhatsApp.");
  }
  if (N.edition && N.edition() === "lite") {
    addMessage("assistant", "Your message is ready in WhatsApp - tap Send.");
    return speak("Your message is ready in WhatsApp. Tap Send.");
  }
  const el = addMessage("assistant", "Your message is ready in WhatsApp - tap Send. Want me to press Send for you next time? Turn on JARVIS auto-send:");
  const b = document.createElement("button"); b.type = "button"; b.className = "secondary copy-btn";
  b.textContent = "Turn on auto-send"; b.onclick = () => N.openAccessibilitySettings(); el.append(b);
  await speak("Your message is ready in WhatsApp. Tap Send.");
}

// Laptop-only command typed into the online version on a laptop: run it in Laptop JARVIS.
function laptopHandoff(question, el) {
  if (IS_ANDROID || IS_IOS) return;
  const a = document.createElement("a"); a.className = "secondary copy-btn handoff";
  a.href = "http://127.0.0.1:5000/?ask=" + encodeURIComponent(question || "");
  a.target = "_blank"; a.rel = "noopener"; a.textContent = "Do it on Laptop JARVIS ↗";
  const hint = document.createElement("small"); hint.className = "meta";
  hint.textContent = "Laptop JARVIS must be running (python app.py).";
  el.append(a, hint);
}

// Cloud version: documents can't be typed for you, so the text is copied for pasting.
async function copyForPaste(text) {
  let copied = false;
  if (window.__jarvisNative) { try { window.AndroidJarvis.copyText(text); copied = true; } catch (e) {} }
  if (!copied) { try { await navigator.clipboard.writeText(text); copied = true; } catch {} }
  const el = addMessage("assistant", text);
  const b = document.createElement("button"); b.type = "button"; b.className = "secondary copy-btn";
  b.textContent = copied ? "Copied ✓ (tap to copy again)" : "Copy text";
  b.onclick = async () => { try { await navigator.clipboard.writeText(text); b.textContent = "Copied ✓"; } catch {} };
  el.append(b);
}
async function showResults(results, viaVoice = false) {
  const next = [];
  for (const x of results || []) {
    if (x.copy_text) { await copyForPaste(x.copy_text); addMessage("assistant", x.result); await speak(x.result); }
    if (x.open && x.open.native && window.__jarvisNative) { await nativeComm(x.open.native, viaVoice); continue; }
    const nt = x.open || (x.open_url && !x.copy_text ? { url: x.open_url, label: "link" } : null);
    if (nt && window.__jarvisNative && openTarget(nt)) {
      if (x.soft || x.type === "whatsapp_message") {
        const said = x.type === "whatsapp_message" ? x.result : `Opening ${nt.label}.`;
        addMessage("assistant", said); await speak(said);
      }
      continue;
    }
    if (x.soft && window.__jarvisNative && x.open) {
      const said = `I couldn't find ${x.open.label} on this phone.`;
      addMessage("assistant", said); await speak(said); continue;
    }
    if (x.open || (x.open_url && !x.copy_text)) {
      const t = x.open || { url: x.open_url, label: "link" };
      if (x.type === "whatsapp_message") addMessage("assistant", x.result);
      showOpenBar(t);
      if (Date.now() - lastGesture < 4500 && !t.device) openTarget(t);   // still allowed - open right away
      continue;
    }
    if (x.copy_text) { if (x.open_url) showOpenBar({ url: x.open_url, label: "Google Docs" }); continue; }
    if (x.soft) { addMessage("assistant", x.result); await speak(x.result); continue; }
    const msgEl = addMessage("assistant", (x.ok ? "✓ " : "✕ ") + x.result);
    if (x.laptop_only) laptopHandoff(lastQuestion, msgEl);
    if (!x.ok) await speak("I couldn't do that. " + x.result);
    if (x.confirm_next) next.push(x.confirm_next);   // e.g. "Send 'hi' to Ravi?"
  }
  if (next.length) await handleActions(next, viaVoice);
}
async function runActions(actions, viaVoice = false) {
  const d = await api("/api/execute", { actions });
  await showResults(d.results, viaVoice);
}
function confirmByPanel(actions) {
  return new Promise(resolve => {
    $("actions").replaceChildren();
    actions.forEach(a => {
      const card = document.createElement("div"); card.className = "action-card";
      const title = document.createElement("b"); title.textContent = a.label || a.type;
      card.append(title);
      if (a.args && Object.keys(a.args).length) {
        const args = document.createElement("pre"); args.textContent = JSON.stringify(a.args, null, 2); card.append(args);
      }
      $("actions").append(card);
    });
    $("actionWhere").textContent = isLaptop ? "Nothing runs until you approve." : "This will run on your laptop.";
    $("actionPanel").classList.remove("hidden");
    $("approve").onclick = () => { $("actionPanel").classList.add("hidden"); resolve(true); };
    $("cancel").onclick = () => { $("actionPanel").classList.add("hidden"); resolve(false); };
  });
}
async function handleActions(actions, viaVoice) {
  if (!actions.length) return;
  const auto = actions.filter(a => !a.confirm), needYes = actions.filter(a => a.confirm);
  if (auto.length) await runActions(auto, viaVoice);
  if (!needYes.length) return;
  let ok;
  if (viaVoice && SR) {
    // Ask out loud, but the on-screen buttons work too.
    const panel = confirmByPanel(needYes);
    await speak(`Should I ${needYes.map(a => a.label).join(" and ")}? Say yes or no.`);
    const spoken = listenOnce({ firstWaitMs: 6000, pauseMs: 1200 }).then(t => /\b(yes|yeah|yep|sure|ok(ay)?|do it|go ahead|haan)\b/i.test(t || "") ? true : (t ? false : null)).catch(() => null);
    ok = await Promise.race([panel, spoken.then(v => v === null ? panel : v)]);
    $("actionPanel").classList.add("hidden");
  } else {
    ok = await confirmByPanel(needYes);
  }
  if (ok) await runActions(needYes, viaVoice); else { addMessage("assistant", "Cancelled."); await speak("Okay, I won't."); }
}

// ---------------------------------------------------------------- install as an app (PWA)
let installPrompt = null;
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault(); installPrompt = e;
  const hint = $("installHint"); hint.replaceChildren();
  const b = document.createElement("button"); b.type = "button"; b.className = "secondary"; b.textContent = "Install Jarvis app";
  b.onclick = async () => { installPrompt.prompt(); installPrompt = null; hint.replaceChildren(); };
  hint.append(b);
});
if (/iPhone|iPad/i.test(navigator.userAgent) && !navigator.standalone)
  $("installHint").textContent = "iPhone: tap Share → Add to Home Screen to install Jarvis.";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

// ---------------------------------------------------------------- start
if (!SR) { $("micBtn").title = "Voice input needs Chrome or Safari"; }
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = () => {};
loadPrefs(); setState("idle"); refreshStatus(); setInterval(refreshStatus, 20000);

// Opened from the "Talk to Jarvis" shortcut or a Google Assistant / Siri shortcut:
//   /?talk=1    -> start listening right away
//   /?handsfree=1 -> turn on hands-free mode
const params = new URLSearchParams(location.search);
if (params.has("talk")) setTimeout(() => talk(), 400);
if (params.get("ask")) {
  const q = params.get("ask"); history.replaceState(null, "", location.pathname);
  setTimeout(() => ask(q, false), 600);
}
if (params.has("handsfree")) { $("handsFree").checked = true; setTimeout(() => $("handsFree").onchange(), 400); }
