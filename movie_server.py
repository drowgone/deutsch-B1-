#!/usr/bin/env python3
"""Watch movie/ and serve browser-ready German shadowing tracks on loopback."""
import tv_source
import mobile_link
import movie_tracks
import movie_words
import platform_profile
import project_backup
import sqlite3

import argparse
import errno
import hashlib
import json
import math
import mimetypes
import os
import re
import shutil
import secrets
import subprocess
import sys
import tempfile
import uuid
import html
import threading
import time
import webbrowser
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parent
MOVIES = ROOT / "movie"
CACHE = ROOT / ".movie-cache"
PORT = 8743
PROJECT_ID = hashlib.sha256(os.fsencode(ROOT)).hexdigest()
catalog = {}
_backup_tickets = {}
_backup_tickets_lock = threading.Lock()
lock = threading.Lock()
_quiz_speech_slots = threading.BoundedSemaphore(2)


class StudyTransferSignals:
    """Recent directions and content categories only, never names or profile data."""
    CATEGORIES = frozenset({"lesson", "video", "subtitle", "vocabulary", "reading", "exercise"})

    def __init__(self):
        self._lock = threading.Lock()
        self._epoch = uuid.uuid4().hex[:12]
        self._sequence = 0
        self._recent = deque(maxlen=128)

    def record(self, direction, kinds=()):
        with self._lock:
            self._sequence += 1
            self._recent.append((self._sequence, time.monotonic(), direction,
                                 self.CATEGORIES.intersection(kinds) if direction == "receive" else ()))

    def snapshot(self, cursor):
        with self._lock:
            marker = f"{self._epoch}:{self._sequence}"
            results = {"cursor": marker, "directions": [], "receivePolicy": "content-v2", "received": []}
            if not re.fullmatch(re.escape(self._epoch) + r":[0-9]{1,16}", cursor or ""):
                return results
            after = int(cursor.split(":")[1])
            cutoff = time.monotonic() - 5
            recent = [(direction, kinds) for sequence, stamp, direction, kinds in self._recent
                      if sequence > after and stamp >= cutoff]
            results["directions"] = list(dict.fromkeys(direction for direction, _ in recent))
            results["received"] = sorted({kind for _, kinds in recent for kind in kinds})
            return results


study_transfers = StudyTransferSignals()


def german(stream):
    tags = stream.get("tags", {})
    return (tags.get("language", "").lower().split("-")[0] in {"de", "deu", "ger"}
            or re.search(r"\b(deutsch|german|allemand)\b", tags.get("title", ""), re.I))


# Indexing and subtitle extraction must stay available during a long conversion.
indexers = ThreadPoolExecutor(max_workers=2)
recording_indexers = ThreadPoolExecutor(max_workers=1)
encoder = ThreadPoolExecutor(max_workers=1)
sources = {}
plans = {}
external = {}
track_locks = [threading.Lock() for _ in range(43)]


def update(key, **fields):
    with lock:
        if key in catalog:
            catalog[key].update(fields)


def convert(key, path, streams, duration):
    video, audio, picture = streams
    dest = CACHE / key
    temp = dest / "working.mp4"
    try:
        update(key, compatible="encoding", percent=0)
        cmd = ["ffmpeg", "-y", "-nostdin", "-loglevel", "error", "-progress", "pipe:1",
               "-nostats", "-copyts", "-start_at_zero", "-i", str(path)]
        if picture:
            overlay = f"[0:{video['index']}][0:{picture['index']}]overlay=eof_action=pass[pictured]"
            cmd += ["-filter_complex", overlay, "-map", "[pictured]"]
        else:
            cmd += ["-map", f"0:{video['index']}"]
        if audio:
            cmd += ["-map", f"0:{audio['index']}"]
            if audio["codec_name"] == "aac" and audio.get("channels", 0) <= 2:
                cmd += ["-c:a", "copy"]
            else:
                cmd += ["-c:a", "aac", "-ac", "2", "-b:a", "160k"]
        if not picture and video["codec_name"] == "h264" and video.get("pix_fmt") == "yuv420p":
            cmd += ["-c:v", "copy"]
        else:
            cmd += ["-c:v", "libx264", "-preset", "veryfast", "-threads", "4", "-pix_fmt", "yuv420p"]
            if not picture:
                cmd += ["-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2"]
        cmd += ["-map_chapters", "-1", "-movflags", "+faststart", str(temp)]
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True) as proc:
            for line in proc.stdout:
                with lock:
                    removed = key not in catalog
                if removed:
                    proc.terminate()
                    return
                if duration and line.startswith("out_time_us="):
                    value = line.strip().partition("=")[2]
                    if value.lstrip("-").isdigit():
                        percent = max(0, min(99, int(int(value) / (duration * 10000))))
                        update(key, percent=percent)
            if proc.wait():
                raise ValueError("FFmpeg konvertatsiyani tugata olmadi.")
        temp.replace(dest / "video.mp4")
        update(key, compatible="ready", percent=100)
    except Exception as error:
        print(path.name, str(error), flush=True)
        update(key, compatible="error")
    finally:
        temp.unlink(missing_ok=True)


def request_conversion(key):
    with lock:
        entry = catalog.get(key)
        if not entry or key not in plans:
            return False
        if entry.get("compatible") is None:
            entry["compatible"] = "queued"
            encoder.submit(convert, key, *plans[key])
        return True


transcripts = ThreadPoolExecutor(max_workers=1)


def prepare_recording_transcript(path, key):
    try:
        if path.exists() and movie_key(path) == key:
            movie_words.export(path)
    except FileExistsError:
        pass
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print("TV transcript:", error, flush=True)
        update(key, transcriptStatus="error")
        return
    update(key, transcriptStatus="ready")


def index_movie(path, key):
    dest = CACHE / key
    try:
        dest.mkdir(exist_ok=True)
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)], timeout=90))
        streams = probe["streams"]
        video = next((s for s in streams if s["codec_type"] == "video" and not s["disposition"].get("attached_pic")), None)
        if not video:
            raise ValueError("Video treki topilmadi.")
        audios = [s for s in streams if s["codec_type"] == "audio"]
        audio = next((s for s in audios if german(s)), audios[0] if audios else None)
        subtitles = [s for s in streams if s["codec_type"] == "subtitle"]
        bitmap = {"hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub"}
        def priority(s):
            title = s.get("tags", {}).get("title", "").lower()
            forced = s["disposition"].get("forced") or "forced" in title
            return (bool(forced), "sdh" in title, not s["disposition"].get("default"))
        german_subs = sorted((s for s in subtitles if german(s)), key=priority)
        sub = next((s for s in german_subs if s["codec_name"] not in bitmap), None)
        picture = german_subs[0] if german_subs and not sub else None
        if not sub and not picture:
            text_subs = [s for s in subtitles if s["codec_name"] not in bitmap]
            sub = min(text_subs, key=lambda s: (s.get("tags", {}).get("language") != "eng", priority(s)), default=None)
        sub_lang = ("de" if sub and german(sub) else sub.get("tags", {}).get("language", "und") if sub else "")
        sub_lang = {"eng": "en"}.get(sub_lang, sub_lang)
        preferred_sub = sub or picture
        if picture and picture["codec_name"] == "hdmv_pgs_subtitle":
            picture = None  # PGS is rendered as a selectable overlay, including on direct MKVs.
        # Browsers can pick the first or the default track. Both must be the intended audio.
        direct_audio = not audio or (audio is audios[0] and audio["codec_name"] in {"aac", "opus", "vorbis", "mp3"}
                                     and not any(a["disposition"].get("default") for a in audios[1:]))
        direct = bool(not picture and direct_audio and video["codec_name"] in {"av1", "vp8", "vp9", "h264"})
        cached = (dest / "video.mp4").is_file()
        duration = float(probe["format"].get("duration", 0))
        # Long, incompatible videos can start from any timestamp without a complete MP4.
        streaming = bool(duration > 600 and not picture and not cached and not direct
                         and video["codec_name"] != "h264")
        with lock:
            if key not in catalog:
                return
            plans[key] = (path, (video, audio, picture), duration)
        tracks = [movie_tracks.embedded(s) for s in subtitles]
        cached_sub = bool(sub and (dest / "sub.vtt").is_file())
        update(key, status="indexed", tracks=tracks, defaultTrack=str(preferred_sub["index"]) if preferred_sub else None,
               wordChunk=movie_words.CHUNK if audio and german(audio) and movie_words.available() else 0, direct=direct, streaming=streaming, duration=duration, subLang=sub_lang, compatible="ready" if cached else None,
               audio="Nemischa audio" if audio and german(audio) else ("Asl audio · nemischa trek aniqlanmadi" if audio else "Audio treki yo‘q"),
               sub=cached_sub, note=(("" if cached_sub else "Subtitr ajratilmoqda…") if sub else
               ("Nemischa rasmli subtitr" if picture else "Nemischa subtitr topilmadi.")))
        if ((path.name.startswith("TV - ") or recording_id(path, key)) and not subtitles and audio and german(audio)
                and movie_words.available() and not path.with_name(path.stem.rstrip(".") + ".auto.words.de.srt").exists()):
            update(key, transcriptStatus="preparing")
            transcripts.submit(prepare_recording_transcript, path, key)
        if not direct and not cached and not streaming:
            request_conversion(key)
        if sub and not cached_sub:
            tmp = dest / "working.vtt"
            try:
                subprocess.run(["ffmpeg", "-y", "-nostdin", "-loglevel", "error", "-copyts", "-start_at_zero",
                                "-i", str(path), "-map", f"0:{sub['index']}", "-c:s", "webvtt", str(tmp)], check=True)
                tmp.replace(dest / "sub.vtt")
                update(key, sub=True, note="")
            except (OSError, subprocess.SubprocessError):
                update(key, note="Subtitrni ajratib bo‘lmadi.")
            finally:
                tmp.unlink(missing_ok=True)
    except Exception as error:
        print(path.name, str(error), flush=True)
        update(key, status="error", note="MKV faylini o‘qib bo‘lmadi.")


TRASH_LIFETIME = 7 * 24 * 3600


def movie_key(path, name=None):
    stat = path.stat()
    return hashlib.sha256(f"{name or path.name}:{stat.st_size}:{stat.st_mtime_ns}".encode()).hexdigest()[:32]


LEGACY_TV_NAME = re.compile(
    r"TV - (.+ - \d{4}-\d{2}-\d{2} )(\d{2}-\d{2}-\d{2}) - ([0-9a-f]{32}|[0-9a-f]{6})")


def recording_id(path, key):
    old = LEGACY_TV_NAME.fullmatch(path.stem)
    if old and len(old[3]) == 32:
        return old[3]
    try:
        return (TV_DRAFTS / "ids" / key).read_text(encoding="ascii")
    except FileNotFoundError:
        return None


def movie_title(path, key):
    try:
        return (CACHE / key / "title.txt").read_text(encoding="utf-8")
    except FileNotFoundError:
        old = LEGACY_TV_NAME.fullmatch(path.stem)
        if old:
            return old[1] + old[2].replace("-", ":")
        if recording_id(path, key):
            return re.sub(r"(\d\d)-(\d\d)-(\d\d)(?=(?: \(\d+\))?$)",
                          r"\1:\2:\3", path.stem)
        return path.stem


def trash_items():
    # Each original removal already used a dedicated directory. Its mtime
    # records the move even for videos trashed before this UI existed.
    trash = MOVIES / ".trash"
    if trash.is_symlink():
        raise OSError("Invalid trash directory")
    for folder in trash.glob("*"):
        if folder.is_symlink() or not folder.is_dir() or not re.fullmatch(r"[0-9a-f]{32}", folder.name):
            continue
        files = list(folder.iterdir())
        if len(files) == 1 and files[0].suffix.lower() == ".mkv" and not files[0].is_symlink() and files[0].is_file():
            yield files[0], folder.stat().st_mtime + TRASH_LIFETIME


@lru_cache(maxsize=256)
def trash_duration(path, size, mtime_ns):
    try:
        result = subprocess.run([
            "ffprobe", "-v", "error", "-protocol_whitelist", "file",
            "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)
        ], capture_output=True, text=True, timeout=2, check=True)
        duration = float(result.stdout.strip())
        return duration if math.isfinite(duration) and duration > 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def trash_catalog():
    items = []
    for file, end in trash_items():
        if end <= time.time():
            continue
        try:
            stat = file.stat()
            label = movie_title(file, movie_key(file))
        except OSError:
            continue
        items.append({"id": file.parent.name, "name": label, "expires": end,
                      "sizeBytes": stat.st_size, "duration": trash_duration(file, stat.st_size, stat.st_mtime_ns)})
    return sorted(items, key=lambda item: item["expires"], reverse=True)


thumbnail_slots = threading.Semaphore(2)


@lru_cache(maxsize=96)
def movie_thumbnail(path, identity):
    with thumbnail_slots:
        fallback = b""
        # Opening slates are often fully black; prefer a representative later frame.
        for position in ("35", "8", "1", "0"):
            result = subprocess.run([
                "ffmpeg", "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file",
                "-ss", position, "-threads", "1", "-i", str(path), "-map", "0:v:0",
                "-frames:v", "1", "-vf", "scale=192:108:force_original_aspect_ratio=decrease",
                "-threads", "1", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"
            ], capture_output=True, timeout=10)
            if result.returncode == 0 and result.stdout:
                if len(result.stdout) > len(fallback):
                    fallback = result.stdout
                if len(result.stdout) > 700:
                    return result.stdout
        if fallback:
            return fallback
    raise ValueError("No video frame")


def purge_video(path):
    key = movie_key(path)
    if key not in catalog and (CACHE / key).is_dir():
        shutil.rmtree(CACHE / key)
    path.unlink()
    (TV_DRAFTS / "ids" / key).unlink(missing_ok=True)
    path.parent.rmdir()


def clean_trash():
    with lock:
        for path, expires in trash_items():
            if expires <= time.time():
                purge_video(path)


catalog_scan_wake = threading.Event()


def watch():
    previous = set()
    next_cleanup = 0
    while True:
        if time.monotonic() >= next_cleanup:
            try:
                clean_trash()
            except OSError as error:
                print("Movie trash:", error, flush=True)
            next_cleanup = time.monotonic() + 60
        seen = set()
        files = list(MOVIES.glob("*"))
        subs = [f for f in files if f.suffix.lower() in {".vtt", ".srt"} and not f.is_symlink() and f.is_file()]
        for path in files:
            if path.suffix.lower() != ".mkv" or path.is_symlink() or not path.is_file():
                continue
            try:
                key = movie_key(path)
                size_bytes = path.stat().st_size if key not in previous else None
            except OSError:
                continue
            seen.add(key)
            sidecars = movie_tracks.sidecars(path, subs)
            with lock:
                sources[key] = path
                if key not in catalog:
                    catalog[key] = {"id": key, "name": movie_title(path, key), "status": "pending",
                                    "sizeBytes": size_bytes if size_bytes is not None else path.stat().st_size}
                    recording = recording_id(path, key)
                    if recording:
                        catalog[key]["recordingId"] = recording
                    if recording or path.name.startswith("TV - "):
                        catalog[key]["tvRecording"] = True
                entry = catalog[key]
                external[key] = {t["id"]: path for t,path in sidecars}
                entry["files"] = [t for t,_ in sidecars]
                # TV recordings are linked only after muxing completes: no extra stability scan.
                start = (key in previous or entry.get("recordingId")) and entry["status"] == "pending"
                if start:
                    entry["status"] = "probing"
                is_final_recording = bool(entry.get("recordingId"))
            if start:
                (recording_indexers if is_final_recording else indexers).submit(index_movie, path, key)
        with lock:
            for key in catalog.keys() - seen:
                del catalog[key]
                external.pop(key, None)
                sources.pop(key, None)
                plans.pop(key, None)
        previous = seen
        catalog_scan_wake.wait(1)
        catalog_scan_wake.clear()


def publish_recording(out, title, session):
    # The private mapping survives cache clears, trash/restore and display renames.
    # Never overwrite another recording made in the same second.
    ids = TV_DRAFTS / "ids"
    ids.mkdir(parents=True, exist_ok=True)
    with lock:
        number = 1
        while True:
            stem = title if number == 1 else f"{title} ({number})"
            target = MOVIES / (stem + ".mkv")
            if target.is_file() and recording_id(target, movie_key(target)) == session:
                return stem
            if not target.exists():
                marker = ids / movie_key(out, target.name)
                marker.write_text(session, encoding="ascii")
                try:
                    os.link(out, target)
                    catalog_scan_wake.set()
                    return stem
                except FileExistsError:
                    marker.unlink(missing_ok=True)
            number += 1


def save_tv_clip(source, folder, channel, ext, cues, stamp=None, session=None):
    name = re.sub(r"[^\w .-]", "", channel)[:64].strip(" .") or "TV"
    if not isinstance(stamp, str) or not re.fullmatch(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", stamp):
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    title = f"{name} - {stamp.replace(':','-')}"
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
           "-f", "mov" if ext == "mp4" else "matroska", "-i", str(source)]
    if cues:
        def stamp(ms):
            return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02}.{ms%1000:03}"
        sub = folder / "captions.vtt"
        with sub.open("w", encoding="utf8") as f:
            f.write("WEBVTT\n\n")
            for start, end, text in cues:
                if not (type(start) is int and type(end) is int and 0 <= start < end and isinstance(text,str)):
                    raise ValueError("Invalid cue")
                f.write(f"{stamp(start)} --> {stamp(end)}\n{html.escape(' '.join(text.split()))}\n\n")
        cmd += ["-f","webvtt","-i",str(sub)]
    cmd += ["-map","0:v:0","-map","0:a:0","-c","copy","-metadata:s:a:0","language=deu"]
    if cues:
        cmd += ["-map","1:0","-c:s","srt","-metadata:s:s:0","language=deu","-disposition:s:0","default"]
    out = folder / "ready.mkv"
    subprocess.run(cmd+[str(out)],check=True,timeout=600)
    return publish_recording(out, title, session or uuid.uuid4().hex)


# Each committed part contains the MediaRecorder bytes and that interval's cues.
# Atomic replacement keeps an interrupted upload out of the recovery sequence.
TV_DRAFTS = MOVIES / ".recording"
draft_locks = [threading.Lock() for _ in range(32)]


def draft_lock(key):
    return draft_locks[int(key[:2], 16) % len(draft_locks)]


def finish_draft(folder):
    parts = sorted(folder.glob("*.part"))
    if not parts:
        raise ValueError("Empty recording")
    cues = []
    with tempfile.TemporaryDirectory(dir=MOVIES) as tmp:
        work = Path(tmp)
        with (work / "input").open("wb") as dest:
            for index, part in enumerate(parts):
                if part.stem != f"{index:08d}":
                    raise ValueError("Missing recording part")
                with part.open("rb") as src:
                    meta = json.loads(src.readline())
                    if index == 0:
                        channel = meta["channel"]
                        stamp = meta.get("recordedAt") or time.strftime(
                            "%Y-%m-%d %H:%M:%S", time.localtime(part.stat().st_mtime))
                        ext = meta["ext"]
                        if ext == "hls":
                            break
                    for start, end, text in meta["cues"]:
                        if cues and cues[-1][1:] == [start, text]:
                            cues[-1][1] = end
                        else:
                            cues.append([start, end, text])
                    shutil.copyfileobj(src, dest)
        if ext == "hls":
            (work / "input").unlink()
            cues = tv_source.assemble(parts, work)
        save_tv_clip(work / "input", work, channel, ext, cues, stamp, folder.name)
    if folder.parent == TV_DRAFTS / "mobile":
        folder.with_suffix(".saved").touch()
        study_transfers.record("receive", ("video",))
    shutil.rmtree(folder)


def recover_recordings():
    while True:
        for folder in TV_DRAFTS.glob("*"):
            if not re.fullmatch("[0-9a-f]{32}", folder.name) or folder.is_symlink():
                continue
            with draft_lock(folder.name):
                try:
                    if folder.is_dir() and time.time()-folder.stat().st_mtime > 45:
                        finish_draft(folder)
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    if folder.is_dir():
                        os.utime(folder)
                    print("TV recording recovery:", error, flush=True)
        time.sleep(15)


@lru_cache(maxsize=4)
def _cached_base_lessons(mtime_ns, size):
    source = (ROOT / "assets/base-lessons.js").read_text(encoding="utf-8").strip()
    prefix = "window.desktopBaseLessons ="
    if not source.startswith(prefix):
        raise ValueError("Invalid base-lessons.js format")
    base = json.loads(source[len(prefix):].strip().removesuffix(";"))
    entries = []
    by_hash = {}
    for lesson in base:
        digest = hashlib.sha256(json.dumps(lesson, sort_keys=True).encode()).hexdigest()
        entries.append(dict(key=digest, kind="base", id=lesson["id"], words=len(lesson.get("words", []))))
        by_hash[digest] = lesson
    return base, entries, by_hash


def base_lessons_index():
    stat = (ROOT / "assets/base-lessons.js").stat()
    return _cached_base_lessons(stat.st_mtime_ns, stat.st_size)


class Handler(BaseHTTPRequestHandler):
    mobile = False

    def do_GET(self):
        self.serve(True)

    def do_HEAD(self):
        self.serve(False)

    def do_POST(self):
        self.serve(False)

    def stream_clip(self, key, body):
        with lock:
            entry = catalog.get(key, {})
            if not entry.get("streaming"):
                return self.send_error(404)
            path, (video, audio, _), duration = plans[key]
        try:
            start = float(parse_qs(urlsplit(self.path).query).get("start", ["0"])[0])
            if not math.isfinite(start) or not 0 <= start < duration:
                raise ValueError
        except ValueError:
            return self.send_error(400)
        self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not body:
            return
        cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", str(start),
               "-threads", "4", "-i", str(path), "-map", f"0:{video['index']}"]
        if audio:
            cmd += ["-map", f"0:{audio['index']}", "-c:a", "aac", "-ac", "2"]
        cmd += ["-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-preset", "ultrafast", "-threads", "4", "-g", "24", "-map_chapters", "-1",
                "-movflags", "empty_moov+default_base_moof+frag_keyframe", "-f", "mp4", "pipe:1"]
        with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
            try:
                shutil.copyfileobj(proc.stdout, self.wfile, length=65536)
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                proc.stdout.close()
                if proc.poll() is None:
                    proc.terminate()

    def send_project_archive(self, profile=None):
        self.send_response(200)
        self.send_header('Content-Type', 'application/x-tar')
        self.send_header('Content-Disposition', 'attachment; filename="Deutsch-B1-' + time.strftime('%Y%m%d-%H%M%S') + '.tar"')
        self.end_headers()
        try:
            project_backup.write_archive(self.wfile, profile)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (ValueError, OSError, sqlite3.Error) as error:
            print("Backup:", error, flush=True)

    def study_profile(self, body):
        host = self.headers["Host"]
        if (self.headers.get("Origin") not in (None, "http://" + host)
                or self.headers.get("Sec-Fetch-Site") not in (None, "none", "same-origin")
                or self.headers.get("X-Deutsch-Profile") != "1"):
            return self.send_error(403)
        try:
            if self.command == "POST":
                if self.headers.get_content_type() != "application/json":
                    return self.send_error(415)
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 64 * 1024 * 1024:
                    return self.send_error(413)
                raw = self.rfile.read(size)
                if len(raw) != size:
                    return self.send_error(400)
                payload = json.loads(raw.decode("utf-8"), object_pairs_hook=platform_profile.checked_json_object)
                received_content = platform_profile.apply_profile(payload, mobile=self.mobile)
                if self.mobile and received_content:
                    study_transfers.record("receive", received_content)
                response = b'{"saved":true}'
            else:
                profile = platform_profile.load_profile()
                if self.mobile:
                    profile.pop("workspace", None)
                query = urlsplit(self.path).query
                if self.mobile and query == "first-phone-profile":
                    profile["baseLessons"] = base_lessons_index()[0]
                elif self.mobile and (query == "phone-import" or query.startswith("phone-lesson=")):
                    _, base_entries, base_by_hash = base_lessons_index()
                    state = profile.get("state", {})
                    custom = state.pop("customLessons", [])
                    requested = query.partition("=")[2]
                    if requested:
                        found = base_by_hash.get(requested)
                        if found is None:
                            for lesson in custom:
                                digest = hashlib.sha256(json.dumps(lesson, sort_keys=True).encode()).hexdigest()
                                if digest == requested:
                                    found = lesson
                                    break
                        if found is None:
                            return self.send_error(409)
                        profile = found
                    else:
                        entries = list(base_entries)
                        for lesson in custom:
                            digest = hashlib.sha256(json.dumps(lesson, sort_keys=True).encode()).hexdigest()
                            entries.append(dict(key=digest, kind="custom", id=lesson["id"], words=len(lesson.get("words", []))))
                        profile = dict(entries=entries, profile=profile)
                elif query.startswith("library="):
                    profile = platform_profile.library(profile, query[8:])
                elif query == "focus-timer":
                    profile = {"focusTimer": profile.get("workspace", {}).get("focusTimer")}
                response = json.dumps(profile, ensure_ascii=False).encode()
        except (KeyError, TypeError, ValueError, RecursionError):
            return self.send_error(400)
        except (OSError, sqlite3.Error) as error:
            print("Study profile:", error, flush=True)
            return self.send_error(503)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        if body or self.command == "POST":
            try:
                self.wfile.write(response)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def quiz_pronunciation(self, origin):
        if (self.mobile or self.command != "POST" or origin != "http://" + self.headers["Host"]
                or self.headers.get_all("X-Deutsch-Quiz-Speech") != ["1"]):
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048:
                return self.send_error(413)
            data = json.loads(self.rfile.read(size))
            text = data.get("text", "").strip() if isinstance(data, dict) and isinstance(data.get("text"), str) else ""
            if not text or len(text) > 160 or not text.isprintable():
                return self.send_error(400)
            spoken = text.encode("utf-8")
        except (ValueError, RecursionError):
            return self.send_error(400)
        binary = shutil.which("espeak-ng")
        if not binary or not _quiz_speech_slots.acquire(blocking=False):
            return self.send_error(503)
        try:
            wave = bytearray(subprocess.run([binary, "-v", "de", "--stdout", "--stdin"],
                input=spoken, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=3, check=True).stdout)
        except (subprocess.SubprocessError, OSError):
            return self.send_error(503)
        finally:
            _quiz_speech_slots.release()
        if len(wave) < 44 or wave[:4] != b"RIFF" or wave[36:40] != b"data":
            return self.send_error(503)
        # stdout uses placeholder sizes because it cannot seek back through the pipe.
        wave[4:8] = (len(wave) - 8).to_bytes(4, "little")
        wave[40:44] = (len(wave) - 44).to_bytes(4, "little")
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(wave)))
        self.end_headers()
        try:
            self.wfile.write(wave)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def serve(self, body):
        framing = ("Host", "Origin", "Content-Length", "Content-Type", "X-Deutsch-Profile", "X-TV-Metadata")
        if (self.headers.get("Transfer-Encoding") is not None
                or any(len(self.headers.get_all(h, [])) > 1 for h in framing)):
            return self.send_error(400)
        if self.headers.get("Host") not in {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}:
            return self.send_error(403)
        origin = self.headers.get("Origin")
        if (origin and origin != "http://" + self.headers["Host"]) or (
                not self.mobile and self.headers.get("Sec-Fetch-Site") in {"cross-site", "same-site"}):
            return self.send_error(403)
        path = unquote(urlsplit(self.path).path)
        if path == "/api/quiz-pronunciation":
            return self.quiz_pronunciation(origin)
        thumbnail = re.fullmatch(r"/api/(movies|movie-trash)/([0-9a-f]{32})/thumbnail", path)
        if thumbnail and self.command in {"GET", "HEAD"}:
            with lock:
                key = thumbnail[2]
                if thumbnail[1] == "movies":
                    file = sources.get(key)
                else:
                    file = next((f for f, end in trash_items() if f.parent.name == key and end > time.time()), None)
            if not file:
                return self.send_error(404)
            try:
                image = movie_thumbnail(file, key)
            except (OSError, ValueError, subprocess.TimeoutExpired):
                return self.send_error(422)
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(image)))
            self.send_header("Cache-Control", "private, no-cache")
            self.end_headers()
            if body:
                self.wfile.write(image)
            return
        trash_action = re.fullmatch(r"/api/movie-trash/([0-9a-f]{32})/(restore|purge)", path)
        rename = re.fullmatch(r"/api/movies/([0-9a-f]{32})/title", path)
        if trash_action or rename:
            if self.command != "POST" or origin != "http://" + self.headers["Host"]:
                return self.send_error(403)
            try:
                if rename:
                    size = int(self.headers.get("Content-Length", 0))
                    if not 0 < size <= 4096:
                        return self.send_error(400)
                    title = self.rfile.read(size).decode().strip()
                    if not title or len(title) > 200 or not title.isprintable():
                        return self.send_error(400)
                with lock:
                    if rename:
                        key = rename[1]
                        if key not in catalog:
                            return self.send_error(404)
                        target = CACHE / key / "title.txt"
                        target.parent.mkdir(exist_ok=True)
                        temp = target.with_suffix(".tmp")
                        temp.write_text(title, encoding="utf-8")
                        temp.replace(target)
                        catalog[key]["name"] = title
                    else:
                        item = next(((f, end) for f, end in trash_items() if f.parent.name == trash_action[1]), None)
                        if not item:
                            return self.send_error(404)
                        file, expires = item
                        if trash_action[2] == "purge" or expires <= time.time():
                            purge_video(file)
                            if trash_action[2] == "restore":
                                return self.send_error(410)
                        else:
                            dest = MOVIES / file.name
                            if os.path.lexists(dest):
                                return self.send_error(409)
                            file.rename(dest)
                            file.parent.rmdir()
            except ValueError:
                return self.send_error(400)
            except OSError:
                return self.send_error(503)
            self.send_response(204)
            self.end_headers()
            return
        removal = re.fullmatch(r"/api/movies/([0-9a-f]{32})/remove", path)
        if removal:
            if self.command != "POST" or origin != "http://" + self.headers["Host"]:
                return self.send_error(403)
            key = removal[1]
            try:
                with lock:
                    source = sources.get(key)
                    if not source or source.is_symlink() or not source.is_file():
                        return self.send_error(404)
                    stat = source.stat()
                    actual = hashlib.sha256(f"{source.name}:{stat.st_size}:{stat.st_mtime_ns}".encode()).hexdigest()[:32]
                    if actual != key:
                        return self.send_error(409)
                    folder = MOVIES / ".trash" / uuid.uuid4().hex
                    folder.mkdir(parents=True)
                    source.rename(folder / source.name)
                    catalog.pop(key, None)
                    sources.pop(key, None)
                    plans.pop(key, None)
                    external.pop(key, None)
            except OSError:
                return self.send_error(409)
            self.send_response(204)
            self.end_headers()
            return
        if path == "/api/tv-transcript":
            if self.command != "POST" or origin != "http://" + self.headers["Host"]:
                return self.send_error(403)
            if self.headers.get("Content-Length") != "96000":
                return self.send_error(400)
            try:
                pcm = self.rfile.read(96000)
                with movie_words.workers:
                    rec = movie_words.recognizer()
                    rec.AcceptWaveform(pcm)
                    text = json.loads(rec.FinalResult()).get("text", "")
                data = json.dumps({"text": text}).encode()
            except (ImportError, OSError, RuntimeError, ValueError):
                return self.send_error(503)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        draft = re.fullmatch(r"/api/tv-recordings/([0-9a-f]{32})/(finish|[0-9]{1,8})", path)
        if draft:
            if self.command != "POST" or origin != "http://"+self.headers["Host"]:
                return self.send_error(403)
            key, action = draft.groups()
            folder = (TV_DRAFTS / "mobile" if self.mobile else TV_DRAFTS) / key
            receipt = folder.with_suffix(".saved")
            try:
                with draft_lock(key):
                    if self.mobile and receipt.exists():
                        pass
                    elif action == "finish":
                        if not folder.is_dir():
                            return self.send_error(404)
                        finish_draft(folder)
                    else:
                        size = int(self.headers.get("Content-Length", "0"))
                        meta_size = int(self.headers.get("X-TV-Metadata", "0"))
                        if not 0 < meta_size < size <= 128*1024**2 or meta_size > 1024**2:
                            return self.send_error(413)
                        meta = json.loads(self.rfile.read(meta_size))
                        if meta["ext"] not in {"webm","mp4","hls"} or not isinstance(meta["channel"],str) or not isinstance(meta["cues"],list):
                            return self.send_error(400)
                        index = int(action)
                        if index and not (folder / f"{index-1:08d}.part").exists():
                            return self.send_error(409)
                        folder.mkdir(parents=True,exist_ok=True)
                        with (folder / "incoming").open("wb") as dest:
                            dest.write(json.dumps(meta).encode()+b"\n")
                            remaining = size-meta_size
                            while remaining:
                                block = self.rfile.read(min(remaining,1024**2))
                                if not block:
                                    raise ValueError("Incomplete recording part")
                                dest.write(block)
                                remaining -= len(block)
                            dest.flush()
                            os.fsync(dest.fileno())
                        (folder / "incoming").replace(folder / f"{index:08d}.part")
                        fd = os.open(folder, os.O_RDONLY)
                        try:
                            os.fsync(fd)
                        finally:
                            os.close(fd)
            except (ValueError, KeyError, TypeError, subprocess.SubprocessError):
                return self.send_error(400)
            except OSError:
                return self.send_error(503)
            self.send_response(204)
            self.end_headers()
            return
        if path == "/api/tv-recordings":
            if self.command!="POST" or origin!="http://"+self.headers["Host"]:
                return self.send_error(403)
            if self.headers.get_content_type()!="application/octet-stream":
                return self.send_error(415)
            try:
                size=int(self.headers.get("Content-Length","0"))
                meta=int(self.headers.get("X-TV-Metadata","0"))
                if not 0<meta<size<=2*1024**3 or meta>8*1024**2:
                    return self.send_error(413)
                info=json.loads(self.rfile.read(meta))
                if info["ext"] not in ("webm","mp4") or not isinstance(info["channel"],str) or not isinstance(info["cues"],list):
                    raise ValueError()
                with tempfile.TemporaryDirectory(dir=MOVIES) as tmp:
                    folder=Path(tmp); src=folder/"input"
                    remaining=size-meta
                    with src.open("wb") as dest:
                        while remaining:
                            block=self.rfile.read(min(1024**2,remaining))
                            if not block:raise ValueError("Incomplete recording")
                            dest.write(block);remaining-=len(block)
                    title=save_tv_clip(src,folder,info["channel"],info["ext"],info["cues"],info.get("recordedAt"))
            except (ValueError,KeyError,TypeError,subprocess.SubprocessError):
                return self.send_error(400)
            except OSError:
                return self.send_error(503)
            data=json.dumps({"name":title}).encode()
            self.send_response(201);self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
            return
        if path == '/api/project-backup-ticket':
            if self.command != 'POST' or origin != 'http://' + self.headers['Host'] or self.headers.get('X-Deutsch-Profile') != '1':
                return self.send_error(403)
            if self.headers.get_content_type() != 'application/json':
                return self.send_error(415)
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 1024:
                    return self.send_error(413)
                resume = json.loads(self.rfile.read(size))
                if (not isinstance(resume, dict) or set(resume) != {'at', 'media'}
                        or type(resume['at']) is not int or not 0 <= resume['at'] <= 10**14
                        or (resume['media'] is not None and (not isinstance(resume['media'], str) or len(resume['media']) > 32))):
                    raise ValueError()
            except (ValueError, TypeError, KeyError, RecursionError):
                return self.send_error(400)
            now = time.monotonic()
            token = secrets.token_urlsafe(24)
            with _backup_tickets_lock:
                for key, (deadline, _, _) in list(_backup_tickets.items()):
                    if deadline <= now:
                        del _backup_tickets[key]
                if len(_backup_tickets) >= 16:
                    return self.send_error(429)
                _backup_tickets[token] = (now+45, self.headers['Host'], resume)
            raw = json.dumps({'url':'/api/project-backup-download/'+token}).encode()
            self.send_response(200)
            self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        ticket = re.fullmatch(r'/api/project-backup-download/([A-Za-z0-9_-]{32})', path)
        if ticket:
            if self.command != 'GET':
                return self.send_error(405)
            with _backup_tickets_lock:
                picked = _backup_tickets.get(ticket[1])
                if not picked or picked[0] <= time.monotonic() or picked[1] != self.headers['Host']:
                    return self.send_error(404)
                del _backup_tickets[ticket[1]]
            return self.send_project_archive({'workspace':{'backupResume':picked[2]}})
        if path == '/api/project-backup':
            if self.command == 'HEAD':
                self.send_response(200)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            if self.command != 'POST' or origin != 'http://' + self.headers['Host']:
                return self.send_error(403)
            if self.headers.get_content_type() != 'application/x-www-form-urlencoded':
                return self.send_error(415)
            try:
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 192 * 1024 * 1024:
                    return self.send_error(413)
                profile = json.loads(parse_qs(self.rfile.read(size).decode(), max_num_fields=1)['profile'][0])
                if not isinstance(profile, dict) or set(profile) != platform_profile.SECTIONS or not isinstance(profile['workspace'].get('backupResume'), dict):
                    return self.send_error(400)
            except (ValueError, TypeError, AttributeError, KeyError, RecursionError):
                return self.send_error(400)
            return self.send_project_archive(profile)
        if path == "/api/pair" and not self.mobile:
            return mobile_link.desktop(self)
        if path == "/api/study-transfer":
            if self.mobile or self.command != "GET" or self.headers.get("X-Deutsch-Profile") != "1":
                return self.send_error(403)
            query = urlsplit(self.path).query
            cursor = unquote(query[6:]) if query.startswith("since=") else ""
            response = json.dumps(study_transfers.snapshot(cursor)).encode()
            self.send_response(200)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response)))
            self.end_headers()
            self.wfile.write(response)
            return
        if path == "/api/study-profile":
            return self.study_profile(body)
        if path == "/api/status" and self.command in {"GET", "HEAD"}:
            self.send_response(200)
            self.send_header("X-Deutsch-Project", PROJECT_ID)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.command == "POST":
            match = re.fullmatch(r"/api/movies/([a-f0-9]{32})/compatible", path)
            if not match:
                return self.send_error(404)
            if origin != "http://" + self.headers["Host"]:
                return self.send_error(403)
            if not request_conversion(match[1]):
                return self.send_error(404)
            self.send_response(202)
            self.end_headers()
            return
        if path in {"/api/movies", "/api/movie-trash"}:
            if path == "/api/movie-trash":
                data = json.dumps(trash_catalog()).encode() if body else b"[]"
            else:
                with lock:
                    items = sorted(catalog.values(), key=lambda m: m["name"].casefold())
                    data = json.dumps(items).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if body:
                self.wfile.write(data)
            return
        word = re.fullmatch(r"/media/([a-f0-9]{32})/words/(\d{1,6})", path)
        if word:
            key, part = word.groups()
            with lock:
                if not catalog.get(key, {}).get("wordChunk"):
                    return self.send_error(404)
                src, (_, audio, _), duration = plans[key]
            try:
                data = json.dumps(movie_words.words_for(src, CACHE / key, audio, duration, int(part))).encode()
            except ValueError:
                return self.send_error(404)
            except Exception as error:
                print("Subtitr:", error, flush=True)
                return self.send_error(503)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if body:
                self.wfile.write(data)
            return
        track_url = re.fullmatch(r"/media/([a-f0-9]{32})/tracks/(s[a-f0-9]{20}|\d+)/(track\.vtt|index\.json|\d+\.png)", path)
        clip = re.fullmatch(r"/media/([a-f0-9]{32})/clip.mp4", path)
        if clip:
            return self.stream_clip(clip[1], body)
        match = re.fullmatch(r"/media/([a-f0-9]{32})/(video\.mp4|sub\.vtt|original\.mkv)", path)
        if track_url:
            key, tid, name = track_url.groups()
            with lock:
                entry = catalog.get(key, {})
                track = next((item for item in entry.get("tracks", []) + entry.get("files", []) if item["id"] == tid), None)
                if not track or key not in plans:
                    return self.send_error(404)
                src = external[key][tid] if track["kind"] == "file" else sources[key]
                preferred = entry.get("defaultTrack") == tid and entry.get("sub")
            dest = CACHE / key / ("track-" + tid)
            try:
                with track_locks[hash(dest) % len(track_locks)]:
                    if track["kind"] == "pgs" and name != "track.vtt":
                        movie_tracks.pgs_index(src, dest, int(tid), entry["duration"])
                    elif name == "track.vtt" and track["kind"] in {"text","file"}:
                        if preferred:
                            dest = CACHE / key
                            name = "sub.vtt"
                        else:
                            dest.mkdir(exist_ok=True)
                            if not (dest / name).exists():
                                temp = dest / "working.vtt"
                                cmd = ["ffmpeg","-nostdin","-y","-v","error","-copyts","-start_at_zero","-i",str(src)]
                                if track["kind"] == "text":
                                    cmd += ["-map","0:" + tid]
                                subprocess.run(cmd + ["-c:s","webvtt",str(temp)], check=True,timeout=180)
                                temp.replace(dest / name)
                    else:
                        return self.send_error(404)
                    file = dest / name
            except Exception as error:
                print("Subtitr:", error, flush=True)
                return self.send_error(503)
        elif match:
            with lock:
                entry = catalog.get(match[1], {})
                if match[2] == "original.mkv" and entry.get("direct"):
                    file = sources[match[1]]
                elif ((match[2] == "video.mp4" and entry.get("compatible") == "ready")
                      or (match[2] == "sub.vtt" and entry.get("sub"))):
                    file = CACHE / match[1] / match[2]
                else:
                    return self.send_error(404)
        elif path in {"/", "/index.html"}:
            file = ROOT / "index.html"
        elif path.startswith("/assets/"):
            file = (ROOT / path[1:]).resolve()
            if not file.is_relative_to(ROOT / "assets"):
                return self.send_error(404)
        else:
            return self.send_error(404)
        if not file.is_file():
            return self.send_error(404)
        with file.open("rb") as source:
            size = os.fstat(source.fileno()).st_size
            start, end = 0, size - 1
            header = self.headers.get("Range")
            if header:
                r = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
                if r and any(r.groups()):
                    if r[1]:
                        start = int(r[1])
                        end = min(end, int(r[2])) if r[2] else end
                    else:
                        start = max(0, size - int(r[2]))
                else:
                    start = size
                if start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.end_headers()
                    return
            self.send_response(206 if header else 200)
            if header:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Type", mimetypes.guess_type(file.name)[0] or "application/octet-stream")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            if body:
                source.seek(start)
                left = end - start + 1
                try:
                    while left:
                        block = source.read(min(left, 256 * 1024))
                        if not block:
                            break
                        self.wfile.write(block)
                        left -= len(block)
                except (BrokenPipeError, ConnectionResetError):
                    pass

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)")
        if self.path.startswith(("/api/", "/media/")):
            self.send_header("Cache-Control", "private, no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


def same_project_running():
    try:
        with closing(HTTPConnection("127.0.0.1", PORT, timeout=1)) as connection:
            connection.request("HEAD", "/api/status")
            response = connection.getresponse()
            return response.status == 200 and response.getheader("X-Deutsch-Project") == PROJECT_ID
    except (OSError, HTTPException):
        return False


def open_platform(url):
    try:
        opener = shutil.which("xdg-open")
        if opener:
            platform_profile.DATABASE.parent.mkdir(mode=0o700, exist_ok=True)
            with (platform_profile.DATABASE.parent / "browser.log").open("ab") as log:
                subprocess.Popen([opener, url], stdin=subprocess.DEVNULL, stdout=log,
                                 stderr=log, start_new_session=True)
            return
        if webbrowser.open(url):
            return
    except (OSError, webbrowser.Error):
        pass
    print(f"Brauzerda oching: {url}", flush=True)


def launch_background(open_browser):
    url = f"http://127.0.0.1:{PORT}/"
    if not same_project_running():
        directory = platform_profile.DATABASE.parent
        directory.mkdir(mode=0o700, exist_ok=True)
        logfile = directory / "server.log"
        with logfile.open("ab") as log:
            process = subprocess.Popen(
                [sys.executable, "-B", str(ROOT / "movie_server.py"), "--no-open"],
                cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                start_new_session=True)
        deadline = time.monotonic() + 10
        while not same_project_running():
            if process.poll() is not None or time.monotonic() >= deadline:
                raise SystemExit(f"Serverni ishga tushirib bo‘lmadi. Tafsilotlar: {logfile}")
            time.sleep(.15)
    print(f"Deutsch B1: {url}", flush=True)
    if open_browser:
        open_platform(url)


class LoopbackServer(ThreadingHTTPServer):
    daemon_threads = True
    slots = threading.BoundedSemaphore(64)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            return self.shutdown_request(request)
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            request.settimeout(90)
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


def run_server(open_browser=False):
    url = f"http://127.0.0.1:{PORT}/"
    try:
        server = LoopbackServer(("127.0.0.1", PORT), Handler)
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        if not same_project_running():
            raise SystemExit(f"{PORT} porti band. Shu portni ishlatayotgan dasturni yoping va skriptni qayta ishga tushiring.")
        print(f"Deutsch B1 allaqachon ishlayapti: {url}", flush=True)
        if open_browser:
            open_platform(url)
        return
    with server:
        if not all(shutil.which(tool) for tool in ("ffmpeg", "ffprobe")):
            raise SystemExit("FFmpeg va FFprobe o‘rnatilishi kerak.")
        MOVIES.mkdir(exist_ok=True)
        CACHE.mkdir(exist_ok=True)
        platform_profile.load_profile()
        threading.Thread(target=platform_profile.obsidian_lessons.worker, args=(platform_profile.connect,), daemon=True).start()
        threading.Thread(target=mobile_link.listen, args=(Handler, PORT), daemon=True).start()
        threading.Thread(target=watch, daemon=True).start()
        threading.Thread(target=recover_recordings, daemon=True).start()
        print(f"Deutsch B1: {url}", flush=True)
        if open_browser:
            threading.Thread(target=open_platform, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Deutsch B1 mahalliy serveri")
    parser.add_argument("--open", action=argparse.BooleanOptionalAction, default=False,
                        help="platformani asosiy brauzerda ochish")
    parser.add_argument("--background", action="store_true",
                        help="serverni terminaldan mustaqil fonda ishga tushirish")
    options = parser.parse_args()
    if options.background:
        launch_background(options.open)
    else:
        run_server(options.open)
