import {fork} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
const valid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
// Inherited private IPC only. The separate process owns the same PC's
// authorized speech socket, never a general route or public listener.
export function createDedicatedSpeech({root,onState=()=>{},onPreview=()=>{},onJarvis=()=>{},launch=()=>fork(fileURLToPath(new URL('./dedicated-speech-process.mjs',import.meta.url)),[],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true})}){
 let child=null,peer=null,state={connected:false,configured:false,modelWarm:false,inFlight:false,jarvisInFlight:false,parked:false},last=null,attemptAt=0
 const pending=new Map()
 function failPending(){for(const [id,p] of pending){clearTimeout(p.timer);p.resolve(null)}pending.clear()}
 function stopChild(){const c=child;child=null;failPending();state={connected:false,configured:false,modelWarm:false,inFlight:false,jarvisInFlight:false,parked:false};last=null;if(c?.connected)c.disconnect()}
 function configure(p){
   if(!p||typeof p.code!=='string'||typeof p.pk!=='string')return
   if(peer?.code===p.code&&peer.pk===p.pk&&child?.connected)return
   stopChild();peer={code:p.code,pk:p.pk};attemptAt=Date.now()
   const c=launch();child=c
   c.on('message',m=>{
     if(c!==child||!m||m.device!==peer?.code)return
     if(m.type==='state'){state={connected:m.connected===true,configured:m.configured===true,modelWarm:m.modelWarm===true,inFlight:m.inFlight===true,jarvisInFlight:m.jarvisInFlight===true,parked:m.parked===true};onState(m);return}
     if(m.type==='lifecycle'){const p=pending.get(m.id);if(p?.type!=='lifecycle')return;pending.delete(m.id);clearTimeout(p.timer);p.resolve({state:['unloaded','ready','busy','pending','unavailable'].includes(m.state)?m.state:'unavailable'});return}
     if(m.type==='preview'){if(m.envelope?.from==='pc'&&m.envelope.device===peer.code)void Promise.resolve(onPreview(m.envelope,peer.code)).catch(()=>{});return}
     if(m.type==='final'||m.type==='localFinal'){
       const p=pending.get(m.id);if(!p||m.type!==p.type)return
       pending.delete(m.id);clearTimeout(p.timer);if(m.session!==p.session)return p.resolve(null)
       if(m.type==='final'){last={session:m.session,metrics:m.metrics,diagnostics:m.diagnostics};p.resolve(typeof m.body==='string'&&m.body.length<=5200?m.body:null)}
       else{try{onJarvis({device:peer.code,metrics:{...m.metrics,stopToFinalMs:Math.round(performance.now()-p.began),complete:typeof m.body==='string'&&!!m.body.trim()},diagnostics:m.diagnostics})}catch{};p.resolve(typeof m.body==='string'&&m.body.length<=8000?m.body:null)}
     }
   })
   c.on('error',()=>{if(c===child)stopChild()});c.on('exit',()=>{if(c===child)stopChild()})
   c.send({type:'configure',root,device:p.code,pk:p.pk},()=>{})
 }
 function ensure(){if(!child?.connected&&peer&&Date.now()-attemptAt>2500)configure(peer);return child?.connected}
 function send(msg){if(!ensure())return false;try{child.send(msg,()=>{});return true}catch{return false}}
 function receivePacket(packet){if(packet?.from!=='phone'||packet.device!==peer?.code||typeof packet.box!=='string'||packet.box.length>40000)return;send({type:'packet',packet})}
 async function final(session,bytes){
   if(!valid(session)||!Number.isSafeInteger(bytes)||bytes<6400||bytes>19200000||!ensure())return null
   const id=randomUUID();return new Promise(resolve=>{
     const timer=setTimeout(()=>{pending.delete(id);resolve(null)},15000);pending.set(id,{type:"final",session,resolve,timer})
     if(!send({type:'final',id,session,bytes})){clearTimeout(timer);pending.delete(id);resolve(null)}
   })
 }
 // Only the native, already-enabled wake capture can call this from the
 // parent receiver. PCM stays on inherited IPC; no phone envelope, socket
 // upload, preview, or agent path. Existing dedicated engine is already warm.
 function openLocal(session){
   if(!valid(session)||!ensure()||!state.configured||state.parked)return null
   const c=child,device=peer.code,batch=[],flights=new Set()
   let part=0,bytes=0,closed=false,failed=false
   const same=()=>c===child&&c.connected&&peer?.code===device
   const dispatch=msg=>new Promise((resolve,reject)=>{
     if(!same())return reject(Error('Speech process unavailable'))
     try{c.send({...msg,device},error=>error?reject(error):resolve())}catch(error){reject(error)}
   })
   function wipe(){for(const p of batch)p.fill(0);batch.length=0}
   function flush(){
     if(!batch.length)return Promise.resolve()
     const pcm=Buffer.concat(batch);wipe()
     const samples=pcm.toString('base64url');pcm.fill(0)
     const p=dispatch({type:'localFrame',session,part:part++,samples})
     flights.add(p);p.catch(()=>{failed=true}).finally(()=>flights.delete(p))
     return p
   }
   function push(pcm){
     if(closed||failed||!same()||!Buffer.isBuffer(pcm)||pcm.length!==2560||bytes+pcm.length>19200000)return Promise.reject(Error('Local speech frame unavailable'))
     batch.push(Buffer.from(pcm));bytes+=pcm.length
     return batch.length===4?flush():Promise.resolve()
   }
   async function finish(expected){
     const began=performance.now()
     if(closed||failed||expected!==bytes||bytes<6400||!same())return null
     await flush();await Promise.all([...flights])
     if(failed||!same())return null
     const id=randomUUID()
     return new Promise(resolve=>{
       const timer=setTimeout(()=>{pending.delete(id);resolve(null)},15000)
       pending.set(id,{type:'localFinal',session,resolve,timer,began})
       dispatch({type:'localFinish',id,session,part,bytes}).catch(()=>{if(pending.delete(id)){clearTimeout(timer);resolve(null)}})
     })
   }
   async function cancel(){
     if(closed)return;closed=true;wipe()
     for(const [id,r] of pending){if(r.type==='localFinal'&&r.session===session){pending.delete(id);clearTimeout(r.timer);r.resolve(null)}}
     await dispatch({type:'localClear',session}).catch(()=>{})
   }
   return {push,finish,cancel}
 }
 async function lifecycle(action){
   if(!['park','resume'].includes(action)||!ensure()||!state.configured)return {state:'pending'}
   const id=randomUUID()
   return new Promise(resolve=>{
     const timer=setTimeout(()=>{pending.delete(id);resolve({state:'pending'})},12000)
     pending.set(id,{type:'lifecycle',timer,resolve:result=>resolve(result||{state:'pending'})})
     if(!send({type:'lifecycle',action,id,device:peer.code})){pending.delete(id);clearTimeout(timer);resolve({state:'pending'})}
   })
 }
 function clear(session){if(!session){stopChild();peer=null;return}if(valid(session))send({type:'clear',session})}
 function close(){stopChild();peer=null}
 return {configure,receivePacket,final,openLocal,park:()=>lifecycle("park"),resume:()=>lifecycle("resume"),metrics:session=>last?.session===session?last.metrics:undefined,diagnostics:(session,expected)=>last?.session===session?last.diagnostics:{reason:7,expectedBytes:expected},inFlight:()=>state.inFlight,status:()=>({...state}),clear,close,warm:()=>{ensure()}}
}
