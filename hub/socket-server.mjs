import {createServer} from 'node:http'
import {createRainMediaLane} from './rain-media-lane.mjs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
// Installed via package.json in production; existing dependency for local fixture.
const {WebSocketServer}=require('ws')
const maxPayload=45_000
const routes=new Set(['send','live','messages','status','seen','push-status','automation-list','automation-save','automation-cancel','automation-history','automation-claim','automation-report','automation-reconcile','hibernate-state','hibernate-set','hibernate-report','receiver-boot','restart-hold','receiver-ready','restart-hold-state','restart-hold-cancel'])
const writes=new Set(['send','live','seen','push-status'])
const origins=new Set(['http://127.0.0.1:3877'])
export function createRealtimeServer({authorize,dispatch,paired,currentOwner,loadRain,saveRain,hibernateMode,hibernateStatus,allowedOrigins=origins,now=Date.now,httpHandler}){
 if(typeof authorize!=='function'||typeof dispatch!=='function')throw Error('Authentication and dispatch are required')
 const server=createServer(httpHandler||((req,res)=>{res.writeHead(req.url==='/healthz'?200:404,{'content-type':'text/plain','cache-control':'no-store'});res.end(req.url==='/healthz'?'ok':'Not found')}))
 const ws=new WebSocketServer({noServer:true,maxPayload,perMessageDeflate:false})
 const peers=new Map(),speechPeers=new Map(),sessions=new Set()
 const emit=(socket,msg)=>{if(socket.readyState===1&&socket.bufferedAmount<256_000)socket.send(JSON.stringify(msg))}
 const rainMedia=typeof currentOwner==="function"&&typeof loadRain==="function"&&typeof saveRain==="function"?createRainMediaLane({paired,currentOwner,load:loadRain,save:saveRain,emit,now,hibernateMode,hibernateStatus}):null
 const close=(s)=>{rainMedia?.close(s.socket);sessions.delete(s);if(speechPeers.get(s.device)===s)speechPeers.delete(s.device);const group=peers.get(s.device);group?.delete(s);if(group&&!group.size)peers.delete(s.device);clearTimeout(s.deadline)}
 const sendToPC=(device,message)=>{for(const s of peers.get(device)||[])if(s.auth?.role==="pc"&&s.auth.expires>now()&&s.socket.readyState===1&&s.socket.bufferedAmount<256000){emit(s.socket,message);return true}return false}
 const wake=(device,kind)=>{for(const s of peers.get(device)||[])emit(s.socket,{type:'wake',kind});if(kind==='hibernate')void rainMedia?.syncHibernate().catch(()=>{})}
 // Same existing pairing and opposite role only. A push is an optimization;
 // durable live pull still owns ordering/cursor/ack and recovers missed pushes.
 async function pushMedia(packet,type='media'){
   if(typeof paired!=='function'||!packet)return
   // Dedicated decoder is an exclusive mic consumer, never a general peer.
   if(type==='mic'&&packet.from==='phone'){
     const target=speechPeers.get(packet.device)
     if(target&&target.auth.expires>now()&&target.socket.readyState===1){
       const current=await paired(target.auth.token,target.auth.device)
       if(current?.role==='pc'&&current.device===packet.device&&target.auth.expires>now()&&speechPeers.get(packet.device)===target&&target.socket.readyState===1){
         // A congested decoder recovers through ordinary paired parent pull;
         // never duplicate the direct frame onto a second independently active decoder.
         if(target.socket.bufferedAmount<256000)emit(target.socket,{type,packet})
         return
       }
     }
   }
   for(const target of [...(peers.get(packet.device)||[])].reverse()){
     if(target.auth?.role===packet.from||target.auth?.expires<=now()||target.socket.readyState!==1||target.socket.bufferedAmount>=256000)continue
     const current=await paired(target.auth.token,target.auth.device)
     if(current?.role===target.auth.role&&current.device===packet.device&&target.auth.expires>now()&&peers.get(packet.device)?.has(target)&&target.socket.readyState===1&&target.socket.bufferedAmount<256000){
       emit(target.socket,{type,packet})
       if(packet.from==='phone')break // single newest valid PC receiver, not duplicate active commands
     }
   }
 }
 server.on('upgrade',(req,socket,head)=>{
   if(req.url!=='/realtime/v1'||(req.headers.origin&&!allowedOrigins.has(req.headers.origin))||sessions.size>=128){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return}
   ws.handleUpgrade(req,socket,head,c=>ws.emit('connection',c))
 })
 ws.on('connection',socket=>{
   const s={socket,auth:null,device:null,alive:true,inflight:0,authenticating:false,deadline:null}
   sessions.add(s)
   s.deadline=setTimeout(()=>socket.close(1008,'Authentication required'),5000);s.deadline.unref?.()
   socket.on('pong',()=>s.alive=true)
   socket.on('error',()=>{})
   socket.on('close',()=>close(s))
   socket.on('message',async(raw,binary)=>{
     if(binary||raw.length>maxPayload){socket.close(1009);return}
     let m;try{m=JSON.parse(raw.toString())}catch{socket.close(1007);return}
     if(!m||typeof m!=='object'||Array.isArray(m)){socket.close(1007);return}
     if(s.rainMedia){try{if(!await rainMedia.fromRain(socket,m))socket.close(1008)}catch{socket.close(1011)}return}
     if(!s.auth){
       if(rainMedia&&['rainMediaAuth','rainMediaEnroll'].includes(m.type)){if(s.authenticating){socket.close(1008);return}s.authenticating=true;s.rainMedia=true;try{if(!await rainMedia.fromRain(socket,m))socket.close(1008);else clearTimeout(s.deadline)}catch{socket.close(1011)}return}
       if(s.authenticating||m.type!=='auth'||typeof m.ticket!=='string'||m.ticket.length>256){socket.close(1008);return}
       s.authenticating=true
       let auth;try{auth=await authorize(m.ticket)}catch{}
       if(socket.readyState!==1)return
       if(!auth||!['pc','phone'].includes(auth.role)||typeof auth.device!=='string'||!Number.isFinite(auth.expires)||auth.expires<=now()){socket.close(1008);return}
       if(auth.scope==="speech"&&auth.role!=="pc"){socket.close(1008);return}
       s.auth=auth;s.device=auth.device
       clearTimeout(s.deadline)
       s.deadline=setTimeout(()=>socket.close(1008,'Session expired'),Math.min(600_000,auth.expires-now()));s.deadline.unref?.()
       if(auth.scope==='speech'){
         const previous=speechPeers.get(s.device);speechPeers.set(s.device,s)
         if(previous&&previous!==s)previous.socket.close(1008,'Speech receiver replaced')
         emit(socket,{type:'ready',scope:'speech'});return
       }
       let group=peers.get(s.device);if(!group){group=new Set();peers.set(s.device,group)}
       if(group.size>=12){socket.close(1013);return}
       group.add(s);emit(socket,{type:'ready',scope:'general'});return
     }
     if(s.auth.scope!=='speech'&&rainMedia&&['rainMediaEnroll','rainMediaSubscribe','rainMediaRevoke','rainMediaCommand'].includes(m.type)){try{if(!await rainMedia.fromPhone(socket,s.auth,m))socket.close(1008)}catch{socket.close(1011)}return}
     if(m.type!=='request'||typeof m.id!=='string'||! /^[a-zA-Z0-9_-]{1,80}$/.test(m.id)||!routes.has(m.route)||!m.data||typeof m.data!=='object'||Array.isArray(m.data)){socket.close(1008);return}
     if(s.auth.scope==="speech"&&(m.route!=="live"||m.data.micLane!==true||m.data.mediaLane===true)){emit(socket,{type:"response",id:m.id,status:403,body:{error:"Speech scope only."}});return}
     if(s.inflight>=8){emit(socket,{type:'response',id:m.id,status:429,body:{error:'Too many requests'}});return}
     s.inflight++
     try{
       // The dispatcher must enforce existing pairing, role, device and encryption checks
       // on EVERY request, including after a pairing rotation. No generic shell/API proxy.
       const result=await dispatch(s.auth,m.route,{...m.data,device:s.device,...(m.route==='messages'?{wait:0}:{})})
       emit(socket,{type:'response',id:m.id,status:result.status,body:result.body})
       if(result.status>=200&&result.status<300&&writes.has(m.route)){if(result.mediaPacket)void pushMedia(result.mediaPacket).catch(()=>{});if(result.micPacket)void pushMedia(result.micPacket,"mic").catch(()=>{});wake(s.device,m.route)}
       if([401,403,409].includes(result.status)&&result.revoked)socket.close(1008,'Pairing changed')
     }catch{emit(socket,{type:'response',id:m.id,status:503,body:{error:'Relay unavailable'}})}
     finally{s.inflight--}
   })
 })
 const heartbeat=setInterval(()=>{void rainMedia?.syncHibernate().catch(()=>{});for(const s of sessions){if(!s.alive){s.socket.terminate();continue}s.alive=false;s.socket.ping()}},25_000)
 heartbeat.unref()
 ws.on('close',()=>clearInterval(heartbeat))
 server.on('close',()=>{for(const s of sessions)s.socket.terminate();ws.close()})
 return {server,wake,sendToPC}
}


