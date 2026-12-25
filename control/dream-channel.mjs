import {machine as thMachineConfig} from "../config/machines.mjs"
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {channel} from '../messages/public/keys.mjs'
import {dreamExpiry} from '../messages/public/dream-time.mjs'
import {render} from './render.mjs'
import {createRequire} from 'node:module'
import {readableBackdrop} from './dream-runner.mjs'
const require=createRequire(new URL('../messages/package.json',import.meta.url))
const address=(thMachineConfig.hubOrigin)
export async function pairedDream(test){
 const owner=test?.pc||await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal'))
 const call=link(address),send=test?.desk||((op,args,signal)=>call(op,args,owner.token,signal))
 const current=await send('status',{})
 if(!current.paired||!current.pk||!current.code)throw Error('No paired phone.')
 const keys=await channel(owner,current.pk,'pc',current.code)
 return {
   device:current.code,
   status:async()=>send('dream-status',{device:current.code}),
   publish:async({idea,expiresInMinutes=60,at=Date.now(),root=randomUUID(),image},signal)=>{
     const packet=await dreamPacket(keys,{idea,expiresInMinutes,at,root,image})
     await send('live',packet,signal)
     return {root,at,expiresAt:packet.dream.expiresAt,id:packet.id}
   }
 }
}
export async function dreamPacket(keys,{idea,expiresInMinutes=60,at=Date.now(),root=randomUUID(),image}){
 const expiresAt=dreamExpiry(at,expiresInMinutes)
 const id=image?randomUUID():root
 const message={kind:'activity',phase:'suggestion',body:idea,label:'Dreaming',image,observedAt:at,expiresAt,current:true,...(image?{receipt:root}:{})}
 const envelope=await keys.seal(message,id)
 return {...envelope,dream:{root,observedAt:at,expiresAt,image:!!image}}
}
export async function previewPNG(bytes){
 const sharp=require('sharp')
 const png=sharp(bytes,{limitInputPixels:1600000})
 const info=await png.metadata()
 if(info.format!=='png'||info.width!==1280||info.height!==720)throw Error('Wrong Dream canvas.')
 const flattened=png.flatten({background:'#f3f3f3'})
 const gray=await flattened.clone().resize(104,56).greyscale().raw().toBuffer()
 if(!readableBackdrop(gray))throw Error('Dream art did not pass the light and contrast check.')
 for(const [width,quality] of [[512,80],[448,77],[416,70],[368,69],[320,63],[272,56]]){
   const jpeg=await flattened.clone().resize({width}).jpeg({quality,mozjpeg:true}).toBuffer()
   if(jpeg.length<=16200)return jpeg.toString('base64')
 }
 throw Error('The Dream preview could not be encoded.')
}
export async function renderBackdrop({device,scene,id=randomUUID(),computer='macbroke',signal,report=()=>{},client=render,interval=4000,existing=false}){
 signal.throwIfAborted()
 if(client===render){
   const pc=await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal')),call=link(address)
   const account={pc,desk:(name,data)=>call(name,data,pc.token)}
   client=(op,args)=>render(op,args,account)
 }
 if(!existing){
   for(;;){
     signal.throwIfAborted()
     try{await client('start',{id,device,computer,shape:'16:9',body:scene,background:true});break}
     catch(e){
       if(!['busy','offline'].includes(e.code)&&e.status!==409)throw e
       report({id,phase:e.code||'busy'})
       await delay(e.code==='offline'?Math.max(interval,25000):interval,undefined,{signal})
     }
   }
   report({id,phase:'offered'})
 }
 try{
   let transient=0
   for(;;){
     signal.throwIfAborted()
     let r
     try{r=await client('status',{id});transient=0}catch(e){
       if(++transient>4)throw e
       await delay(interval,undefined,{signal});continue
     }
     if(r.status==='answered'){
       const {bytes,info}=await client('open',{id})
       signal.throwIfAborted()
       const image=await previewPNG(bytes)
       report({id,phase:'verified',hash:info.sha256,width:info.width,height:info.height,elapsedMs:r.render?.elapsedMs})
       return image
     }
     if(!['offered','running'].includes(r.status))throw Object.assign(Error('Background render '+r.status),{phase:r.status})
     report({id,phase:r.status})
     await delay(interval,undefined,{signal})
   }
 }finally{
   if(signal.aborted)await client('stop',{id}).catch(()=>{})
 }
}
