// Local, read-only view of the conversation. Numbered refs never grant
// access to a file, another conversation, an agent session or a write tool.
import {createHash} from 'node:crypto'
import {setImmediate as yieldToUI} from 'node:timers/promises'
const clean=text=>text
 .replace(/(?:\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|\bBearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----|(?:api[_ -]?key|password|access token|access code|token|secret)\s*[:=]\s*\S+)/gi,'[private]')
 .replace(/https?:\/\/[^\s?]+\?[^\s]+|\b\S+@\S+\.\S+\b/gi,'[private]')
 .replace(/\s+/g,' ').trim()
const terms=s=>Array.from(new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]))
const natural=n=>Number.isSafeInteger(n)&&n>=0
const bytes=v=>Buffer.byteLength(JSON.stringify(v))
const slug=msg=>({ref:msg.ref,from:msg.from,...(msg.reply?{reply:msg.reply}:{}),...(msg.progress?{progress:true}:{})})
const excerpt=(row,offset=0,limit=740)=>{
 const text=row.text.slice(offset,offset+limit)
 return {...slug(row),text,offset,...(offset+text.length<row.text.length?{moreAt:offset+text.length}:{})}
}
export async function conversationSnapshot(db,device,keys,older,owns,until=Number.MAX_SAFE_INTEGER){
 if(!device||!keys||!owns(device))throw Error('No current Dreaming pairing.')
 const readers=new Map([...older,[device,keys]])
 const rows=[]
 // Decrypt only authorized rows. Recheck ownership after each page.
 const page=db.prepare('SELECT rowid AS ref,device,box FROM received WHERE rowid>? AND rowid<=? AND device IN (SELECT value FROM json_each(?)) ORDER BY rowid LIMIT 100')
 let last=0
 const list=JSON.stringify([...readers.keys()])
 for(;;){
   if(!owns(device))throw Error('Phone pairing changed.')
   const batch=page.all(last,until,list)
   if(!batch.length)break
   for(const item of batch){
     last=item.ref
     const packet=JSON.parse(item.box)
     if(packet.device!==item.device)continue
     const m=await readers.get(item.device).open(packet)
     const raw=[m.title,m.body,m.detail,m.note?.transcript].filter(v=>typeof v==='string'&&v.trim()).join('\n')
     const text=clean(raw)
     if(!text||m.kind&&m.kind!=='voice')continue
     rows.push({ref:item.ref,at:m.at||packet.at,id:m.id,parent:m.reply,from:m.author==='you'?'Cyrus':m.agentLabel||m.author||'assistant',text,progress:!!m.ongoing})
   }
   await yieldToUI()
 }
 if(!owns(device))throw Error('Phone pairing changed.')
 return chatLibrary(rows)
}
export function chatLibrary(rows){
 const byRef=new Map(rows.map(r=>[r.ref,r]))
 const ids=new Map(rows.filter(r=>r.id).map(r=>[r.id,r.ref]))
 const links=new Map()
 for(const row of rows){
   row.reply=ids.get(row.parent)
   if(!row.reply)continue
   if(!links.has(row.reply))links.set(row.reply,[])
   links.get(row.reply).push(row.ref)
 }
 const candidates=rows.filter(r=>r.from==='Cyrus'&&!r.progress&&r.text.length>16)
 const fingerprint=createHash('sha256').update(JSON.stringify(rows.filter(r=>!r.progress&&r.from!=='Dreaming').map(r=>r.ref))).digest('hex')
 const cutoff=rows.at(-1)?.ref||0
 // The starting view is a sample across time. Search is over every row.
 function start(){
   const pool=candidates.length?candidates:rows.filter(r=>!r.progress)
   const examples=[]
   const step=Math.max(1,Math.ceil(pool.length/22))
   for(let i=pool.length-1;i>=0;i-=step)examples.push(excerpt(pool[i],0,260))
   const latest=rows.filter(r=>!r.progress&&r.from!=='Dreaming').slice(-5).map(r=>excerpt(r,0,380))
   return {total:rows.length,earliest:rows[0]?.ref,latest:cutoff,examples,recent:latest}
 }
 function lookup(q){
   const {action,ref=0,offset=0,query=''}=q||{}
   if(!natural(offset)||!natural(ref)||typeof query!=='string')throw Error('Invalid read cursor.')
   if(action==='read'){
     const row=byRef.get(ref)
     if(!row)return {total:0,items:[]}
     const part=excerpt(row,offset,4200)
     return {total:1,items:[part],nextOffset:part.moreAt}
   }
   let matches
   if(action==='search'){
     const keywords=terms(clean(query))
     if(keywords.length){
       matches=[]
       for(const row of rows){
         const hay=row.text.toLowerCase()
         const hits=keywords.filter(t=>hay.includes(t)).length
         if(hits)matches.push({row,score:hits*5+(hay.includes(query.toLowerCase())?5:0)+(row.from==='Cyrus'?2:0)-(row.progress?1:0)})
       }
       matches=matches.sort((a,b)=>b.score-a.score||b.row.ref-a.row.ref).map(x=>x.row)
     }else matches=rows
   }else if(action==='around'){
     const origin=rows.findIndex(r=>r.ref===ref)
     if(origin<0)return {total:0,items:[]}
     matches=rows.map((r,i)=>({r,distance:Math.abs(i-origin)})).sort((a,b)=>a.distance-b.distance).map(x=>x.r)
   }else if(action==='thread'){
     const group=new Set([ref])
     for(const id of group){
       const parent=byRef.get(id)?.reply
       if(parent)group.add(parent)
       for(const child of links.get(id)||[])group.add(child)
     }
     matches=rows.filter(r=>group.has(r.ref))
   }else throw Error('Only search, around, thread and read are available.')
   const items=[]
   for(const row of matches.slice(offset)){
     const lower=row.text.toLowerCase()
     const phrase=action==='search'?clean(query).toLowerCase():''
     const hit=lower.includes(phrase)?lower.indexOf(phrase):Math.min(...terms(phrase).map(t=>lower.indexOf(t)).filter(n=>n>=0))
     const start=Number.isFinite(hit)?Math.max(0,hit-240):0
     const item=excerpt(row,start)
     if(items.length&&bytes(items)+bytes(item)>13500)break
     items.push(item)
   }
   if(action==='around')items.sort((a,b)=>a.ref-b.ref)
   return {total:matches.length,items,...(offset+items.length<matches.length?{nextOffset:offset+items.length}:{})}
 }
 return {cutoff,fingerprint,start,lookup}
}

export function addReading(p,library,query,recentOnly=false){
 const page=recentOnly?{items:library.start().recent}:browsePage(library,query)
 const passages=page.items.filter(m=>!m.progress||query).map(m=>({ref:m.ref,from:m.from,text:m.text,offset:m.offset}))
 const combined=[...p.passages||[],...passages]
 // Store refs for the working set, never a second plaintext archive.
 const seen=new Set()
 p.passages=[]
 for(const m of combined.reverse()){
   const key=m.ref+'/'+m.offset
   if(seen.has(key))continue
   seen.add(key)
   p.passages.unshift({ref:m.ref,offset:m.offset,length:m.length||m.text?.length})
   if(bytes(p.passages)>4000){p.passages.shift();break}
 }
 return page
}
export function material(library,p){
 const items=[]
 for(const {ref,offset,length} of (p.passages||[]).slice().reverse()){
   const entry=library.lookup({action:'read',ref,offset}).items[0]
   if(!entry)continue
   items.unshift({ref,from:entry.from,text:entry.text.slice(0,length)})
   if(bytes(items)>16600){items.shift();break}
 }
 return items
}
export function exploreResult(p,library,output){
 let q
 try{q=browseAction(output)}catch{
   q={action:'search',query:'',ref:0,offset:0}
 }
 if(q.action==='done'&&!p.reads&&!p.trigger)q={action:'search',query:'',ref:0,offset:0}
 if(q.action==='done'){p.browsing=false;return}
 if(q.action==='search')q.ref=0
 else q.query=''
 const key=createHash('sha256').update(JSON.stringify(q)).digest('hex').slice(0,18)
 if(p.visited?.includes(key)){p.browsing=false;return}
 const {items}=addReading(p,library,q)
 p.reads=(p.reads||0)+1
 p.visited=[...(p.visited||[]),key].slice(-64)
 p.query=q
 p.readActions={...p.readActions,[q.action]:(p.readActions?.[q.action]||0)+1}
 if(!items.length){
   if(p.emptyRead)p.browsing=false
   p.emptyRead=true
 }else delete p.emptyRead
}

export function browseAction(output){
 const v=typeof output==='string'?JSON.parse(output.trim().replace(/^\x60{3}(?:json)?\s*\n|\n\s*\x60{3}$/gi,'')):output
 if(!v||!['search','read','thread','around','done'].includes(v.action))throw Error('Invalid read action.')
 return {action:v.action,query:typeof v.query==='string'?clean(v.query):'',ref:natural(v.ref)?v.ref:0,offset:natural(v.offset)?v.offset:0}
}
export function browsePage(library,query,reactive=false){
 const page=query?library.lookup(query):library.start()
 const items=query?page.items:[...page.examples,...page.recent]
 const text=JSON.stringify({available:library.cutoff,request:query,...(reactive?{purpose:'Find a detail in the current exchange first. Follow an older connection when it helps. Finish when you have enough context, including from the opening page.'}:{}),...page})
 return {text,items}
}
