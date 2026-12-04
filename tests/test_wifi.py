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
        fingerprint = "cd" * 32
        request = f"B1-pair {public} Phone".ljust(1400).encode()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), candidate=None, fingerprint=fingerprint, devices={}, expires=0):
            (Path(tmp)/"cert").write_bytes(b"certificate")
            self.assertIsNone(link.discovery_reply(request, "192.168.0.2"))
            link.expires = time.monotonic() + 120
            self.assertEqual(link.discovery_reply(request, "192.168.0.2"), b"certificate")
            self.assertEqual(link.candidate["code"], hashlib.sha256(
                (fingerprint + public).encode()).hexdigest()[:16].upper())
            self.assertIsNone(link.discovery_reply(request.replace(public.encode(), b"0"*64), "192.168.0.3"))
            self.assertFalse(link.authorized(secret))
            link.save_devices({public: "Phone"})
            self.assertTrue(link.authorized(secret))
            self.assertFalse(link.authorized(public))
            self.assertFalse(link.authorized(link.candidate["code"]))
            link.save_devices({})
            self.assertFalse(link.authorized(secret))

    def test_discovery_targets_paired_host(self):
        with patch.object(link, "fingerprint", "ff"*32):
            self.assertIsNone(link.discovery_reply(b"Deutsch-B1?" + b"00"*32, "192.168.0.2"))
            self.assertEqual(link.discovery_reply(b"Deutsch-B1?" + b"ff"*32, "192.168.0.2"), b"Deutsch-B1!")
        self.assertIsNone(link.ALLOWED.fullmatch("/api/pair"))
