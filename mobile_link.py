"""Opt-in, certificate-pinned LAN access to the shared library."""
from functools import lru_cache
import hashlib
import hmac
import ipaddress
import json
from pathlib import Path
import re
import secrets
import socket
import ssl
import subprocess
import threading
import time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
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
devices = dict(list(json.loads((PAIR / "devices.json").read_text()).items())[:1]) if (PAIR / "devices.json").exists() else {}
last_seen = {}
connections = set()
fingerprint = ""


def ensure_certificate():
    PAIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not (PAIR / "cert").exists():
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-subj", "/CN=Deutsch-B1", "-days", "3650", "-keyout", PAIR / "key",
                        "-out", PAIR / "cert"], check=True, stderr=subprocess.DEVNULL)
        (PAIR / "key").chmod(0o600)


APK = Path(__file__).resolve().parent / "android" / "DeutschB1.apk"
download = None
PRIVATE = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def local_network(ip):
    # Use the actual interface mask. A private address alone is insufficient.
    interfaces = json.loads(subprocess.check_output(["ip", "-j", "-4", "addr", "show", "up"], timeout=2))
    for interface in interfaces:
        for addr in interface.get("addr_info", []):
            if addr.get("local") == ip:
                net = ipaddress.ip_network((ip, addr["prefixlen"]), strict=False)
                if any(net.subnet_of(block) for block in PRIVATE):
                    return net
    raise OSError("No private LAN")


@lru_cache(maxsize=16)
def interface_network(ip, epoch):
    return local_network(ip)


def same_lan(address, local=None):
    try:
        peer = ipaddress.ip_address(address)
        if not any(peer in block for block in PRIVATE):
            return False
        if not local:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
                route.connect((address, PORT))
                local = route.getsockname()[0]
        return peer in interface_network(local, int(time.monotonic() // 5))
    except (ValueError, OSError, subprocess.SubprocessError):
        return False


def install_tls(ip):
    address = str(ipaddress.IPv4Address(ip))
    PAIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    cert, key = PAIR / ("apk-" + address + ".crt"), PAIR / ("apk-" + address + ".key")
    if not key.exists() or not cert.exists() or time.time()-cert.stat().st_mtime > 89*86400:
        subprocess.run(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt",
                        "ec_paramgen_curve:prime256v1", "-nodes", "-days", "90",
                        "-subj", "/CN=Deutsch-B1-APK", "-addext", "subjectAltName=IP:"+address,
                        "-addext", "basicConstraints=critical,CA:FALSE",
                        "-addext", "extendedKeyUsage=serverAuth",
                        "-keyout", key, "-out", cert], check=True, timeout=5, stderr=subprocess.DEVNULL)
        key.chmod(0o600)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(cert, key)
    digest = hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest()
    return ctx, digest


def offer_download(ip):
    global download
    if devices or not APK.is_file():
        return
    checksum = hashlib.sha256(APK.read_bytes()).hexdigest()
    net = local_network(ip)
    path = "/" + secrets.token_urlsafe(24) + "/DeutschB1.apk"

    def active():
        return download is offer and not devices and time.monotonic() < offer["until"]

    class Install(BaseHTTPRequestHandler):
        timeout = 10

        def log_message(self, *args):
            pass

        def do_GET(self):
            if (self.path != path or self.headers.get("Host") != authority
                    or ipaddress.ip_address(self.client_address[0]) not in net):
                return self.send_error(403)
            try:
                if local_network(ip) != net:
                    return self.send_error(403)
                with APK.open("rb") as src:
                    with lock:
                        if not active():
                            return self.send_error(403)
                        self.send_response(200)
                        self.send_header("Content-Type", "application/vnd.android.package-archive")
                        self.send_header("Content-Disposition", 'attachment; filename="DeutschB1.apk"')
                        self.send_header("Content-Length", str(APK.stat().st_size))
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                    if self.command == "GET":
                        while active() and (block := src.read(65536)):
                            self.wfile.write(block)
            except (OSError, subprocess.SubprocessError):
                return

        do_HEAD = do_GET

    context, digest = install_tls(ip)

    class SecureInstall(ThreadingHTTPServer):
        slots = threading.BoundedSemaphore(8)

        def verify_request(self, request, address):
            return ipaddress.ip_address(address[0]) in net and self.slots.acquire(False)

        def process_request_thread(self, request, address):
            try:
                request.settimeout(5)
                with context.wrap_socket(request, server_side=True) as client:
                    super().process_request_thread(client, address)
            except OSError:
                pass
            finally:
                self.slots.release()

    server = SecureInstall((ip, 0), Install)
    authority = f"{ip}:{server.server_port}"
    offer = download = {"certificate": digest, "sha256": checksum, "url": "https://" + authority + path, "until": time.monotonic()+300}

    def serve():
        with server:
            server.timeout = 0.5
            while active():
                server.handle_request()

    threading.Thread(target=serve, daemon=True).start()


def save_devices(value):
    global devices
    tmp = PAIR / "devices.tmp"
    tmp.write_text(json.dumps(value))
    tmp.chmod(0o600)
    tmp.replace(PAIR / "devices.json")
    devices = value


def desktop(req):
    """Only same-origin desktop requests can enable, approve or revoke a device."""
    global expires, candidate, download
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
            if action == "open" and not devices:
                expires, candidate = now + 120, None
            elif action == "close":
                download = None
                expires, candidate = 0, None
            elif action == "approve":
                if (devices or now >= expires or not candidate or data["id"] != candidate["id"]
                        or not candidate.get("scanned")):
                    return req.send_error(409)
                download = None
                save_devices({candidate["id"]: candidate["name"]})
                expires, candidate = 0, None
            elif action == "revoke":
                save_devices({k: v for k, v in devices.items() if k != data["id"]})
                last_seen.pop(data["id"], None)
                if not devices:
                    for conn in connections:
                        try:
                            conn.shutdown(socket.SHUT_RDWR)
                        except OSError:
                            pass
            known = dict(devices)
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                try:
                    sock.connect(("192.0.2.1", 9))
                    ip = sock.getsockname()[0]
                except OSError:
                    ip = ""
            if action in ("install", "revoke") and not devices and ip:
                try:
                    offer_download(ip)
                except (OSError, subprocess.SubprocessError):
                    download = None
            url = download["url"] if download and now < download["until"] and not devices else ""
            reply = json.dumps(dict(download=url, certificate=download["certificate"] if url else "", sha256=download["sha256"] if url else "", seconds=max(0, int(expires-now)), devices=known, ip=ip,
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
    identity = next(iter(devices), "")
    return hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), identity)


def accept_pair_scan(token, proof):
    """Accept the desktop-only QR challenge for this live candidate."""
    if not re.fullmatch("[0-9a-f]{64}", token) or not re.fullmatch("[0-9a-f]{32}", proof):
        return False
    identity = hashlib.sha256(token.encode()).hexdigest()
    with lock:
        chosen = candidate
        if devices or time.monotonic() >= expires or not chosen or chosen["id"] != identity:
            return False
        if not hmac.compare_digest(chosen["qr"], proof):
            return False
        chosen["scanned"] = True
        return True


def discovery_reply(data, address):
    global candidate
    probe = re.fullmatch(rb"B1-find ([0-9a-f]{32}) ([0-9a-f]{64})", data)
    if probe and devices:
        expected = hmac.new(fingerprint.encode(), probe[1], hashlib.sha256).hexdigest().encode()
        if hmac.compare_digest(expected, probe[2]):
            return b"Deutsch-B1!"
    # Older paired apps use the exact certificate fingerprint.
    if devices and fingerprint and data == ("Deutsch-B1?" + fingerprint).encode():
        return b"Deutsch-B1!"
    if len(data) != 1400 or not data.startswith(b"B1-pair "):
        return
    with lock:
        if devices or time.monotonic() >= expires:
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
        previous = candidate
        candidate = dict(id=identity, code=code, name=name, address=address,
                         qr=previous["qr"] if previous else secrets.token_hex(16),
                         scanned=previous["scanned"] if previous else False)
        return (PAIR / "cert").read_bytes()


def discover():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(("", PORT))
        ready.set()
        while True:
            data, addr = s.recvfrom(1500)
            if same_lan(addr[0]):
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
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(PAIR / "cert", PAIR / "key")
        fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert((PAIR / "cert").read_text())).hexdigest()

    class Mobile(handler):
        mobile = True

        def serve(self, body):
            path = urlsplit(self.path).path
            if path == "/api/pair/scan":
                if (self.command != "HEAD" or self.path != path or not accept_pair_scan(
                        self.headers.get("X-Deutsch-Link", ""), self.headers.get("X-Deutsch-QR", ""))):
                    return self.send_error(403)
                self.send_response(204)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if (not authorized(self.headers.get("X-Deutsch-Link", ""))
                    or not ALLOWED.fullmatch(path) or ".." in path):
                return self.send_error(403)
            identity = hashlib.sha256(self.headers["X-Deutsch-Link"].encode()).hexdigest()
            with lock:
                if identity not in devices:
                    return self.send_error(403)
                connections.add(self.connection)
                last_seen[identity] = time.monotonic()
            host = f"127.0.0.1:{desktop_port}"
            del self.headers["Host"], self.headers["Origin"]
            self.headers["Host"] = host
            self.headers["Origin"] = "http://" + host
            try:
                super().serve(body)
            finally:
                with lock:
                    connections.discard(self.connection)

    class LAN(ThreadingHTTPServer):
        slots = threading.BoundedSemaphore(24)

        def process_request(self, request, address):
            if not self.slots.acquire(blocking=False):
                return self.shutdown_request(request)
            try:
                super().process_request(request, address)
            except Exception:
                self.slots.release()
                raise

        def verify_request(self, request, address):
            return same_lan(address[0], request.getsockname()[0])

        def process_request_thread(self, request, address):
            try:
                request.settimeout(5)
                with context.wrap_socket(request, server_side=True) as client:
                    client.settimeout(90)
                    self.finish_request(client, address)
            except OSError:
                pass
            finally:
                self.slots.release()

    with LAN(("", PORT), Mobile) as server:
        threading.Thread(target=discover, daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    raise SystemExit("Juftlash uchun platformadagi Wi-Fi tugmasidan foydalaning.")
