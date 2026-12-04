import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import platform_profile as profile
from mobile_link import ALLOWED


class LibraryTests(unittest.TestCase):
    def test_concurrent_imports_and_retry(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(profile, "DATABASE", Path(temp)/"profile"):
            def send(token, lesson):
                profile.apply_profile({"token": token, "changes": [
                    {"path": ["state", "customLessons"], "before": [], "value": [lesson]}]})
            send("desktop", {"id": 25, "title": "Bahn"})
            mobile = {"id": 25, "title": "Haus", "words": [{"id": "house"}],
                      "exercises": [{"id": "l25_e1"}], "readingText": {"id": "rt_day_25"}}
            send("phone", mobile)
            send("phone", mobile)
            a, b = profile.load_profile()["state"]["customLessons"]
            self.assertEqual((a["id"], b["id"]), (25, 26))
            self.assertEqual(b["exercises"][0]["id"], "l26_e1")
            self.assertEqual(b["readingText"]["id"], "rt_day_26")
            self.assertEqual(b["words"][0]["id"], "house")

    def test_library_ignores_timer_and_statistics(self):
        data = {"state": {"customWords": [], "studyStats": {}}}
        rev = profile.library(data, "")["revision"]
        data["state"]["studyStats"]["ms"] = 3000
        self.assertEqual(profile.library(data, rev), {"revision": rev})
        data["state"]["customWords"].append({"de": "Haus"})
        self.assertEqual(list(profile.library(data, rev)["library"]), ["customWords"])

    def test_mobile_paths(self):
        for path in ("/api/project-backup", "/.platform-data/lan/token", "/assets/platforma.js", "/"):
            self.assertIsNone(ALLOWED.fullmatch(path))
        self.assertIsNotNone(ALLOWED.fullmatch("/media/" + "f"*32 + "/tracks/2/track.vtt"))


if __name__ == "__main__":
    unittest.main()
