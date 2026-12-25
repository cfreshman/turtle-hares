#!/usr/bin/env python3
"""Store only the latest local LibreSpot track metadata, not audio/history."""
import json,os,pathlib,re,time,tempfile
def clean(v,limit=300):return " ".join(str(v or "").split())[:limit]
def number(v):
    try:return max(0,min(86400000,int(v)))
    except (ValueError,TypeError):return 0
def update(previous,e,now):
    event=e.get("PLAYER_EVENT","")
    if event=="session_disconnected":return {}
    state=dict(previous)
    track=e.get("TRACK_ID","")
    if event=="track_changed" and track:
        covers=[v for v in e.get("COVERS","").splitlines() if re.fullmatch(r"https://i\.scdn\.co/image/[a-fA-F0-9]{20,100}",v)]
        return {"id":clean(track,80),"title":clean(e.get("NAME")),"artist":clean(e.get("ARTISTS")),"album":clean(e.get("ALBUM")),"art":covers[0] if covers else None,"duration":number(e.get("DURATION_MS")),"position":0,"state":"loading","at":now}
    if not state or track!=state.get("id"):return previous
    if event in ("playing","paused","seeked","position_correction"):
        state["position"]=min(state.get("duration",0) or 86400000,number(e.get("POSITION_MS")))
        state["at"]=now
        if event in ("playing","paused"):state["state"]=event
        return state
    if event in ("stopped","end_of_track","unavailable"):
        state.update(state="stopped",at=now)
        return state
    return previous
def main():
    d=pathlib.Path.home()/".cache/rain-spotify";d.mkdir(mode=0o700,parents=True,exist_ok=True)
    p=d/"now.json"
    try:old=json.loads(p.read_text())
    except (OSError,ValueError):old={}
    state=update(old,os.environ,int(time.time()*1000))
    if state==old:return
    with tempfile.NamedTemporaryFile(mode="w",dir=d,delete=False) as f:
        json.dump(state,f,ensure_ascii=False);f.flush();os.fsync(f.fileno());tmp=f.name
    os.replace(tmp,p)
if __name__=="__main__":main()
