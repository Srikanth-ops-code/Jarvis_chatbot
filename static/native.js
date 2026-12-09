// VEDIT JARVIS - extras when the page runs inside the JARVIS Android app.
// The app provides window.AndroidJarvis. Android's built-in web view has no speech
// recognition or speech output, so this file plugs in the phone's own, using the same
// browser APIs the rest of the page already uses (SpeechRecognition / speechSynthesis).
(function () {
  const N = window.AndroidJarvis;
  if (!N || window.__jarvisNative) return;   // the app may already have installed this
  window.__jarvisNative = true;

  // ---------------------------------------------------------------- listening
  let current = null;
  class NativeRecognition {
    constructor() {
      this.lang = "en-IN"; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
      this.onresult = null; this.onerror = null; this.onend = null;
    }
    start() {
      if (current && current !== this) { const old = current; current = null; old.onend = null; }
      current = this;
      N.startListening(this.lang || "en-IN");
    }
    stop() { N.stopListening(); }
    abort() {
      N.cancelListening();
      if (current === this) { current = null; if (this.onend) this.onend(); }
    }
  }
  window.__nativeSpeech = (type, text, isFinal) => {
    const r = current;
    if (!r) return;
    if (type === "result") {
      const alt = [{ transcript: text, confidence: 1 }];
      alt.isFinal = !!isFinal;
      if (r.onresult) r.onresult({ results: [alt], resultIndex: 0 });
    } else if (type === "error") {
      if (r.onerror) r.onerror({ error: text });
    } else if (type === "end") {
      if (current === r) current = null;
      if (r.onend) r.onend();
    }
  };
  window.SpeechRecognition = NativeRecognition;
  window.webkitSpeechRecognition = NativeRecognition;

  // ---------------------------------------------------------------- speaking
  const queue = [], waiting = {};
  let speaking = false, active = null, seq = 0;
  class NativeUtterance {
    constructor(text) {
      this.text = String(text || ""); this.lang = "en-IN"; this.rate = 1; this.volume = 1;
      this.voice = null; this.onend = null; this.onerror = null;
    }
  }
  function next() {
    const u = queue.shift();
    if (!u) { speaking = false; active = null; return; }
    speaking = true; active = u;
    if (!u.text.trim() || u.volume === 0) { setTimeout(() => finish(u, "end"), 0); return; }
    const id = "u" + (++seq);
    waiting[id] = u;
    N.speak(u.text, u.lang || "en-IN", Number(u.rate) || 1, u.volume == null ? 1 : Number(u.volume), id);
  }
  function finish(u, ev) {
    const cb = ev === "error" ? u.onerror : u.onend;
    try { if (cb) cb({}); } catch (e) {}
    if (u === active) next();
  }
  window.__nativeTts = (id, ev) => {
    const u = waiting[id];
    delete waiting[id];
    if (u) finish(u, ev);
  };
  const synth = {
    get speaking() { return speaking; },
    get pending() { return queue.length > 0; },
    getVoices() { return []; },
    onvoiceschanged: null,
    speak(u) { queue.push(u); if (!speaking) next(); },
    cancel() { queue.length = 0; speaking = false; active = null; N.stopSpeaking(); },
    pause() {}, resume() {},
  };
  window.SpeechSynthesisUtterance = NativeUtterance;
  try { Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true }); }
  catch (e) { window.speechSynthesis = synth; }

  // ---------------------------------------------------------------- server address button
  document.addEventListener("DOMContentLoaded", () => {
    const foot = document.querySelector("footer");
    if (foot) foot.textContent = "JARVIS app · your phone's voice and apps";
    const hint = document.getElementById("installHint");
    if (!hint) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "secondary"; b.textContent = "Change JARVIS address";
    b.onclick = () => N.showSetup();
    hint.replaceChildren(b);
  });
})();
