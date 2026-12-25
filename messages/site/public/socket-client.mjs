const routes=new Set(['send','live','messages','status','seen','push-status','automation-list','automation-save','automation-cancel','automation-history','automation-claim','automation-report','automation-reconcile'])
export function realtimeClient({url,ticket,onWake=()=>{},onConnection=()=>{},onMedia=()=>{},onMic=()=>{},onRain=()=>{},onArchive=()=>{},enabled=()=>true,WebSocketImpl=globalThis.WebSocket,timeout=9000}){
 let ws=null,ready=false,generation=0,retry=null,attempt=0,running=false,connecting=false,wakeVersion=0
 const pending=new Map(),waiters=new Set()
 function signal(kind){wakeVersion++;for(const f of waiters)f();waiters.clear();onWake(kind)}
 function connection(value){if(ready!==value){ready=value;onConnection(value);signal('connection')}}
 function failAll(error){for(const p of pending.values()){clearTimeout(p.timer);p.signal?.removeEventListener('abort',p.abort);p.reject(error)}pending.clear()}
 function reconnect(){if(!running||!enabled())return;clearTimeout(retry);retry=setTimeout(()=>{retry=null;void connect()},Math.min(15000,350*2**Math.min(attempt++,6))+Math.random()*200)}
 async function connect(){
   if(!running||!enabled()||ws||connecting)return
   const mine=++generation;connecting=true
   try{
     const auth=await ticket()
     if(mine!==generation||!running||!enabled())return
     if(typeof auth?.ticket!=='string')throw Error('No socket ticket')
     const s=new WebSocketImpl(url);ws=s
     const watchdog=setTimeout(()=>{if(ws===s&&!ready)s.close()},7500)
     s.addEventListener('open',()=>{if(ws===s)s.send(JSON.stringify({type:'auth',ticket:auth.ticket}))})
     s.addEventListener('message',event=>{
       if(ws!==s)return
       let m;try{m=JSON.parse(event.data)}catch{return}
       if(m.type==='ready'){clearTimeout(watchdog);attempt=0;connection(true);return}
       if(!ready)return
       if(m.type==='wake'){signal(m.kind);return}
       if(m.type==='media'){void Promise.resolve().then(()=>onMedia(m.packet)).catch(()=>{});return}
       if(m.type==='mic'){void Promise.resolve().then(()=>onMic(m.packet)).catch(()=>{});return}
       if(['rainMediaState','rainMediaReply','rainMediaUnavailable','rainMediaAvailability','rainMediaEnrollment'].includes(m.type)){void Promise.resolve().then(()=>onRain(m)).catch(()=>{});return}
       if(m.type==='archive'){void Promise.resolve().then(()=>onArchive(m)).catch(()=>{});return}
       if(m.type!=='response')return
       const p=pending.get(m.id);if(!p)return
       pending.delete(m.id);clearTimeout(p.timer);p.signal?.removeEventListener('abort',p.abort)
       if(m.status<200||m.status>=300)p.reject(Object.assign(Error(p.route.startsWith('automation-')&&typeof m.body?.reason==='string'?m.body.reason:m.body?.error||'Request failed'),{status:m.status}))
       else p.resolve(m.body)
     })
     s.addEventListener('close',()=>{
       clearTimeout(watchdog)
       if(ws!==s)return
       ws=null;connection(false);failAll(Error('Real-time connection closed'));reconnect()
     })
     s.addEventListener('error',()=>{if(ws===s)s.close()})
   }catch{if(mine===generation)reconnect()}
   finally{if(mine===generation)connecting=false}
 }
 function start(){if(!enabled())return;running=true;if(!ready&&!retry)void connect()}
 function stop(){running=false;generation++;connecting=false;clearTimeout(retry);retry=null;const s=ws;ws=null;connection(false);s?.close();failAll(Error('Real-time connection stopped'))}
 function request(route,data,signal){
   if(!ready||!ws||!routes.has(route))return Promise.reject(Error('Real-time connection unavailable'))
   if(signal?.aborted)return Promise.reject(signal.reason||new Error('Cancelled'))
   if(pending.size>=8||ws.bufferedAmount>256000)return Promise.reject(Error('Real-time connection busy'))
   const id=crypto.randomUUID(),socket=ws
   return new Promise((resolve,reject)=>{
     const finish=error=>{const p=pending.get(id);if(!p)return;pending.delete(id);clearTimeout(p.timer);signal?.removeEventListener('abort',abort);reject(error)}
     const abort=()=>finish(signal.reason||Error('Cancelled'))
     const timer=setTimeout(()=>finish(Error('Real-time acknowledgement timed out')),timeout)
     pending.set(id,{resolve,reject,timer,signal,abort,route})
     signal?.addEventListener('abort',abort,{once:true})
     try{socket.send(JSON.stringify({type:'request',id,route,data}))}catch(error){finish(error)}
   })
 }
 function wait(after,ms=30000){
   if(wakeVersion!==after||!ready)return Promise.resolve()
   return new Promise(resolve=>{const done=()=>{clearTimeout(timer);waiters.delete(done);resolve()};const timer=setTimeout(done,ms);waiters.add(done)})
 }
 function sendRain(message){if(!ready||!ws||!["rainMediaSubscribe","rainMediaCommand","rainMediaEnroll","rainMediaRevoke"].includes(message?.type)||ws.bufferedAmount>256000)return false;try{ws.send(JSON.stringify(message));return true}catch{return false}}
 return {start,stop,request,sendRain,ready:()=>ready,supports:route=>routes.has(route),version:()=>wakeVersion,wait}
}


