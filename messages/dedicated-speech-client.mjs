import {fork} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
const valid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
// Inherited private IPC only. The separate process owns the same PC's
// authorized speech socket, never a general route or public listener.
export function createDedicatedSpeech({root,onState=()=>{},onPreview=()=>{},launch=()=>fork(fileURLToPath(new URL('./dedicated-speech-process.mjs',import.meta.url)),[],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true})}){
 let child=null,peer=null,state={connected:false,configured:false,modelWarm:false,inFlight:false},last=null,attemptAt=0
 const pending=new Map()
 function failPending(){for(const [id,p] of pending){clearTimeout(p.timer);p.resolve(null)}pending.clear()}
 function stopChild(){const c=child;child=null;failPending();state={connected:false,configured:false,modelWarm:false,inFlight:false};last=null;if(c?.connected)c.disconnect()}
 function configure(p){
   if(!p||typeof p.code!=='string'||typeof p.pk!=='string')return
   if(peer?.code===p.code&&peer.pk===p.pk&&child?.connected)return
   stopChild();peer={code:p.code,pk:p.pk};attemptAt=Date.now()
   const c=launch();child=c
   c.on('message',m=>{
     if(c!==child||!m||m.device!==peer?.code)return
     if(m.type==='state'){state={connected:m.connected===true,configured:m.configured===true,modelWarm:m.modelWarm===true,inFlight:m.inFlight===true};onState(m);return}
     if(m.type==='preview'){if(m.envelope?.from==='pc'&&m.envelope.device===peer.code)void Promise.resolve(onPreview(m.envelope,peer.code)).catch(()=>{});return}
     if(m.type==='final'){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.session!==p.session)return p.resolve(null);last={session:m.session,metrics:m.metrics,diagnostics:m.diagnostics};p.resolve(typeof m.body==='string'&&m.body.length<=5200?m.body:null)}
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
     const timer=setTimeout(()=>{pending.delete(id);resolve(null)},15000);pending.set(id,{session,resolve,timer})
     if(!send({type:'final',id,session,bytes})){clearTimeout(timer);pending.delete(id);resolve(null)}
   })
 }
 function clear(session){if(!session){stopChild();peer=null;return}if(valid(session))send({type:'clear',session})}
 function close(){stopChild();peer=null}
 return {configure,receivePacket,final,metrics:session=>last?.session===session?last.metrics:undefined,diagnostics:(session,expected)=>last?.session===session?last.diagnostics:{reason:7,expectedBytes:expected},inFlight:()=>state.inFlight,status:()=>({...state}),clear,close,warm:()=>{ensure()}}
}
