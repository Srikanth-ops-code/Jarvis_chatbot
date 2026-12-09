"""
VEDIT JARVIS - Flask web app (laptop + phone).

  python app.py          -> http://127.0.0.1:5000 (this laptop only)
  python app.py --lan    -> https://<laptop-ip>:5000 for your phone on the same Wi-Fi
                            (phone must enter the PIN printed in the console)
"""
import os, sys, json, socket, secrets, threading, ipaddress, datetime as dt
from functools import wraps

from flask import (Flask, Response, render_template, request, jsonify, session,
                   send_from_directory, make_response, stream_with_context)

import jarvis_core as core

app = Flask(__name__)
app.secret_key = core.get_flask_secret()
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                  PERMANENT_SESSION_LIFETIME=dt.timedelta(days=60))
if core.CLOUD:
    # Behind Render's proxy: use the real visitor IP, always HTTPS cookies.
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)
    app.config["SESSION_COOKIE_SECURE"] = True

LOCAL_ADDRS = {"127.0.0.1", "::1"}
_failed_logins = {}


def is_local_request():
    # In the cloud nobody is "local": everyone needs the PIN.
    return not core.CLOUD and request.remote_addr in LOCAL_ADDRS


def client_kind():
    return "laptop" if is_local_request() else "phone"


def require_auth(fn):
    """Requests from this laptop are trusted; other devices must log in with the PIN."""
    @wraps(fn)
    def wrapper(*a, **kw):
        if is_local_request() or session.get("auth"):
            return fn(*a, **kw)
        return jsonify({"error": "PIN required", "needPin": True}), 401
    return wrapper


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/manifest.webmanifest")
def manifest():
    resp = make_response(send_from_directory("static", "manifest.webmanifest"))
    resp.headers["Content-Type"] = "application/manifest+json"
    return resp


@app.get("/sw.js")
def service_worker():
    # Served from the root so it can control the whole app.
    resp = make_response(send_from_directory("static", "sw.js"))
    resp.headers["Content-Type"] = "application/javascript"
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.post("/api/login")
def login():
    ip = request.remote_addr or "?"
    if _failed_logins.get(ip, 0) >= 10:
        return jsonify({"error": "Too many wrong PINs. Restart the server to try again."}), 429
    pin = str((request.get_json(silent=True) or {}).get("pin", "")).strip()
    if core.CLOUD and not os.environ.get("JARVIS_PIN", "").strip():
        return jsonify({"error": "Set JARVIS_PIN in the Render dashboard (Environment) first."}), 503
    if pin and secrets.compare_digest(pin, core.get_access_pin()):
        session.permanent = True
        session["auth"] = True
        _failed_logins.pop(ip, None)
        return jsonify({"ok": True})
    _failed_logins[ip] = _failed_logins.get(ip, 0) + 1
    return jsonify({"error": "Wrong PIN."}), 403


@app.get("/api/status")
def status():
    authed = is_local_request() or bool(session.get("auth"))
    if not authed:
        return jsonify({"needPin": True})
    return jsonify({"local": {"running": False, "modelInstalled": False} if core.CLOUD else core.ollama_status(),
                    "geminiConfigured": bool(core.get_gemini_key()), "cloud": core.CLOUD,
                    "model": core.LOCAL_MODEL, "geminiModel": core.GEMINI_MODEL,
                    "isLaptop": is_local_request()})


@app.get("/healthz")
def healthz():
    return "ok"


@app.get("/.well-known/assetlinks.json")
def assetlinks():
    # Lets the Android app (made with PWABuilder) open full-screen without an address bar.
    data = os.environ.get("ASSETLINKS_JSON", "").strip()
    if not data:
        return jsonify([]), 404
    return Response(data, mimetype="application/json")


@app.post("/api/key")
def api_key():
    # Only from the laptop itself - the API key is never set from a phone.
    if not is_local_request():
        return jsonify({"error": "The Gemini key can only be changed on the laptop."}), 403
    data = request.get_json(force=True)
    try:
        return jsonify(core.save_gemini_key(data.get("key", "")))
    except Exception as e:
        return jsonify({"error": str(e)}), 400


@app.post("/api/plan")
@require_auth
def plan():
    data = request.get_json(force=True)
    question = str(data.get("question", "")).strip()[:4000]
    if not question:
        return jsonify({"error": "Please enter a request."}), 400
    history = data.get("history", []) if isinstance(data.get("history", []), list) else []
    web = data.get("web", "auto")
    if web not in ("auto", "on", "off"):
        web = "on" if data.get("webSearch") else "auto"
    try:
        result = core.think(question, history, provider=str(data.get("provider", "auto")),
                            web=web, voice=bool(data.get("voice")))
        for a in result["actions"]:
            a["confirm"] = core.needs_confirmation(a)
            a["label"] = core.describe_action(a)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.post("/api/stream")
@require_auth
def stream():
    """
    Fast path: answers arrive word by word (one JSON object per line) so the
    page can show and speak the first sentence while the rest is still coming.
    """
    data = request.get_json(force=True)
    question = str(data.get("question", "")).strip()[:4000]
    if not question:
        return jsonify({"error": "Please enter a request."}), 400
    history = data.get("history", []) if isinstance(data.get("history", []), list) else []
    history = [m for m in history if isinstance(m, dict)][-8:]
    provider = str(data.get("provider", "auto"))
    web = data.get("web", "auto") if data.get("web") in ("auto", "on", "off") else "auto"
    voice = bool(data.get("voice"))
    client = client_kind()

    def line(obj):
        return json.dumps(obj) + "\n"

    def generate():
        try:
            # 1) Instant commands (time, date, open X, play X, search X) - no AI.
            quick = core.quick_command(question)
            if quick:
                now = [a for a in quick["actions"] if not core.needs_confirmation(a)]
                later = [{**a, "confirm": True, "label": core.describe_action(a)}
                         for a in quick["actions"] if core.needs_confirmation(a)]
                results = core.run_actions(now, client=client)
                # Don't say "Opening X" when X can't be opened - the result explains why instead.
                if not results or later or any(r.get("ok") for r in results):
                    yield line({"type": "text", "text": quick["say"]})
                yield line({"type": "done", "provider": "Instant", "sources": [],
                            "results": results, "actions": later})
                return
            # 2) File/app tasks need the full planner.
            if core.needs_plan(question):
                result = core.think(question, history, provider=provider, web=web, voice=voice)
                for a in result["actions"]:
                    a["confirm"] = core.needs_confirmation(a)
                    a["label"] = core.describe_action(a)
                yield line({"type": "text", "text": result["reply"]})
                yield line({"type": "done", "provider": result["provider"], "sources": result["sources"],
                            "actions": result["actions"]})
                return
            # 3) Everything else: stream the answer.
            info = {}
            for piece in core.stream_answer(question, history, provider=provider, web=web,
                                            max_tokens=220 if voice else 700, info=info, voice=voice):
                yield line({"type": "text", "text": piece})
            yield line({"type": "done", "provider": info.get("provider", ""), "sources": info.get("sources", [])})
        except Exception as e:
            yield line({"type": "error", "error": str(e)})

    return Response(stream_with_context(generate()), mimetype="application/x-ndjson",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/execute")
@require_auth
def execute():
    data = request.get_json(force=True)
    actions = data.get("actions")
    if not isinstance(actions, list) or not 1 <= len(actions) <= core.MAX_ACTIONS:
        return jsonify({"error": "Invalid action list."}), 400
    return jsonify({"results": core.run_actions(actions, client=client_kind())})


# ---------------------------------------------------------------- HTTPS for phones
def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


def ensure_cert(ip):
    """Self-signed certificate so phone browsers allow the microphone (needs HTTPS)."""
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    cert_file, key_file = core.CONFIG_DIR / "cert.pem", core.CONFIG_DIR / "key.pem"
    ip_file = core.CONFIG_DIR / "cert_ip.txt"
    if cert_file.exists() and key_file.exists() and ip_file.exists() \
            and ip_file.read_text().strip() == ip:
        return str(cert_file), str(key_file)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "VEDIT JARVIS")])
    san = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
    try:
        san.append(x509.IPAddress(ipaddress.ip_address(ip)))
    except ValueError:
        pass
    now = dt.datetime.now(dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - dt.timedelta(days=1)).not_valid_after(now + dt.timedelta(days=825))
            .add_extension(x509.SubjectAlternativeName(san), critical=False)
            .sign(key, hashes.SHA256()))
    key_file.write_bytes(key.private_bytes(serialization.Encoding.PEM,
                                           serialization.PrivateFormat.TraditionalOpenSSL,
                                           serialization.NoEncryption()))
    cert_file.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    ip_file.write_text(ip)
    return str(cert_file), str(key_file)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    threading.Thread(target=core.warm_up, daemon=True).start()  # load the AI model now, not on first question
    if "--lan" in sys.argv or os.environ.get("JARVIS_LAN") == "1":
        ip = lan_ip()
        app.config["SESSION_COOKIE_SECURE"] = True
        print("\n  VEDIT JARVIS is available on your Wi-Fi:")
        print(f"     Laptop : https://127.0.0.1:{port}")
        print(f"     Phone  : https://{ip}:{port}")
        print(f"     PIN    : {core.get_access_pin()}")
        print("  Your phone will warn about the certificate the first time - choose")
        print("  'Advanced' > 'Proceed'. That warning is expected for a home server.\n")
        app.run(host="0.0.0.0", port=port, debug=False, ssl_context=ensure_cert(ip), threaded=True)
    else:
        app.run(host=os.environ.get("HOST", "127.0.0.1"), port=port, debug=False, threaded=True)
