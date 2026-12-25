import {windowsImage,windowsWriter,windowsSpeech,windowsReady} from './windows-utilities.mjs'
import {performanceSpec,checkClip,digest,engine} from '../messages/local-speech.mjs'
import {createRequire} from 'node:module'
import {pngSize} from '../messages/public/render-codec.mjs'

export const pictureKey='local/windows-picture'
export const pictureModel=windowsImage.model
// "online" comes from a verified, decrypted station identity and the relay
// clock. A busy computer, missing report or broken relay isn't an outage.
export function outage(host,name){
 return !!host&&host.computer===name&&host.mode==='codex'&&!!host.chat?.link&&
   host.online===false&&!host.problem&&host.lastContact>0&&!host.running&&!host.rendering&&!host.dreaming
}
export function canSpeak(h){
 return outage(h,'macold')&&h.speech===engine
}
export function canPaint(h){
 return outage(h,'macbroke')&&h.renderer==='ming-image-0.2-design'
}
// Let short speech requests through while a longer image or writing job
// runs. Avoid holding the last audio or artwork in a resolved promise.
function serial(){
 let tail=Promise.resolve()
 return (task,signal)=>{
   const job=tail.then(()=>{signal.throwIfAborted();return task()})
   tail=job.then(()=>{},()=>{})
   return job
 }
}
const local=serial(),voices=serial()
export const standby={
 ready:windowsReady,
 async speech(input,signal=AbortSignal.timeout(680000)){
   const p=performanceSpec(input),start=Date.now()
   const audio=checkClip(await voices(()=>windowsSpeech(p,signal),signal))
   return {computer:'Windows',status:'answered',elapsedMs:Date.now()-start,audio,
     clip:{voice:p.voice,name:engine,sha256:digest(audio),size:audio.length,fingerprint:digest(JSON.stringify(p))},
     collected:async()=>{}}
 },
 async write({job,target,body},explore,signal){
   const output=await local(()=>windowsWriter(target,body,signal,undefined,undefined,explore),signal)
   if(typeof output!=='string'||!output.trim())throw Error('No local writer output.')
   return {job,status:'answered',worker:target,output}
 },
 async paint(body,shape,id,signal){
   if(!Object.hasOwn({'1:1':1,'16:9':1,'9:16':1},shape))throw Error('Unknown picture shape.')
   const seed=Number.parseInt(digest(id).slice(0,8),16)&0x7fffffff
   const {bytes}=await local(()=>windowsImage.run({shape,seed,body},signal),signal)
   return {bytes,info:{model:pictureModel,sha256:digest(bytes),...pngSize(bytes,shape)}}
 },
 async picture(j,signal){
   const prefix=/^\s*(16:9|9:16|1:1)\s+/.exec(j.query)
   const shape=prefix?.[1]||'1:1'
   const {bytes,info}=await this.paint(j.query.slice(prefix?.[0].length||0),shape,j.id,signal)
   const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
   const jpeg=await sharp(bytes).jpeg({quality:96}).toBuffer()
   if(jpeg.length>3100000)throw Error('Picture is too large for Chat.')
   return {photo:{width:info.width,height:info.height,count:1,captioned:true},jpeg}
 }
}
