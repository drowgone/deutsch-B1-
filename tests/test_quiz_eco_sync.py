import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import platform_profile as profile


class QuizEcoSync(unittest.TestCase):
    def test_two_devices_keep_both_histories_and_highest_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(profile, "DATABASE", Path(tmp) / "profile.sqlite3"):
            self.push("web", {"quizRuns": {"web-a": self.run_data("web-a", 2)}, "quizBestStreak": 9})
            self.push("phone", {"quizRuns": {"phone-b": self.run_data("phone-b", 3)}, "quizBestStreak": 5}, mobile=True)
            self.push("old", {"favoriteWords": ["existing"]})
            result = profile.library(profile.load_profile(), "")["library"]
            self.assertEqual(set(result["quizRuns"]), {"web-a", "phone-b"})
            self.assertEqual(result["quizBestStreak"], 9)

    def test_shorter_retry_does_not_replace_run_or_overwrite_unrelated_filter(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(profile, "DATABASE", Path(tmp) / "profile.sqlite3"):
            self.push("initial", {"quizRuns": {"a": self.run_data("a", 3)}, "practiceEcoFilters": {"fcLevel": "all", "fcDifficulty": "all"}})
            profile.apply_profile({"token":"from-web","changes":[
                {"path":["state","practiceEcoFilters","fcLevel"],"before":"all","value":"A1"}
            ]})
            profile.apply_profile({"token":"from-phone","changes":[
                {"path":["state","quizRuns","a"],"value":self.run_data("a",1)},
                {"path":["state","practiceEcoFilters","fcDifficulty"],"before":"all","value":"oson"}
            ]}, mobile=True)
            result = profile.library(profile.load_profile(), "")["library"]
            self.assertEqual(len(result["quizRuns"]["a"]["rounds"]), 3)
            self.assertEqual(result["practiceEcoFilters"], {"fcLevel": "A1", "fcDifficulty":"oson"})
            self.assertNotIn("library",profile.library(profile.load_profile(),profile.library(profile.load_profile(),"")["revision"]))

    @staticmethod
    def run_data(key, count):
        return {"id":key,"rounds":[{}]*count,"status":"exit","started":1,"ended":2}

    @staticmethod
    def push(token, state, mobile=False):
        profile.apply_profile({"token":token,"changes":[{"path":["state"],"value":state}]},mobile=mobile)
