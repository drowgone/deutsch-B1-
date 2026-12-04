import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import movie_server as server


class RecordingNames(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.movies = Path(temp.name)
        overrides = patch.multiple(server, MOVIES=self.movies, CACHE=self.movies / ".cache",
                                   TV_DRAFTS=self.movies / ".recording")
        overrides.start()
        self.addCleanup(overrides.stop)

    def test_same_second_and_retry(self):
        title = "BR Fernsehen Süd - 2026-12-04 08-15-03"
        for token, suffix in [("a", ""), ("b", " (2)"), ("b", " (2)")]:
            source = self.movies / "temp"
            source.write_text(token)
            saved = server.publish_recording(source, title, token * 32)
            source.unlink()
            self.assertEqual(saved, title + suffix)
            path = self.movies / (saved + ".mkv")
            key = server.movie_key(path)
            self.assertEqual(server.recording_id(path, key), token * 32)
            self.assertEqual(server.movie_title(path, key), "BR Fernsehen Süd - 2026-12-04 08:15:03" + suffix)
        self.assertEqual((self.movies / (title + ".mkv")).read_text(), "a")

    def test_old_names_and_user_edits(self):
        for length in (6, 32):
            path = self.movies / ("TV - KiKA - 2026-12-04 10-20-30 - " + "a" * length + ".mkv")
            path.touch()
            key = server.movie_key(path)
            self.assertEqual(server.movie_title(path, key), "KiKA - 2026-12-04 10:20:30")
            custom = server.CACHE / key / "title.txt"
            custom.parent.mkdir(parents=True)
            custom.write_text("Meine Sendung")
            self.assertEqual(server.movie_title(path, key), "Meine Sendung")
        self.assertEqual(server.movie_title(Path("Drama - abcd12.mkv"), "other"), "Drama - abcd12")

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "ffmpeg required")
    def test_offline_upload_keeps_start_time_and_subtitles(self):
        clip = self.movies / "sample.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=64x64",
                        "-f", "lavfi", "-i", "sine", "-c:v", "libx264", "-c:a", "aac",
                        "-t", "1", str(clip)], check=True)
        token = "c" * 32
        draft = server.TV_DRAFTS / "mobile" / token
        draft.mkdir(parents=True)
        meta = dict(channel="KiKA", recordedAt="2025-04-03 02:01:07", ext="mp4",
                    cues=[[0, 800, "Guten Tag!"]])
        (draft / "00000000.part").write_bytes(json.dumps(meta).encode() + b"\n" + clip.read_bytes())
        server.finish_draft(draft)
        path = self.movies / "KiKA - 2025-04-03 02-01-07.mkv"
        self.assertTrue(draft.with_suffix(".saved").exists())
        self.assertEqual(server.recording_id(path, server.movie_key(path)), token)
        stream_types = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                               "stream=codec_type", "-of", "csv=p=0", str(path)])
        self.assertEqual(stream_types.splitlines(), [b"video", b"audio", b"subtitle"])
