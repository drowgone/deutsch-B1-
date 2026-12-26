"""Opt-in, certificate-pinned LAN access to the shared library."""
from collections import deque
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
qr_ticket = None
candidates = {}
MAX_CANDIDATES = 8
devices = dict(list(json.loads((PAIR / "devices.json").read_text()).items())[:1]) if (PAIR / "devices.json").exists() else {}
last_seen = {}
connections = set()
PAIR_ACTIONS = {"status", "open", "restart", "close", "approve", "reject", "revoke", "install"}
retired = {}
enrollment_receipt = None
fingerprint = ""


class LinkTraffic:
    """Short in-memory window of authenticated application bytes, not line speed."""
    window = 3
    ticks = 4

    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.peer = None
        self.buckets = deque()

    def select(self, peer):
        with self.lock:
            if peer != self.peer:
                self.peer = peer
                self.buckets.clear()

    def _trim(self, now):
        while self.buckets and now - self.buckets[0][0] >= self.window * self.ticks:
            self.buckets.popleft()

    def record(self, peer, direction, size):
        if size <= 0:
            return
        with self.lock:
            if not peer or peer != self.peer:
                return
            now = int(self.clock() * self.ticks)
            self._trim(now)
            if not self.buckets or self.buckets[-1][0] != now:
                self.buckets.append([now, 0, 0])
            self.buckets[-1][direction] += size

    def sample(self, peer):
        with self.lock:
            self._trim(int(self.clock() * self.ticks))
            rows = self.buckets if peer and peer == self.peer else ()
            return {"toComputer": round(sum(r[1] for r in rows)/self.window),
                    "toPhone": round(sum(r[2] for r in rows)/self.window),
                    "windowSeconds": self.window}


class PayloadReader:
    def __init__(self, source, count):
        self.source = source
        self.count = count

    def read(self, size=-1):
        if 0 <= size <= 65536:
            data = self.source.read(size)
            self.count(len(data))
            return data
        chunks = []
        while size != 0:
            data = self.source.read(65536 if size < 0 else min(size, 65536))
            if not data:
                break
            chunks.append(data)
            self.count(len(data))
            if size > 0:
                size -= len(data)
        return b"".join(chunks)

    def __getattr__(self, attr):
        return getattr(self.source, attr)


class PayloadWriter:
    def __init__(self, target, count):
        self.target = target
        self.count = count
        self.enabled = False

    def write(self, data):
        if not self.enabled:
            return self.target.write(data)
        view = memoryview(data)
        written = 0
        while written < len(view):
            part = view[written:written+65536]
            size = self.target.write(part)
            size = len(part) if size is None else size
            if size <= 0:
                raise OSError("Incomplete response write")
            self.count(size)
            written += size
        return written

    def __getattr__(self, attr):
        return getattr(self.target, attr)


traffic = LinkTraffic()


def ensure_certificate():
    PAIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not (PAIR / "cert").exists():
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-subj", "/CN=Deutsch-B1", "-days", "3650", "-keyout", PAIR / "key",
                        "-out", PAIR / "cert"], check=True, stderr=subprocess.DEVNULL)
    PAIR.chmod(0o700)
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


def revoke_device(identity, keep=None):
    """Caller holds lock. Revoke pairing, not the shared study profile."""
    global enrollment_receipt, expires, qr_ticket
    save_devices({k: v for k, v in devices.items() if k != identity})
    if enrollment_receipt and enrollment_receipt["id"] == identity:
        enrollment_receipt = None
    last_seen.pop(identity, None)
    if not devices:
        expires = 0
        qr_ticket = None
        clear_attempts(time.monotonic())
        traffic.select(None)
        for conn in connections:
            if conn is not keep:
                try:
                    conn.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass


def clear_attempts(now):
    """Invalidate pending IDs, including discovery datagrams already in flight."""
    for identity, deadline in list(retired.items()):
        if deadline <= now:
            del retired[identity]
    for identity in candidates:
        retired[identity] = now + 120
    while len(retired) > 256:
        del retired[next(iter(retired))]
    candidates.clear()


def restart_enrollment(now, qr_only=None):
    """Caller holds lock and has already checked the desktop or QR authorization."""
    global expires, download, enrollment_receipt, qr_ticket
    if devices:
        # A proven, already working pairing is never revoked by an enrollment retry.
        if not enrollment_receipt or enrollment_receipt["id"] not in devices or enrollment_receipt["until"] <= now:
            return False
        last_seen.pop(enrollment_receipt["id"], None)
        save_devices({})
        traffic.select(None)
    enrollment_receipt = None
    download = None
    clear_attempts(now)
    expires = now + 120
    qr_ticket = secrets.token_hex(16) if (bool(qr_ticket) if qr_only is None else qr_only) else None
    return True


def finish_enrollment(action, token, proof, address):
    if not re.fullmatch(r"[0-9a-f]{64}", token) or not re.fullmatch(r"[0-9a-f]{32}", proof):
        return 403
    identity = hashlib.sha256(token.encode()).hexdigest()
    global expires, download, enrollment_receipt, qr_ticket
    with lock:
        now = time.monotonic()
        receipt = enrollment_receipt
        if receipt and receipt["id"] == identity and identity in devices and receipt["until"] > now:
            if receipt["address"] != address or not hmac.compare_digest(receipt["qr"], proof):
                return 403
            return 204 if action == "confirm" or restart_enrollment(now) else 409
        row = candidates.get(identity)
        if (devices or now >= expires+90 or not row or not row.get("v2") or not row.get("scanned")
                or row["address"] != address or not hmac.compare_digest(row["qr"], proof)):
            return 403
        if action == "restart":
            return 204 if restart_enrollment(now) else 409
        if now >= expires:
            return 410
        if not row.get("approved"):
            return 409
        save_devices({identity:row["name"]})
        enrollment_receipt = {**row, "until":now+90}
        download = None
        clear_attempts(now)
        expires = 0
        qr_ticket = None
        return 204


def desktop(req):
    """Only same-origin desktop requests can enable, approve or revoke a device."""
    global expires, download, enrollment_receipt, qr_ticket
    if (req.command != "POST" or req.headers.get("Origin") != "http://" + str(req.headers.get("Host") or "")
            or req.headers.get("X-Deutsch-Profile") != "1"):
        return req.send_error(403)
    try:
        length = int(req.headers.get("Content-Length", 0))
        if not 0 < length <= 512:
            return req.send_error(400)
        data = json.loads(req.rfile.read(length))
        action = data["action"]
        if not isinstance(action, str) or action not in PAIR_ACTIONS:
            return req.send_error(400)
        if action in {"approve", "reject", "revoke"} and not re.fullmatch(r"[0-9a-f]{64}", data.get("id", "")):
            return req.send_error(400)
        if action in {"open", "restart"}:
            with lock:
                ensure_certificate()
            if not ready.wait(5):
                return req.send_error(503)
        with lock:
            now = time.monotonic()
            if action in {"open", "restart"}:
                if not restart_enrollment(now, qr_only=data.get("qrOnly") is True):
                    return req.send_error(409)
            elif action == "close":
                download = None
                expires = 0
                qr_ticket = None
                clear_attempts(now)
            elif action == "reject":
                if candidates.pop(data["id"], None):
                    retired[data["id"]] = now + 120
            elif action == "approve":
                chosen = candidates.get(data["id"])
                if devices or now >= expires or not chosen or not chosen.get("scanned"):
                    return req.send_error(409)
                if chosen.get("v2"):
                    if any(row.get("approved") and row is not chosen for row in candidates.values()):
                        return req.send_error(409)
                    chosen["approved"] = True
                else:
                    download = None
                    save_devices({chosen["id"]: chosen["name"]})
                    expires = 0
                    clear_attempts(now)
            elif action == "revoke":
                revoke_device(data["id"])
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
            pair_qr = f"B1QR3:{ip}:{fingerprint}:{qr_ticket}" if (
                qr_ticket and len(fingerprint) == 64 and ip and not devices and now < expires) else ""
            pending = [{k: v for k, v in item.items() if k != "qr" or not item.get("scanned")}
                       for item in candidates.values()] if now < expires else []
            reply = json.dumps(dict(download=url, certificate=download["certificate"] if url else "", sha256=download["sha256"] if url else "", seconds=max(0, int(expires-now)), devices=known, ip=ip,
                                    connected=any(now-last_seen.get(k, -100) < 15 for k in known),
                                    throughput=traffic.sample(next(iter(known), None)) if known else None,
                                    recoverable=bool(enrollment_receipt and enrollment_receipt["until"] > now),
                                    pairQr=pair_qr, candidate=pending[0] if pending else None,
                                    candidates=pending)).encode()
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


def accept_pair_scan(token, proof, address):
    """Accept the desktop-only QR challenge for this live candidate."""
    if not re.fullmatch("[0-9a-f]{64}", token) or not re.fullmatch("[0-9a-f]{32}", proof):
        return False
    identity = hashlib.sha256(token.encode()).hexdigest()
    with lock:
        chosen = candidates.get(identity)
        if devices or time.monotonic() >= expires or not chosen or chosen["address"] != address:
            return False
        if not hmac.compare_digest(chosen["qr"], proof):
            return False
        chosen["scanned"] = True
        return True


def join_qr(token, proof, address, label):
    """Create a scanned candidate only after verifying the desktop QR secret."""
    if not re.fullmatch(r"[0-9a-f]{64}", token) or not re.fullmatch(r"[0-9a-f]{32}", proof):
        return False
    identity = hashlib.sha256(token.encode()).hexdigest()
    with lock:
        now = time.monotonic()
        if devices or not qr_ticket or now >= expires or not hmac.compare_digest(qr_ticket, proof):
            return False
        if retired.get(identity, 0) > now:
            return False
        previous = candidates.get(identity)
        if previous:
            return previous["address"] == address and previous.get("scanned")
        if len(candidates) >= MAX_CANDIDATES:
            return False
        name = re.sub(r"[^a-zA-Z0-9 ._-]", "", label[:50]).strip() or "Android"
        candidates[identity] = dict(id=identity, name=name, address=address, qr=proof, scanned=True, v2=True)
        return True


def discovery_reply(data, address):
    probe = re.fullmatch(rb"B1-find ([0-9a-f]{32}) ([0-9a-f]{64})", data)
    if probe and devices:
        expected = hmac.new(fingerprint.encode(), probe[1], hashlib.sha256).hexdigest().encode()
        if hmac.compare_digest(expected, probe[2]):
            return b"Deutsch-B1!"
    marker, _, request = data.partition(b" ")
    if len(data) != 1400 or marker not in {b"B1-pair", b"B1-pair2"}:
        return
    with lock:
        if devices or qr_ticket or time.monotonic() >= expires:
            return
        digest, _, label = request.strip().partition(b" ")
        if not re.fullmatch(b"[0-9a-f]{64}", digest):
            return
        identity = digest.decode()
        if retired.get(identity, 0) > time.monotonic() or (identity not in candidates and len(candidates) >= MAX_CANDIDATES):
            return
        # Both screens independently bind the comparison to the TLS key and phone secret.
        code = hashlib.sha256(fingerprint.encode() + digest).hexdigest()[:16].upper()
        name = re.sub(r"[^a-zA-Z0-9 ._-]", "", label[:50].decode(errors="ignore")) or "Android"
        previous = candidates.get(identity)
        if previous and previous["address"] != address:
            return
        if not previous:
            candidates[identity] = dict(id=identity, code=code, name=name, address=address,
                                        qr=secrets.token_hex(16), scanned=False)
            if marker == b"B1-pair2":
                candidates[identity]["v2"] = True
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


def allow_mobile_method(method, path):
    if path == "/api/link-throughput":
        return method == "GET"
    if not ALLOWED.fullmatch(path) or ".." in path:
        return False
    if method in {"GET", "HEAD"}:
        return (path.startswith("/media/") or path in {"/api/study-profile", "/api/movies", "/api/movie-trash"}
                or path.endswith("/thumbnail"))
    return method == "POST" and (
        path in {"/api/study-profile", "/api/tv-transcript"} or path.startswith("/api/tv-recordings/")
        or path.rsplit("/", 1)[-1] in {"title", "remove", "restore", "purge", "compatible"})


def mobile_handler(handler, desktop_port):
    class Mobile(handler):
        mobile = True
        _traffic_response_ok = False

        def send_response(self, code, message=None):
            self._traffic_response_ok = 200 <= code < 300
            return super().send_response(code, message)

        def end_headers(self):
            super().end_headers()
            if isinstance(self.wfile, PayloadWriter):
                self.wfile.enabled = self._traffic_response_ok

        def serve(self, body):
            global enrollment_receipt
            try:
                path = urlsplit(self.path).path
            except ValueError:
                return self.send_error(400)
            single_headers = ("Host", "Content-Length", "Origin", "X-Deutsch-Link", "X-Deutsch-QR",
                              "X-Deutsch-Profile", "X-Deutsch-Device", "X-TV-Metadata", "Content-Type", "Range")
            if (self.headers.get("Transfer-Encoding") is not None or
                    any(len(self.headers.get_all(name, [])) > 1 for name in single_headers)):
                return self.send_error(400)
            if len(self.path) > 2048 or not self.path.startswith("/") or self.path.startswith("//"):
                return self.send_error(400)
            if path == "/api/pair/join":
                if (self.command != "POST" or self.path != path or self.headers.get("Content-Length") != "0"
                        or self.headers.get("X-Deutsch-Profile") != "1" or not join_qr(
                            self.headers.get("X-Deutsch-Link", ""), self.headers.get("X-Deutsch-QR", ""),
                            self.client_address[0], self.headers.get("X-Deutsch-Device", ""))):
                    return self.send_error(403)
                self.send_response(204)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if path == "/api/pair/scan":
                if (self.command != "HEAD" or self.path != path or not accept_pair_scan(
                        self.headers.get("X-Deutsch-Link", ""), self.headers.get("X-Deutsch-QR", ""), self.client_address[0])):
                    return self.send_error(403)
                self.send_response(204)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if path in {"/api/pair/confirm", "/api/pair/restart"}:
                if self.command != "HEAD" or self.path != path:
                    return self.send_error(403)
                code = finish_enrollment(path.rsplit("/",1)[-1], self.headers.get("X-Deutsch-Link", ""),
                                         self.headers.get("X-Deutsch-QR", ""), self.client_address[0])
                if code != 204:
                    return self.send_error(code)
                self.send_response(204)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if path == "/api/link/logout":
                token = self.headers.get("X-Deutsch-Link", "")
                if (self.command != "POST" or self.path != path or self.headers.get("Content-Length") != "0"
                        or self.headers.get("X-Deutsch-Profile") != "1"):
                    return self.send_error(403)
                with lock:
                    if not authorized(token):
                        return self.send_error(403)
                    try:
                        revoke_device(hashlib.sha256(token.encode()).hexdigest(), self.connection)
                    except OSError:
                        return self.send_error(503)
                self.send_response(204)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if (not authorized(self.headers.get("X-Deutsch-Link", ""))
                    or not allow_mobile_method(self.command, path)):
                return self.send_error(403)
            identity = hashlib.sha256(self.headers["X-Deutsch-Link"].encode()).hexdigest()
            with lock:
                if identity not in devices:
                    return self.send_error(403)
                if enrollment_receipt and enrollment_receipt["id"] == identity:
                    enrollment_receipt = None
                connections.add(self.connection)
                last_seen[identity] = time.monotonic()
                traffic.select(identity)
            # Only an approved phone gets the longer media/profile upload timeout.
            self.connection.settimeout(90)
            host = f"127.0.0.1:{desktop_port}"
            del self.headers["Host"], self.headers["Origin"]
            self.headers["Host"] = host
            self.headers["Origin"] = "http://" + host
            source, target = self.rfile, self.wfile
            try:
                if path == "/api/link-throughput":
                    sample = json.dumps(traffic.sample(identity)).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(sample)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(sample)
                    return
                if self.command == "POST":
                    self.rfile = PayloadReader(source, lambda size: traffic.record(identity, 1, size))
                if self.command != "HEAD":
                    self.wfile = PayloadWriter(target, lambda size: traffic.record(identity, 2, size))
                super().serve(body)
            finally:
                self.rfile, self.wfile = source, target
                with lock:
                    connections.discard(self.connection)

    return Mobile


def listen(handler, desktop_port):
    global devices, fingerprint
    while not (PAIR / "cert").exists():
        time.sleep(0.5)
    with lock:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(PAIR / "cert", PAIR / "key")
        fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert((PAIR / "cert").read_text())).hexdigest()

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
            with lock:
                now = time.monotonic()
                active = bool(devices) or now < expires or (now < expires+90 and
                    any(row.get("v2") and row.get("scanned") for row in candidates.values()))
            return active and same_lan(address[0], request.getsockname()[0])

        def process_request_thread(self, request, address):
            try:
                request.settimeout(5)
                with context.wrap_socket(request, server_side=True) as client:
                    client.settimeout(5)
                    self.finish_request(client, address)
            except OSError:
                pass
            finally:
                self.slots.release()

    with LAN(("", PORT), mobile_handler(handler, desktop_port)) as server:
        threading.Thread(target=discover, daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    raise SystemExit("Juftlash uchun platformadagi Wi-Fi tugmasidan foydalaning.")
