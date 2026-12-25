import {machine as thMachineConfig} from "../config/machines.mjs"
// Explicit UI test. Emit only labeled transient indicators for the paired
// request. Never post chat content or use a worker's identity as the sender.
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {loadDesk} from '../messages/credentials.mjs'
import {channel} from '../messages/public/keys.mjs'
import {link} from '../messages/link.mjs'
import {pathToFileURL} from 'node:url'

export async function preview({active,send,ms,now=Date.now,pause=wait,labels}){
 if(!Number.isSafeInteger(ms)||ms<=0||!labels?.length)throw Error('Choose a duration and at least one indicator.')
 let start,finish
 try{
   do{
     if(!active())return false
     await Promise.all(labels.map(label=>send(label+' · UI test','checking','Testing simultaneous indicators')))
     start??=now()
     finish=start+ms
     while(now()<Math.min(finish,start+20000)){
       await pause(Math.min(2000,finish-now(),start+20000-now()))
       if(!active())return false
     }
     if(now()>=finish)break
     start=now()
     ms=finish-start
   }while(ms>0)
   return true
 }finally{
   await Promise.all(labels.map(label=>send(label+' · UI test','idle','Test finished')))
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [id,seconds]=process.argv.slice(2),root=join(process.env.LOCALAPPDATA,'OrbitLocal')
 const read=file=>new DatabaseSync(join(root,file+'.sqlite'),{readOnly:true})
 const jobs=read('coordination'),db=read('phone-messages')
 const job=()=>JSON.parse(jobs.prepare('SELECT data FROM jobs WHERE id=?').get(id)?.data||'null')
 const paired=()=>db.prepare('SELECT code,pk FROM pairing WHERE id=1').get()
 const {code:device,pk}=paired(),reply=job()?.phone?.message
 const active=()=>{const v=job();return !!reply&&v?.status==='needs_controller'&&v.phone?.device===device&&v.phone.message===reply&&paired()?.code===device}
 if(!active())throw Error('No open paired request.')
 const desk=await loadDesk(root),keys=await channel(desk,pk,'pc',device)
 const api=link((thMachineConfig.hubOrigin))
 const send=async(label,phase,body)=>{
   if(paired()?.code!==device)return
   const env=await keys.seal({kind:'activity',body,reply,phase,label,observedAt:Date.now(),member:true})
   await api('live',{device,...env},desk.token)
   console.log(new Date().toISOString(),label,phase)
 }
 const completed=await preview({active,send,ms:Number(seconds)*1000,labels:['Luna Medium']})
 console.log(completed?'Completed':'Request ended')
}
