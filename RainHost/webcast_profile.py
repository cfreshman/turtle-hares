"""Disk-backed, disposable Webcast Chromium profiles on Rain.

Normal close uses TemporaryDirectory. After a killed listener the next start
reclaims only marked app-created directories whose owner and Chrome are gone.
"""
import os
import pathlib
import re
import shutil
import tempfile

MARKER='.turtle-hares-webcast-profile'
PREFIX='webcast-browser-'

def process_identity(pid):
    # Linux proc start time distinguishes a live owner from a recycled PID.
    try:
        text=pathlib.Path('/proc',str(pid),'stat').read_text()
        return text[text.rfind(')')+2:].split()[19]
    except (OSError,IndexError,ValueError):
        return None

def browser_references(profile):
    needle=os.fsencode(str(profile))
    for proc in pathlib.Path('/proc').glob('[0-9]*'):
        try:
            if proc.stat().st_uid!=os.getuid():continue
            if needle in (proc/'cmdline').read_bytes():return True
            for item in (proc/'fd').iterdir():
                try:
                    if str(profile) in os.readlink(item):return True
                except OSError:pass
        except OSError:pass
    return False

def profile_root():
    base=pathlib.Path(os.environ.get('XDG_CACHE_HOME') or pathlib.Path.home()/'.cache')/'turtle-hares'/'webcast-profiles'
    base.mkdir(mode=0o700,parents=True,exist_ok=True)
    return base.resolve()

def reap_profiles(base):
    for item in base.iterdir():
        try:
            if not item.is_dir() or item.is_symlink() or item.resolve().parent!=base or not re.fullmatch(PREFIX+r'[a-zA-Z0-9_]+',item.name):continue
            fields=(item/MARKER).read_text().split()
            if len(fields)!=2 or not fields[0].isdigit() or not fields[1].isdigit():continue
            owner=int(fields[0])
            if process_identity(owner)==fields[1] or browser_references(item):continue
            shutil.rmtree(item)
        except OSError:continue

def temporary_webcast_profile():
    base=profile_root()
    reap_profiles(base)
    profile=tempfile.TemporaryDirectory(prefix=PREFIX,dir=base)
    token=process_identity(os.getpid())
    try:
        if token is None:raise RuntimeError('Cannot identify Webcast profile owner')
        (pathlib.Path(profile.name)/MARKER).write_text(str(os.getpid())+' '+token+'\n')
    except Exception:
        profile.cleanup()
        raise
    return profile
