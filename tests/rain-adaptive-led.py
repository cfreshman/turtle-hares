"""Pure numeric fixtures; no rendering, device access, or playback."""
import importlib.util, pathlib, math
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('adaptive',root/'control/pico-lights/adaptive.py')
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
Adaptive=mod.AdaptiveVolumeMeter
def settle(m,rms,gain=1):
    for _ in range(60):value=m.update(rms,gain=gain)[0]
    return value

# Exact browser expression parity.
m=Adaptive();ref=.001;y=0.;dt=1024/48000
for x in [.001,.01,.001,.003,.00002,0.,.2,.008]*15:
    v=x if x>1/32768 else 0.
    ref=max(.0005,v*1.12,ref*math.exp(-dt/5))
    target=0. if v<=.00005 else max(0.,min(1.,(v/ref-.08)/.92))
    y+=(target-y)*(1-math.exp(-dt/(.014 if target>y else .075)))
    assert m.update(x,dt)==[round(100*y)]*6
quiet=settle(Adaptive(),.008)
loud=settle(Adaptive(),.3)
assert quiet==loud and 80<quiet<100,(quiet,loud)
m=Adaptive();peak=settle(m,.3);low=m.update(.01)[0];assert low<peak
for _ in range(30):low=m.update(.01)[0]
assert low<15
for _ in range(700):recovered=m.update(.01)[0]
assert recovered>50,(low,recovered)
assert settle(Adaptive(),.005,10)==settle(Adaptive(),.05)
m=Adaptive();settle(m,.1);assert m.update(.1,gain=0)==[0]*6
assert settle(Adaptive(),0)==0
print('PASS exact Station dynamic reference/envelope parity; quiet/loud useful range, transients, adaptation, compensated source parity, mute and silence')
