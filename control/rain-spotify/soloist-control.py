#!/usr/bin/env python3
"""Translate the existing Rain control contract into Spotify's official local API."""
import json
import pathlib
import re
import subprocess
import sys
import time

SOLOIST = pathlib.Path.home() / "rain-soloist/build-20261224/soloist"
ENDPOINT = "127.0.0.1:43861"
ACTIONS = {"play": "play", "pause": "pause", "next": "skip_next",
           "previous": "skip_prev", "seek": "seek",
           "repeat": "set_repeat", "shuffle": "shuffle"}
LOOPS = {"None": "off", "Playlist": "context", "Track": "track"}

def ctl(*args):
    return subprocess.check_output([str(SOLOIST), "ctl", *args, "--ws", ENDPOINT],
                                   text=True, timeout=2.5, stderr=subprocess.DEVNULL).strip()

def spectrum():
    try:
        return subprocess.check_output(["systemctl", "--user", "is-active",
          "pico-lights-spectrum.service"], text=True, timeout=1,
          stderr=subprocess.DEVNULL).strip() == "active"
    except (OSError, subprocess.SubprocessError):
        return False

def clean(v, n=300):
    return v[:n] if isinstance(v, str) else ""

def bounded(v, maxval):
    return max(0, min(maxval, round(v))) if type(v) in (int, float) else 0

def name(entity):
    return clean((entity.get("decorations") or {}).get("identity", {}).get("name"))

def format_state(snapshot, now_ms=None):
    item = snapshot.get("item") or {}
    d = item.get("decorations") or {}
    duration = bounded((d.get("playback") or {}).get("duration_ms"),86400000)
    p = snapshot.get("position") or {}
    state = {"idle":"stopped","buffering":"loading","paused":"paused",
             "playing":"playing"}.get(snapshot.get("status"),"stopped")
    position = bounded(p.get("position_ms"),86400000)
    if state == "playing" and type(p.get("timestamp_ms")) in (int,float) and type(p.get("speed")) in (int,float):
        elapsed = max(0,(now_ms if now_ms is not None else time.time()*1000)-p["timestamp_ms"])
        position = bounded(position + elapsed * max(0,min(4,p["speed"])),86400000)
    if duration:
        position = min(position,duration)
    artists = [name(c.get("entity") or {}) for c in d.get("creators",[]) if isinstance(c,dict)]
    covers = (d.get("visual_identity") or {}).get("cover",[])
    rank = {"small":0,"default":1,"large":2,"xlarge":3}
    valid_covers = [c for c in covers if isinstance(c,dict) and
      isinstance(c.get("url"),str) and re.fullmatch(r"https://i\.scdn\.co/image/[a-fA-F0-9]{20,100}",c["url"])]
    art = max(valid_covers,key=lambda c:rank.get(c.get("size"),-1))["url"] if valid_covers else None
    options = snapshot.get("options") or {}
    allowed = snapshot.get("available_actions") or {}
    active = snapshot.get("is_active") is True
    return {"id":clean(item.get("uri"),80) if active else "",
       "title":name(item) if active else "", "artist":clean(", ".join(filter(None,artists))),
       "album":name((d.get("parent") or {}).get("entity") or {}), "art":art,
       "state":state if active else "stopped","position":position,"duration":duration,
       "volume":bounded(snapshot.get("volume"),100) if type(snapshot.get("volume")) in (int,float) else None,
       "repeat":next((k for k,v in LOOPS.items() if v==options.get("repeat")),None),
       "shuffle":options.get("shuffle") if type(options.get("shuffle")) is bool else None,
       "controls":{k: active and v in allowed for k,v in ACTIONS.items()}}

def status():
    try:
        raw = ctl("now", "--json")
        if len(raw) > 100000:
            raise ValueError("status too large")
        state = format_state(json.loads(raw))
    except (ValueError, TypeError, OSError, subprocess.SubprocessError, AttributeError):
        state = {"id":"","title":"","artist":"","album":"","art":None,
                 "state":"stopped","position":0,"duration":0,"volume":None,
                 "repeat":None,"shuffle":None,"controls":{k:False for k in ACTIONS}}
    state["spectrum"] = spectrum()
    return state

def control(action, arg=None):
    state = status()
    if action == "volume" and type(arg) is int and 0 <= arg <= 100 and state["volume"] is not None:
        ctl("volume", str(arg))
    elif action == "seek" and state["controls"].get(action) and type(arg) is int and 0 <= arg <= state["duration"]:
        ctl("seek", str(arg))
    elif action == "repeat" and state["controls"].get(action) and arg in LOOPS:
        ctl("repeat", LOOPS[arg])
    elif action == "shuffle" and state["controls"].get(action) and type(arg) is bool:
        ctl("shuffle", "on" if arg else "off")
    elif action in ("play","pause","next","previous") and arg is None and state["controls"].get(action):
        ctl("prev" if action=="previous" else action)
    else:
        raise ValueError("unavailable control")
    return status()

def request(action, arg):
    if action == "status" and arg is None:
        return status()
    if action in ("play","pause","next","previous") and arg is None:
        return control(action)
    if action in ("volume","seek") and type(arg) is int and 0 <= arg <= (100 if action=="volume" else 86400000):
        return control(action,arg)
    if action == "repeat" and isinstance(arg,str) and arg in LOOPS:
        return control(action,arg)
    if action == "shuffle" and type(arg) is bool:
        return control(action,arg)
    raise ValueError("unsupported operation")

def stream(input_file, output_file):
    for line in input_file:
        if len(line)>1024:
            return
        rid=None
        try:
            r=json.loads(line)
            rid=r.get("id")
            if not isinstance(rid,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}",rid):
                raise ValueError("invalid id")
            reply={"id":rid,"state":request(r.get("action"),r.get("value"))}
        except (ValueError,TypeError,OSError,AttributeError,subprocess.SubprocessError):
            reply={"id":rid,"error":"operation failed"}
        output_file.write(json.dumps(reply,ensure_ascii=False)+"\n")
        output_file.flush()

if __name__=="__main__":
    a=sys.argv[1:]
    if a==["stream"]:
        stream(sys.stdin,sys.stdout)
    elif len(a)==1:
        print(json.dumps(request(a[0],None),ensure_ascii=False))
    elif len(a)==2:
        val=int(a[1]) if a[0] in ("volume","seek") and a[1].isdigit() else (a[1]=="true" if a[0]=="shuffle" and a[1] in ("true","false") else a[1])
        print(json.dumps(request(a[0],val),ensure_ascii=False))
    else:
        raise SystemExit("unsupported operation")

