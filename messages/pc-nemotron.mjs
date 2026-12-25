import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
export const nemotronModel='Nemotron Speech Streaming 0.6B INT8'
const python=fileURLToPath(new URL('../work/nemotron-venv/Scripts/python.exe',import.meta.url))
const script=fileURLToPath(new URL('./nemotron_stream.py',import.meta.url))
const modelDir=fileURLToPath(new URL('../work/nemotron-model',import.meta.url))
const maxBytes=19200000,frameBytes=17920,maxPushBytes=64000
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)

// The single persistent CPU child holds one model and up to two distinct
// streams. Each JSON exchange is serialized; no microphone or network here.
export function pcNemotron({launch=()=>spawn(python,['-B',script,modelDir],{stdio:['pipe','pipe','ignore'],windowsHide:true}),idleMs=600000}={}){
 let proc=null,ready=null,waiting=null,serial=Promise.resolve(),timer,users=0,parked=false,retiring=null
 function terminate(error=Error('Nemotron decoder stopped.')){
   const c=proc;proc=null;clearTimeout(timer)
   if(waiting){clearTimeout(waiting.timer);waiting.reject(error);waiting=null}
   if(ready&&!ready.settled){clearTimeout(ready.timer);ready.reject(error)}
   ready=null
   if(c&&!c.killed)c.kill()
 }
 function idle(){clearTimeout(timer);if(users===0&&proc){timer=setTimeout(()=>{if(users===0)terminate()},idleMs);timer.unref?.()}}
 function ensure(){
   if(parked)return Promise.reject(Error("Nemotron is hibernating."))
   if(retiring)return retiring.then(()=>ensure())
   if(proc&&ready)return ready.promise
   let c
   try{c=launch()}catch(e){return Promise.reject(e)}
   proc=c
   let resolve,reject
   const promise=new Promise((ok,no)=>{resolve=ok;reject=no})
   ready={promise,resolve,reject,settled:false,timer:setTimeout(()=>{if(proc===c)terminate(Error('Nemotron startup timed out.'))},30000)}
   const line=createInterface({input:c.stdout,crlfDelay:Infinity})
   line.on('line',raw=>{
     if(c!==proc)return
     if(raw.length>100000){terminate(Error('Invalid decoder response.'));return}
     let data
     try{data=JSON.parse(raw)}catch{terminate(Error('Invalid decoder response.'));return}
     if(!ready.settled){
       if(data.ready!==true){terminate(Error('Nemotron did not start.'));return}
       ready.settled=true;clearTimeout(ready.timer);ready.resolve(true);idle();return
     }
     const response=waiting
     if(!response){terminate(Error('Unexpected decoder response.'));return}
     waiting=null;clearTimeout(response.timer)
     if(data.error)response.reject(Error('Nemotron rejected the recording.'))
     else response.resolve({...data,ipcQueueMs:response.queueMs,ipcReadyMs:response.readyMs,ipcReplyMs:performance.now()-response.sentAt})
     idle()
   })
   c.stdin.on('error',()=>{if(c===proc)terminate()});c.on('error',()=>{if(c===proc)terminate()});c.on('exit',()=>{if(c===proc)terminate()})
   return promise
 }
 function request(msg){
   const requested=performance.now()
   const task=serial.then(async()=>{
     const dequeued=performance.now()
     await ensure()
     const c=proc
     if(!c||!ready?.settled)throw Error('Nemotron is unavailable.')
     return new Promise((resolve,reject)=>{
       const sentAt=performance.now()
       waiting={resolve,reject,queueMs:dequeued-requested,readyMs:sentAt-dequeued,sentAt,timer:setTimeout(()=>{if(c===proc)terminate(Error('Nemotron decoding timed out.'))},15000)}
       c.stdin.write(JSON.stringify(msg)+'\n',err=>{if(err&&c===proc)terminate()})
     })
   })
   serial=task.catch(()=>{})
   return task
 }
 function open(session=randomUUID()){
   if(parked)throw Error("Nemotron is hibernating.")
   if(!uuid(session))throw Error('Invalid recording ID.')
   users++;clearTimeout(timer)
   let next=0,bytes=0,closed=false,queued=0
   let chain=request({action:'start',session}).then(r=>{if(r.session!==session||r.started!==true)throw Error('Nemotron stream did not open.')})
   chain.catch(()=>{})
   function release(){if(!closed){closed=true;users--;idle()}}
   function push(pcm){
     if(closed||!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>maxPushBytes||bytes+pcm.length>maxBytes)throw Error('Invalid Nemotron audio frame.')
     if(queued>=80){void cancel();throw Error('Nemotron cannot keep up with the live stream.')}
     const raw=Buffer.from(pcm),part=next++,total=bytes+=raw.length
     queued++
     const p=chain.then(()=>request({action:'chunk',session,part,samples:raw.toString('base64')}))
       .then(r=>{if(r.session!==session||r.part!==part||r.bytes!==total||typeof r.text!=='string')throw Error('Nemotron stream mismatch.');return r})
       .finally(()=>{raw.fill(0);queued--})
     chain=p;p.catch(()=>{});return p
   }
   async function finish(expected=bytes,report){
     if(closed||expected!==bytes||bytes<6400){await cancel();throw Error('Incomplete Nemotron recording.')}
     try{
       const started=Date.now()
       await chain
       const drained=Date.now()
       const r=await request({action:'finish',session,part:next,bytes})
       report?.({queueMs:drained-started,decoderMs:Date.now()-drained})
       if(r.session!==session||r.bytes!==bytes||r.final!==true||typeof r.text!=='string'||!r.text.trim())throw Error('No Nemotron transcript.')
       return r.text.trim()
     }catch(e){await request({action:'cancel',session}).catch(()=>{});throw e}finally{release()}
   }
   async function cancel(){
     if(closed)return
     release();await chain.catch(()=>{});await request({action:'cancel',session}).catch(()=>{})
   }
   return {push,finish,cancel,bytes:()=>bytes}
 }
 function warm(){return ensure().then(()=>{idle();return true})}
 // Park only this owned process, never a live stream or another host.
 async function park(){
   if(users)return {state:'busy'}
   parked=true
   if(proc&&!retiring){
     const c=proc
     const exited=new Promise(resolve=>{if(c.exitCode!=null)resolve();else c.once('exit',resolve)})
     retiring=exited.then(()=>{retiring=null})
     terminate()
   }
   if(!retiring)return {state:'unloaded'}
   const done=await Promise.race([retiring.then(()=>true),new Promise(resolve=>{const t=setTimeout(()=>resolve(false),8000);t.unref?.()})])
   return {state:done?'unloaded':'pending'}
 }
 async function resume(){parked=false;await warm();return {state:'ready'}}
 return {open,warm,park,resume,unpark:()=>{parked=false},close:()=>terminate()}
}
export const nemotron=pcNemotron()
export async function transcribeNemotron(data,{active=()=>true,progress,service=nemotron}={}){
 const pcm=Buffer.from(data)
 if(pcm.length<6400||pcm.length>maxBytes||pcm.length%2)throw Error('Invalid recording length.')
 const stream=service.open()
 try{
  for(let i=0;i<pcm.length;i+=frameBytes){
   if(!active())throw Error('Recording was cancelled.')
   await stream.push(pcm.subarray(i,Math.min(i+frameBytes,pcm.length)))
   progress?.(Math.min(99,Math.round(100*(i+frameBytes)/pcm.length)))
  }
  const text=await stream.finish(pcm.length)
  if(!active())throw Error('Recording was cancelled.')
  return text
 }finally{pcm.fill(0);await stream.cancel()}
}
