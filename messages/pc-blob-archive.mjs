import {machine as thMachineConfig} from "../config/machines.mjs"
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,stat,writeFile,rename} from 'node:fs/promises'
import {join} from 'node:path'
const hex=/^[a-f0-9]{64}$/
const valid=(h,n)=>typeof h==='string'&&hex.test(h)&&Number.isSafeInteger(n)&&n>=0&&n<=60_000_000
const digest=b=>createHash('sha256').update(b).digest('hex')
// The paired receiver has no general file-serving interface. Only content addressed
// ciphertext already placed in these explicit archive stores can be returned.
export function pcBlobArchive({root='E:/turtle-hares/media-archive',voiceRoot=(thMachineConfig.voiceArchivePath),connection,fetcher=fetch}){
 const path=h=>join(root,'objects',h.slice(0,2),h+'.blob')
 async function existing(hash,size){
   if(!valid(hash,size))throw Error('Invalid archived object')
   const paths=[path(hash),join(voiceRoot,'dictation',hash.slice(0,2),hash+'.enc'),join(voiceRoot,'note',hash.slice(0,2),hash+'.enc'),join(voiceRoot,'reference',hash.slice(0,2),hash+'.enc')]
   for(const p of paths){try{if((await stat(p)).size!==size)continue;const b=await readFile(p);if(b.length===size&&digest(b)===hash)return b}catch{}}
   return null
 }
 async function retain(hash,size,bytes){
   if(!valid(hash,size)||bytes.length!==size||digest(bytes)!==hash)throw Error('Blob digest mismatch')
   if(await existing(hash,size))return
   const p=path(hash),tmp=p+'.'+randomUUID()+'.tmp';await mkdir(join(root,'objects',hash.slice(0,2)),{recursive:true})
   await writeFile(tmp,bytes,{flag:'wx',flush:true});await rename(tmp,p)
   if(!(await existing(hash,size)))throw Error('Archive write did not verify')
 }
 let syncing=false,sending=0,audited=false
 const headers=session=>({'content-type':'application/json','x-th-key':session.token})
 const same=s=>{const c=connection();return c?.device===s.device&&c?.token===s.token&&c?.address===s.address}
 const req=(s,route,data,signal)=>fetcher(s.address+'/v1/'+route,{method:'POST',headers:headers(s),body:JSON.stringify({device:s.device,...data}),signal,redirect:'error',cache:'no-store'})
 async function sync(){
   const s=connection();if(!s||syncing)return;syncing=true
   try{
     const result=await req(s,'pc-blob-index',{},AbortSignal.timeout(8000));if(!result.ok)return
     const {objects}=await result.json();if(!Array.isArray(objects)||objects.length>32)return
     const verified=[]
     for(const obj of objects){
       if(!same(s)||!valid(obj.hash,obj.size)||typeof obj.key!=='string'||obj.key.length>1000)break
       if(!await existing(obj.hash,obj.size)){
         const res=await req(s,'pc-blob-fetch',{key:obj.key,hash:obj.hash},AbortSignal.timeout(45000));if(!res.ok)continue
         if(Number(res.headers.get('content-length')||obj.size)!==obj.size)continue
         const bytes=Buffer.from(await res.arrayBuffer());await retain(obj.hash,obj.size,bytes)
       }
       verified.push({key:obj.key,hash:obj.hash,size:obj.size})
     }
     if(verified.length&&same(s)){const r=await req(s,'pc-blob-retained',{objects:verified},AbortSignal.timeout(8000));if(r.ok&&!audited&&same(s)){const audit=await req(s,'pc-blob-audit',{},AbortSignal.timeout(25000));audited=audit.ok}}
   }finally{syncing=false}
 }
 async function reply(m){
   const s=connection();if(!s||sending>=2||!valid(m.hash,m.size)||typeof m.id!=='string'||! /^[a-f0-9-]{36}$/.test(m.id)||!Number.isSafeInteger(m.expires)||m.expires<Date.now()||m.expires>Date.now()+30000)return
   sending++
   try{const b=await existing(m.hash,m.size);if(!b||!same(s))return;await fetcher(s.address+'/v1/pc-blob-return',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':s.token,'x-th-device':s.device,'x-th-request':m.id},body:b,signal:AbortSignal.timeout(20000),redirect:'error',cache:'no-store'})}finally{sending--}
 }
 return {sync,reply,existing,retain}
}

