import {machine as thMachineConfig} from "../config/machines.mjs"
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
const args=['-T','-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),'-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2',(thMachineConfig.mediaPiSshTarget),("python3 -u "+thMachineConfig.unixOwnerHome+"/pico-lights/jarvis-stream.py")]
const validId=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)

// Only one fixed indicator process. Prewarm while Jarvis is enabled, never
// block recognition on network I/O. The Pico owns physical timing and expiry.
export function createJarvisLights({launch=()=>spawn('ssh',args,{stdio:['pipe','pipe','ignore'],windowsHide:true})}={}){
 let child=null,reader=null,ready=false,desired=null,attempted=null
 const cleanups=new Set()
 function reset(c){
   if(c!==child)return
   reader?.close();reader=null;child=null;ready=false
   if(!c.killed)c.kill()
 }
 function write(op,session){
   const c=child
   if(!ready||!c)return false
   try{
     c.stdin.write(JSON.stringify({op,session})+'\n',error=>{if(error)reset(c)})
     return true
   }catch{reset(c);return false}
 }
 function flush(){
   if(!ready)return
   for(const session of cleanups)if(write('pulseStop',session))cleanups.delete(session)
   // Never repeat a start after uncertain delivery, since an explicit
   // manual change on the Pico may have cleared it.
   if(desired&&desired!==attempted){
     attempted=desired
     write('pulseStart',desired)
   }
 }
 function prepare(){
   if(child)return
   let c
   try{c=launch()}catch{return}
   child=c
   const r=reader=createInterface({input:c.stdout,crlfDelay:Infinity})
   const deadline=setTimeout(()=>{if(child===c&&!ready)reset(c)},8000);deadline.unref?.()
   c.on('error',()=>{clearTimeout(deadline);reset(c)})
   c.on('exit',()=>{clearTimeout(deadline);reset(c)})
   c.stdin.on('error',()=>reset(c))
   r.on('line',line=>{
     if(c!==child)return
     if(line.length>5000){reset(c);return}
     let response
     try{response=JSON.parse(line)}catch{reset(c);return}
     if(response.ready===true){clearTimeout(deadline);ready=true;flush()}
   })
 }
 function begin(session){
   if(!validId(session)||desired===session)return
   if(desired)end(desired)
   desired=session;prepare();flush()
 }
 function end(session){
   if(!validId(session)||desired!==session)return
   desired=null
   if(attempted===session){
     cleanups.add(session)
     while(cleanups.size>4)cleanups.delete(cleanups.values().next().value)
     flush()
   }
 }
 function close(){
   if(desired)end(desired)
   const c=child
   if(!c){cleanups.clear();return}
   // Flush a queued stop before closing the transport. Remote finally and
   // the Pico-side lease cover an interrupted write or receiver crash.
   flush();reader?.close();reader=null;child=null;ready=false;cleanups.clear()
   try{c.stdin.end()}catch{}
   const timer=setTimeout(()=>{if(!c.killed)c.kill()},3000);timer.unref?.()
 }
 return {prepare,begin,end,close}
}

