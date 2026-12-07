import hashlib
import math
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import mobile_link as link
import platform_profile as profile


class SecurityBoundaries(unittest.TestCase):
    def test_phone_http_methods_match_expected_operations(self):
        key = "a" * 32
        self.assertTrue(link.allow_mobile_method("HEAD", "/api/movies"))
        self.assertTrue(link.allow_mobile_method("POST", "/api/study-profile"))
        self.assertTrue(link.allow_mobile_method("GET", f"/media/{key}/tracks/1/track.vtt"))
        self.assertTrue(link.allow_mobile_method("POST", f"/api/tv-recordings/{key}/finish"))
        self.assertFalse(link.allow_mobile_method("GET", "/api/tv-transcript"))
        self.assertFalse(link.allow_mobile_method("POST", f"/media/{key}/video.mp4"))
        self.assertFalse(link.allow_mobile_method("GET", "/api/project-backup"))
        self.assertFalse(link.allow_mobile_method("POST", "/api/pair"))

    def test_pairing_candidate_cannot_change_address_or_label(self):
        identity = hashlib.sha256(b"another test identity").hexdigest()
        first = f"B1-pair {identity} Original".ljust(1400).encode()
        second = f"B1-pair {identity} Different".ljust(1400).encode()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), expires=time.monotonic()+30, fingerprint="ab"*32,
                devices={}, candidates={}):
            (Path(tmp)/"cert").write_bytes(b"test certificate")
            link.discovery_reply(first, "192.168.1.4")
            saved = dict(link.candidates[identity])
            self.assertIsNone(link.discovery_reply(second, "192.168.1.5"))
            link.discovery_reply(second, "192.168.1.4")
            self.assertEqual(link.candidates[identity], saved)

    def test_profile_checks_nested_before_values_and_shape(self):
        for before in ({"constructor": {}}, {"invalid": math.inf}):
            with self.assertRaises(ValueError):
                profile.validate_update({"token":"one","changes":[
                    {"path":["state","wordAnnotations"],"before":before,"value":{}}]})
        deep = {}
        for _ in range(42):
            deep = {"next":deep}
        with self.assertRaises(ValueError):
            profile.validate_update({"token":"two","changes":[{"path":["state"],"value":deep}]})
        with self.assertRaises(ValueError):
            profile.checked_json_object([("name",1),("name",2)])

    def test_caption_preference_does_not_block_same_batch_lesson(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(profile, "DATABASE", Path(tmp)/"profile.sqlite"):
            lesson = {"id": 27, "title": "Komparativ"}
            profile.apply_profile({"token": "browser-retry", "changes": [
                {"path": ["captions"], "value": "line"},
                {"path": ["state", "customLessons"], "before": [], "value": [lesson]},
            ]})
            profile.apply_profile({"token": "phone-retry", "changes": [
                {"path": ["captions"], "before": "line", "value": "word"}
            ]}, mobile=True)
            self.assertEqual(profile.load_profile()["captions"], "word")
            self.assertEqual(profile.load_profile()["state"]["customLessons"], [lesson])
        for change in (
            {"path": ["captions"], "value": "unexpected"},
            {"path": ["captions"], "value": {"mode": "line"}},
            {"path": ["captions", "mode"], "value": "line"},
        ):
            with self.assertRaises(ValueError):
                profile.validate_update({"token": "bad-mode", "changes": [change]})

    def test_mobile_profile_cannot_write_desktop_workspace(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(profile, "DATABASE", Path(tmp)/"profile.sqlite"):
            profile.apply_profile({"token":"desktop","changes":[
                {"path":["workspace","activeTab"],"value":"dashboard"},
                {"path":["state","activeTab"],"value":"dashboard"}]})
            profile.apply_profile({"token":"phone","changes":[
                {"path":["workspace","activeTab"],"value":"movie"},
                {"path":["state","activeTab"],"value":"movie"},
                {"path":["state","themeMode"],"value":"dark"}]}, mobile=True)
            actual = profile.load_profile()
            self.assertEqual(actual["workspace"]["activeTab"],"dashboard")
            self.assertEqual(actual["state"], {"activeTab":"dashboard","themeMode":"dark"})

    def test_tls_route_only_serves_approved_phone(self):
        import http.client
        import ssl
        import threading
        from contextlib import closing
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        class Service(BaseHTTPRequestHandler):
            def do_HEAD(self):
                self.serve(False)

            def serve(self, body):
                self.send_response(200)
                self.end_headers()

            def log_message(self, *args):
                pass

        secret = "45"*32
        identity = hashlib.sha256(secret.encode()).hexdigest()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link, PAIR=Path(tmp), devices={identity:"Verified phone"}, last_seen={}, connections=set()):
            link.ensure_certificate()
            server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            server_context.minimum_version = ssl.TLSVersion.TLSv1_2
            server_context.load_cert_chain(link.PAIR/"cert", link.PAIR/"key")
            with ThreadingHTTPServer(("127.0.0.1",0),link.mobile_handler(Service,8743)) as server:
                server.socket=server_context.wrap_socket(server.socket,server_side=True)
                worker=threading.Thread(target=server.serve_forever, daemon=True)
                worker.start()
                client_context=ssl.create_default_context(cafile=str(link.PAIR/"cert"))
                # The address is numeric while the private saved cert has a fixed name.
                # Trust still requires the explicit certificate, not the OS default CA set.
                client_context.check_hostname=False
                def status(credential=None):
                    headers={} if credential is None else {"X-Deutsch-Link":credential}
                    with closing(http.client.HTTPSConnection(
                            "127.0.0.1",server.server_port,context=client_context,timeout=4)) as conn:
                        conn.request("HEAD","/api/movies",headers=headers)
                        reply=conn.getresponse()
                        reply.read()
                        return reply.status
                try:
                    self.assertEqual(status(),403)
                    self.assertEqual(status(secret),200)
                    link.devices={}
                    self.assertEqual(status(secret),403)
                finally:
                    server.shutdown()
                    worker.join(2)
