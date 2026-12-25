import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {render} from '../control/render.mjs'

const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
const hex=s=>typeof s==='string'&&/^#[\da-f]{6}$/i.test(s)
const profileKey=k=>typeof k==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$/.test(k)
function verifiedPortrait(style){
 if(typeof style?.image!=='string'||style.image.length>=17000||!/^[a-f0-9]{64}$/.test(style.hash??''))return false
 const bytes=Buffer.from(style.image,'base64')
 return bytes.length>=4&&bytes.length<=11900&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217&&createHash('sha256').update(bytes).digest('hex')===style.hash
}
// Stable content-addressed reference to a verified, owner-paired stored JPEG.
// UUIDv8 distinguishes it from the existing random UUIDv4 Ming render IDs;
// no new persistent record or public image path is created.
function portraitId(device,hash){
 const bytes=createHash('sha256').update('turtle-hares:stored-portrait:v1\0').update(device).update('\0').update(hash).digest().subarray(0,16)
 bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128
 const h=bytes.toString('hex')
 return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-')
}
const localPortraitId=id=>uuid(id)&&id[14]==='8'
export async function thumbnail(bytes){
 for(const size of [200,160,120,88]){
   const jpeg=await sharp(bytes,{limitInputPixels:5000000}).resize(size,size,{fit:'cover'}).jpeg({quality:80}).toBuffer()
   if(jpeg.length<=11900)return {image:jpeg.toString('base64'),hash:createHash('sha256').update(jpeg).digest('hex')}
 }
 throw Error('Choose a simpler portrait.')
}
export function agentProfiles({db,device,keys,owns,renderer=render}){
 db.exec('CREATE TABLE IF NOT EXISTS agent_styles (device TEXT, actor TEXT, data TEXT NOT NULL, PRIMARY KEY(device,actor))')
 const get=db.prepare('SELECT data FROM agent_styles WHERE device=? AND actor=?')
 const save=db.prepare('INSERT OR REPLACE INTO agent_styles VALUES(?,?,?)')
 const insertMissing=db.prepare('INSERT OR IGNORE INTO agent_styles VALUES(?,?,?)')
 const active=new Set(),pending=new Set()
 let watched,refreshing=false
 const check=d=>{if(!d||!owns(d))throw Error('The phone changed.')}
 const read=async (d,actor)=>{
   check(d)
   const row=get.get(d,actor)
   if(!row)return {}
   const data=await keys().open(JSON.parse(row.data))
   if(data.kind!=='profile'||data.actor!==actor)throw Error('Profile mismatch.')
   return data.style
 }
 const write=async(d,actor,style)=>{
   check(d)
   const data=await keys().seal({body:'Agent appearance',kind:'profile',actor,style})
   check(d);save.run(d,actor,JSON.stringify(data))
 }
 async function storedPortrait(d,id,owner){
   const local=localPortraitId(id)
   let found=null
   // Existing paired style rows only; never look across owner devices or
   // import historical/pending content. A source-less validated thumbnail is
   // a legitimate existing portrait, independent of old render availability.
   for(const {actor} of db.prepare('SELECT actor FROM agent_styles WHERE device=?').all(d)){
     check(d);if(keys()!==owner)throw Error('The phone changed.')
     const style=await read(d,actor)
     if(!verifiedPortrait(style))continue
     if(local?portraitId(d,style.hash)!==id:style.source!==id)continue
     if(found&&found.hash!==style.hash)throw Error('Choose the exact imageId from agent_profiles.')
     found={image:style.image,hash:style.hash,...(uuid(style.source)&&!localPortraitId(style.source)?{source:style.source}:{})}
     if(local)break
   }
   check(d);if(keys()!==owner)throw Error('The phone changed.')
   if(local&&!found)throw Error('That stored portrait is no longer available in this pairing.')
   return found
 }
 async function edit(actor,args={},refresh=false){
   const d=device()
   if(!actor||!d||active.has(actor))throw Error('Wait for the current profile update.')
   active.add(actor)
   try{
     const style=await read(d,actor)
     if(args.aliases!==undefined){
       if(!Array.isArray(args.aliases)||args.aliases.length>20||args.aliases.some(a=>typeof a!=='string'||!a.trim()||a.length>48))throw Error('Choose up to 20 short alternate names.')
       style.aliases=args.aliases.length?args.aliases:undefined
     }
     if(args.color!==undefined){
       if(!hex(args.color))throw Error('Use a six-digit hex color.')
       style.color=args.color.toLowerCase()
     }
     if([args.removePortrait,args.imageId,args.prompt].filter(Boolean).length>1)throw Error('Choose one portrait action.')
     if(args.removePortrait){
       delete style.hash;delete style.image;delete style.pending;delete style.phase;delete style.source;delete style.queued
     }
     if(args.prompt){
       if(!uuid(args.id)||args.prompt.length>900||!args.prompt.trim())throw Error('Provide a new render UUID and a brief portrait description.')
       if((style.pending||style.queued?.id)&&(style.pending||style.queued.id)!==args.id)throw Error('A portrait is already rendering.')
       if(!style.pending&&!style.queued&&style.source!==args.id){
         style.queued={id:args.id,prompt:args.prompt.trim()}
         style.phase='Queued for Ming'
         await write(d,actor,style)
       }
     }
     if(args.imageId){
       if(!uuid(args.imageId))throw Error('Use a verified image ID.')
       const owner=keys(),stored=await storedPortrait(d,args.imageId,owner)
       delete style.queued
       if(stored){
         // Exact bytes already verified by storedPortrait; preserve all
         // other appearance fields, and supersede only the portrait action.
         style.image=stored.image;style.hash=stored.hash
         delete style.source;delete style.pending;delete style.phase
         if(stored.source)style.source=stored.source
         check(d);if(keys()!==owner)throw Error('The phone changed.')
       }else style.pending=args.imageId
     }
     if(style.queued&&(refresh||args.prompt)){
       const {id,prompt}=style.queued
       pending.add(actor)
       try{
         const result=await renderer('start',{id,device:d,computer:'macbroke',background:true,body:prompt,shape:'1:1'})
         if(result.id!==id)throw Error('Mismatched portrait.')
         style.pending=id;style.phase='Waiting for Ming';delete style.queued
       }catch(e){
         if(!['busy','offline'].includes(e.code)&&e.status!==409){
           if(!e.status||e.status>=500)throw e
           delete style.queued;style.phase='Portrait unavailable'
         }
       }
     }
     if(style.pending&&(refresh||args.imageId)){
       const id=style.pending
       const status=await renderer('status',{id})
       if(status.status==='answered'){
         const {bytes}=await renderer('open',{id})
         Object.assign(style,await thumbnail(bytes),{source:id})
         delete style.pending;delete style.phase
       }else if(['running','offered'].includes(status.status)){
         style.phase=status.step?'Drawing · '+status.step+' of 12':'Preparing portrait'
       }else{
         delete style.pending;style.phase='Portrait '+status.status
       }
     }
     if(!refresh||style.pending||style.phase||style.source)await write(d,actor,style)
     if(style.pending||style.queued)pending.add(actor);else pending.delete(actor)
     return {actor,color:style.color,portrait:style.source||(verifiedPortrait(style)?portraitId(d,style.hash):undefined),...(verifiedPortrait(style)?{imageId:portraitId(d,style.hash)}:{}),pending:style.pending||style.queued?.id,phase:style.phase}
   }finally{active.delete(actor)}
 }
 // Only revisit active requests on the current pairing. An idle tick does no I/O.
 async function tick(){
   const d=device()
   if(refreshing||!d||!owns(d))return
   refreshing=true
   try{
     if(watched!==d){
       pending.clear()
       for(const {actor} of db.prepare('SELECT actor FROM agent_styles WHERE device=?').all(d)){
         const style=await read(d,actor)
         if(style.queued||style.pending)pending.add(actor)
       }
       check(d);watched=d
     }
     for(const actor of [...pending]){
       check(d)
       if(!active.has(actor))await edit(actor,{},true).catch(()=>{})
     }
   }finally{refreshing=false}
 }
 // Only a trusted predecessor supplied by the existing pairing transition may
 // restore a missing current visual profile. Never import aliases, pending jobs,
 // source actions, or any other agent state; never overwrite a current record.
 async function restoreAppearance(d,actor,previous){
   if(!previous||previous.code===d||!previous.reader||get.get(d,actor)||active.has(actor))return
   const owner=keys()
   check(d)
   const row=get.get(previous.code,actor)
   if(!row)return
   let packet,decoded
   try{
     packet=JSON.parse(row.data)
     if(packet.device!==previous.code||packet.from!=='pc')return
     decoded=await previous.reader.open(packet)
   }catch{return}
   if(decoded.kind!=='profile'||decoded.actor!==actor)return
   const old=decoded.style??{},style={}
   if(hex(old.color))style.color=old.color
   if(typeof old.image==='string'&&old.image.length<17000&&/^[a-f0-9]{64}$/.test(old.hash??'')){
     const bytes=Buffer.from(old.image,'base64')
     if(bytes.length<=11900&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217&&createHash('sha256').update(bytes).digest('hex')===old.hash){
       style.image=old.image;style.hash=old.hash
     }
   }
   if(!Object.keys(style).length)return
   check(d);if(keys()!==owner||active.has(actor)||get.get(d,actor))return
   const data=await owner.seal({body:'Agent appearance',kind:'profile',actor,style})
   check(d);if(keys()!==owner||active.has(actor))return
   insertMissing.run(d,actor,JSON.stringify(data))
 }
 async function snapshot(rows,known={},previous=null){
   const d=device()
   const photos=[]
   const members=await Promise.all(rows.map(async row=>{
     await restoreAppearance(d,row.key,previous).catch(()=>{})
     let style=await read(d,row.key)
     if(style.pending&&!active.has(row.key)){
       try{await edit(row.key,{},true);style=await read(d,row.key)}catch{style.phase='Checking portrait'}
     }
     if(style.image&&style.hash!==known?.[row.key])photos.push({key:row.key,image:style.image,hash:style.hash})
     return {...row,color:style.color||row.color,chosen:!!style.color,hash:style.hash,phase:style.phase}
   }))
   check(d)
   return {members,photos}
 }
 async function aliases(d){
   check(d)
   const rows=db.prepare('SELECT actor FROM agent_styles WHERE device=?').all(d)
   const entries=await Promise.all(rows.map(async ({actor})=>[actor,(await read(d,actor)).aliases]))
   return Object.fromEntries(entries.filter(([,list])=>list?.length))
 }
 // Read-only catalog, never calls snapshot/tick/renderer and never returns
 // raw pictures, pending render prompts, aliases, user messages or internal IDs.
 async function catalog(rows,selected){
   const d=device(),reader=keys();check(d)
   if(selected!==undefined&&!profileKey(selected))throw Error('Use an exact agent profile key.')
   const seen=new Set(),result=[]
   for(const row of rows){
     if(!profileKey(row?.key)||seen.has(row.key)||selected!==undefined&&row.key!==selected)continue
     seen.add(row.key)
     if(row.hidden&&!get.get(d,row.key))continue
     const style=await read(d,row.key)
     check(d);if(keys()!==reader)throw Error('The phone changed.')
     const portrait=verifiedPortrait(style)
     const color=hex(style.color)?style.color:hex(row.color)?row.color:undefined
     const appearance={...(color?{color}:{}),...(portrait?{hash:style.hash,imageId:portraitId(d,style.hash),...(uuid(style.source)&&!localPortraitId(style.source)?{sourceImageId:style.source}:{})}:{})}
     result.push({key:row.key,name:typeof row.name==='string'?row.name:row.key,model:typeof row.model==='string'?row.model:null,...(row.hidden?{hidden:true}:{}),appearance})
   }
   check(d);if(keys()!==reader)throw Error('The phone changed.')
   return result
 }
 return {edit,snapshot,tick,aliases,catalog}
}
