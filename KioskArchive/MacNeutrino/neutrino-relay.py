"""Private Neutrino stream relay: fixed endpoints, existing mTLS host identity."""
import base64,http.client,json,os,pathlib,socket,ssl,sys,threading,time,urllib.parse,urllib.request,urllib.error,uuid
try:
    from host_lifecycle import LaunchAgent, ModelLifecycle
except ModuleNotFoundError:
    sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[2]/'MacHostHibernate'))
    from host_lifecycle import LaunchAgent, ModelLifecycle
from ming_activity import ming_status
BASE=pathlib.Path(os.environ['TH_NEUTRINO_HOME']).expanduser().resolve()
TLS=pathlib.Path(os.environ['TH_NEUTRINO_TLS_DIR']).expanduser().resolve()
MODEL='neutrino-2'; LOCAL=os.environ.get('TH_NEUTRINO_MODEL_URL','http://127.0.0.1:18769');PC=os.environ['TH_NEUTRINO_PC_URL'].rstrip('/');WORKER=str(uuid.uuid4())
local=urllib.request.build_opener(urllib.request.ProxyHandler({}))
context=ssl.create_default_context(cafile=str(TLS/'server.crt'));context.load_cert_chain(str(TLS/'client.crt'),str(TLS/'client.key'))
remote=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=context))
KEY=(BASE/'pi-server-auth').read_text().strip()
HEADERS={'Authorization':'Bearer '+KEY,'Content-Type':'application/json'}
def send(route,payload):
    data=json.dumps(payload,separators=(',',':')).encode();req=urllib.request.Request(PC+route,data=data,headers={'Content-Type':'application/json'})
    with remote.open(req,timeout=12) as r:
        return json.loads(r.read())
def models():
    with local.open(urllib.request.Request(LOCAL+'/v1/models',headers=HEADERS),timeout=5) as r:info=json.load(r)['data']
    model=next(x for x in info if x.get('id')==MODEL);ctx=model.get('context_window')
    if not isinstance(ctx,int) or not 8192<=ctx<=131072:raise ValueError('Invalid context')
    return ctx

def run(job):
    rid=job['id'];body=job['body'];uuid.UUID(rid)
    if body.get('model')!=MODEL or body.get('stream') is not True or not isinstance(body.get('messages'),list):raise ValueError('Invalid model request')
    cancel=threading.Event();sequence=0;lock=threading.Lock();upstream=None;upstream_sock=None
    def disconnect():
        cancel.set()
        if upstream_sock is not None:
            try:upstream_sock.shutdown(socket.SHUT_RDWR)
            except OSError:pass
    def frame(kind,data=None):
        nonlocal sequence
        with lock:
            if cancel.is_set():raise InterruptedError('Closed')
            v={'id':rid,'worker':WORKER,'seq':sequence,'kind':kind}
            if data is not None:v['data']=base64.b64encode(data).decode('ascii')
            try:r=send('/neutrino_chunk',v)
            except Exception:disconnect();raise
            expected=sequence+(kind!='heartbeat')
            if r.get('next')!=expected:disconnect();raise ValueError('Invalid host receipt')
            sequence=expected
    def pulse():
        while not cancel.wait(10):
            try:frame('heartbeat')
            except Exception:return
    th=threading.Thread(target=pulse,daemon=True);th.start()
    try:
        endpoint=urllib.parse.urlsplit(LOCAL)
        upstream=http.client.HTTPConnection(endpoint.hostname,endpoint.port,timeout=None)
        upstream.connect();upstream_sock=upstream.sock
        if cancel.is_set():disconnect();raise InterruptedError('Closed')
        upstream.request('POST',endpoint.path.rstrip('/')+'/v1/chat/completions',body=json.dumps(body,separators=(',',':')).encode(),headers=HEADERS)
        with upstream.getresponse() as r:
            if r.status!=200:raise RuntimeError('Local model request failed')
            buffer=bytearray()
            for line in r:
                if cancel.is_set():raise InterruptedError('Closed')
                buffer.extend(line)
                if len(buffer)>240*1024 or line in (b'\n',b'\r\n'):
                    frame('chunk',bytes(buffer));buffer.clear()
            if buffer:frame('chunk',bytes(buffer))
        frame('done')
    except Exception:
        if not cancel.is_set():
            try:frame('error')
            except Exception:pass
    finally:
        cancel.set()
        if upstream is not None:upstream.close()
        th.join(timeout=1)

def main():
    ready=False;busy=False;gate=threading.RLock()
    label=os.environ.get('TH_NEUTRINO_LAUNCH_LABEL','org.turtlehares.neutrino-server')
    lifecycle=ModelLifecycle(os.environ.get('TH_NEUTRINO_HIBERNATE_STATE',str(BASE/'hibernate-state.json')),LaunchAgent(label,pathlib.Path.home()/'Library/LaunchAgents'/(label+'.plist'),lambda pid:bool(models())))
    def management():
        ack=None
        while True:
            try:
                with gate:ack=lifecycle.apply(busy=busy)
            except Exception:
                try:
                    saved=lifecycle.desired();ack={'enabled':saved['enabled'],'version':saved['version'],'state':'error'} if saved else None
                except Exception:ack=None
            try:
                renderer=pathlib.Path(os.environ.get('TH_MING_RENDERER_ROOT',str(BASE.parent.parent/'renderer'))).expanduser()
                ming={'state':ming_status(renderer)}
                mode=send('/neutrino_management',{'worker':WORKER,'ack':ack,'ming':ming}).get('mode')
                if mode:
                    with gate:ack=lifecycle.apply(mode,busy=busy)
            except Exception:pass
            time.sleep(3)
    threading.Thread(target=management,daemon=True).start()
    while True:
        with gate:
            try:accepting=lifecycle.accepting()
            except Exception:accepting=False
            if accepting:busy=True
        if not accepting:
            ready=False;time.sleep(1);continue
        try:
            ctx=models();reply=send('/neutrino_poll',{'worker':WORKER,'model':MODEL,'context':ctx});job=reply.get('job')
            if not ready:print('Neutrino host link ready',flush=True);ready=True
            if job:run(job)
        except Exception:
            if ready:print('Neutrino host link unavailable',flush=True);ready=False
        finally:
            with gate:busy=False
        time.sleep(1)
if __name__=='__main__':main()
