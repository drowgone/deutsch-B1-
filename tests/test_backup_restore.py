from contextlib import closing
import io
import json
import os
from pathlib import Path
import sqlite3
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import platform_profile
import project_backup as backup


class BackupRestoreTests(unittest.TestCase):
    def test_round_trip_includes_non_regenerable_data_and_preserves_movie_timestamp(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root, vault = base / "project", base / "vault"
            root.mkdir()
            for item in backup.REQUIRED:
                if item == "assets":
                    (root / item).mkdir()
                else:
                    (root / item).write_text(item)
            (root / "start.sh").chmod(0o755)
            media = root / "movie" / "clip.mkv"
            media.parent.mkdir()
            media.write_bytes(b"video")
            stamp=1765741040123456789
            os.utime(media, ns=(stamp,stamp))
            files = {
                "movie/.recording/capture/00000000.part":b"pending recording",
                ".movie-cache/"+ "a"*32+"/title.txt":b"Private title",
                ".movie-cache/"+ "a"*32+"/generated.mp4":b"regenerable",
                ".platform-data/lan/key":b"exclude",
                "android/DeutschB1.apk":b"signed APK",
                "android/keystore.properties":b"exclude",
            }
            for name, contents in files.items():
                p=root/name
                p.parent.mkdir(parents=True,exist_ok=True)
                p.write_bytes(contents)
            (vault / ".obsidian").mkdir(parents=True)
            (vault / ".obsidian/plugin-secret.json").write_text("exclude")
            (vault / "Lesson.md").write_text("Notes")
            profile = {"state":{"customWords":[{"id":"w1","de":"Haus","uz":"uy"}]},
                       "workspace":{"positions":{"vocab":90}},"movie":{"position":1},
                       "captions":"word","subtitles":{"one":"draft"}}
            with patch.object(platform_profile,"DATABASE",root/backup.PROFILE):
                with closing(platform_profile.connect()) as db, db:
                    db.execute('INSERT INTO profile VALUES (1,?)',(json.dumps(profile),))
                    db.execute('INSERT INTO applied (token) VALUES (?)',("seen-on-phone",))
                    db.execute('INSERT INTO obsidian_queue VALUES (?,?)',("7","{}"))
            tar = base/"backup.tar"
            with patch.object(backup,"ROOT",root), patch.object(backup,"obsidian_vault",return_value=vault):
                with tar.open("wb") as out:
                    backup.write_archive(out, {"state":{}, "workspace":{"backupResume":{"at":42}}})
            dest=base/"restored"
            self.assertEqual(backup.verify(tar),backup.restore(tar,dest))
            for name in ("movie/.recording/capture/00000000.part",".movie-cache/"+"a"*32+"/title.txt",
                         "android/DeutschB1.apk"):
                self.assertEqual((dest/name).read_bytes(), files[name])
            self.assertEqual((dest/"Obsidian/Deutsch B1/Lesson.md").read_text(),"Notes")
            for name in (".platform-data/lan/key","android/keystore.properties",
                         ".movie-cache/"+"a"*32+"/generated.mp4","Obsidian/Deutsch B1/.obsidian"):
                self.assertFalse((dest/name).exists())
            self.assertEqual((dest/media.relative_to(root)).stat().st_mtime_ns,stamp)
            self.assertTrue(os.access(dest/"start.sh",os.X_OK))
            with closing(sqlite3.connect(dest/backup.PROFILE)) as db:
                restored=platform_profile.read(db)
                self.assertEqual(restored["workspace"].pop("backupResume"),{"at":42})
                self.assertEqual(restored,profile)
                self.assertEqual(db.execute("SELECT token FROM applied").fetchone()[0],"seen-on-phone")
                self.assertEqual(db.execute("SELECT id FROM obsidian_queue").fetchone()[0],"7")
            with self.assertRaises(FileExistsError):
                backup.restore(tar,dest)
            data=tar.read_bytes()
            broken=base/"broken.tar"
            broken.write_bytes(data.rstrip(b"\x00"))
            with self.assertRaises((ValueError,tarfile.TarError)):
                backup.restore(broken,base/"not-published")
            self.assertFalse((base/"not-published").exists())

    def test_restore_declines_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            tar=root/"wrong.tar"
            with tarfile.open(tar,"w") as out:
                info=tarfile.TarInfo(backup.PREFIX+"assets/link")
                info.type=tarfile.SYMTYPE
                info.linkname="other"
                out.addfile(info)
            with self.assertRaises(ValueError):
                backup.restore(tar,root/"unused")
            self.assertFalse((root/"unused").exists())
