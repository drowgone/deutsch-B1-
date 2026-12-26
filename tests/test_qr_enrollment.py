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

    def test_restart_clears_all_attempts_and_requires_fresh_discovery(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        address = "192.168.1.5"
        token = "ab" * 32
        identity = hashlib.sha256(token.encode()).hexdigest()
        with TemporaryDirectory() as tmp, patch.multiple(link, PAIR=Path(tmp), expires=time.monotonic()+60,
                devices={}, candidates={}, retired={}, enrollment_receipt=None, download=None):
            (Path(tmp)/"cert").write_bytes(b"fixture")
            request = f"B1-pair2 {identity} Phone".ljust(1400).encode()
            other = f"B1-pair2 {'d'*64} Other".ljust(1400).encode()
            link.discovery_reply(request,address)
            link.discovery_reply(other,"192.168.1.8")
            original = link.candidates[identity]["qr"]
            self.assertEqual(link.finish_enrollment("restart",token,original,address),403)
            self.assertTrue(link.accept_pair_scan(token,original,address))
            self.assertEqual(link.finish_enrollment("restart",token,original,"192.168.1.8"),403)
            self.assertEqual(link.finish_enrollment("restart",token,original,address),204)
            self.assertEqual(link.candidates,{})
            self.assertIsNone(link.discovery_reply(request,address))
            self.assertIsNone(link.discovery_reply(other,"192.168.1.8"))
            fresh = f"B1-pair2 {'e'*64} Phone".ljust(1400).encode()
            self.assertIsNotNone(link.discovery_reply(fresh,address))
            self.assertNotEqual(link.candidates["e"*64]["qr"],original)
            self.assertFalse(link.accept_pair_scan(token,original,address))

    def test_new_approval_is_pending_until_phone_confirms(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        address = "192.168.1.5"
        token = "4d"*32
        identity = hashlib.sha256(token.encode()).hexdigest()
        proof = "65"*16
        chosen = dict(id=identity,address=address,name="Phone",qr=proof,scanned=True,v2=True)
        with TemporaryDirectory() as temp, patch.multiple(link,PAIR=Path(temp),devices={},candidates={identity:chosen},
                expires=time.monotonic()+60,retired={},enrollment_receipt=None,download=None,last_seen={}):
            self.assertEqual(link.finish_enrollment("confirm",token,proof,address),409)
            req = DesktopRequest({"action":"approve","id":identity})
            link.desktop(req)
            self.assertEqual(req.status,200)
            self.assertEqual(json.loads(req.wfile.getvalue())["devices"],{})
            self.assertTrue(chosen["approved"])
            self.assertEqual(link.finish_enrollment("confirm",token,proof,address),204)
            self.assertTrue(link.authorized(token))
            self.assertEqual(link.finish_enrollment("confirm",token,proof,address),204) # lost response
            self.assertEqual(link.finish_enrollment("restart",token,proof,address),204) # local save failed
            self.assertFalse(link.authorized(token))
            self.assertEqual(link.finish_enrollment("confirm",token,proof,address),403)

    def test_retry_never_disconnects_existing_completed_phone(self):
        token="9f"*32
        identity=hashlib.sha256(token.encode()).hexdigest()
        with patch.multiple(link,devices={identity:"Phone"},candidates={},retired={},enrollment_receipt=None):
            self.assertFalse(link.restart_enrollment(time.monotonic()))
            self.assertEqual(link.finish_enrollment("restart",token,"9a"*16,"192.168.1.5"),403)
            self.assertTrue(link.authorized(token))
