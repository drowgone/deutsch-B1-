import hashlib
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import mobile_link as link


class PairingTests(unittest.TestCase):
    def test_discovery_approval_and_revocation(self):
        secret = "ab" * 32
        public = hashlib.sha256(secret.encode()).hexdigest()
        other = hashlib.sha256(("cd" * 32).encode()).hexdigest()
        fingerprint = "cd" * 32
        request = f"B1-pair {public} Phone".ljust(1400).encode()
        other_request = f"B1-pair {other} Attacker".ljust(1400).encode()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), candidates={}, fingerprint=fingerprint, devices={}, expires=0):
            (Path(tmp)/"cert").write_bytes(b"certificate")
            self.assertIsNone(link.discovery_reply(request, "192.168.0.2"))
            link.expires = time.monotonic() + 120
            # An unapproved peer claiming the pairing window cannot block the real phone.
            self.assertEqual(link.discovery_reply(other_request, "192.168.0.3"), b"certificate")
            self.assertEqual(link.discovery_reply(request, "192.168.0.2"), b"certificate")
            self.assertEqual(set(link.candidates), {other, public})
            self.assertEqual(link.candidates[public]["code"], hashlib.sha256(
                (fingerprint + public).encode()).hexdigest()[:16].upper())
            self.assertFalse(link.authorized(secret))
            link.save_devices({public: "Phone"})
            self.assertTrue(link.authorized(secret))
            self.assertFalse(link.authorized(public))
            self.assertFalse(link.authorized(link.candidates[public]["code"]))
            link.save_devices({})
            self.assertFalse(link.authorized(secret))

    def test_discovery_targets_paired_host(self):
        with patch.multiple(link, fingerprint="ff"*32, devices={"paired":"Phone"}):
            self.assertIsNone(link.discovery_reply(b"Deutsch-B1?" + b"00"*32, "192.168.0.2"))
            self.assertIsNone(link.discovery_reply(b"Deutsch-B1?" + b"ff"*32, "192.168.0.2"))
        self.assertIsNone(link.ALLOWED.fullmatch("/api/pair"))

    def test_install_gate(self):
        import ipaddress
        from urllib.request import build_opener, ProxyHandler
        from urllib.error import URLError
        import ssl
        from urllib.request import HTTPSHandler
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), APK=Path(tmp)/"app.apk", download=None, devices={}), patch.object(
                link, "local_network", return_value=ipaddress.ip_network("127.0.0.0/8")) as network:
            link.APK.write_bytes(b"test APK")
            link.offer_download("127.0.0.1")
            url = link.download["url"]
            self.assertTrue(url.startswith("https://"))
            cert = Path(tmp)/"apk-127.0.0.1.crt"
            self.assertEqual(link.download["certificate"],hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest())
            client = build_opener(ProxyHandler({}), HTTPSHandler(context=ssl.create_default_context(cafile=str(cert))))
            with client.open(url, timeout=2) as response:
                self.assertEqual(response.read(), b"test APK")
            with self.assertRaises(URLError):
                client.open(url + "/other", timeout=2)
            network.return_value = ipaddress.ip_network("192.168.0.0/24")
            with self.assertRaises(URLError):
                client.open(url, timeout=2)
            network.return_value = ipaddress.ip_network("127.0.0.0/8")
            link.devices = {"paired": "Phone"}
            with self.assertRaises(URLError):
                client.open(url, timeout=2)
            link.download = None
            link.offer_download("127.0.0.1")
            self.assertIsNone(link.download)

    def test_second_phone_cannot_pair(self):
        request = ("B1-pair " + "a"*64 + " Phone").ljust(1400).encode()
        with patch.multiple(link, devices={"first":"Phone"}, candidates={},
                            expires=time.monotonic()+120):
            self.assertIsNone(link.discovery_reply(request,"192.168.0.2"))

    def test_local_network_boundary(self):
        import ipaddress
        with patch.object(link, "interface_network", return_value=ipaddress.ip_network("192.168.1.0/24")):
            self.assertTrue(link.same_lan("192.168.1.5","192.168.1.9"))
            self.assertFalse(link.same_lan("192.168.2.5","192.168.1.9"))

    def test_private_reconnection(self):
        import hmac
        nonce = b"f"*32
        with patch.multiple(link, fingerprint="ab"*32, devices={"paired":"Phone"}):
            tag = hmac.new(link.fingerprint.encode(),nonce,hashlib.sha256).hexdigest().encode()
            self.assertEqual(link.discovery_reply(b"B1-find "+nonce+b" "+tag,"192.168.1.5"),b"Deutsch-B1!")
            self.assertIsNone(link.discovery_reply(b"Deutsch-B1?","192.168.1.5"))

    def test_desktop_reject_removes_rogue_candidate(self):
        import io, json
        rogue = hashlib.sha256(b"rogue").hexdigest()
        good = hashlib.sha256(b"good").hexdigest()
        class Req:
            command = "POST"
            headers = {"Host": "127.0.0.1:8743", "Origin": "http://127.0.0.1:8743", "X-Deutsch-Profile": "1"}
            def __init__(self, payload):
                raw = json.dumps(payload).encode()
                self.headers = {**self.headers, "Content-Length": str(len(raw))}
                self.rfile = io.BytesIO(raw)
                self.wfile = io.BytesIO()
                self.status = None
            def send_response(self, code): self.status = code
            def send_header(self, k, v): pass
            def end_headers(self): pass
            def send_error(self, code): self.status = code

        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), candidates={
                    rogue: {"id": rogue, "code": "AAAA", "name": "Rogue", "address": "192.168.1.9"},
                    good: {"id": good, "code": "BBBB", "name": "Phone", "address": "192.168.1.5"},
                }, devices={}, expires=time.monotonic() + 120, download=None):
            req = Req({"action": "reject", "id": rogue})
            link.desktop(req)
            self.assertEqual(req.status, 200)
            body = json.loads(req.wfile.getvalue())
            self.assertEqual([c["id"] for c in body["candidates"]], [good])

            bad_approve = Req({"action": "approve", "id": rogue})
            link.desktop(bad_approve)
            self.assertEqual(bad_approve.status, 409)
