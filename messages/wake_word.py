"""Local, expressly enabled PC wake-word input. Emits only post-wake PCM.

No network, audio file writes, subprocess commands, or speaker playback. Local numeric status only. The caller
owns UI state and explicitly starts/stops this process.
"""
import argparse
import base64
from collections import deque
import json
import queue
import uuid
import os
import time
from pathlib import Path

SAMPLE_RATE = 16000
FRAME_SAMPLES = 1280
FRAME_BYTES = FRAME_SAMPLES * 2
FRAME_MS = 80


class MicGain:
    """Bounded local auto gain; learn quiet-room RMS, not speech content."""

    def __init__(self, *, max_gain=16., target_rms=2100.):
        import numpy as np
        self.np = np
        self.max_gain = max_gain
        self.target_rms = target_rms
        self.room = deque(maxlen=64)
        self.gain = 1.
        self.latest_rms = 0.

    def process(self, data, *, learn=True):
        np = self.np
        samples = data.astype(np.float32)
        peak = float(np.max(np.abs(samples)))
        if peak == 0:
            if learn:
                self.room.append(0.)
            self.gain = 1.
            self.latest_rms = 0.
            return data
        # Remove DC from the RMS estimate only; do not filter stored samples.
        rms = float(np.sqrt(np.mean((samples - samples.mean()) ** 2)))
        self.latest_rms = rms
        # Relative quiet-room floor keeps steady background from being lifted.
        floor = max(12., float(np.percentile(self.room, 20))) if len(self.room) >= 6 else max(12., rms)
        if learn:
            self.room.append(rms)
        strength = min(1., max(0., (rms / floor - 1.25) / 1.25))
        wanted = 1. + strength * (min(self.max_gain, max(1., self.target_rms / max(1., rms))) - 1.)
        # Fast reduction, slower boost, hard headroom before integer conversion.
        self.gain = min(wanted, self.gain + .5 * (wanted - self.gain)) if wanted > self.gain else wanted
        self.gain = min(self.gain, 32000. / peak)
        return np.rint(samples * self.gain).astype("<i2")


class MicStatus:
    """Local latest numeric heartbeat only, no audio, text or history."""
    def __init__(self):
        root = os.environ.get("LOCALAPPDATA")
        self.path = Path(root) / "OrbitLocal" / "jarvis-mic-level.json" if root else None
        self.next = 0.
        self.was_recording = False
        self.wake_at = 0
        self.ended_at = 0
        self.scores = deque(maxlen=25)
        self.failure = None
        self.failure_at = 0
        if self.path:
            try:
                prior = json.loads(self.path.read_text(encoding="utf8"))
                self.wake_at = int(prior.get("wakeAt", 0))
                self.ended_at = int(prior.get("endedAt", 0))
                self.failure = prior.get("failure") if prior.get("failure") in (
                    "capture_status", "frame_size", "capture_queue", "wake_inference",
                    "voice_inference", "microphone", "frame_processing") else None
                self.failure_at = int(prior.get("failureAt", 0)) if self.failure else 0
            except (OSError, ValueError, TypeError):
                pass

    def fail(self, reason):
        self.failure = reason
        self.failure_at = int(time.time() * 1000)
        self.next = 0.
        self.update(0., False)
    def update(self, rms, recording, score=None):
        if recording:
            self.scores.clear()
        elif score is not None:
            self.scores.append(float(score))
        now = time.monotonic()
        at = int(time.time() * 1000)
        transition = bool(recording) != self.was_recording
        if transition:
            if recording:
                self.wake_at = at
            else:
                self.ended_at = at
        self.was_recording = bool(recording)
        if not self.path or (not transition and now < self.next):
            return
        self.next = now + .25
        temp = self.path.with_suffix(".tmp")
        try:
            body = {"at": at, "rms": round(min(32768., max(0., rms)), 1),
                    "recording": bool(recording), "wakeAt": self.wake_at, "endedAt": self.ended_at,
                    "wakeScoreMax": round(max(self.scores, default=0.), 4),
                    "failure": self.failure, "failureAt": self.failure_at}
            temp.write_text(json.dumps(body, separators=(",", ":")), encoding="utf8")
            os.replace(temp, self.path)
        except OSError:
            pass

class WakeGate:
    def __init__(self, emit, *, threshold=.6, start_ms=4000, silence_ms=2400,
                 max_ms=600000, cooldown_ms=2500):
        self.emit = emit
        self.threshold = threshold
        self.start_ms = start_ms
        self.silence_ms = silence_ms
        self.max_ms = max_ms
        self.cooldown_ms = cooldown_ms
        self.session = None
        self.cooldown = 0
        self.elapsed = 0
        self.quiet = 0
        self.voiced = 0
        self.part = 0

    def _event(self, kind, **fields):
        self.emit({"kind": kind, "session": self.session, **fields})

    def _end(self, cancelled=False):
        if self.session is not None:
            self._event("cancel" if cancelled else "end", part=self.part,
                        bytes=self.part * FRAME_BYTES)
        self.session = None
        self.cooldown = self.cooldown_ms
        self.elapsed = self.quiet = self.voiced = self.part = 0

    def cancel(self):
        self._end(True)

    def feed(self, pcm, score=0, speaking=False):
        if len(pcm) != FRAME_BYTES:
            self.cancel()
            raise ValueError("Invalid microphone frame")
        if self.session is None:
            self.cooldown = max(0, self.cooldown - FRAME_MS)
            if self.cooldown == 0 and score >= self.threshold:
                self.session = str(uuid.uuid4())
                self._event("wake")
            # No idle audio leaves this function, including the wake phrase.
            return
        self.elapsed += FRAME_MS
        if speaking:
            self.voiced += FRAME_MS
            self.quiet = 0
        else:
            self.quiet += FRAME_MS
        self._event("chunk", part=self.part,
                    samples=base64.b64encode(pcm).decode("ascii"))
        self.part += 1
        if not self.voiced and self.elapsed >= self.start_ms:
            self._end(True)
        elif ((self.voiced >= 240 and self.quiet >= self.silence_ms)
              or self.elapsed >= self.max_ms):
            self._end(self.voiced < 240)


def emit(value):
    print(json.dumps(value, separators=(",", ":")), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--enabled", action="store_true")
    parser.add_argument("--device", type=int)
    args = parser.parse_args()
    if not args.enabled:
        parser.error("Explicit microphone enable required")
    import numpy as np
    import sounddevice as sd
    from openwakeword.model import Model
    from openwakeword.vad import VAD

    # Models must already be installed. Never download while listening.
    model = Model(wakeword_models=["hey_jarvis"], inference_framework="onnx",
                  vad_threshold=.5)
    speech = VAD()
    gain = MicGain()
    mic_status = MicStatus()
    gate = WakeGate(emit)
    frames = queue.Queue(maxsize=24)
    failed = [None]
    def record(data, count, timing, status):
        if status or count != FRAME_SAMPLES:
            failed[0] = "capture_status" if status else "frame_size"
            return
        try:
            frames.put_nowait(bytes(data))
        except queue.Full:
            failed[0] = "capture_queue"

    stage = "microphone"
    try:
        with sd.RawInputStream(samplerate=SAMPLE_RATE, blocksize=FRAME_SAMPLES,
                               dtype="int16", channels=1, device=args.device,
                               callback=record):
            emit({"kind": "ready", "phrase": "Hey Jarvis"})
            while True:
                stage = "frame_processing"
                if failed[0]:
                    reason, failed[0] = failed[0], None
                    gate.cancel()
                    mic_status.fail(reason)
                    # An incomplete turn is never sent. Discard queued frames
                    # and immediately re-arm the same explicitly enabled input.
                    while True:
                        try:
                            frames.get_nowait()
                        except queue.Empty:
                            break
                    model.reset()
                    speech.reset_states()
                    continue
                try:
                    pcm = frames.get(timeout=1)
                except queue.Empty:
                    continue
                data = gain.process(np.frombuffer(pcm, dtype="<i2"),
                                    learn=gate.session is None)
                # Gain is local to Jarvis. Idle samples still never leave WakeGate.
                pcm = data.tobytes()
                score = None
                if gate.session is None:
                    stage = "wake_inference"
                    score = max(model.predict(data).values(), default=0)
                    gate.feed(pcm, score=score)
                    if gate.session is not None:
                        speech.reset_states()
                else:
                    stage = "voice_inference"
                    gate.feed(pcm, speaking=float(speech.predict(data, frame_size=640)) >= .5)
                    if gate.session is None:
                        model.reset()
                mic_status.update(gain.latest_rms, gate.session is not None, score)
    except KeyboardInterrupt:
        gate.cancel()
        mic_status.update(0., False)
    except Exception:
        gate.cancel()
        mic_status.fail(stage)
        emit({"kind": "error", "reason": stage})
        raise


if __name__ == "__main__":
    main()
