import {machine as thMachineConfig} from "../config/machines.mjs"
// Pipe a paired owner's request here for a one-off local render. All later
// requests can originate on the iPhone with no PC or model turn at all.
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {channel} from '../messages/public/keys.mjs'
import {boardKey,connectionLabel} from '../messages/public/board-data.mjs'
import {imageOrder,renderer,galleryKey,pngSize,digest,formats} from '../messages/public/render-codec.mjs'

export async function render(op,args={},context){
 const owner=context?.pc||await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal'))
 const relay=link((thMachineConfig.hubOrigin))
 const send=context?.desk||((op,data)=>relay(op,data,owner.token))
 if(op==='library')return send('board-image-library',{})
 if(op==='stop')return send('board-image-stop',{id:args.id})
 if(op==='open'){
   const client=context?.client||fetch
   if(!/^[0-9a-f-]{36}$/.test(args.id))throw Error('Choose a generated picture ID.')
   const r=await client((thMachineConfig.hubOrigin+"/v1/board-image-desktop"),{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
     headers:{'content-type':'application/json','x-th-key':owner.token},body:JSON.stringify({id:args.id}),signal:AbortSignal.timeout(45000)})
   if(!r.ok)throw Error(r.status===409?'Waiting for the paired app to sync this older picture.':'Picture unavailable.')
   const row={id:args.id,agent:r.headers.get('x-th-agent')}
   const key=await galleryKey(owner,r.headers.get('x-th-key-public'),'pc',row)
   const bytes=await key.photoOpen(await r.arrayBuffer(),args.id,'phone','picture')
   const shape=Object.entries(formats).find(([,size])=>Buffer.from(bytes).readUInt32BE(16)===size[0])?.[0]
   const size=pngSize(bytes,shape)
   const hash=await digest(bytes)
   const receipt=await render('status',args,{pc:owner,desk:send})
   if(receipt.agent!==row.agent||receipt.render?.sha256!==hash||receipt.render?.bytes!==bytes.length)throw Error('The original render receipt did not match.')
   return {bytes,info:{id:args.id,sha256:hash,...size,source:r.headers.get('x-th-copy-source')}}
 }
 if(op==='status'){
   const row=await send('board-image-status',{id:args.id})
   const {receipt,...state}=row
   if(receipt){
     const {proof,pk}=receipt
     if(proof?.id!==args.id||proof.from!=='phone')throw Error('No authenticated render receipt for this PC.')
     const packet=await (await channel(owner,pk,'pc','station/'+row.agent)).open(proof)
     if(packet.kind!=='renderReceipt'||packet.model!==renderer||packet.state!==row.status)throw Error('Unexpected renderer result.')
     const {width,height,peakGiB,elapsedMs,steps,sha256,bytes,model,stage}=packet
     state.render={width,height,peakGiB,elapsedMs,steps,sha256,bytes,model,stage}
   }
   return state
 }
 const s=await send('board-image-sources',{})
 const key=await boardKey(owner.token)
 const machines=await Promise.all(s.machines.map(async m=>({...m,name:await connectionLabel(key,{id:m.agent,label:m.label})})))
 if(op==='sources')return machines.map(m=>({name:m.name,busy:!!m.busy,model:m.renderer}))
 if(op!=='start')throw Error('Use sources, start or status.')
 const matches=machines.filter(m=>m.name===args.computer)
 if(matches.length!==1||matches[0].busy)throw Object.assign(Error('Choose one available Mac image renderer. No other model was used.'),{code:matches.length===1?'busy':'offline'})
 const target=matches[0]
 if(!args.id||typeof args.body!=='string'||!args.body.trim())throw Error('Supply a unique image ID and description.')
 // Apply the framing request before local generation, never to a phone user's typed prompt.
 const edge=' Full-bleed picture. Continue the scene, color and texture right to all four edges. No black bars, borders, empty panels, caption area or reserved space. No overlay.'
 const prompt=args.background?args.body.trim()+edge:args.body
 if(prompt.length>1400)throw Error('Shorten the visual description to keep full-bleed framing instructions.')
 const request=await imageOrder(owner,'pc',target,s.device,prompt,args.shape,args.id)
 if(args.device&&args.device!==s.device)throw Error('The paired phone changed.')
 const result=await send('board-image-start',{...request,...(args.background?{background:true}:{})})
 return {id:result.id,computer:target.name,status:result.status,model:target.renderer}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
   if(!['start','sources','status','library'].includes(process.argv[2]))throw Error('Use controller.cjs picture ID output.png for the original image.')
   let str=''
   if(!['sources','library'].includes(process.argv[2]))for await(const chunk of process.stdin)str+=chunk
   console.log(JSON.stringify(await render(process.argv[2],str.trim()?JSON.parse(str):{})))
 }catch(e){console.error(e.message);process.exitCode=1}
}
