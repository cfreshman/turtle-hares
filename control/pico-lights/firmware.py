# USB-only six-channel light controller, Rain Pico W.
import json
import os
import sys
from machine import Pin, PWM

PINS = (4, 8, 12, 16, 19, 26)
STATE = "pico_lights_state.json"
LIMIT = 512
VERSION = 1

def valid(values):
    return isinstance(values, list) and len(values) == len(PINS) and all(type(v) is int and 0 <= v <= 100 for v in values)

def load():
    try:
        with open(STATE, "r") as f:
            values = json.load(f)
        if valid(values):
            return values
    except (OSError, ValueError):
        pass
    try:
        with open("pico_control_config.json", "r") as f:
            old = json.load(f).get("pin_states", {})
        return [max(0, min(100, round(float(old.get(str(p), 0)) * 100))) for p in PINS]
    except (OSError, ValueError, TypeError):
        return [0] * len(PINS)

def duty(v):
    return (v * 65535 + 50) // 100

def persist(values):
    with open(STATE + ".tmp", "w") as f:
        json.dump(values, f)
    os.rename(STATE + ".tmp", STATE)

def answer(req, current, outputs):
    if not isinstance(req, dict) or set(req) - {"id", "op", "values"}:
        raise ValueError("invalid request")
    rid = req.get("id")
    if type(rid) is not str or not 1 <= len(rid) <= 40:
        raise ValueError("invalid id")
    op = req.get("op")
    if op == "status":
        if "values" in req:
            raise ValueError("unexpected values")
    elif op in ("set", "live"):
        new = req.get("values")
        if not valid(new):
            raise ValueError("expected six brightness integers (0 to 100)")
        if op == "set" and load() != new:
            persist(new)
        if new != current:
            for i, value in enumerate(new):
                outputs[i].duty_u16(duty(value))
            current[:] = new
    else:
        raise ValueError("unknown operation")
    return {"id": rid, "ok": True, "version": VERSION, "pins": list(PINS), "values": current[:]}

def run():
    current = load()
    outputs = [PWM(Pin(p), freq=1000, duty_u16=duty(v)) for p, v in zip(PINS, current)]
    print("PICO_LIGHTS_READY")
    line = ""
    overflow = False
    while True:
        char = sys.stdin.read(1)
        if not char:
            continue
        if char == "\n":
            if line and not overflow:
                rid = None
                try:
                    req = json.loads(line)
                    if isinstance(req, dict) and type(req.get("id")) is str and len(req["id"]) <= 40:
                        rid = req["id"]
                    result = answer(req, current, outputs)
                except (ValueError, TypeError, OSError) as exc:
                    result = {"id": rid, "ok": False, "error": str(exc)[:100]}
                print("PICO_LIGHTS " + json.dumps(result))
            line = ""
            overflow = False
        elif char != "\r":
            if len(line) < LIMIT and not overflow:
                line += char
            else:
                overflow = True

if __name__ == "__main__":
    run()
