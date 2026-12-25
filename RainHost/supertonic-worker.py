#!/usr/bin/env python3
"""Rain-only warm stock speech process. User-private Unix socket; no playback."""
import io,json,multiprocessing,os,re,socket,socketserver,stat,struct,wave
from pathlib import Path
VOICE=re.compile(r"^[FM][1-5]$")
MAX=6_000_000
RATE=44100

def request_spec(raw):
    if not isinstance(raw,bytes) or len(raw)>4096:raise ValueError("Invalid request")
    data=json.loads(raw)
    if type(data) is not dict or set(data)!={"voice","text"}:raise ValueError("Invalid fields")
    voice,text=data["voice"],data["text"]
    if not isinstance(voice,str) or not VOICE.fullmatch(voice):raise ValueError("Invalid voice")
    if not isinstance(text,str) or not text.strip() or len(text)>220 or any(ord(c)<32 or ord(c)==127 for c in text):raise ValueError("Invalid text")
    return voice,text.strip()

def synth_engine():
    import numpy as np
    from supertonic import TTS
    steps=int(os.environ.get("TH_TTS_STEPS","4"))
    if steps not in (4,8):raise ValueError("Use four or eight synthesis steps")
    model=TTS(model="supertonic-3",model_dir="model",auto_download=False,intra_op_num_threads=2,inter_op_num_threads=1)
    styles={v:model.get_voice_style(v) for v in (f"{g}{n}" for g in "FM" for n in range(1,6))}
    def render(voice,text):
        wav,_=model.synthesize(text=text,voice_style=styles[voice],lang="en",total_steps=steps,speed=1)
        data=np.asarray(wav,dtype=np.float32).reshape(-1)
        if not 0<len(data)<=RATE*30 or not np.isfinite(data).all():raise ValueError("Invalid speech")
        peak=float(np.max(np.abs(data)))
        if peak<1e-6:raise ValueError("Empty speech")
        out=io.BytesIO()
        with wave.open(out,"wb") as w:
            w.setparams((1,2,RATE,0,"NONE","not compressed"))
            w.writeframes(np.rint(data*(30000/peak)).astype("<i2").tobytes())
        return out.getvalue()
    return render

def handle_request(raw,render):
    voice,text=request_spec(raw)
    data=render(voice,text)
    if not isinstance(data,bytes) or not 44<=len(data)<=MAX or data[:4]!=b"RIFF" or data[8:12]!=b"WAVE":raise ValueError("Invalid speech payload")
    return struct.pack("!I",len(data))+data

def model_process(pipe,factory):
    try:
        render=factory()
        pipe.send(("ready",None))
        while True:
            msg=pipe.recv()
            if msg is None:break
            try:pipe.send(("speech",render(*msg)))
            except Exception:pipe.send(("error",None))
    finally:pipe.close()

class ManagedSpeech:
    def __init__(self,factory=synth_engine):
        self.factory=factory
        self.ctx=multiprocessing.get_context("spawn")
        self.child=None
        self.pipe=None
        self.parked=False
        self.ready=False

    def retire(self):
        if self.child is None:return True
        if self.child.is_alive():
            try:self.pipe.send(None)
            except (OSError,EOFError):pass
            self.child.join(2)
        if self.child.is_alive():return False
        self.child.join()
        self.pipe.close()
        self.child.close()
        self.child=self.pipe=None
        self.ready=False
        return True

    def warm(self):
        if self.child is not None:
            if self.child.is_alive() and self.ready:return True
            if self.child.is_alive():return False
            self.retire()
        self.pipe,remote=self.ctx.Pipe()
        self.child=self.ctx.Process(target=model_process,args=(remote,self.factory),daemon=True)
        self.child.start()
        remote.close()
        if not self.pipe.poll(20):
            self.child.terminate();self.child.join(2);self.retire()
            return False
        try:
            self.ready=self.pipe.recv()[0]=="ready"
            return self.ready
        except (OSError,EOFError):return False

    def lifecycle(self,action):
        if action=="park":
            self.parked=True
            return "unloaded" if self.retire() else "pending"
        if action=="resume":
            self.parked=False
            return "ready" if self.warm() else "unavailable"
        return ("pending" if self.child and self.child.is_alive() else "unloaded") if self.parked else ("ready" if self.child and self.child.is_alive() and self.ready else "unavailable")

    def __call__(self,voice,text):
        try:
            if not self.warm():raise ValueError("Speech engine unavailable")
            self.pipe.send((voice,text))
            if not self.pipe.poll(30):
                self.child.terminate();self.child.join(2);self.retire()
                raise ValueError("Speech render unavailable")
            kind,data=self.pipe.recv()
            if kind!="speech":raise ValueError("Invalid speech response")
            return data
        finally:
            if self.parked:self.retire()

def lifecycle_response(raw,render):
    data=json.loads(raw)
    if type(data) is dict and set(data)=={"lifecycle"}:
        action=data["lifecycle"]
        if action not in ("park","resume","status"):raise ValueError("Invalid lifecycle")
        out=json.dumps({"state":render.lifecycle(action)}).encode()
        return struct.pack("!I",len(out))+out
    return handle_request(raw,render)

def serve(path,render):
    # Systemd creates a private directory. No TCP listener and no filesystem
    # paths from callers; reject unexpected peer UIDs and unbounded input.
    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            try:
                self.request.settimeout(40)
                creds=self.request.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,struct.calcsize("3i"))
                if struct.unpack("3i",creds)[1]!=os.getuid():return
                raw=self.rfile.readline(4097)
                if not raw.endswith(b"\n"):raise ValueError("Invalid message")
                response=lifecycle_response(raw,render)
            except Exception:response=struct.pack("!I",0)
            try:self.wfile.write(response)
            except OSError:pass
    os.umask(0o077)
    if path.exists():
        info=path.lstat()
        if not stat.S_ISSOCK(info.st_mode) or info.st_uid!=os.getuid():raise RuntimeError("Unexpected socket path")
        path.unlink()
    with socketserver.UnixStreamServer(str(path),Handler) as server:
        path.chmod(0o600)
        try:server.serve_forever(poll_interval=.2)
        finally:path.unlink(missing_ok=True)

if __name__=="__main__":
    root=Path(os.environ["XDG_RUNTIME_DIR"])/"th-rain-tts"
    managed=ManagedSpeech()
    try:serve(root/"voice.sock",managed)
    finally:managed.retire()