import {machine as thMachineConfig} from "../config/machines.mjs"
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
export const sha=b=>createHash('sha256').update(b).digest('hex')
export async function transfer({id,agent,session,token,signal,client=fetch},op,body){
 const r=await client((thMachineConfig.hubOrigin+"/v1/board-utility"),{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{
   'content-type':'application/octet-stream','x-th-key':token,'x-th-agent':agent,'x-th-id':id,'x-th-operation':op,...(session?{'x-th-session':session}:{})
 },body:body||new Uint8Array(),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(28000)]):AbortSignal.timeout(28000)})
 if(!r.ok)throw Object.assign(Error('Transfer failed'),{status:r.status})
 return op==='get'?Buffer.from(await r.arrayBuffer()):r.json()
}
export async function receiveBytes(context,keys,meta,from){
 let data
 if(meta.inline)data=Buffer.from(meta.inline,'base64')
 else{
   for(let i=0;i<25;i++){
     try{
       const box=await transfer(context,'get')
       data=Buffer.from(await keys.photoOpen(box,context.id,from,'note'))
       break
     }catch(e){if(e.status!==404)throw e;await delay(400,undefined,{signal:context.signal})}
   }
 }
 if(!data||data.length!==meta.size||sha(data)!==meta.sha)throw Error('Transfer mismatch')
 return data
}
export function payload(bytes){
 return {size:bytes.length,sha:sha(bytes),...(bytes.length<14500?{inline:Buffer.from(bytes).toString('base64')}:{})}
}
