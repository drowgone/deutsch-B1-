"""Shared study profile for the loopback server."""
import hashlib
import json
import math
import os
import sqlite3
import obsidian_lessons
from contextlib import closing
from copy import deepcopy
from pathlib import Path

DATABASE = Path(__file__).resolve().parent / ".platform-data" / "profile.sqlite3"
SECTIONS = {"state", "workspace", "movie", "captions", "subtitles"}
ID_LISTS = {"completedLessons", "masteredWords", "favoriteWords", "customLessons",
            "customWords", "customReadingTexts", "customGoetheTasks"}
MISSING = object()


def connect():
    DATABASE.parent.mkdir(mode=0o700, exist_ok=True)
    with os.fdopen(os.open(DATABASE, os.O_CREAT | os.O_WRONLY, 0o600), "wb"):
        pass
    db = sqlite3.connect(DATABASE)
    db.execute("CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS applied (stamp INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS obsidian_queue (id TEXT PRIMARY KEY, lesson TEXT NOT NULL)")
    return db


def read(db):
    row = db.execute("SELECT data FROM profile WHERE id = 1").fetchone()
    return json.loads(row[0]) if row else {}


def load_profile():
    with closing(connect()) as db:
        return read(db)


def library(profile, revision):
    keys = ("studyStats", "customLessons", "customWords", "wordAnnotations", "themeMode",
            "customReadingTexts", "customGoetheTasks", "quizRuns", "quizBestStreak", "practiceEcoFilters")
    state = profile.get("state", {})
    data = {k: state[k] for k in keys if k in state}
    digest = hashlib.sha256(json.dumps(data, ensure_ascii=False).encode()).hexdigest()
    return {"revision": digest} if digest == revision else {"revision": digest, "library": data}


def lesson_key(lesson):
    import unicodedata
    def content(value, key=""):
        if isinstance(value, dict):
            return {k: content(v, k) for k,v in value.items() if k not in ("id", "sourceJson")}
        if isinstance(value, list):
            return [content(v) for v in value]
        if isinstance(value, str):
            if key == "title" and value == str(lesson.get("id")) + "-dars":
                return ""
            return " ".join(unicodedata.normalize("NFC", value).split())
        return value
    return json.dumps(content(lesson), sort_keys=True, ensure_ascii=False)


def unique_lessons(items, previous):
    # Keep the already-saved identity and word history. Do not erase historic duplicates.
    seen = {lesson_key(x) for x in items if str(x["id"]) in previous}
    result = []
    for item in items:
        key = lesson_key(item)
        prior = previous.get(str(item["id"]))
        if prior is None and key in seen:
            continue
        seen.add(key)
        result.append(prior if prior and lesson_key(prior) == key else item)
    return result


def keyed(items):
    return {str(item["id"]) if isinstance(item, dict) and "id" in item
            else json.dumps(item, sort_keys=True, ensure_ascii=False): item for item in items}


def renumber(lesson, number):
    # Keep word IDs (and their SRS history), but rekey automatic lesson-local IDs.
    old = lesson["id"]
    lesson = {**lesson, "id": number}
    def rekey(item, before, after):
        return {**item, "id": after} if isinstance(item, dict) and item.get("id") == before else item
    if lesson.get("readingText"):
        lesson["readingText"] = rekey(lesson["readingText"], f"rt_day_{old}", f"rt_day_{number}")
    if lesson.get("exercises"):
        lesson["exercises"] = [rekey(item, f"l{old}_e{i}", f"l{number}_e{i}")
                               for i, item in enumerate(lesson["exercises"], 1)]
    if lesson.get("goetheTasks"):
        lesson["goetheTasks"] = {k: rekey(v, f"lesson-{old}-{k}", f"lesson-{number}-{k}")
                                 for k, v in lesson["goetheTasks"].items()}
    return lesson


def quiz_run_rank(run):
    if not isinstance(run, dict) or not isinstance(run.get("rounds"), list):
        return (-1, 0, 0)
    end = run.get("ended")
    return (len(run["rounds"]), int(run.get("status") not in (None, "interrupted")),
            end if type(end) is int else 0)


def merge_quiz_runs(current, edited):
    result = current.copy() if isinstance(current, dict) else {}
    for key, run in (edited.items() if isinstance(edited, dict) else ()):
        if quiz_run_rank(run) > quiz_run_rank(result.get(key)) and run.get("id") == key:
            result[key] = run
    return result


def merge(before, value, current, path, initial):
    if path == ["state", "quizRuns"]:
        return merge_quiz_runs(current, value)
    if len(path) == 3 and path[:2] == ["state", "quizRuns"]:
        if quiz_run_rank(value) > quiz_run_rank(current) and value.get("id") == path[2]:
            return value
        return current
    if path == ["state", "quizBestStreak"]:
        return max(0, value if type(value) is int else 0, current if type(current) is int else 0)
    if value is MISSING:
        return MISSING if current == before else current
    if before == value:
        return current
    if current is MISSING or current == before:
        return value

    if (len(path) == 5 and path[:2] == ["state", "studyStats"] and path[3].startswith("phone:")
            and path[4] == "ms" and isinstance(current, int) and isinstance(value, int)):
        return max(current, value)

    counter = path[:2] in (["state", "studyStats"], ["state", "activityLog"])
    if counter and path[-1] in {"ms", "correct", "wrong", "done", "words", "exercises"}:
        if type(current) in (int, float) and type(value) in (int, float):
            if initial:
                return max(current, value)
            return max(0, current + value - (before if type(before) in (int, float) else 0))
    if path == ["state", "bestStreak"] or path == ["state", "articleBestStreak"]:
        if type(current) is int and type(value) is int:
            return max(current, value)

    if path == ["workspace", "focusTimer"]:
        return current
    if len(path) == 2 and path[0] == "workspace" and path[1] in {"ui", "avatarRoute"}:
        return current if initial else value
    if len(path) == 2 and path[0] == "subtitles":
        return current if initial else value

    if isinstance(value, dict) and isinstance(current, dict):
        old = before if isinstance(before, dict) else {}
        result = current.copy()
        for key in dict.fromkeys([*old, *value]):
            resolved = merge(old.get(key, MISSING), value.get(key, MISSING),
                             current.get(key, MISSING), [*path, key], initial)
            if resolved is MISSING:
                result.pop(key, None)
            else:
                result[key] = resolved
        return result

    if len(path) == 2 and path[0] == "state" and path[1] in ID_LISTS:
        if isinstance(value, list) and isinstance(current, list):
            old = keyed(before) if isinstance(before, list) else {}
            edited, result = keyed(value), keyed(current)
            if path[1] == "customLessons":
                # Independent offline imports can both choose the next lesson number.
                existing = {lesson_key(x) for x in result.values()}
                for key, item in list(edited.items()):
                    if key not in old and lesson_key(item) in existing:
                        edited.pop(key)
                        continue
                    if key not in old and key in result and item.get("title") != result[key].get("title"):
                        new = max(map(int, [*result, *edited])) + 1
                        edited.pop(key)
                        edited[str(new)] = renumber(item, new)
            for key in dict.fromkeys([*old, *edited]):
                resolved = merge(old.get(key, MISSING), edited.get(key, MISSING),
                                 result.get(key, MISSING), [*path, key], initial)
                if resolved is MISSING:
                    result.pop(key, None)
                else:
                    result[key] = resolved
            return list(result.values())

    return current if initial else value


_UNSAFE_KEYS = {"__proto__", "constructor", "prototype"}


def checked_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result or key in _UNSAFE_KEYS:
            raise ValueError("Invalid profile field")
        result[key] = value
    return result


def validate_update(payload):
    if not isinstance(payload, dict) or not payload.keys() <= {"token", "changes", "initial"}:
        raise ValueError("Invalid profile update")
    token, changes = payload["token"], payload["changes"]
    if (not isinstance(token, str) or not 1 <= len(token) <= 100
            or not isinstance(changes, list) or len(changes) > 50_000
            or ("initial" in payload and type(payload["initial"]) is not bool)):
        raise ValueError("Invalid profile update")
    for change in changes:
        if not isinstance(change, dict) or not change.keys() <= {"path", "before", "value"}:
            raise ValueError("Invalid profile change")
        path = change["path"]
        if (not isinstance(path, list) or not 1 <= len(path) <= 16
                or not all(isinstance(k, str) and 0 < len(k) <= 1024 and k not in _UNSAFE_KEYS for k in path)
                or path[0] not in SECTIONS):
            raise ValueError("Invalid profile path")
        if len(path) > 3 and path[:2] == ["state", "quizRuns"]:
            raise ValueError("Quiz history updates must contain a complete run")
        if path[0] == "captions":
            # This section is a scalar in caption-display.js, not an object.
            if len(path) != 1 or any(
                key in change and change[key] not in ("flow", "line", "word")
                for key in ("before", "value")
            ):
                raise ValueError("Invalid caption mode")
        elif len(path) == 1 and "value" in change and not isinstance(change["value"], dict):
            raise ValueError("Invalid profile section")
    # Bound work before SQLite or recursive merge, including nested 'before' objects.
    stack = [(iter((payload,)), 0)]
    nodes = 0
    while stack:
        items, depth = stack[-1]
        value = next(items, MISSING)
        if value is MISSING:
            stack.pop()
            continue
        nodes += 1
        if depth > 40 or nodes > 1_500_000:
            raise ValueError("Profile structure too large")
        if isinstance(value, dict):
            if any(not isinstance(k, str) or len(k) > 1024 or k in _UNSAFE_KEYS for k in value):
                raise ValueError("Invalid profile field")
            stack.append((iter(value.values()), depth + 1))
        elif isinstance(value, list):
            stack.append((iter(value), depth + 1))
        elif isinstance(value, float) and not math.isfinite(value):
            raise ValueError("Invalid number")


# Receive feedback follows saved content, not playback position, preferences or study statistics.
WAVE_LIBRARY_KEYS = {"customLessons", "customReadingTexts", "customGoetheTasks", "customWords"}
WAVE_WORD_BYTES = 64 * 1024


def wave_content(profile, paths):
    state = profile.get("state", {})
    result = {}
    if isinstance(state, dict):
        for path in paths:
            if path[0] != "state":
                continue
            for key in WAVE_LIBRARY_KEYS if len(path) == 1 else WAVE_LIBRARY_KEYS.intersection(path[1:2]):
                if isinstance(state.get(key), list):
                    result[key] = state[key]
    if any(path[0] == "subtitles" for path in paths) and isinstance(profile.get("subtitles"), dict):
        result["subtitles"] = profile["subtitles"]
    return result


def wave_kinds(before, after):
    kinds = set()
    category = {"customLessons": "lesson", "customReadingTexts": "reading",
                "customGoetheTasks": "exercise", "customWords": "vocabulary"}
    for kind, rows in after.items():
        if kind == "subtitles":
            def text(row):
                return row.get("text") if isinstance(row, dict) else None
            if any(isinstance(text(row), str) and text(row)
                   and text(row) != text(before.get(kind, {}).get(key))
                   for key, row in rows.items()):
                kinds.add("subtitle")
            continue
        previous = keyed(before.get(kind, []))
        updated = (row for key, row in keyed(rows).items() if isinstance(row, dict) and previous.get(key) != row)
        if kind != "customWords":
            if next(updated, None) is not None:
                kinds.add(category[kind])
        else:
            size = 0
            for row in updated:
                size += len(json.dumps(row, ensure_ascii=False).encode())
                if size >= WAVE_WORD_BYTES:
                    kinds.add(category[kind])
                    break
    return kinds


def apply_profile(payload, *, mobile=False):
    validate_update(payload)
    token, changes = payload["token"], payload["changes"]
    if mobile:
        changes = [c for c in changes if c["path"][:1] != ["workspace"] and c["path"] != ["state", "activeTab"]]
        changes = [
            {k: {dk: dv for dk, dv in v.items() if dk != "activeTab"}
             if k in {"before", "value"} and isinstance(v, dict) else v for k, v in c.items()}
            if c["path"] == ["state"] else c for c in changes
        ]
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM applied WHERE token = ?", (token,)).fetchone():
            return False
        profile = read(db)
        previous_state = profile.get("state", {})
        previous_quiz = previous_state.get("quizRuns")
        previous_best = previous_state.get("quizBestStreak", 0)
        previous_filters = previous_state.get("practiceEcoFilters")
        wave_paths = [c["path"] for c in changes] if mobile else []
        before_wave = deepcopy(wave_content(profile, wave_paths)) if wave_paths else {}
        track = any(c["path"][0] == "state" and (len(c["path"]) == 1 or c["path"][1] == "customLessons") for c in changes)
        before = obsidian_lessons.lessons(profile) if track else {}
        previous = keyed(profile.get("state", {}).get("customLessons", [])) if track else {}
        for change in changes:
            path = change["path"]
            parent = profile
            for key in path[:-1]:
                if not isinstance(parent.get(key), dict):
                    parent[key] = {}
                parent = parent[key]
            key = path[-1]
            value = merge(change.get("before", MISSING), change.get("value", MISSING),
                          parent.get(key, MISSING), path, payload.get("initial") is True)
            if value is MISSING:
                parent.pop(key, None)
            else:
                parent[key] = value
        # Older clients and older backups do not know these keys; never drop them on a whole-state write.
        if "state" in profile:
            current_state = profile["state"]
            if isinstance(previous_quiz, dict) or "quizRuns" in current_state:
                current_state["quizRuns"] = merge_quiz_runs(previous_quiz, current_state.get("quizRuns"))
            best = current_state.get("quizBestStreak", 0)
            best = max(0, best if type(best) is int else 0, previous_best if type(previous_best) is int else 0)
            if best or "quizBestStreak" in current_state:
                current_state["quizBestStreak"] = best
            if isinstance(previous_filters, dict) and "practiceEcoFilters" not in current_state:
                current_state["practiceEcoFilters"] = previous_filters
        if track and isinstance(profile.get("state", {}).get("customLessons"), list):
            profile["state"]["customLessons"] = unique_lessons(profile["state"]["customLessons"], previous)
        received_content = wave_kinds(before_wave, wave_content(profile, wave_paths)) if wave_paths else set()
        encoded = json.dumps(profile, ensure_ascii=False, allow_nan=False)
        db.execute("INSERT OR REPLACE INTO profile (id, data) VALUES (1, ?)", (encoded,))
        db.execute("INSERT INTO applied (token) VALUES (?)", (token,))
        db.execute("DELETE FROM applied WHERE stamp <= (SELECT max(stamp) - 512 FROM applied)")
        if track:
            obsidian_lessons.enqueue(db,before,obsidian_lessons.lessons(profile))
    if track:
        obsidian_lessons.wake.set()
    return received_content if mobile else bool(changes)
