import http from 'node:http';
// Existing loopback numeric-only feature route, negotiated by Accept. No new
// listener, remote path, control, recording or storage.
export const wantsFeatureStream=req=>req.method==='GET'&&String(req.headers.accept||'').split(',').some(s=>s.trim().startsWith('text/event-stream'));
export function featurePublisher(current,currentMedia=()=>null){
 const readers=new Set();
 const send=(r,kind,value)=>{if(!r.destroyed&&!r.writableEnded&&!r.writableNeedDrain)r.write((kind?'event: '+kind+'\n':'')+'data: '+JSON.stringify(value)+'\n\n')};
 return {
  open(res){
   if(readers.size>=4){res.writeHead(503);res.end();return}
   res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Content-Type-Options':'nosniff'});
   res.flushHeaders();readers.add(res);res.on('close',()=>readers.delete(res));send(res,'',current());const m=currentMedia();if(m?.value)send(res,'media',m);
  },
  publish(){for(const r of readers)send(r,'',current())},
  publishMedia(){const m=currentMedia();if(m?.value)for(const r of readers)send(r,'media',m)}
 }
}
// Fixed existing same-machine upstream only. Close the upstream connection on
// browser disconnect, no buffering or new outward network address.
export function proxyFeatureStream(res,port=18772){
 const upstream=http.get({hostname:'127.0.0.1',port,path:'/api/features',headers:{Accept:'text/event-stream'}},response=>{
  upstream.setTimeout(0);
  if(response.statusCode!==200||!String(response.headers['content-type']||'').startsWith('text/event-stream')){
   response.resume();res.writeHead(503);res.end();return;
  }
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive','X-Content-Type-Options':'nosniff'});
  res.flushHeaders();response.pipe(res);
  response.on('error',()=>res.destroy());res.on('close',()=>response.destroy());
 });
 upstream.setTimeout(4000,()=>upstream.destroy());
 upstream.on('error',()=>{if(!res.headersSent){res.writeHead(503);res.end()}else res.destroy()});
 res.on('close',()=>upstream.destroy());
}
