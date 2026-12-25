"""Local fixed read-only TV viewer. Numeric six-band data only, no audio."""
import pathlib,json,time,mimetypes,urllib.parse,math,os
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
ROOT=pathlib.Path(__file__).resolve().parent
FEATURES=ROOT/'features.json'
def read_features():
    try:
        x=json.loads(FEATURES.read_text())
        if set(x)!={'playing','bands','at'} or type(x['playing'])!=bool or type(x['bands'])!=list or len(x['bands'])!=6 or type(x['at']) not in (int,float):raise ValueError()
        if not 0<=time.time()-x['at']<2:raise ValueError()
        if any(type(v) not in (int,float) or not math.isfinite(v) or not 0<=v<=1 for v in x['bands']):raise ValueError()
        return dict(playing=x['playing'],bands=x['bands'])
    except (OSError,ValueError,TypeError,KeyError):return dict(playing=False,bands=[0]*6)
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        route=urllib.parse.urlsplit(self.path).path
        if route=='/features':data=json.dumps(read_features()).encode();content='application/json'
        elif route in ('/','/visualizer.js','/particle.vert','/particle.frag'):
            p=ROOT/('index.html' if route=='/' else route[1:]);data=p.read_bytes();content='text/html; charset=utf-8' if route=='/' else ('text/javascript; charset=utf-8' if route.endswith('.js') else 'text/plain; charset=utf-8')
        elif route.startswith('/three/') and route.endswith('.js'):
            base=(ROOT/'node_modules'/'three').resolve();p=(base/route.removeprefix('/three/')).resolve()
            if base not in p.parents or not p.is_file():self.send_error(404);return
            data=p.read_bytes();content='text/javascript; charset=utf-8'
        else:self.send_error(404);return
        self.send_response(200);self.send_header('Content-Type',content);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src http://127.0.0.1:18767; img-src 'self' data:");self.end_headers();self.wfile.write(data)
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',18768),Handler).serve_forever()

