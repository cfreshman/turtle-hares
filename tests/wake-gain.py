"""Numerical gain regression; no microphone, model, or playback."""
import importlib.util
from pathlib import Path
import numpy as np

spec = importlib.util.spec_from_file_location("wake_word", Path(__file__).resolve().parents[1] / "messages/wake_word.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
gain = mod.MicGain()
def frame(level):
    return np.tile(np.array([-level, level], dtype="<i2"), mod.FRAME_SAMPLES // 2)
for _ in range(20):
    steady = gain.process(frame(24))
assert np.max(np.abs(steady)) == 24
for _ in range(8):
    low = gain.process(frame(180))
assert 1400 <= np.max(np.abs(low)) <= 2200
assert gain.gain <= 16
loud = gain.process(frame(32767), learn=False)
assert np.max(np.abs(loud.astype(np.int32))) <= 32000
assert not np.any(gain.process(frame(0)))
# Idle gate remains closed on non-trigger scores, regardless of gain.
events = []
gate = mod.WakeGate(events.append)
gate.feed(low.tobytes(), score=.2)
assert not events
print("PASS: quiet signal boosted, steady noise unchanged, peak protected, idle privacy unchanged")
