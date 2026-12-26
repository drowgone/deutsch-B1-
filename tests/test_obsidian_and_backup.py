import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import obsidian_graph
import obsidian_lessons
import platform_profile
import project_backup


class ObsidianAndBackupTests(unittest.TestCase):
    def test_obsidian_export_links_terms_and_preserves_existing_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            vault = Path(tmp) / "Deutsch B1"
            (vault / ".obsidian").mkdir(parents=True)
            db_path = Path(tmp) / "profile.sqlite3"
            lesson = {
                "id": 14,
                "level": "A1.2",
                "title": "Am Bahnhof",
                "summary": "Vokzalda yo'l so'rash.",
                "words": [
                    {"de": "der Bahnhof", "plural": "die Bahnhöfe", "uz": "vokzal", "meaningDe": "Züge halten hier."},
                    {"de": "zu Hause", "uz": "uyda"},
                ],
                "readingText": {
                    "title": "Reise",
                    "de": "Ich stehe am Bahnhof und bleibe nicht zu Hause.",
                    "uz": "Men vokzaldaman va uyda qolmayman.",
                    "vocab": ["am Bahnhof — vokzalda"],
                    "questions": [{"q": "Wo bin ich?", "ans": True}],
                },
                "dialogue": [{"speaker": "A", "de": "Wo ist der Bahnhof?", "uz": "Vokzal qayerda?"}],
            }
            existing_word = vault / "So‘zlar" / "der Bahnhof.md"
            existing_word.parent.mkdir(parents=True)
            existing_word.write_text("# Custom Note\nKeep me!\n", encoding="utf-8")

            with patch.object(platform_profile, "DATABASE", db_path), patch.object(obsidian_lessons, "VAULT", vault):
                with closing(platform_profile.connect()) as db, db:
                    obsidian_lessons.enqueue(db, {}, {"14": lesson})
                obsidian_lessons.flush(platform_profile.connect)
                with closing(platform_profile.connect()) as db:
                    self.assertEqual(db.execute("SELECT COUNT(*) FROM obsidian_queue").fetchone()[0], 0)

            self.assertEqual(existing_word.read_text(encoding="utf-8"), "# Custom Note\nKeep me!\n")
            self.assertTrue((vault / "Darslar xaritasi.md").is_file())
            self.assertTrue((vault / "Platforma darslari" / "Dars 14.md").is_file())
            reading_md = (vault / "Matnlar" / "14-dars · O‘qish matni.md").read_text(encoding="utf-8")
            self.assertIn("[[So‘zlar/der Bahnhof|Bahnhof]]", reading_md)
            self.assertIn("[[Iboralar/zu Hause|zu Hause]]", reading_md)
            dialog_md = (vault / "Dialoglar" / "14-dars · Dialog.md").read_text(encoding="utf-8")
            self.assertIn("[[So‘zlar/der Bahnhof|Bahnhof]]", dialog_md)

            graph_cfg = json.loads((vault / ".obsidian" / "graph.json").read_text(encoding="utf-8"))
            self.assertTrue(any(g.get("query") == "tag:#deutsch-b1/kun-14" for g in graph_cfg["colorGroups"]))

    def test_project_backup_rejects_symlinks_and_detects_tampering(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            root.mkdir()
            for name in (
                "index.html", "start.sh", "movie_server.py", "mobile_link.py", "tv_source.py",
                "movie_tracks.py", "movie_words.py", "platform_profile.py", "obsidian_lessons.py",
                "obsidian_graph.py", "project_backup.py", "Movie-qollanma.txt", "Zaxira-qollanma.txt",
            ):
                (root / name).write_text(f"{name}\n", encoding="utf-8")
            (root / "assets").mkdir()
            (root / "assets" / "app.js").write_text("ok\n", encoding="utf-8")

            profile = {
                "state": {"customWords": [{"id": "w1", "de": "Haus", "uz": "uy"}]},
                "workspace": {"positions": {}},
                "movie": {},
                "captions": "flow",
                "subtitles": {},
            }
            archive = Path(tmp) / "ok.tar"
            with patch.object(project_backup, "ROOT", root):
                with archive.open("wb") as out:
                    project_backup.write_archive(out, profile)
                project_backup.verify(archive)

                # Symlinks inside the project must be rejected instead of leaking external files.
                (root / "assets" / "link.txt").symlink_to("/etc/hostname")
                bad_tar = Path(tmp) / "bad.tar"
                with self.assertRaises(ValueError):
                    with bad_tar.open("wb") as out:
                        project_backup.write_archive(out, profile)


if __name__ == "__main__":
    unittest.main()
