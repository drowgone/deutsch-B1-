"""Opt-in, certificate-pinned LAN access to the shared library."""
import hashlib
import hmac
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import socket
import ssl
import subprocess
import sys
import threading
import time
from http.server import ThreadingHTTPServer
from urllib.parse import urlsplit

PAIR = Path(__file__).resolve().parent / ".platform-data" / "lan"
PORT = 8744
ALLOWED = re.compile(
    r"/(?:api/(?:study-profile|tv-transcript|(?:movies|movie-trash)(?:/[0-9a-f]{32}/"
    r"(?:thumbnail|title|remove|restore|purge|compatible))?|tv-recordings/[0-9a-f]{32}/(?:finish|[0-9]{1,8}))"
    r"|media/[0-9a-f]{32}/[a-z0-9./]+)"
)


lock = threading.Lock()
ready = threading.Event()
expires = 0
candidate = None
devices = {}
last_seen = {}
fingerprint = ""


def ensure_certificate():
    PAIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not (PAIR / "cert").exists():
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-subj", "/CN=Deutsch-B1", "-days", "3650", "-keyout", PAIR / "key",
                        "-out", PAIR / "cert"], check=True, stderr=subprocess.DEVNULL)
        (PAIR / "key").chmod(0o600)


def pair(adb):
    os.umask(0o077)
    ensure_certificate()
    if not (PAIR / "token").exists():
        (PAIR / "token").write_text(secrets.token_hex(32))
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("192.0.2.1", 9))  # route selection only
        host = s.getsockname()[0]
    config = dict(host=host, cert=(PAIR / "cert").read_text(), token=(PAIR / "token").read_text())
    subprocess.run([adb, "shell", "-T", "run-as uz.deutschb1.mobile sh -c "
                    "'mkdir -p files && cat > files/pair.tmp && mv files/pair.tmp files/pair.json'"],
                   input=json.dumps(config).encode(), check=True)


def save_devices(value):
    global devices
    tmp = PAIR / "devices.tmp"
    tmp.write_text(json.dumps(value))
    tmp.replace(PAIR / "devices.json")
    devices = value


def desktop(req):
    """Only same-origin desktop requests can enable, approve or revoke a device."""
    global expires, candidate
    if (req.command != "POST" or req.headers.get("Origin") != "http://" + req.headers["Host"]
            or req.headers.get("X-Deutsch-Profile") != "1"):
        return req.send_error(403)
    try:
        length = int(req.headers.get("Content-Length", 0))
        if not 0 < length <= 512:
            return req.send_error(400)
        data = json.loads(req.rfile.read(length))
        action = data["action"]
        if action == "open":
            with lock:
                ensure_certificate()
            if not ready.wait(5):
                return req.send_error(503)
        with lock:
            now = time.monotonic()
            if action == "open":
                expires, candidate = now + 120, None
            elif action == "close":
                expires, candidate = 0, None
            elif action == "approve":
                if now >= expires or not candidate or data["id"] != candidate["id"]:
                    return req.send_error(409)
                save_devices({**devices, candidate["id"]: candidate["name"]})
                expires, candidate = 0, None
            elif action == "revoke":
                if data["id"] == "legacy":
                    (PAIR / "token").unlink(missing_ok=True)
                else:
                    save_devices({k: v for k, v in devices.items() if k != data["id"]})
            known = dict(devices)
            if (PAIR / "token").exists():
                known["legacy"] = "ADB orqali juftlangan qurilmalar"
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                try:
                    sock.connect(("192.0.2.1", 9))
                    ip = sock.getsockname()[0]
                except OSError:
                    ip = ""
            reply = json.dumps(dict(seconds=max(0, int(expires-now)), devices=known, ip=ip,
                                    connected=any(now-last_seen.get(k, -100) < 15 for k in known),
                                    candidate=candidate if now < expires else None)).encode()
        req.send_response(200)
        req.send_header("Cache-Control", "no-store")
        req.send_header("Content-Type", "application/json")
        req.send_header("Content-Length", str(len(reply)))
        req.end_headers()
        req.wfile.write(reply)
    except (ValueError, KeyError, TypeError):
        req.send_error(400)
    except (OSError, subprocess.SubprocessError):
        req.send_error(503)


def authorized(token):
    if not re.fullmatch("[0-9a-f]{64}", token):
        return False
    if hashlib.sha256(token.encode()).hexdigest() in devices:
        return True
    try:
        return hmac.compare_digest((PAIR / "token").read_text(), token)
    except FileNotFoundError:
        return False


def discovery_reply(data, address):
    global candidate
    if data in (b"Deutsch-B1?", ("Deutsch-B1?" + fingerprint).encode()):
        return b"Deutsch-B1!"
    if len(data) != 1400 or not data.startswith(b"B1-pair "):
        return
    with lock:
        if time.monotonic() >= expires:
            return
        digest, _, label = data[8:].strip().partition(b" ")
        if not re.fullmatch(b"[0-9a-f]{64}", digest):
            return
        identity = digest.decode()
        if candidate and candidate["id"] != identity:
            return
        # Both screens independently bind the comparison to the TLS key and phone secret.
        code = hashlib.sha256(fingerprint.encode() + digest).hexdigest()[:16].upper()
        name = re.sub(r"[^a-zA-Z0-9 ._-]", "", label[:50].decode(errors="ignore")) or "Android"
        candidate = dict(id=identity, code=code, name=name, address=address)
        return (PAIR / "cert").read_bytes()


def discover():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(("", PORT))
        ready.set()
        while True:
            data, addr = s.recvfrom(1500)
            if ipaddress.ip_address(addr[0]).is_private:
                response = discovery_reply(data, addr[0])
                if response:
                    try:
                        s.sendto(response, addr)
                    except OSError:
                        pass


def listen(handler, desktop_port):
    global devices, fingerprint
    while not (PAIR / "cert").exists():
        time.sleep(0.5)
    with lock:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(PAIR / "cert", PAIR / "key")
        fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert((PAIR / "cert").read_text())).hexdigest()
        if (PAIR / "devices.json").exists():
            devices = json.loads((PAIR / "devices.json").read_text())

    class Mobile(handler):
        mobile = True

        def serve(self, body):
            path = urlsplit(self.path).path
            if (not authorized(self.headers.get("X-Deutsch-Link", ""))
                    or not ALLOWED.fullmatch(path) or ".." in path):
                return self.send_error(403)
            identity = hashlib.sha256(self.headers["X-Deutsch-Link"].encode()).hexdigest()
            with lock:
                last_seen[identity if identity in devices else "legacy"] = time.monotonic()
            host = f"127.0.0.1:{desktop_port}"
            del self.headers["Host"], self.headers["Origin"]
            self.headers["Host"] = host
            self.headers["Origin"] = "http://" + host
            super().serve(body)

    class LAN(ThreadingHTTPServer):
        def verify_request(self, request, address):
            return ipaddress.ip_address(address[0]).is_private

        def process_request_thread(self, request, address):
            try:
                request.settimeout(15)
                with context.wrap_socket(request, server_side=True) as client:
                    client.settimeout(90)
                    self.finish_request(client, address)
            except OSError:
                pass

    with LAN(("", PORT), Mobile) as server:
        threading.Thread(target=discover, daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    pair(sys.argv[1])
