import {machine as thMachineConfig} from "../config/machines.mjs"
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {activeWords} from './wordbase-index.mjs'
import {readMap,navigate101} from './navigate101.mjs'
import {library101} from './library101.mjs'
import {fileName} from '../messages/library-files.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const check=condition=>{if(!condition)throw Error('The edition changed. Refresh the reader.')}

// Use the same versioned read operations as library_101. Only the active
// manifest chooses files. No draft directories or machine paths are exposed.
export async function snapshot101(edition,read=library101){
 check(edition==='1gb'||edition==='100gb')
 const call=(path,offset=0)=>read({op:'read',binary:true,edition,path,offset})
 async function whole(path,first){
   const parts=[Buffer.from(first.base64,'base64')]
   let offset=first.next
   while(offset){
     const next=await call(path,offset)
     check(next.hash===first.hash&&(!next.next||next.next>offset))
     parts.push(Buffer.from(next.base64,'base64'));offset=next.next
   }
   const bytes=Buffer.concat(parts)
   check(bytes.length===first.bytes&&hash(bytes)===first.hash)
   return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
 }
 const map=await readMap(edition)
 const head=await call('CURRENT.json')
 if(!head.hash)return {edition,map,phase:edition==='100gb'?'Planning':'In progress',files:[],articles:[],sources:[],bytes:0}
 check(head.bytes<=1000000)
 const index=JSON.parse(await whole('CURRENT.json',head))
 check(index.format==='101/reference/1'&&index.edition===edition&&Array.isArray(index.files))
 const result={edition,map,phase:index.phase,revision:head.hash,bytes:0,articles:[],sources:[],lines:[],files:[]}
 const seen=new Set()
 for(const f of index.files){
   fileName(edition,f.path)
   check(!seen.has(f.path)&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&/^[a-f0-9]{64}$/.test(f.sha256))
   seen.add(f.path)
   result.files.push({path:f.path,bytes:f.bytes,sha256:f.sha256,title:f.title,kind:f.kind})
   result.bytes+=f.bytes
   if(f.kind==='map')check((await call(f.path)).hash===f.sha256)
   if(!['entries','elements','air','sources','lines'].includes(f.kind))continue
   check(f.bytes<=2000000)
   const first=await call(f.path)
   check(first.hash===f.sha256&&first.bytes===f.bytes)
   const data=await whole(f.path,first)
   if(f.kind==='entries')result.articles.push(...JSON.parse(data))
   if(f.kind==='elements')result.elements=JSON.parse(data).rows
   if(f.kind==='air')result.air=JSON.parse(data).series
   if(f.kind==='lines'||f.kind==='sources')result[f.kind].push(...data.trim().split(/\r?\n/).slice(1).map(s=>s.split('\t')))
 }
 check((await call('CURRENT.json')).hash===head.hash)
 return result
}

let reviewSummary
async function wordStats(store){
 if(!reviewSummary||reviewSummary.db!==store.db||Date.now()-reviewSummary.time>15000){
   const {reviewer}=await import('./wordbase-review.mjs')
   const report=reviewer(store).summarize()
   const {rated,average,minimum,rate,trend,pass,lowest,last,previous,history,total,estimatedUSD}=report
   reviewSummary={db:store.db,time:Date.now(),value:{rated,average,minimum,rate,trend,pass,lowest,last,previous,history:history.slice(0,5),total,estimatedUSD}}
 }
 return reviewSummary.value
}
export async function send101({message,keys,connected,send,read,words=activeWords}){
 const {edition,id:reply}=message
 if(!connected()||!['1gb','100gb'].includes(edition))return
 const push=async data=>{
   if(!connected())return
   const env=await keys.seal({kind:'reader101',body:'101 Reader',edition,reply,...data})
   if(connected())await send(env)
 }
 try{
   if(message.query!==undefined){
     if(edition==='1gb'&&message.node==='vocabulary'){
       const {wordMap}=await import('./wordbase-map.mjs')
       if(typeof message.query!=='string'||message.query.length>140)throw Error('Invalid map request.')
       return await push({jump:true,entries:await wordMap(words(),JSON.parse(message.query))})
     }
     if(edition==='1gb'&&message.node==='wordbase'){
       if(typeof message.query!=='string'||message.query.length>140)throw Error('Invalid lookup.')
       const {prefix='',order,offset,before}=JSON.parse(message.query)
       const entries=words().browse({prefix,order,offset,before,limit:24})
       if(!prefix)entries.review=await wordStats(words()).catch(()=>null)
       return await push({jump:true,entries})
     }
     const r=await navigate101({edition,node:message.node,query:message.query})
     if(edition==='1gb'&&/^[a-z]{1,32}$/i.test(message.query)){
       const dictionary=words().browse({prefix:message.query.toLowerCase(),limit:7,order:'az'})
       r.entries=[{dictionary},...r.entries||[]]
     }
     return await push({jump:true,model:r.model,nearest:r.nearest,entries:r.entries,words:r.words,unknown:r.unknown})
   }
   const data=await snapshot101(edition,read)
   if(edition==='1gb'&&message.includeFrame===true)data.liveWords=words().browse({limit:24})
   // The isolated 101 app has its own source and release cycle. It is loaded
   // from the PC on each open. Neither the app nor library data is public.
   if(message.includeFrame===true){
     data.readerApp=await readFile(join(process.env.TURTLE_READER_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB-reader"),'index.html'),'utf8')
     check(data.readerApp.includes('101:ready')&&data.readerApp.length<2000000)
   }
   const blob=gzipSync(JSON.stringify(data)),digest=hash(blob)
   if(message.digest===digest)return await push({same:true,digest})
   const size=15000,total=Math.ceil(blob.length/size)
   check(total<=128)
   for(let i=0;i<total&&connected();i++)await push({index:i,total,digest,chunk:blob.subarray(i*size,(i+1)*size).toString('base64url')})
 }catch{await push({failed:true})}
}
