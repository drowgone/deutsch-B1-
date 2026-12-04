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
        row = {"id": ident, "name": "Phone", "qr": challenge, "scanned": False}
        with patch.multiple(link, devices={}, candidate=row, download=None,
                            expires=time.monotonic() + 30), patch.object(link, "save_devices") as save:
            early = DesktopRequest({"action": "approve", "id": ident})
            link.desktop(early)
            self.assertEqual(early.status, 409)
            save.assert_not_called()

            self.assertTrue(link.accept_pair_scan(token, challenge))
            confirmed = DesktopRequest({"action": "approve", "id": ident})
            link.desktop(confirmed)
            self.assertEqual(confirmed.status, 200)
            save.assert_called_once_with({ident: "Phone"})

    def test_expired_challenge_cannot_be_confirmed(self):
        token = "4b" * 32
        ident = hashlib.sha256(token.encode()).hexdigest()
        row = {"id": ident, "qr": "cb" * 16, "scanned": False}
        with patch.multiple(link, devices={}, candidate=row,
                            expires=time.monotonic() - 1):
            self.assertFalse(link.accept_pair_scan(token, row["qr"]))
            self.assertFalse(row["scanned"])
