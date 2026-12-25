import os
"""Read-only numeric visualizer features from existing writer snapshot.
No audio capture/transfer, no new network service, one existing long-lived SSH
relay. Legacy USB status is used at its original <=5 Hz only as a fallback."""
import json,sys,subprocess,time,math,os,threading
sys.path.insert(0,os.path.expanduser('~/pico-lights'))
from lights import request
root=os.environ.get('XDG_RUNTIME_DIR') or '/run/user/'+str(os.getuid())
path=os.path.join(root,'th-spectrum','latest.json')
state=(False,False,0.,None)
def metadata():
    global state
    while True:
        begin=time.monotonic()
        try:
            raw=subprocess.check_output(['/usr/bin/python3',os.path.expanduser('~/rain-media/media_daemon.py'),'status'],text=True,stderr=subprocess.DEVNULL,timeout=3.5)
            if len(raw)>100000:raise ValueError()
            status=json.loads(raw)
            media={k:status.get(k) for k in ('source','live','stationId','stationTitle','metadataState','state','title','artist','art','position','duration','spectrum')}
            for k in ('source','stationId','stationTitle','metadataState','state','title','artist','art'):
                v=media[k];media[k]=v[:1200 if k=='art' else 300] if isinstance(v,str) else None
            state=(status.get('state')=='playing',status.get('spectrum') is True,time.monotonic(),media)
        except (OSError,ValueError,TypeError,AttributeError,subprocess.SubprocessError):state=(False,False,time.monotonic(),None)
        time.sleep(max(.05,1.-(time.monotonic()-begin)))
def snapshot():
    try:
        with open(path,'rb') as f: raw=f.read(1025)
        if len(raw)>1024:return None
        d=json.loads(raw)
        v=d.get('bands')
        now=int(time.time()*1000);at=d.get('atMs');seq=d.get('seq')
        if d.get('version')!=1 or d.get('active') is not True or d.get('mode') not in ('volume','centroid'):return None
        if type(seq)!=int or not 0<=seq<9007199254740991 or type(at)!=int or not 0<=now-at<1000:return None
        if type(v)!=list or len(v)!=6 or not all(type(x) in (float,int) and math.isfinite(x) and 0<=x<=1 for x in v):return None
        visual=d.get('visual');clean=None
        if isinstance(visual,dict):
            rms=visual.get('rms');centroid=visual.get('centroid')
            if type(rms) in (float,int) and math.isfinite(rms) and 0<=rms<=1:
                clean={'rms':rms}
                if type(centroid) in (float,int) and math.isfinite(centroid) and 0<=centroid<=5:clean['centroid']=centroid
        return (v,seq,at,clean)
    except (OSError,ValueError,TypeError,AttributeError):return None
threading.Thread(target=metadata,daemon=True).start()
next_fallback=0.;last=[0]*6;fallback_fresh=False;last_media_sample=0.;last_media_signature=None;last_media_sent=0.
try:
    while True:
        begin=time.monotonic();playing,spectrum,observed,media=state
        if media is not None and observed!=last_media_sample:
            last_media_sample=observed
            signature=json.dumps({k:v for k,v in media.items() if k!='position'},sort_keys=True,separators=(',',':'))
            if signature!=last_media_signature or begin-last_media_sent>=4.:
                print(json.dumps({'media':media},separators=(',',':')),flush=True)
                last_media_signature=signature;last_media_sent=begin
        enabled=playing and spectrum and begin-observed<4.
        snap=snapshot() if enabled else None
        if snap:
            bands,seq,at,visual=snap
            packet={'playing':True,'bands':bands,'seq':seq,'sampleAt':at}
            if visual is not None:packet['visual']=visual
        else:
            if enabled and begin>=next_fallback:
                fallback_fresh=False;next_fallback=begin+.2
                try:
                    r=request('status');v=r.get('brightness')
                    if not r.get('pulse') and type(v)==list and len(v)==6 and all(type(x)==int and 0<=x<=100 for x in v):
                        last=[x/100 for x in v];fallback_fresh=True
                    elif r.get('pulse'):fallback_fresh=True
                except (OSError,ValueError,TimeoutError):pass
            if not enabled or not fallback_fresh:last=[0]*6
            packet={'playing':bool(enabled and fallback_fresh),'bands':last}
        print(json.dumps(packet,separators=(',',':')),flush=True)
        time.sleep(max(.005,.04-(time.monotonic()-begin)))
except (BrokenPipeError,KeyboardInterrupt):pass
