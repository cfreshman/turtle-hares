import {randomUUID as id} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {formats} from '../messages/public/render-codec.mjs'
const require=createRequire(new URL('../work/pwa-build/package.json',import.meta.url))
export async function photoRelay(d1=false){
 const env=await relay({d1})
 const invite=await issueInvite(env.secret,'Test Mac')
 await env.mobile('board-invite',invite.request)
 const device=await pair(invite.code,env.client)
 const {Resvg}=require('@resvg/resvg-js')
 const fixture=await readFile(new URL('../public/icon.svg',import.meta.url),'utf8')
 let runs=0,modelCalls=0,mode='ok',running,resume
 const input=[]
 const engine={
   available:async()=>true,
   run:async(q,signal,report)=>{
     runs++;input.push(q)
     if(mode==='blocked'||mode==='progress'){
       report({phase:'denoise',step:7,total:12})
       report({phase:'denoise',step:5,total:12})
     }
     if(mode==='progress')await new Promise(resolve=>{resume=resolve;running?.()})
     if(mode==='blocked')await new Promise((_,reject)=>{running?.();signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true})})
     if(mode==='fail')throw Error('no log contents may reach the phone')
     const [width,height]=formats[q.shape]
     const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+fixture+'</svg>'
     return {bytes:new Resvg(svg).render().asPng(),peakGiB:2.7,steps:12}
   }
 }
 const unsupported=()=>{modelCalls++;throw Error('Unexpected Codex or text turn')}
 const station=await receiver(device,{mode:'codex',model:'gpt-6.3-astra',chat:{link:id(),access:'full'},version:'2026.12.19.78'},{},
    {client:async(url,init)=>{
      if(mode==='legacy'&&init.headers?.['x-th-copy']==='desktop')return Response.json({error:'No desktop copy in the earlier release.'},{status:403})
      const r=await env.client(url,init)
      if(!r.ok&&url.endsWith('image-put'))console.error('Image upload returned',r.status,(await r.clone().text()).slice(0,170))
      return r
    },publicKey:env.pc.pk,interval:80,imageEngine:engine,generate:unsupported,direct:unsupported})
 await station.open()
 const handle=async()=>{const {offer,now}=await station.poll();return offer&&station.handle(offer,now)}
 return {...env,deviceInfo:device,station,handle,input,counts:()=>({runs,modelCalls}),mode:m=>{mode=m},started:()=>new Promise(r=>{running=r}),resume:()=>resume()}
}
