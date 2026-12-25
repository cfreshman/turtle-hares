import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'
import {formats,renderer} from '../messages/public/render-codec.mjs'
import {render} from './render.mjs'

const transient=error=>error?.name==='TimeoutError'||error?.name==='TypeError'||error?.status===429||error?.status>=500

export async function puliImage(job,request,active,progress,{picture=render,pause=wait}={}){
 if(!request||typeof request.body!=='string'||!request.body.trim()||request.body.length>1400||!Object.hasOwn(formats,request.shape))throw Error('Invalid local image request.')
 const key=createHash('sha256').update('turtle-hares/puli-picture/'+job.id).digest('hex')
 const id=[key.slice(0,8),key.slice(8,12),'4'+key.slice(13,16),'a'+key.slice(17,20),key.slice(20,32)].join('-')
 progress('Making the image on macbroke')
 let started=false
 try{
   while(active()&&Date.now()<job.expires){
     let status
     try{status=await picture('status',{id})}catch(error){
       if(transient(error)){await pause(2000);continue}
       if(error.status!==404)throw error
     }
     if(!status){
       try{await picture('start',{id,computer:'macbroke',device:job.phone.device,body:request.body,shape:request.shape});started=true}
       catch(error){if(!transient(error)&&error.code!=='busy'&&error.status!==409)throw error}
     }else{
       started=true
       if(status.status==='answered'){
         if(status.render?.model!==renderer)throw Error('The local renderer receipt did not match.')
         let original
         try{original=await picture('open',{id})}catch(error){
           if(transient(error)||error.status===409){await pause(2000);continue}
           throw error
         }
         const {bytes,info}=original
         if(!active())break
         const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
         const jpeg=await sharp(bytes).jpeg({quality:96}).toBuffer()
         if(jpeg.length>3100000)throw Error('Image is too large for Chat.')
         return {photo:{width:info.width,height:info.height,count:1,captioned:true},jpeg}
       }
       if(!['offered','running'].includes(status.status))throw Error('The local image renderer did not finish.')
     }
     await pause(2000)
   }
   throw Error('The image request expired or was withdrawn.')
 }finally{
   if(started&&(!active()||Date.now()>=job.expires))await picture('stop',{id}).catch(()=>{})
 }
}
