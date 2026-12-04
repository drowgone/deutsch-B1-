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

    def test_same_lesson_across_offline_clients(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(profile, "DATABASE", Path(temp)/"profile"):
            def send(token, items):
                profile.apply_profile({"token":token,"changes":[
                    {"path":["state","customLessons"],"before":[],"value":items}]})
            first = {"id":25,"title":"Zu Hause","words":[{"de":"Haus","id":"old"}]}
            duplicate = {"title":"Zu  Hause","id":30,"sourceJson":"{}","words":[{"id":"new","de":"Haus"}]}
            send("desktop", [first, duplicate])
            send("phone", [duplicate])
            send("retry-new-id", [dict(duplicate,id=25)])
            self.assertEqual(profile.load_profile()["state"]["customLessons"], [first])
            other = dict(duplicate, words=[{"id":"other","de":"Tür"}])
            send("other", [other])
            self.assertEqual(len(profile.load_profile()["state"]["customLessons"]), 2)

    def test_library_syncs_statistics_but_ignores_timer(self):
        data = {"state": {"customWords": [], "studyStats": {}}}
        rev = profile.library(data, "")["revision"]
        data["state"]["timer"] = 3000
        self.assertEqual(profile.library(data, rev), {"revision": rev})
        data["state"]["customWords"].append({"de": "Haus"})
        self.assertEqual(set(profile.library(data, rev)["library"]), {"customWords", "studyStats"})
        rev = profile.library(data, "")["revision"]
        data["state"]["studyStats"]["2026-12-04"] = {"phone:practice:one": {"ms": 3000}}
        self.assertNotEqual(profile.library(data, rev)["revision"], rev)

    def test_phone_retry_does_not_duplicate_time(self):
        path = ["state", "studyStats", "2026-12-04", "phone:practice:one", "ms"]
        self.assertEqual(profile.merge(1000, 4000, 3000, path, False), 4000)
        self.assertEqual(profile.merge(1000, 3000, 4000, path, False), 4000)

    def test_mobile_paths(self):
        for path in ("/api/project-backup", "/.platform-data/lan/token", "/assets/platforma.js", "/"):
            self.assertIsNone(ALLOWED.fullmatch(path))
        self.assertIsNotNone(ALLOWED.fullmatch("/media/" + "f"*32 + "/tracks/2/track.vtt"))


if __name__ == "__main__":
    unittest.main()
