"""Opt-in, certificate-pinned LAN access to the shared library."""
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


def pair(adb):
    os.umask(0o077)
    PAIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not (PAIR / "token").exists():
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-subj", "/CN=Deutsch-B1", "-days", "3650", "-keyout", PAIR / "key",
                        "-out", PAIR / "cert"], check=True, stderr=subprocess.DEVNULL)
        (PAIR / "token").write_text(secrets.token_hex(32))
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("192.0.2.1", 9))  # route selection only
        host = s.getsockname()[0]
    config = dict(host=host, cert=(PAIR / "cert").read_text(), token=(PAIR / "token").read_text())
    subprocess.run([adb, "shell", "-T", "run-as uz.deutschb1.mobile sh -c "
                    "'mkdir -p files && cat > files/pair.tmp && mv files/pair.tmp files/pair.json'"],
                   input=json.dumps(config).encode(), check=True)


def discover():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(("", PORT))
        while True:
            data, addr = s.recvfrom(256)
            if data == b"Deutsch-B1?" and ipaddress.ip_address(addr[0]).is_private:
                s.sendto(b"Deutsch-B1!", addr)


def listen(handler, desktop_port):
    while not (PAIR / "token").exists():
        time.sleep(3)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(PAIR / "cert", PAIR / "key")
    token = (PAIR / "token").read_bytes()
    if len(token) != 64:
        raise ValueError("Invalid mobile pairing")

    class Mobile(handler):
        mobile = True

        def serve(self, body):
            path = urlsplit(self.path).path
            if (not hmac.compare_digest(self.headers.get("X-Deutsch-Link", "").encode(), token)
                    or not ALLOWED.fullmatch(path) or ".." in path):
                return self.send_error(403)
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
