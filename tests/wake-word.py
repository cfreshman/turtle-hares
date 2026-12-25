"""Wake state machine tests: no microphone, audio output, model or network."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "wake_word", Path(__file__).resolve().parents[1] / "messages/wake_word.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
events = []
gate = mod.WakeGate(events.append, start_ms=320, silence_ms=240, cooldown_ms=160)
pcm = bytes(mod.FRAME_BYTES)
for _ in range(20):
    gate.feed(pcm, score=.2)
assert events == []
gate.feed(pcm, score=.9)
assert [e["kind"] for e in events] == ["wake"]
session = events[0]["session"]
for _ in range(5):
    gate.feed(pcm, speaking=True)
for _ in range(3):
    gate.feed(pcm, speaking=False)
assert events[-1]["kind"] == "end"
assert events[-1]["bytes"] == 8 * mod.FRAME_BYTES
assert all(e["session"] == session for e in events)
assert [e["part"] for e in events if e["kind"] == "chunk"] == list(range(8))
length = len(events)
gate.feed(pcm, score=.99)
assert len(events) == length
gate.feed(pcm, score=.99)
assert events[-1]["kind"] == "wake"
for _ in range(4):
    gate.feed(pcm)
assert events[-1]["kind"] == "cancel"
gate.feed(pcm)
gate.feed(pcm, score=.99)
assert events[-1]["kind"] == "wake"
gate.cancel()
assert events[-1]["kind"] == "cancel"
print("Wake gate tests passed: idle privacy, one turn, silence, cooldown and cancellation")
