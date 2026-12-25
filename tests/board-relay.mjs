// In-memory relay. The compiled production handler uses a throwaway desktop
// identity here. Never send a fixture or a test credential to a live host.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {identity,hash,fingerprint} from '../messages/public/keys.mjs'
import {boardKey} from '../messages/public/board-data.mjs'
const folder=fileURLToPath(new URL('../messages/site/',import.meta.url))
const require=createRequire(new URL('../messages/site/package.json',import.meta.url))
export async function relay({d1=false}={}){
 const pc=await identity(true),phone=await identity(true)
 const secret=await boardKey(pc.token),device=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
 const source=readFileSync(join(folder,'worker/chat.js'),'utf8')
 const config={hash:await hash(pc.token),pk:pc.pk}
 const js=require('esbuild').buildSync({stdin:{contents:source.replace("import config from './desktop.json'",'const config='+JSON.stringify(config)),resolveDir:join(folder,'worker')},bundle:true,write:false,platform:'node',format:'esm'})
 const {chat}=await import('data:text/javascript;base64,'+Buffer.from(js.outputFiles[0].contents).toString('base64'))
 const db=new DatabaseSync(':memory:')
 for(const n of readdirSync(join(folder,'drizzle')).filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(join(folder,'drizzle',n),'utf8'))
 db.prepare('INSERT INTO peer(id,code,pk,hash,at) VALUES(1,?,?,?,?)').run(device,phone.pk,await hash(phone.token),Date.now())
 const prepare=(s,...args)=>{
   const prepared=db.prepare(s)
   return {bind:(...values)=>prepare(s,...values),first:()=>prepared.get(...args),all:()=>({results:prepared.all(...args)}),run:()=>/^\s*SELECT\b/i.test(s)?{results:prepared.all(...args)}:{meta:prepared.run(...args)}}
 }
 const DB={prepare,batch:items=>{
   db.exec('BEGIN')
   try{const results=items.map(i=>i.run());db.exec('COMMIT');return results}
   catch(e){db.exec('ROLLBACK');throw e}
 }}
 const files=new Map(),BUCKET={
   head:async k=>files.get(k),
   get:async k=>files.get(k),
   put:async (k,body,opts)=>{
     if(opts.onlyIf?.etagDoesNotMatch==='*'&&files.has(k))return null
     const record={body,customMetadata:opts.customMetadata};files.set(k,record);return record
   },
   delete:async keys=>{for(const k of [].concat(keys))files.delete(k)}
 }
 let client=(url,init)=>{
   const req=new Request(url,init)
   if(req.headers.get('content-type')==='application/octet-stream')req.headers.set('content-length',String(init.body.byteLength))
   return chat(req,{DB,BUCKET},new URL(url).pathname)
 }
 let runtime
 if(d1){
   const {Miniflare}=require('miniflare')
   const script=require('esbuild').buildSync({stdin:{contents:source.replace("import config from './desktop.json'",'const config='+JSON.stringify(config))+'\nexport default {fetch(req,env){return chat(req,env,new URL(req.url).pathname)}}',resolveDir:join(folder,'worker')},bundle:true,write:false,platform:'browser',format:'esm'})
   runtime=new Miniflare({modules:true,script:script.outputFiles[0].text,d1Databases:['DB'],r2Buckets:['BUCKET'],compatibilityDate:'2025-06-01',host:'127.0.0.1'})
   const data=await runtime.getD1Database('DB')
   for(const n of readdirSync(join(folder,'drizzle')).filter(n=>n.endsWith('.sql')).sort()){
     const sql=readFileSync(join(folder,'drizzle',n),'utf8').split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean)
     await data.batch(sql.map(stmt=>data.prepare(stmt)))
   }
   await data.prepare('INSERT INTO peer(id,code,pk,hash,at) VALUES(1,?,?,?,?)').bind(device,phone.pk,await hash(phone.token),Date.now()).run()
   client=(url,init)=>runtime.dispatchFetch(url,init)
 }
 const post=token=>async (name,data={})=>{
   const res=await client('https://test.invalid/v1/'+name,{method:'POST',headers:{'Content-Type':'application/json','x-th-key':token},body:JSON.stringify({device,...data})})
   const value=await res.json()
   if(!res.ok)throw Object.assign(Error(value.error),{status:res.status})
   return value
 }
 return {client,db,secret,device,pc,phone,post,desk:post(pc.token),mobile:post(phone.token),close:async()=>{db.close();await runtime?.dispose()}}
}
