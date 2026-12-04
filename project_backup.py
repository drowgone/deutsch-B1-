"""Portable backup/restore of the platform and its project-owned data."""
import argparse
from contextlib import closing
from decimal import Decimal
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import sqlite3
import stat
import tarfile
import tempfile
import time

import platform_profile

ROOT = Path(__file__).resolve().parent
PREFIX = 'Deutsch-B1-Platforma/'
PROFILE = '.platform-data/profile.sqlite3'
MANIFEST = PREFIX + '.platform-data/backup-manifest.json'
REQUIRED = ('index.html', 'start.sh', 'movie_server.py', 'mobile_link.py', 'tv_source.py',
            'movie_tracks.py', 'movie_words.py', 'platform_profile.py', 'obsidian_lessons.py',
            'obsidian_graph.py', 'project_backup.py', 'Movie-qollanma.txt', 'Zaxira-qollanma.txt',
            'assets')
OPTIONAL = ('movie', '.speech-runtime', 'README.md', 'SECURITY_REVIEW.md', 'android/DeutschB1.apk')
SECTION_LIMIT = 16 * 1024 * 1024


class DigestReader:
    def __init__(self, stream):
        self.stream = stream
        self.digest = hashlib.sha256()

    def read(self, size):
        data = self.stream.read(size)
        self.digest.update(data)
        return data


def save_database(dbpath, profile):
    source = ROOT / PROFILE
    if source.is_symlink():
        raise ValueError('Profil bazasi simvolik havola bo‘lmasligi kerak.')
    with closing(sqlite3.connect(dbpath)) as db:
        if source.is_file():
            with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as live:
                live.backup(db)
        with db:
            db.execute('CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
            current = platform_profile.read(db)
            if profile is not None:
                # A browser checkpoint preserves missing defaults, without replacing
                # newer committed sections or losing writes from the paired phone.
                current = {**profile, **current}
            ws = current.setdefault('workspace', {'positions': {}})
            resume = (profile or {}).get('workspace', {}).get('backupResume')
            ws['backupResume'] = resume or {'at': time.time_ns() // 10**6, 'media': ws.get('mediaMode')}
            db.execute('INSERT OR REPLACE INTO profile VALUES (1, ?)',
                       (json.dumps(current, ensure_ascii=False, allow_nan=False),))
        if db.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
            raise ValueError('Profil bazasi butunligini tekshirib bo‘lmadi.')
    dbpath.chmod(0o600)


def write_archive(output, profile=None):
    with tempfile.TemporaryDirectory() as temp, tarfile.open(fileobj=output, mode='w|', dereference=True, bufsize=256 * 1024) as archive:
        dbpath = Path(temp) / 'profile.sqlite3'
        save_database(dbpath, profile)
        entries = {}

        def add(path, name):
            if path.is_symlink():
                raise ValueError(f'Simvolik havolani oddiy fayl yoki papkaga almashtiring: {name}')
            info = archive.gettarinfo(str(path), arcname=PREFIX + name)
            if info.isdir():
                archive.addfile(info)
                for child in sorted(path.iterdir()):
                    if child.name != '__pycache__' and not child.name.endswith(('.pyc', '.pyo')):
                        add(child, name + '/' + child.name)
            elif info.isreg():
                # No following a symlink if the source changed after inspection.
                with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as src:
                    before = os.fstat(src.fileno())
                    if not stat.S_ISREG(before.st_mode):
                        raise ValueError('Oddiy fayl emas: ' + name)
                    info.size = before.st_size
                    info.pax_headers['mtime'] = f'{before.st_mtime_ns // 10**9}.{before.st_mtime_ns % 10**9:09}'
                    reader = DigestReader(src)
                    archive.addfile(info, reader)
                    after = path.stat(follow_symlinks=False)
                    if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (
                            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                        raise ValueError('Zaxiralash paytida fayl o‘zgardi: ' + name)
                    entries[info.name] = reader.digest.hexdigest()
            else:
                raise ValueError('Oddiy fayl emas: ' + name)

        for name in REQUIRED:
            add(ROOT / name, name)
        for name in OPTIONAL:
            if (ROOT / name).exists() or (ROOT / name).is_symlink():
                add(ROOT / name, name)
        for title in sorted((ROOT / '.movie-cache').glob('*/title.txt')):
            if title.parent.name.isalnum() and not title.parent.is_symlink():
                add(title, title.relative_to(ROOT).as_posix())
        # Copy only the dedicated learning vault. Obsidian plugin state and
        # user-specific app configuration can contain separate credentials.
        vault = obsidian_vault()
        if vault.is_dir() and not vault.is_symlink():
            for item in sorted(vault.iterdir()):
                if not item.name.startswith('.'):
                    add(item, 'Obsidian/Deutsch B1/' + item.name)
        add(dbpath, PROFILE)
        manifest = json.dumps(entries, ensure_ascii=False).encode()
        if len(manifest) > SECTION_LIMIT:
            raise ValueError('Zaxirada juda ko‘p fayl bor.')
        info = tarfile.TarInfo(MANIFEST)
        info.size = len(manifest)
        archive.addfile(info, io.BytesIO(manifest))


def obsidian_vault():
    return platform_profile.obsidian_lessons.VAULT


def normalized_name(name):
    if not name.startswith(PREFIX):
        raise ValueError('Fayl loyiha papkasidan tashqarida.')
    relative = name[len(PREFIX):]
    path = PurePosixPath(relative)
    if (not path.parts or path.as_posix() != relative or path.is_absolute()
            or any(p in {'.', '..'} for p in path.parts) or '\\' in relative):
        raise ValueError('Arxivdagi fayl yo‘li yaroqsiz.')
    if relative == '.platform-data' or relative.startswith('.platform-data/'):
        if relative not in {'.platform-data', PROFILE, MANIFEST.removeprefix(PREFIX)}:
            raise ValueError('Arxivda kutilmagan mahalliy maxfiy fayl bor.')
    return path


def scan(path, destination=None):
    entries, seen = {}, set()
    expected = None
    tail_offset = None
    with open(path, 'rb') as source, tarfile.open(fileobj=source, mode='r|') as archive:
        for info in archive:
            # Allow an optional project root directory, but never links or specials.
            if info.name.rstrip('/') == PREFIX.rstrip('/') and info.isdir() and not seen:
                continue
            relative = normalized_name(info.name)
            if expected is not None or info.name in seen or not (info.isdir() or info.isreg()):
                raise ValueError('Arxivda takroriy, maxsus yoki manifestdan keyingi yozuv bor.')
            seen.add(info.name)
            target = destination.joinpath(*relative.parts) if destination else None
            if info.name == MANIFEST:
                if not info.isreg() or not 0 < info.size <= SECTION_LIMIT:
                    raise ValueError('Arxiv manifesti yaroqsiz.')
                expected = json.load(archive.extractfile(info), object_pairs_hook=unique_pairs)
                tail_offset = info.offset_data + ((info.size+511)//512)*512
            elif info.isdir():
                if target:
                    target.mkdir(mode=0o700, parents=True, exist_ok=True)
            else:
                reader = DigestReader(archive.extractfile(info))
                out = None
                if target:
                    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                    out = target.open('xb')
                try:
                    while block := reader.read(1024 * 1024):
                        if out:
                            out.write(block)
                finally:
                    if out:
                        out.close()
                if target:
                    target.chmod(0o600 | (info.mode & 0o100))
                    ns = int(Decimal(info.pax_headers.get('mtime', str(info.mtime))) * 10**9)
                    os.utime(target, ns=(ns, ns))
                entries[info.name] = reader.digest.hexdigest()
        if expected != entries or any(PREFIX + required not in entries for required in ('index.html', 'start.sh', PROFILE)):
            raise ValueError('Arxiv chala yoki fayllar o‘zgargan.')
        # tarfile may accept EOF after a manifest; a complete .tar has its end blocks.
        source.seek(tail_offset)
        tail = source.read(1024)
        if len(tail) != 1024 or any(tail) or any(any(chunk) for chunk in iter(lambda: source.read(65536), b'')):
            raise ValueError('Arxiv oxiri to‘liq emas.')
    if destination:
        with closing(sqlite3.connect((destination / PROFILE).as_uri()+'?mode=ro', uri=True)) as db:
            if db.execute('PRAGMA quick_check').fetchall() != [('ok',)] or not isinstance(platform_profile.read(db), dict):
                raise ValueError('Tiklangan profil bazasi yaroqsiz.')
    return len(entries)


def unique_pairs(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Manifestda takroriy fayl bor.')
    return result


def verify(path):
    return scan(path)


def restore(path, destination):
    destination = Path(destination).absolute()
    if os.path.lexists(destination):
        raise FileExistsError('Tiklash uchun mavjud bo‘lmagan yangi papka tanlang.')
    with tempfile.TemporaryDirectory(prefix='.deutsch-restore-', dir=destination.parent) as temp:
        stage = Path(temp) / secrets.token_hex(8)
        stage.mkdir(mode=0o700)
        count = scan(path, stage)
        # GNU mv -n is not used: fail if a target was created during verification.
        if os.path.lexists(destination):
            raise FileExistsError('Tiklash uchun tanlangan papka band.')
        stage.rename(destination)
    return count


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('operation', choices=['save', 'verify', 'restore'])
    parser.add_argument('path', nargs='?')
    parser.add_argument('destination', nargs='?')
    args = parser.parse_args()
    if args.operation in {'verify', 'restore'} and not args.path:
        parser.error('Arxiv yo‘lini kiriting.')
    if args.operation == 'verify':
        print(f'{verify(args.path)} ta fayl tekshirildi.')
    elif args.operation == 'restore':
        if not args.destination:
            parser.error('Yangi tiklash papkasini kiriting.')
        print(f'{restore(args.path, args.destination)} ta fayl tiklandi: {args.destination}')
    else:
        target = Path(args.path or ROOT.parent / time.strftime('Deutsch-B1-%Y%m%d-%H%M%S.tar')).expanduser().resolve()
        if ROOT in target.parents or target.exists():
            parser.error('Loyihadan tashqarida yangi fayl nomini tanlang.')
        with tempfile.NamedTemporaryFile(dir=target.parent) as out:
            write_archive(out)
            out.flush()
            os.fsync(out.fileno())
            os.link(out.name, target)
        print(target)


if __name__ == '__main__':
    main()
