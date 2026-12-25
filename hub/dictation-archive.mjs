import {randomUUID,createHash} from 'node:crypto'
const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export function dictationArchive({db,bucket,paired,sendToPC,now=Date.now}){
 const pending=new Map()
 const max=57_800_028
 const error=(status,message)=>Object.assign(Error(message),{status})
 const media=async(data)=>{
   if(!uuid(data.id)||!uuid(data.clip)||data.from!=='phone')throw error(400,'Invalid dictation')
   const row=await db.prepare("SELECT device FROM msgs WHERE id=? AND sender='phone'").bind(data.id).first()
   if(!row)throw error(404,'Recording unavailable')
   return {device:row.device,key:row.device+'/'+data.id+'/dictation/'+data.clip}
 }
 const checkProof=(proof,device)=>{
   return proof?.device===device&&proof?.from==='phone'&&uuid(proof.id)&&typeof proof.iv==='string'&&/^[\w-]{16}$/.test(proof.iv)&&typeof proof.box==='string'&&/^[\w-]+$/.test(proof.box)&&proof.box.length>=36&&proof.box.length<=4000
 }
 async function fetchMissing(token,data,timeout=20000){
   const auth=await paired(token,data.device)
   if(auth?.role!=='phone'||!checkProof(data.proof,auth.device))throw error(403,'Invalid archive request')
   const target=await media(data)
   if(pending.size>=3)throw error(503,'Archive busy')
   const id=randomUUID()
   return new Promise((resolve,reject)=>{
     const finish=(err,bytes)=>{const entry=pending.get(id);if(!entry)return;clearTimeout(entry.timer);pending.delete(id);err?reject(err):resolve(bytes)}
     const timer=setTimeout(()=>finish(error(503,'PC archive unavailable')),timeout)
     timer.unref?.()
     pending.set(id,{device:auth.device,token,target,id,finish,timer})
     if(!sendToPC(auth.device,{type:'archive',id,message:data.id,clip:data.clip,mediaDevice:target.device,proof:data.proof}))finish(error(503,'PC archive unavailable'))
   })
 }
 async function giveBack(token,device,id,readBytes){
   const auth=await paired(token,device),entry=pending.get(id)
   if(auth?.role!=='pc'||!entry||entry.device!==auth.device)throw error(403,'Invalid archive reply')
   if((await paired(entry.token,device))?.role!=='phone')throw error(403,'Pairing changed')
   if(entry.reading)throw error(409,'Duplicate archive reply')
   entry.reading=true
   try{
     const bytes=await readBytes(max)
     if(bytes.length<32||bytes.length>max)throw error(400,'Invalid recording')
     if(!pending.has(id)||(await paired(entry.token,device))?.role!=='phone')throw error(410,'Request expired')
     entry.finish(null,bytes)
     return {ok:true}
   }catch(e){entry.finish(e);throw e}
 }
 async function retained(token,data){
   const auth=await paired(token,data.device)
   if(auth?.role!=='pc'||! /^[a-f0-9]{64}$/.test(data.hash))throw error(403,'Invalid archive receipt')
   const target=await media({...data,from:'phone'})
   // Only delete the exact ciphertext the PC already durably retained.
   const row=await bucket.head(target.key)
   if(!row)return {ok:true,removed:false}
   if(row.customMetadata?.kind!=='dictation'||row.etag!==data.hash)throw error(409,'Archive digest mismatch')
   return {ok:true,removed:await bucket.deleteIfDigest(target.key,data.hash)}
 }
 let lastPreview=0
 async function preview(token,data){
   // Existing cloud-backed recording only. No deletion; verify the exact encrypted object.
   if(now()-lastPreview<15000||pending.size||!data?.proof)return null
   try{
     const target=await media(data),entry=await bucket.head(target.key)
     if(!entry||entry.customMetadata?.kind!=='dictation'||entry.size>max)return null
     lastPreview=now()
     const bytes=await fetchMissing(token,data,8000)
     if(bytes.length!==entry.size||sha(bytes)!==entry.etag){console.warn('PC archive preview: digest mismatch');return null}
     console.info('PC archive preview: verified matching encrypted recording; bytes='+bytes.length)
     return bytes
   }catch{console.info('PC archive preview: unavailable; retaining cloud fallback');return null}
 }
 return {fetchMissing,giveBack,retained,preview}
}
