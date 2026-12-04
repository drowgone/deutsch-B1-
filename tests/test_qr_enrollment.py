import hashlib
import io
import json
import time
import unittest
from unittest.mock import patch

import mobile_link as link


class DesktopRequest:
    command = "POST"

    def __init__(self, payload):
        body = json.dumps(payload).encode()
        self.headers = {"Origin": "http://127.0.0.1:8743", "Host": "127.0.0.1:8743",
                        "X-Deutsch-Profile": "1", "Content-Length": str(len(body))}
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.status = None

    def send_response(self, code): self.status = code
    def send_error(self, code): self.status = code
    def send_header(self, key, value): pass
    def end_headers(self): pass


class QrEnrollmentTests(unittest.TestCase):
    def test_approval_requires_scan_of_current_qr(self):
        token = "3a" * 32
        ident = hashlib.sha256(token.encode()).hexdigest()
        challenge = "fa" * 16
        row = {"id": ident, "name": "Phone", "address": "192.168.1.5", "qr": challenge, "scanned": False}
        with patch.multiple(link, devices={}, candidates={ident: row}, download=None,
                            expires=time.monotonic() + 30), patch.object(link, "save_devices") as save:
            early = DesktopRequest({"action": "approve", "id": ident})
            link.desktop(early)
            self.assertEqual(early.status, 409)
            save.assert_not_called()

            self.assertFalse(link.accept_pair_scan(token, challenge, "192.168.1.7"))
            self.assertTrue(link.accept_pair_scan(token, challenge, "192.168.1.5"))
            status = DesktopRequest({"action": "status"})
            link.desktop(status)
            self.assertNotIn("qr", json.loads(status.wfile.getvalue())["candidate"])
            confirmed = DesktopRequest({"action": "approve", "id": ident})
            link.desktop(confirmed)
            self.assertEqual(confirmed.status, 200)
            save.assert_called_once_with({ident: "Phone"})

    def test_expired_challenge_cannot_be_confirmed(self):
        token = "4b" * 32
        ident = hashlib.sha256(token.encode()).hexdigest()
        row = {"id": ident, "address": "192.168.1.5", "qr": "cb" * 16, "scanned": False}
        with patch.multiple(link, devices={}, candidates={ident: row},
                            expires=time.monotonic() - 1):
            self.assertFalse(link.accept_pair_scan(token, row["qr"], "192.168.1.5"))
            self.assertFalse(row["scanned"])
