import hashlib
import http.client
import io
import json
import tempfile
import threading
import unittest
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import movie_server as server
import platform_profile as profile
import project_backup


class ServerEndpointTests(unittest.TestCase):
    def start_server(self, handler_cls):
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(httpd.shutdown)
        self.addCleanup(httpd.server_close)
        return httpd, httpd.server_port

    def request(self, port, method, path, body=None, headers=None):
        with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=5)) as conn:
            conn.request(method, path, body=body, headers=headers or {})
            res = conn.getresponse()
            return res.status, dict(res.getheaders()), res.read()

    def test_phone_import_and_lesson_lookup(self):
        class MobileHandler(server.Handler):
            mobile = True

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            assets = root / "assets"
            assets.mkdir()
            lessons = [
                {"id": 1, "title": "Eins", "words": [{"id": "w1", "de": "Haus", "uz": "uy"}]},
                {"id": 2, "title": "Zwei", "words": [{"id": "w2", "de": "Zug", "uz": "poyezd"}, {"id": "w3", "de": "Bus", "uz": "avtobus"}]},
            ]
            (assets / "base-lessons.js").write_text(
                "window.desktopBaseLessons = " + json.dumps(lessons) + ";", encoding="utf-8"
            )
            custom_lesson = {"id": 15, "title": "Custom", "words": [{"id": "c1", "de": "Bahnhof", "uz": "vokzal"}]}
            db_path = root / "profile.sqlite3"
            server._cached_base_lessons.cache_clear()
            with patch.object(profile, "DATABASE", db_path), patch.object(server, "ROOT", root):
                profile.apply_profile({
                    "token": "seed-1",
                    "changes": [
                        {"path": ["state", "customLessons"], "before": [], "value": [custom_lesson]},
                        {"path": ["workspace", "activeTab"], "before": None, "value": "movie"},
                    ],
                })
                _, port = self.start_server(MobileHandler)
                with patch.object(server, "PORT", port):
                    headers = {"Host": f"127.0.0.1:{port}", "X-Deutsch-Profile": "1"}
                    status, _, raw = self.request(port, "GET", "/api/study-profile?phone-import", headers=headers)
                    self.assertEqual(status, 200)
                    manifest = json.loads(raw)
                    self.assertNotIn("workspace", manifest["profile"])
                    self.assertNotIn("customLessons", manifest["profile"]["state"])
                    self.assertEqual([(e["kind"], e["id"], e["words"]) for e in manifest["entries"]],
                                     [("base", 1, 1), ("base", 2, 2), ("custom", 15, 1)])

                    for entry, expected in zip(manifest["entries"], [*lessons, custom_lesson]):
                        status, _, part = self.request(
                            port, "GET", f"/api/study-profile?phone-lesson={entry['key']}", headers=headers
                        )
                        self.assertEqual(status, 200)
                        self.assertEqual(json.loads(part), expected)

                    status, _, _ = self.request(
                        port, "GET", "/api/study-profile?phone-lesson=" + "0" * 64, headers=headers
                    )
                    self.assertEqual(status, 409)

    def test_study_profile_post_get_and_csrf_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "profile.sqlite3"
            with patch.object(profile, "DATABASE", db_path):
                _, port = self.start_server(server.Handler)
                with patch.object(server, "PORT", port):
                    host = f"127.0.0.1:{port}"
                    payload = json.dumps({
                        "token": "t1",
                        "changes": [{"path": ["state", "customWords"], "before": [], "value": [{"id": "w1", "de": "Haus", "uz": "uy"}]}],
                    }).encode()
                    # Missing X-Deutsch-Profile header must be rejected.
                    status, _, _ = self.request(port, "POST", "/api/study-profile", body=payload, headers={
                        "Host": host, "Origin": f"http://{host}", "Content-Type": "application/json",
                    })
                    self.assertEqual(status, 403)
                    # Cross-origin POST must be rejected.
                    status, _, _ = self.request(port, "POST", "/api/study-profile", body=payload, headers={
                        "Host": host, "Origin": "http://evil.example", "Content-Type": "application/json",
                        "X-Deutsch-Profile": "1",
                    })
                    self.assertEqual(status, 403)
                    # Valid same-origin POST succeeds and persists.
                    status, _, raw = self.request(port, "POST", "/api/study-profile", body=payload, headers={
                        "Host": host, "Origin": f"http://{host}", "Content-Type": "application/json",
                        "X-Deutsch-Profile": "1",
                    })
                    self.assertEqual(status, 200)
                    self.assertEqual(json.loads(raw), {"saved": True})
                    status, _, saved = self.request(port, "GET", "/api/study-profile", headers={
                        "Host": host, "X-Deutsch-Profile": "1",
                    })
                    self.assertEqual(status, 200)
                    self.assertEqual(json.loads(saved)["state"]["customWords"][0]["de"], "Haus")

    def test_compatible_post_requires_same_origin(self):
        key = "a" * 32
        _, port = self.start_server(server.Handler)
        with patch.object(server, "PORT", port), patch.object(server, "request_conversion", return_value=True) as conv:
            host = f"127.0.0.1:{port}"
            status, _, _ = self.request(port, "POST", f"/api/movies/{key}/compatible", headers={"Host": host})
            self.assertEqual(status, 403)
            conv.assert_not_called()
            status, _, _ = self.request(port, "POST", f"/api/movies/{key}/compatible", headers={
                "Host": host, "Origin": "http://evil.example",
            })
            self.assertEqual(status, 403)
            conv.assert_not_called()
            status, _, _ = self.request(port, "POST", f"/api/movies/{key}/compatible", headers={
                "Host": host, "Origin": f"http://{host}",
            })
            self.assertEqual(status, 202)
            conv.assert_called_once_with(key)

    def test_project_backup_endpoint_streams_verified_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            root.mkdir()
            for name in (
                "index.html", "start.sh", "movie_server.py", "mobile_link.py", "tv_source.py",
                "movie_tracks.py", "movie_words.py", "platform_profile.py", "obsidian_lessons.py",
                "obsidian_graph.py", "project_backup.py", "Movie-qollanma.txt", "Zaxira-qollanma.txt",
            ):
                (root / name).write_text(f"sample:{name}\n", encoding="utf-8")
            (root / "assets").mkdir()
            (root / "assets" / "app.js").write_text("console.log('ok');\n", encoding="utf-8")

            _, port = self.start_server(server.Handler)
            with (patch.object(server, "PORT", port), patch.object(project_backup, "ROOT", root),
                  patch.object(project_backup, "obsidian_vault", return_value=Path(tmp) / "no-vault")):
                host = f"127.0.0.1:{port}"
                status, _, _ = self.request(port, "HEAD", "/api/project-backup", headers={"Host": host})
                self.assertEqual(status, 200)

                valid_profile = {
                    "state": {"customWords": [{"id": "w1", "de": "Haus", "uz": "uy"}]},
                    "workspace": {"positions": {}, "backupResume": {"at": 123456, "media": None}},
                    "movie": {},
                    "captions": "flow",
                    "subtitles": {},
                }
                form = urlencode({"profile": json.dumps(valid_profile)}).encode()
                status, headers, tar_bytes = self.request(port, "POST", "/api/project-backup", body=form, headers={
                    "Host": host,
                    "Origin": f"http://{host}",
                    "Content-Type": "application/x-www-form-urlencoded",
                })
                self.assertEqual(status, 200)
                self.assertEqual(headers.get("Content-Type"), "application/x-tar")

                ticket_headers = {"Host":host,"Origin":f"http://{host}","Content-Type":"application/json","X-Deutsch-Profile":"1"}
                code, _, ticket_raw = self.request(port, "POST", "/api/project-backup-ticket",
                    body=json.dumps({"at":123456,"media":None}), headers=ticket_headers)
                self.assertEqual(code,200)
                ticket_path = json.loads(ticket_raw)["url"]
                code, _, ticket_tar = self.request(port, "GET", ticket_path, headers={"Host":host})
                self.assertEqual(code,200)
                self.assertEqual(self.request(port, "GET", ticket_path, headers={"Host":host})[0],404)
                ticket_archive = Path(tmp)/"ticket.tar"
                ticket_archive.write_bytes(ticket_tar)
                project_backup.verify(ticket_archive)

                archive_path = Path(tmp) / "backup.tar"
                archive_path.write_bytes(tar_bytes)
                project_backup.verify(archive_path)

                # Tampering with an archive byte must fail verification.
                broken_path = Path(tmp) / "broken.tar"
                data = bytearray(tar_bytes)
                idx = data.index(b"sample:index.html")
                data[idx] = ord("X")
                broken_path.write_bytes(data)
                with self.assertRaises(ValueError):
                    project_backup.verify(broken_path)

    def test_loopback_server_bounds_concurrency(self):
        self.assertTrue(server.LoopbackServer.daemon_threads)
        self.assertEqual(server.LoopbackServer.slots._value, 64)


if __name__ == "__main__":
    unittest.main()
