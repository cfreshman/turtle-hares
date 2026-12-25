"""Local-only persistent Nemotron decoder. JSON lines on stdin/stdout, no listener.

The owning receiver supplies the locally installed model directory on startup.
A recording owns exactly one online stream from start through finish.
"""
import base64
import json
import sys
import time
from pathlib import Path

MODEL = "sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25"
SAMPLE_RATE = 16000
MAX_BYTES = SAMPLE_RATE * 2 * 600
MAX_CHUNK = 64000


class Sessions:
    def __init__(self, recognizer, pcm_to_samples, silence):
        self.engine = recognizer
        self.pcm_to_samples = pcm_to_samples
        self.silence = silence
        self.stream = None
        self.session = None
        self.next_part = 0
        self.total = 0

    def clear(self):
        self.stream = None
        self.session = None
        self.next_part = self.total = 0

    def drain(self):
        started = time.perf_counter()
        while self.engine.is_ready(self.stream):
            self.engine.decode_stream(self.stream)
        self.last_decode_ms = round((time.perf_counter() - started) * 1000, 3)
        started = time.perf_counter()
        result = self.engine.get_result(self.stream).strip()
        self.last_result_ms = round((time.perf_counter() - started) * 1000, 3)
        return result

    def handle(self, msg):
        action = msg.get("action")
        session = msg.get("session")
        if not isinstance(session, str) or len(session) != 36:
            raise ValueError("Invalid recording session")
        if action == "start":
            if self.stream is not None:
                raise ValueError("Recording already active")
            self.session = session
            self.stream = self.engine.create_stream()
            return {"session": session, "started": True}
        if self.stream is None or session != self.session:
            raise ValueError("Recording session changed")
        if action == "cancel":
            self.clear()
            return {"session": session, "cancelled": True}
        if type(msg.get("part")) is not int or msg["part"] != self.next_part:
            raise ValueError("Missing or out-of-order audio")
        if action == "chunk":
            samples = msg.get("samples")
            if not isinstance(samples, str) or len(samples) > 85336:
                raise ValueError("Invalid encoded audio")
            pcm = base64.b64decode(samples, validate=True)
            if not 0 < len(pcm) <= MAX_CHUNK or len(pcm) % 2 or self.total + len(pcm) > MAX_BYTES:
                raise ValueError("Invalid audio size")
            started = time.perf_counter()
            self.stream.accept_waveform(SAMPLE_RATE, self.pcm_to_samples(pcm))
            accept_ms = round((time.perf_counter() - started) * 1000, 3)
            self.total += len(pcm)
            self.next_part += 1
            result = self.drain()
            return {"session": session, "part": msg["part"], "bytes": self.total, "text": result,
                    "nativeAcceptMs": accept_ms, "nativeDecodeMs": self.last_decode_ms, "nativeResultMs": self.last_result_ms}
        if action == "finish":
            if msg.get("bytes") != self.total or self.total < 6400:
                raise ValueError("Recording is incomplete")
            try:
                started = time.perf_counter()
                self.stream.accept_waveform(SAMPLE_RATE, self.silence(10560))
                self.stream.input_finished()
                accept_ms = round((time.perf_counter() - started) * 1000, 3)
                result = self.drain()
                return {"session": session, "part": self.next_part, "bytes": self.total,
                        "text": result, "final": True, "nativeAcceptMs": accept_ms,
                        "nativeDecodeMs": self.last_decode_ms, "nativeResultMs": self.last_result_ms}
            finally:
                self.clear()
        raise ValueError("Unknown audio operation")


class SessionPool:
    """One loaded model, independent streams for the phone and Jarvis."""
    def __init__(self, decoder, limit=2):
        self.decoder = decoder
        self.limit = limit
        self.active = {}

    def clear(self):
        for stream in self.active.values():
            stream.clear()
        self.active.clear()

    def handle(self, msg):
        session = msg.get("session")
        action = msg.get("action")
        if not isinstance(session, str) or len(session) != 36:
            raise ValueError("Invalid recording session")
        if action == "start":
            if session in self.active or len(self.active) >= self.limit:
                raise ValueError("Decoder is busy")
            d = self.decoder
            self.active[session] = Sessions(d.engine, d.pcm_to_samples, d.silence)
        stream = self.active.get(session)
        if not stream:
            if action == "cancel":
                return {"session": session, "cancelled": True}
            raise ValueError("Recording is no longer active")
        try:
            result = stream.handle(msg)
            if action in ("finish", "cancel"):
                self.active.pop(session, None)
            return result
        except Exception:
            stream.clear()
            self.active.pop(session, None)
            raise


def create_decoder(folder, threads=4):
    import numpy as np
    import sherpa_onnx
    folder = Path(folder)
    files = {name: str(folder / filename) for name, filename in {
        "encoder": "encoder.int8.onnx", "decoder": "decoder.int8.onnx",
        "joiner": "joiner.int8.onnx", "tokens": "tokens.txt"}.items()}
    if not all(Path(path).is_file() for path in files.values()):
        raise RuntimeError("Nemotron model files are missing")
    recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
        **files, num_threads=threads, provider="cpu", sample_rate=SAMPLE_RATE,
        feature_dim=80, decoding_method="greedy_search", enable_endpoint_detection=False,
        model_type="nemo_transducer", modeling_unit="bpe", dither=0.0,
        normalize_samples=True, snip_edges=False)
    return Sessions(recognizer,
                    lambda pcm: np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768,
                    lambda n: np.zeros(n, dtype=np.float32))


def main():
    decoder = SessionPool(create_decoder(sys.argv[1]))
    print(json.dumps({"ready": True, "model": MODEL}), flush=True)
    for line in sys.stdin:
        if len(line) > 90000:
            decoder.clear()
            print(json.dumps({"error": "Audio packet too large"}), flush=True)
            continue
        try:
            packet = json.loads(line)
            started = time.perf_counter()
            cpu_started = time.process_time()
            result = decoder.handle(packet)
            if packet.get("action") in ("chunk", "finish"):
                result["nativeWallMs"] = round((time.perf_counter() - started) * 1000, 3)
                result["nativeCpuMs"] = round((time.process_time() - cpu_started) * 1000, 3)
        except (ValueError, TypeError, KeyError):
            result = {"error": "Invalid or incomplete recording"}
        except Exception:
            result = {"error": "Local transcription failed"}
        print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
