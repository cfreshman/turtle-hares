#!/usr/bin/env python3
"""Control Rain's actual Spotifyd session over its local MPRIS interface.

The old librespot metadata hook remains a read-only fallback. No Bluetooth
MPRIS proxy, external API credential, music download, or arbitrary command.
"""
import json
import pathlib
import re
import subprocess
import sys
import time

MPRIS = ["busctl", "--user"]
OBJ = "/org/mpris/MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
UNIT = "rain-spotifyd.service"
LOOPS = {"None", "Playlist", "Track"}
PROPERTIES = {"play": "CanPlay", "pause": "CanPause", "next": "CanGoNext",
              "previous": "CanGoPrevious", "seek": "CanSeek"}


def call(*args):
    return subprocess.check_output(args, text=True, timeout=3, stderr=subprocess.DEVNULL).strip()


def value(obj):
    if isinstance(obj, dict) and "type" in obj and "data" in obj:
        payload = obj["data"]
        if obj["type"] == "a{sv}" and isinstance(payload, list) and len(payload) == 1:
            payload = payload[0]
        return value(payload)
    if isinstance(obj, dict):
        return {k: value(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [value(v) for v in obj]
    return obj


def player():
    try:
        pid = call("systemctl", "--user", "show", UNIT, "--property=MainPID", "--value")
        if not re.fullmatch(r"[1-9][0-9]{0,9}", pid):
            return None
        return "org.mpris.MediaPlayer2.spotifyd.instance" + pid
    except (OSError, subprocess.SubprocessError):
        return None


def properties(service):
    return value(json.loads(call(*MPRIS, "--json=short", "call", service, OBJ,
                                 "org.freedesktop.DBus.Properties", "GetAll", "s", PLAYER)))


def unpack_status(props):
    meta = props.get("Metadata") or {}
    if not isinstance(meta, dict):
        meta = {}
    artists = meta.get("xesam:artist") or []
    if isinstance(artists, str):
        artists = [artists]
    loop = props.get("LoopStatus")
    shuffle = props.get("Shuffle")
    can_shuffle = type(shuffle) is bool and props.get("CanControl") is True
    track_id = meta.get("mpris:trackid") or ""
    duration = max(0, int(meta.get("mpris:length", 0) or 0) // 1000)
    position = max(0, int(props.get("Position", 0) or 0) // 1000)
    volume = props.get("Volume")
    return {"id": track_id, "title": meta.get("xesam:title") or "",
            "artist": ", ".join(str(x) for x in artists),
            "album": meta.get("xesam:album") or "",
            "art": meta.get("mpris:artUrl"),
            "state": str(props.get("PlaybackStatus", "Stopped")).lower(),
            "duration": duration, "position": min(position, duration or position),
            "volume": round(max(0, min(1, float(volume))) * 100) if isinstance(volume, (int, float)) else None,
            "repeat": loop if loop in LOOPS else None,
            "shuffle": shuffle if can_shuffle else None,
            "controls": {**{k: bool(props.get(v) is True) for k, v in PROPERTIES.items()},
                         "repeat": loop in LOOPS, "shuffle": can_shuffle}}


def old_metadata():
    p = pathlib.Path.home() / ".cache/rain-spotify/now.json"
    try:
        if p.stat().st_size > 10000:
            return {}
        state = json.loads(p.read_text())
        if state.get("id") and state.get("state") == "playing":
            state["position"] = min(state.get("duration", 0) or 86400000,
                                    state.get("position", 0) + max(0, int(time.time()*1000)-state.get("at", 0)))
        return state
    except (OSError, ValueError):
        return {}


def state_and_player():
    service = player()
    if service:
        try:
            return unpack_status(properties(service)), service
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            # Spotifyd doesn't expose its playback interface before a client selects it.
            return {"title": "", "state": "stopped", "controls": {}, "volume": None}, None
    state = old_metadata()
    state["controls"] = {k: False for k in (*PROPERTIES, "repeat", "shuffle")}
    state["repeat"] = None
    state["shuffle"] = None
    # Old receiver has no real transport controls, but its physical sink is still adjustable.
    try:
        state["volume"] = round(float(call("wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@").split()[1])*100)
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        state["volume"] = None
    return state, None


def status():
    state, _ = state_and_player()
    try:
        state["spectrum"] = call("systemctl", "--user", "show", "pico-lights-spectrum.service",
                                 "--property=ActiveState", "--value") in ("active", "activating")
    except (OSError, subprocess.SubprocessError):
        state["spectrum"] = False
    return state


def control(action, arg=None):
    state, service = state_and_player()
    if action == "volume":
        if type(arg) is not int or not 0 <= arg <= 100:
            raise ValueError("volume must be 0-100")
        if service:
            call(*MPRIS, "set-property", service, OBJ, PLAYER, "Volume", "d", str(arg / 100))
        else:
            call("wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", str(arg) + "%")
    elif action == "repeat":
        if not service or not state["controls"].get("repeat") or arg not in LOOPS:
            raise ValueError("repeat unavailable")
        call(*MPRIS, "set-property", service, OBJ, PLAYER, "LoopStatus", "s", arg)
    elif action == "shuffle":
        if not service or not state["controls"].get("shuffle") or type(arg) is not bool:
            raise ValueError("shuffle unavailable")
        call(*MPRIS, "set-property", service, OBJ, PLAYER, "Shuffle", "b", "true" if arg else "false")
    elif action in PROPERTIES:
        if not service or not state.get("id") or not state["controls"].get(action):
            raise ValueError("transport unavailable")
        if action == "seek":
            track = state["id"]
            if type(arg) is not int or not 0 <= arg <= state.get("duration", 0):
                raise ValueError("seek outside track")
            if not re.fullmatch(r"/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_]+", track):
                raise ValueError("invalid track object path")
            call(*MPRIS, "call", service, OBJ, PLAYER, "SetPosition", "ox", track, str(arg * 1000))
        else:
            call(*MPRIS, "call", service, OBJ, PLAYER, {"play":"Play","pause":"Pause","next":"Next","previous":"Previous"}[action])
    else:
        raise ValueError("unknown action")
    return status()


if __name__ == "__main__":
    a = sys.argv[1:]
    if a == ["status"]:
        result = status()
    elif len(a) == 1 and a[0] in ("play", "pause", "next", "previous"):
        result = control(a[0])
    elif len(a) == 2 and a[0] in ("volume", "seek") and a[1].isdigit():
        result = control(a[0], int(a[1]))
    elif len(a) == 2 and a[0] == "repeat" and a[1] in LOOPS:
        result = control(a[0], a[1])
    elif len(a) == 2 and a[0] == "shuffle" and a[1] in ("true", "false"):
        result = control("shuffle", a[1] == "true")
    else:
        raise SystemExit("Unsupported operation")
    print(json.dumps(result, ensure_ascii=False))
