import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import movie_server as platform


class RecordingDispatchTests(unittest.TestCase):
    def test_finalized_tv_wakes_the_scan_and_enters_the_priority_indexer_without_a_second_scan(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            movies = root / "movie"
            movies.mkdir()
            pending = root / "muxed.mkv"
            pending.write_bytes(b"finished recording")
            wake = Mock()
            wake.wait.side_effect = StopIteration
            fast, normal = Mock(), Mock()
            with patch.multiple(platform, MOVIES=movies, TV_DRAFTS=movies / ".recording",
                                catalog={}, sources={}, external={}, plans={}, catalog_scan_wake=wake,
                                recording_indexers=fast, indexers=normal):
                stem = platform.publish_recording(pending, "TV - test", "a"*32)
                target = movies / (stem + ".mkv")
                wake.set.assert_called_once_with()
                (movies / "not-finalized.mkv").write_bytes(b"unmanaged file")
                with self.assertRaises(StopIteration):
                    platform.watch()
                key = platform.movie_key(target)
                fast.submit.assert_called_once_with(platform.index_movie, target, key)
                normal.submit.assert_not_called()
                self.assertEqual(platform.catalog[key]["status"], "probing")
