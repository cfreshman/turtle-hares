import json
import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location("rain_control", Path(__file__).resolve().parents[1]/"control/rain-spotify/control.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
from unittest.mock import patch
props={"Metadata":{"mpris:trackid":"/org/mpris/MediaPlayer2/Track/1","xesam:title":"Example","xesam:artist":["Artist"],"mpris:length":180000000,"mpris:artUrl":"https://i.scdn.co/image/abcdef0123456789abcdef01"},
       "Position":22000000,"PlaybackStatus":"Playing","Volume":.75,"LoopStatus":"None",
       **{v:True for v in m.PROPERTIES.values()}}
def boxed(obj):
    if isinstance(obj,dict):
        return {"type":"a{sv}","data":[{k:boxed(v) for k,v in obj.items()}]}
    return {"type":"v","data":obj}
svc="org.mpris.MediaPlayer2.spotifyd.instance4321"
calls=[]
def call(*a):
    calls.append(a)
    if a[0]=="systemctl":
        return "4321" if "MainPID" in " ".join(a) else "inactive"
    if "GetAll" in a:
        return json.dumps(boxed(props))
    return ""
with patch.object(m,"call",call):
    s=m.status()
    assert s["title"]=="Example" and s["position"]==22000 and s["volume"]==75
    assert s["repeat"]=="None" and s["controls"]["pause"]
    m.control("pause")
    assert any("Pause" in a and svc in a for a in calls)
    m.control("seek",33000)
    assert any("SetPosition" in a and "33000000" in a for a in calls)
    m.control("repeat","Track")
    assert any("LoopStatus" in a and "Track" in a for a in calls)
    m.control("volume",60)
    assert any("Volume" in a and "0.6" in a for a in calls)
    assert not any("JBL" in " ".join(a) for a in calls)
print("PASS Spotifyd metadata, direct MPRIS actions, exact seek, repeat and player volume; mocked only")
