#!/usr/bin/env python3
"""Direct, media-only Rain device. No shell, audio acquisition, or startup playback."""
import argparse, asyncio, json, os, pathlib, re, secrets, stat, struct, time
import websockets
URL=os.environ.get("TH_RAIN_HUB_WS","wss://example.invalid/realtime/v1")
CONFIG=pathlib.Path.home()/".config"/"turtle-hares"/"rain-media-device.json"
SOCKET=pathlib.Path(os.environ.get("XDG_RUNTIME_DIR",f"/run/user/{os.getuid()}"))/"th-media"/"control.sock"
ID=re.compile(r"^[A-Za-z0-9_-]{1,80}$")
TOKEN=re.compile(r"^[A-Za-z0-9_-]{43}$")
def valid(action,value):
    if action in ("status","play","pause","next","previous","stations"):return value is None
    if action=="volume":return type(value) is int and 0<=value<=100
    if action=="seek":return type(value) is int and 0<=value<=86400000
    if action=="repeat":return value in ("None","Playlist","Track")
    if action=="shuffle":return type(value) is bool
    if action=="sourceSelect":
        return isinstance(value,dict) and set(value)<={"source","station"} and ((value.get("source")=="spotify" and "station" not in value) or (value.get("source")=="webcast" and isinstance(value.get("station"),str) and re.fullmatch(r"[a-z0-9_]{1,40}",value["station"])))
    return False
async def control(rid,action,value):
    if not ID.fullmatch(rid) or not valid(action,value):raise ValueError("unsupported media request")
    reader,writer=await asyncio.wait_for(asyncio.open_unix_connection(str(SOCKET)),2)
    try:
        writer.write((json.dumps(dict(id=rid,action=action,value=value),separators=(",",":"))+"\n").encode());await writer.drain()
        raw=await asyncio.wait_for(reader.readline(),8)
        if len(raw)>65536:raise ValueError("large response")
        reply=json.loads(raw)
        if reply.get("id")!=rid or "state" not in reply:raise ValueError("control failed")
        return reply["state"]
    finally:
        writer.close();await writer.wait_closed()
async def lifecycle(enabled):
    path=pathlib.Path(os.environ.get("XDG_RUNTIME_DIR",f"/run/user/{os.getuid()}"))/"th-rain-tts"/"voice.sock"
    reader,writer=await asyncio.wait_for(asyncio.open_unix_connection(str(path)),2)
    try:
        writer.write((json.dumps({"lifecycle":"park" if enabled else "resume"})+"\n").encode())
        await writer.drain()
        size=struct.unpack("!I",await asyncio.wait_for(reader.readexactly(4),40))[0]
        if not 0<size<=128:return "unavailable"
        result=json.loads(await asyncio.wait_for(reader.readexactly(size),2))
        state=result.get("state")
        return state if state in ("unloaded","ready","pending","unavailable") else "unavailable"
    finally:
        writer.close();await writer.wait_closed()

def load():
    if CONFIG.is_symlink() or stat.S_IMODE(CONFIG.stat().st_mode)&0o077:raise ValueError("credential file permissions")
    token=json.loads(CONFIG.read_text())["token"]
    if not TOKEN.fullmatch(token):raise ValueError("invalid stored device identity")
    return token
def store(token):
    CONFIG.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    tmp=CONFIG.with_name(CONFIG.name+".new")
    with os.fdopen(os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
        json.dump({"token":token},f);f.flush();os.fsync(f.fileno())
    os.replace(tmp,CONFIG)
async def enroll(code):
    token=secrets.token_urlsafe(32)
    async with websockets.connect(URL,max_size=45000,open_timeout=8) as ws:
        await ws.send(json.dumps({"type":"rainMediaEnroll","code":code,"token":token,"hibernateLifecycle":True}))
        reply=json.loads(await asyncio.wait_for(ws.recv(),8))
        if reply.get("type")!="rainMediaReady":raise ValueError("enrollment not accepted")
        store(token)
    print("Rain media identity enrolled; start the ordinary media service.")
async def connected(token):
    async with websockets.connect(URL,max_size=45000,open_timeout=8,ping_interval=20) as ws:
        await ws.send(json.dumps({"type":"rainMediaAuth","token":token,"hibernateLifecycle":True}))
        if json.loads(await asyncio.wait_for(ws.recv(),8)).get("type")!="rainMediaReady":raise ValueError("media identity rejected")
        receipts={};lock=asyncio.Lock()
        desired=None
        async def manage():
            last=None;last_sent=0
            while True:
                target=desired
                if target is not None:
                    enabled,version=target
                    try:state=await lifecycle(enabled)
                    except (OSError,ValueError,asyncio.TimeoutError,asyncio.IncompleteReadError):state="unavailable"
                    if desired==target:
                        key=(version,state)
                        if key!=last or time.monotonic()-last_sent>=20:
                            await ws.send(json.dumps({"type":"rainLifecycleState","version":version,"state":state,"component":"supertonic"}));last=key;last_sent=time.monotonic()
                await asyncio.sleep(3)
        management=asyncio.create_task(manage())
        async def snapshot():
            last=None;last_sent=0
            while True:
                try:
                    async with lock:state=await control("status","status",None)
                    key=json.dumps({k:v for k,v in state.items() if k!="position"},sort_keys=True,separators=(",",":"))
                    if key!=last or time.monotonic()-last_sent>=5:
                        await ws.send(json.dumps({"type":"rainMediaState","state":state},separators=(",",":")));last=key;last_sent=time.monotonic()
                except (OSError,ValueError,asyncio.TimeoutError):pass
                await asyncio.sleep(.75)
        poll=asyncio.create_task(snapshot())
        try:
            async for raw in ws:
                m=json.loads(raw)
                if m.get("type")=="rainLifecycleDesired":
                    enabled,version=m.get("enabled"),m.get("version")
                    if type(enabled) is bool and type(version) is int and version>=0 and (desired is None or version>desired[1] or (version==desired[1] and enabled==desired[0])):
                        desired=(enabled,version)
                    continue
                if m.get("type")!="rainMediaCommand":continue
                rid,action,value=m.get("id"),m.get("action"),m.get("value")
                if not isinstance(rid,str) or not ID.fullmatch(rid) or not valid(action,value):continue
                for k,(at,_) in list(receipts.items()):
                    if time.monotonic()-at>120:del receipts[k]
                if rid in receipts:
                    await ws.send(receipts[rid][1]);continue
                # No autonomous retry of a physical request after uncertain delivery.
                result={"type":"rainMediaReply","id":rid,"failed":True}
                try:
                    async with lock:result["state"]=await control(rid,action,value)
                    result["failed"]=False
                except (OSError,ValueError,asyncio.TimeoutError):pass
                out=json.dumps(result,separators=(",",":"));receipts[rid]=(time.monotonic(),out);await ws.send(out)
        finally:
            poll.cancel();management.cancel()
            await asyncio.gather(poll,management,return_exceptions=True)
async def serve():
    token=load();delay=1
    while True:
        try:await connected(token);delay=1
        except (OSError,ValueError,asyncio.TimeoutError,websockets.exceptions.WebSocketException):pass
        await asyncio.sleep(delay);delay=min(15,delay*2)
if __name__=="__main__":
    ap=argparse.ArgumentParser();ap.add_argument("--enroll",action="store_true");args=ap.parse_args()
    if args.enroll:
        import getpass
        code=getpass.getpass("Owner Rain enrollment code: ").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{22}",code):raise SystemExit("Invalid enrollment code")
        asyncio.run(enroll(code))
    else:asyncio.run(serve())