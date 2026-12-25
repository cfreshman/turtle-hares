import ast, pathlib, plistlib, sys, tempfile, threading, time
stage=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(stage/"MacHostHibernate"))
from host_lifecycle import ModelLifecycle,read_mode,wait_before_model
for p in [*stage.glob("MacHostHibernate/*.py"),*stage.glob("KioskArchive/MacNeutrino/*.py")]:
    ast.parse(p.read_text(encoding="utf-8-sig"),filename=str(p))
for p in stage.glob("MacHostHibernate/*.plist"):
    assert plistlib.loads(p.read_bytes())["KeepAlive"]
class Service:
    def __init__(self,disabled=False):
        self.off=disabled;self.loaded=not disabled;self.exited_now=True;self.ready=True;self.calls=[]
    def disabled(self):return self.off
    def status(self):return self.loaded,123 if self.loaded else None
    def disable(self):self.calls.append("disable");self.off=True
    def bootout(self):self.calls.append("bootout");self.loaded=False;return 123
    def exited(self,pid):return not self.loaded and self.exited_now
    def wake(self):self.calls.append("wake");self.off=False;self.loaded=True
    def ready_now(self):return self.loaded and self.ready
with tempfile.TemporaryDirectory() as tmp:
    path=pathlib.Path(tmp)/"state.json"
    service=Service();l=ModelLifecycle(path,service)
    assert l.apply() is None and not service.calls
    assert l.apply({"enabled":True,"version":1},busy=True)["state"]=="draining"
    assert not service.calls and read_mode(path)["enabled"] and not l.accepting()
    l=ModelLifecycle(path,service) # login/restart reconstructs durable mode
    service.exited_now=False
    assert l.apply()["state"]=="draining" and service.calls==["disable","bootout"]
    service.exited_now=True
    assert l.apply()["state"]=="hibernated"
    assert l.apply({"enabled":False,"version":0})["state"]=="hibernated"
    try:l.apply({"enabled":False,"version":1})
    except ValueError:pass
    else:raise AssertionError("same revision reversed mode")
    guard=[]
    thread=threading.Thread(target=lambda:(wait_before_model(path,0.01),guard.append(True)))
    thread.start();time.sleep(.04);assert not guard
    service.ready=False
    assert l.apply({"enabled":False,"version":2})["state"]=="resuming"
    thread.join(1);assert guard and not l.accepting() # wake was requested, model not yet ready
    service.ready=True;assert l.apply()["state"]=="active" and l.accepting()
    # During a genuine shared compute lease the native model may be temporarily unloaded.
    shared=Service();q=ModelLifecycle(pathlib.Path(tmp)/"shared.json",shared)
    assert q.apply({"enabled":False,"version":0})["state"]=="active"
    shared.loaded=False
    assert q.apply({"enabled":True,"version":1},busy=True)["state"]=="draining"
    assert read_mode(q.path)["restore"] and not shared.calls
    assert q.apply()["state"]=="hibernated"
    assert q.apply({"enabled":False,"version":2},busy=True)["state"]=="resuming" and "wake" not in shared.calls
    assert q.apply()["state"]=="active" and q.accepting()
    initial=Service();active=ModelLifecycle(pathlib.Path(tmp)/"initial.json",initial)
    assert active.apply({"enabled":False,"version":0})["state"]=="active" and initial.calls==[]
    initially_stopped=Service();initially_stopped.loaded=False
    stopped=ModelLifecycle(pathlib.Path(tmp)/"stopped.json",initially_stopped)
    assert stopped.apply({"enabled":False,"version":0})["state"]=="unsupported" and not initially_stopped.calls
    assert stopped.apply({"enabled":True,"version":1})["state"]=="hibernated"
    assert stopped.apply({"enabled":False,"version":2})["state"]=="unsupported" and "wake" not in initially_stopped.calls
    prior=Service(disabled=True);p=ModelLifecycle(pathlib.Path(tmp)/"prior.json",prior)
    assert p.apply({"enabled":True,"version":1})["state"]=="hibernated"
    assert p.apply({"enabled":False,"version":2})["state"]=="unsupported"
    assert "wake" not in prior.calls
print("PASS isolated lifecycle: persistence across reconstruction, busy drain, actual-exit ack gate, stale/same revision refusal, startup guard, confirmed ready on Wake, preexisting disabled preference; Python and plist syntax validated.")
