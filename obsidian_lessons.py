"""Deliver newly saved lessons to the local Obsidian vault without replacing notes."""
import json
from obsidian_graph import export
from contextlib import closing
from pathlib import Path
from threading import Event

VAULT = Path.home() / "Documents" / "Deutsch B1"
wake = Event()


def lessons(profile):
    state = profile.get("state")
    rows = state.get("customLessons") if isinstance(state, dict) else None
    return {str(r["id"]): r for r in rows or [] if isinstance(r, dict)
            and str(r.get("id", "")).isascii() and str(r.get("id", "")).isdigit()
            and len(str(r["id"])) <= 16}


def enqueue(db, before, after):
    for key in after.keys() - before.keys():
        db.execute("INSERT OR IGNORE INTO obsidian_queue VALUES (?, ?)",
                   (key, json.dumps(after[key], ensure_ascii=False)))


def flush(connect):
    with closing(connect()) as db:
        for key, raw in db.execute("SELECT id, lesson FROM obsidian_queue").fetchall():
            if not (VAULT / ".obsidian").is_dir():
                raise OSError("Deutsch B1 vault topilmadi")
            export(VAULT,json.loads(raw))
            with db:
                db.execute("DELETE FROM obsidian_queue WHERE id=?", (key,))


def worker(connect):
    import sqlite3
    while True:
        wake.clear()
        try:
            flush(connect)
        except (OSError,sqlite3.Error) as exc:
            print("Obsidian:",exc,flush=True)
            wake.wait(30)
        else:
            wake.wait()
