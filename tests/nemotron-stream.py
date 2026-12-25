"""Fixture tests: exercise stream state without an inference model or microphone."""
import importlib.util
import base64
from pathlib import Path
from uuid import uuid4

spec = importlib.util.spec_from_file_location(
    "nemotron_stream", Path(__file__).resolve().parents[1] / "messages/nemotron_stream.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class Stream:
    def __init__(self):
        self.samples = 0
        self.finished = False

    def accept_waveform(self, rate, data):
        assert rate == 16000
        self.samples += len(data)

    def input_finished(self):
        self.finished = True


class Engine:
    calls = 0

    def create_stream(self):
        self.calls += 1
        return Stream()

    def is_ready(self, stream):
        return False

    def get_result(self, stream):
        return "I think I think, we had we had" if stream.finished else "I think I think"


engine = Engine()
service = mod.Sessions(engine, lambda pcm: [0] * (len(pcm) // 2), lambda n: [0] * n)
session = str(uuid4())
assert service.handle({"action": "start", "session": session})["started"]
payload = base64.b64encode(bytes(10240)).decode()
for part in range(4):
    value = service.handle({"action": "chunk", "session": session, "part": part, "samples": payload})
    assert value["bytes"] == (part + 1) * 10240
    assert value["text"] == "I think I think"
result = service.handle({"action": "finish", "session": session, "part": 4, "bytes": 40960})
assert result["final"] and result["text"] == "I think I think, we had we had"
assert engine.calls == 1
assert service.stream is None

for bad in [{"action": "chunk", "part": 2, "samples": payload},
            {"action": "chunk", "part": 0, "samples": "!!!"},
            {"action": "finish", "part": 0, "bytes": 6400}]:
    service.handle({"action": "start", "session": session})
    try:
        service.handle({**bad, "session": session})
        raise AssertionError("Accepted invalid stream")
    except ValueError:
        service.clear()
service.handle({"action": "start", "session": session})
assert service.handle({"action": "cancel", "session": session})["cancelled"]
p = mod.SessionPool(mod.Sessions(engine, lambda pcm: [0] * (len(pcm) // 2), lambda n: [0] * n))
first, second = str(uuid4()), str(uuid4())
for s in [first, second]:
    assert p.handle({"action": "start", "session": s})["started"]
for s in [first, second]:
    assert p.handle({"action": "chunk", "session": s, "part": 0, "samples": payload})["bytes"] == 10240
for s in [first, second]:
    assert p.handle({"action": "finish", "session": s, "part": 1, "bytes": 10240})["final"]
assert not p.active
print("Nemotron single-stream, parallel recordings, stop, cancel and missing audio tests passed")
