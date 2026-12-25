import {createHmac,randomBytes,createHash} from 'node:crypto'
import {setImmediate as yieldUI} from 'node:timers/promises'
import {addRows,rank} from '../messages/utility-rank.mjs'
import {embed} from './novelty.mjs'
import {fleet} from './fleet.mjs'
const clean=text=>String(text||'').replace(/(?:\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|\bBearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----|(?:api[_ -]?key|password|access token|access code|token|secret)\s*[:=]\s*\S+)/gi,'[private]').replace(/\s+/g,' ').trim()
const omit=new Set('could would i me did we the you that is a to so it um on an of by for what about were this where why are was which have how when in has just no also and as from to they at or going my can'.split(' '))
function terms(text){
 return [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>!omit.has(w)).map(w=>w.length>5?w.replace(/(?:ing|ed|s)$/,''):w))]
}
const corrective=text=>/\b(?:actually|instead|correction|i meant|i mean|change (?:it|that)|not what|i wanted|scratch that|don.t want|no longer|what i said|should (?:be|have)|rather than|i was wrong)\b|^(?:no|wait|stop)(?:\b|,)/i.test(text)
const snippets=text=>{
 const list=[]
 let i=0
 while(i<text.length){
   let end=Math.min(text.length,i+355)
   if(end<text.length){
     const p=Math.max(text.lastIndexOf('. ',end-1),text.lastIndexOf(' ',end-1))
     if(p>i+200)end=p+1
   }
   list.push(text.slice(i,end).trim());i=end
 }
 return list.filter(Boolean)
}
const secretKey=(key,w)=>createHmac('sha256',key).update(w).digest().readUInt32LE()
export async function encodePassage(text,key,signal,encode=embed){
 const vec=await encode(text,signal)
 return {v:Buffer.from(Int8Array.from(vec,v=>Math.round(Math.max(-1,Math.min(1,v))*127)).buffer).toString('base64'),
   t:terms(text).map(w=>secretKey(key,w))}
}
function files(m){
 if(!m.detail?.startsWith('th-documents/1\n'))return []
 try{return JSON.parse(m.detail.split('\n')[1]).filter(x=>x.id&&x.title&&x.sha256)}catch{return []}
}
const display=m=>m.author==='you'?'You':m.agentLabel||({qwen4:'Turtle',spark4:'Hares',astra:'Astra',sol:'Sol',luna:'Luna'})[m.author]||m.author||'Chat'
const isScreen=m=>m.photo&&m.author==='you'&&(/screenshot|screen shot|interface|layout|\bUI\b|this screen|this button|this text|document|receipt|this post/i.test(m.body)||[393,786,1179,1290,1080,1536,1440,1280,1920,2304].includes(m.photo.width)||m.photo.height/m.photo.width>1.9)
function describe(m){
 const docs=files(m),kind=docs.length?'document':isScreen(m)?'screenshot':'message'
 const content=clean([m.title,m.body,m.note?.transcript,...docs.map(x=>x.title)].filter(Boolean).join(' '))
 return {id:m.id,seq:m.seq,at:m.at,reply:m.reply,from:display(m),kind,content,user:m.author==='you',
   progress:!!m.ongoing,correction:m.author==='you'&&corrective(content)}
}
function resultRows(all,byId,byNumber,rows){
 const corrections=all.filter(x=>x.correction).sort((a,b)=>b.seq-a.seq)
 const ref=(x,text=x.content)=>({id:x.sourceId||x.id,seq:x.seq,at:x.at,from:x.from,kind:x.kind,text:text.slice(0,350)})
 const result=[]
 // Absent a reply link, require nearby conversation, distinctive subject
 // words and a semantic match. Common fillers alone created spurious links.
 const fillers=new Set('like actually just want really mean please instead would thing think know also little gonna there could right need make tell should doing your about when this them then say some other over feel guess kind because sort sure more that here much what good from been only gonna into thats fucking'.split(' '))
 const relevant=(x,i,c)=>{
   if(c.seq-x.seq>50||c.at-x.at>1800000||c.at<x.at)return false
   const words=new Set(terms(x.passages[i]).filter(t=>t.length>=4&&!fillers.has(t)))
   const overlap=terms(c.content).filter(w=>words.has(w))
   if(overlap.length<2)return false
   const v=Buffer.from(x.rows[i].v,'base64')
   return c.rows.some(row=>{
     const other=Buffer.from(row.v,'base64')
     let dot=0
     for(let j=0;j<v.length;j++)dot+=v.readInt8(j)*other.readInt8(j)
     return dot/16129>=.46
   })
 }
 for(const r of rows){
   const x=byNumber.get(r.s)
   if(!x||!x.passages[r.i])continue
   const piece=x.passages[r.i]
   const excerpt=piece.length<80&&r.i>0?'…'+x.passages[r.i-1].slice(-220)+' '+piece:piece
   const source=ref(x,excerpt)
   let newer,original,candidate
   for(const c of corrections){
     if(c.seq<=x.seq)break
     let p=c,ancestry=false
     const seen=new Set()
     while(p.reply&&!seen.has(p.id)){
       seen.add(p.id)
       if(p.reply===source.id){ancestry=true;break}
       p=byId.get(p.reply);if(!p)break
     }
     if(ancestry){newer={...ref(c),linked:true};break}
     if(!candidate&&!c.reply&&relevant(x,r.i,c))candidate={...ref(c),linked:false}
   }
   newer??=candidate
   if(x.correction&&x.reply&&byId.has(x.reply))original=ref(byId.get(x.reply))
   result.push({source,newer,original})
 }
 return result
}
export function recallService({db,identity,readAsset,call=fleet,encode=embed,clock=Date.now}){
 db.exec('CREATE TABLE IF NOT EXISTS recall_groups(device TEXT PRIMARY KEY, generation TEXT NOT NULL);CREATE TABLE IF NOT EXISTS recall_pages(device TEXT,id TEXT,first INTEGER,seq INTEGER,box BLOB,PRIMARY KEY(device,id));CREATE INDEX IF NOT EXISTS recall_order ON recall_pages(device,first)')
 let state,loading,busy=false,timer,stopped=false
 const current=x=>!!x&&!stopped&&x.keys===identity()?.keys&&x.device===identity()?.device
 function check(x){if(!current(x))throw Error('Recall pairing changed.')}
 const admit=(x,m)=>{
   if(m.sourceId)x.extracted=(x.extracted||0)+1
   x.sources.set(m.id,m);x.byNumber.set(m.s,m)
   addRows(x.index,m.rows)
   x.rows.push(...m.rows)
 }
 async function init(who){
   const {device,keys,desk}=who
   db.prepare('INSERT OR IGNORE INTO recall_groups VALUES(?,?)').run(device,randomBytes(16).toString('hex'))
   const group=db.prepare('SELECT generation FROM recall_groups WHERE device=?').get(device).generation
   const key=createHmac('sha256',desk.token).update('recall-v1/'+device+group).digest()
   const x={device,keys,key,group,rows:[],sources:new Map(),byNumber:new Map(),index:new Map(),indexed:0,onMac:false,total:0,mediaBusy:false}
   for(const item of db.prepare('SELECT id,box FROM recall_pages WHERE device=? ORDER BY first').all(device)){
     check(x)
     const m=JSON.parse(Buffer.from(await keys.photoOpen(item.box,'recall/'+item.id,'pc','note')).toString())
     if(m.id!==item.id||m.rows[0].n!==x.rows.length+1)throw Error('Recall order mismatch')
     admit(x,m)
     if(x.sources.size%60===0)await yieldUI()
   }
   check(x);state=x
   return x
 }
 async function ready(){
   const who=identity()
   if(!who?.keys)throw Error('No paired device.')
   if(current(state))return state
   if(!loading)loading=init(who).finally(()=>{loading=null})
   const x=await loading;check(x);return x
 }
 async function add(x,m){
   const passages=snippets(m.content)
   if(!passages.length||x.sources.has(m.id))return
   const rows=[]
   for(const text of passages){
     check(x)
     const v=await encodePassage(text,x.key,AbortSignal.timeout(20000),encode)
     rows.push({i:rows.length,...v})
     await yieldUI()
   }
   const commit=async()=>{
   check(x)
   if(x.sources.has(m.id))return
   const s=x.rows.length+1
   rows.forEach((r,i)=>{r.n=x.rows.length+i+1;r.s=s})
   const record={...m,s,passages,rows}
   const bytes=Buffer.from(JSON.stringify(record))
   const box=await x.keys.photoSeal(bytes,'recall/'+m.id,'note')
   check(x)
   db.prepare('INSERT INTO recall_pages VALUES(?,?,?,?,?)').run(x.device,m.id,rows[0].n,m.seq,new Uint8Array(box))
   admit(x,record)
   }
   const saved=(x.writing||Promise.resolve()).then(commit)
   x.writing=saved.catch(()=>{})
   return saved
 }
 const readers=x=>new Map([...(identity().older||[]),[x.device,x.keys]])
 async function syncText(x,limit=36){
   check(x)
   const allowed=readers(x),list=JSON.stringify([...allowed.keys()])
   x.total=db.prepare('SELECT count(*) n FROM received WHERE device IN (SELECT value FROM json_each(?))').get(list).n
   const batch=db.prepare('SELECT id,box,device FROM received r WHERE device IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM recall_pages i WHERE i.device=? AND i.id=r.id) ORDER BY seq DESC LIMIT ?').all(list,x.device,limit)
   for(const item of batch){
     check(x)
     const packet=JSON.parse(item.box),m=await allowed.get(item.device).open(packet)
     if(m.id!==item.id||packet.device!==item.device)throw Error('Message changed')
     const info=describe(m)
     if(!info.content)info.content='Attachment'
     await add(x,info)
   }
   return batch.length
 }
 const remote=(x,computer,action,body,signal)=>{check(x);return call('local_utility',{computer,action,device:x.device,bytes:Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify({group:x.group,...body})),signal})}
 async function syncIndex(x){
   if(x.indexing||x.querying||clock()<x.defer)return
   x.indexing=true
   try{
     if(!x.onMac||x.indexed===x.rows.length){
       if(x.onMac&&clock()-x.lastIndexCheck<120000)return
       const status=await remote(x,'macold','stats',{})
       x.indexed=status.size;x.lastIndexCheck=clock();x.onMac=true
     }
     if(x.indexed<x.rows.length){
       const r=await remote(x,'macold','index',{rows:x.rows.slice(x.indexed,x.indexed+1250)})
       if(!Number.isSafeInteger(r.size)||r.size>x.rows.length)throw Error('Unexpected index cursor')
       x.indexed=r.size;x.onMac=true
     }
     x.error=undefined
   }catch(e){x.error=e.code||e.message;x.onMac=false;x.defer=clock()+15000}
   finally{x.indexing=false}
 }
 async function search(text,offset=0){
   const x=await ready()
   const needle=clean(text)
   if(!needle||needle.length>420||!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid recall query.')
   const query={q:await encodePassage(needle,x.key,AbortSignal.timeout(12000),encode),offset,count:6}
   let hits,host='Windows'
   if(x.onMac&&!x.indexing&&!x.querying&&x.indexed===x.rows.length){
     x.querying=true
     try{
       const r=await remote(x,'macold','query',query,AbortSignal.timeout(8200))
       if(r.size===x.rows.length&&Array.isArray(r.rows)&&r.rows.every(v=>x.byNumber.has(v.s)&&x.rows[v.n-1]?.s===v.s&&x.rows[v.n-1]?.i===v.i)){hits=r;host='macold'}
     }catch{}finally{x.querying=false}
   }
   check(x)
   hits??=rank(x.index,query)
   const items=resultRows([...x.sources.values()].filter(m=>!m.sourceId),x.sources,x.byNumber,hits.rows)
   return {items,host,total:hits.total,offset,next:offset+hits.rows.length<hits.total?offset+hits.rows.length:undefined,indexed:x.sources.size-(x.extracted||0),available:x.total}
 }

 async function media(x){
   if(!readAsset||x.mediaBusy||clock()<x.mediaDelay)return
   x.mediaBusy=true
   try{
     const pending=[...x.sources.values()].find(m=>!m.sourceId&&m.kind!=='message'&&!x.sources.has('extract-'+m.id)&&(!m.retry||clock()>=m.retry))
     if(!pending)return
     const row=db.prepare('SELECT device,box FROM received WHERE id=?').get(pending.id)
     const reader=readers(x).get(row?.device);if(!reader)return
     const m=await reader.open(JSON.parse(row.box)),doc=pending.kind==='document'
     const pieces=[]
     try{
       const items=await readAsset(m,reader,row.device,doc?files(m):null)
       for(const bytes of items){
         check(x)
         const answer=await remote(x,'macbroke',doc?'document':'ocr',bytes)
         if(answer.sha!==createHash('sha256').update(bytes).digest('hex')||typeof answer.text!=='string')throw Error('Wrong source')
         if(answer.text.trim())pieces.push(clean(answer.text))
       }
       const content=pieces.join(' ')
       if(content){
         for(let i=0;i<content.length;i+=200000){
           const suffix=i+200000>=content.length?'':i+'-'
           const id='extract-'+suffix+pending.id
           await add(x,{id,sourceId:pending.id,seq:m.seq,from:pending.from,at:m.at,kind:pending.kind,content:content.slice(i,i+200000)})
         }
       }else{
         pending.retry=clock()+86400000
       }
       x.mediaError=undefined
     }catch(e){
       x.mediaError=e.code||e.message
       pending.retry=clock()+((e.status===404||e.message==='Attachment unavailable.')?86400000:80000)
       x.mediaDelay=clock()+(e.code==='unavailable'||e.code==='busy'?12000:3500)
     }
   }finally{x.mediaBusy=false}
 }
 async function tick(){
   if(stopped||busy||!identity()?.keys)return
   busy=true
   try{
     const x=await ready()
     const n=await syncText(x)
     if(!n||x.rows.length-x.indexed>=600)void syncIndex(x)
     if(!n)void media(x).catch(()=>{})
     return n
   }finally{busy=false}
 }
 const stats=()=>state&&current(state)?{available:state.total,texts:state.sources.size-(state.extracted||0),passages:state.rows.length,
   extracts:state.extracted||0,macold:state.indexed,connected:state.onMac,error:state.error,mediaError:state.mediaError,
   assets:[...state.sources.values()].filter(m=>!m.sourceId&&m.kind!=='message').length}:null
 async function respond(msg,send){
   const x=await ready()
   if(msg.source!==undefined){
     // The relay retires old rows. Return the original text to its paired
     // phone from the encrypted PC copy without reposting or changing Chat.
     const item=x.sources.get(msg.source)
     if(!item||item.sourceId)throw Error('Unknown source')
     const row=db.prepare('SELECT device,box FROM received WHERE id=?').get(item.id)
     const reader=readers(x).get(row?.device)
     if(!reader)throw Error('Archived device unavailable')
     const packet=JSON.parse(row.box)
     const m=await reader.open(packet)
     if(m.id!==item.id||m.seq!==item.seq||packet.device!==row.device)throw Error('Changed source')
     const text=[m.title,m.body,m.note?.transcript].filter(v=>typeof v==='string'&&v.trim()).join('\n\n')
     const chars=Array.from(text),total=Math.max(1,Math.ceil(chars.length/4400))
     for(let part=0;part<total;part++){
       check(x)
       const env=await x.keys.seal({kind:'recall',reply:msg.id,body:'Saved message',source:item.id,originalDevice:row.device,from:packet.from,
         photos:m.photo?m.photo.count||1:0,part,total,text:chars.slice(part*4400,(part+1)*4400).join('')})
       check(x);await send(env)
     }
     return
   }
   const body=await search(msg.query,msg.offset||0)
   check(x)
   await send(await x.keys.seal({kind:'recall',reply:msg.id,body:'Search results',...body}))
 }
 function start(){
   if(timer||stopped)return
   const pulse=async()=>{
     let n
     try{n=await tick()}catch(error){if(state)state.error=error.code||error.name}
     if(!stopped){timer=setTimeout(pulse,n?90:4200);timer.unref()}
   }
   timer=setTimeout(pulse,1700);timer.unref()
 }
 return {start,stop(){stopped=true;clearTimeout(timer);state=null},stats,tick,search,respond,
   async sync(){const x=await ready();await syncIndex(x);return stats()}}
}
