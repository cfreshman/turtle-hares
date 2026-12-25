// Discovery only. Canonical tool definitions are supplied by the calling catalog.
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {embedToolSearchText} from './recall.mjs'
const hash=text=>createHash('sha256').update(text).digest('hex')
const tag='text-embedding-3-small:512:tool-search-v1'
const terms=s=>s.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
const stop=new Set(['the','a','an','to','of','in','on','and','or','for','is','i','can','with','it','how','do','my','me','from'])
function tokens(s){return [...new Set(terms(s).filter(t=>!stop.has(t)))]}
export function searchText(tool){
 const fields=[]
 function walk(s,prefix,depth=0){
   if(!s||typeof s!=='object'||depth>5)return
   if(s.description)fields.push(prefix+': '+s.description)
   if(Array.isArray(s.enum))fields.push(prefix+': '+s.enum.join(', '))
   if(typeof s.const==='string')fields.push(prefix+': '+s.const)
   for(const [key,value] of Object.entries(s.properties||{})){const name=prefix+'.'+key;fields.push(name);walk(value,name,depth+1)}
   if(s.items)walk(s.items,prefix+'[]',depth+1)
   for(const child of [...(s.anyOf||[]),...(s.oneOf||[]),...(s.allOf||[])])walk(child,prefix,depth+1)
 }
 walk(tool.inputSchema,'Input')
 return ['Tool: '+tool.name.replace(/_/g,' '),tool.description,...new Set(fields)].join('\n').slice(0,8000)
}
const norm=v=>{
 if(!Array.isArray(v)||!v.length||!v.every(Number.isFinite))return null
 const n=Math.hypot(...v)
 return n?v.map(x=>x/n):null
}
const memory=new Map(),queries=new Map()
function cacheDefault(){
 // Only documentation vectors are persisted, not queries or customer records.
 if(!process.env.LOCALAPPDATA)return memory
 let db
 try{db=new DatabaseSync(join(process.env.LOCALAPPDATA,'OrbitLocal','tool-discovery.sqlite'));db.exec('PRAGMA busy_timeout=1500; CREATE TABLE IF NOT EXISTS tool_vectors(hash TEXT PRIMARY KEY, vector TEXT NOT NULL, updated INTEGER NOT NULL)')
   const get=db.prepare('SELECT vector FROM tool_vectors WHERE hash=?'),put=db.prepare('INSERT OR REPLACE INTO tool_vectors VALUES(?,?,?)')
   return {get:k=>{const row=get.get(k);return row&&JSON.parse(row.vector)},set:(k,v)=>{put.run(k,JSON.stringify(v),Date.now())},close:()=>db.close()}
 }catch{db?.close();return memory}
}
function shape(tool){return {name:tool.name,description:tool.description,readOnly:tool.readOnly??null}}
function result(ranked,mode,limit,reason){
 const selected=ranked.slice(0,limit)
 return {mode,...(reason?{reason}:{}),matches:selected.map(t=>({...shape(t.tool),score:t.score})),...(selected[0]?{definition:selected[0].tool}:{})}
}
export async function searchToolCatalog(catalog,{query,limit=8},{embed=embedToolSearchText,cache,signal=new AbortController().signal,queryCache=queries}={}){
 if(typeof query!=='string'||!query.trim()||query.length>500||!Number.isInteger(limit)||limit<1||limit>20)throw Error('Use a nonempty capability query and a limit from 1 to 20.')
 signal.throwIfAborted()
 const q=query.trim(),exact=catalog.find(t=>t.name.toLowerCase()===q.toLowerCase())
 if(exact)return result([{tool:exact,score:1}],'exact',limit)
 const alias=catalog.filter(t=>t.name.split('__').at(-1).toLowerCase()===q.toLowerCase())
 if(alias.length===1)return result([{tool:alias[0],score:1}],'exact',limit)
 const qTerms=tokens(q),docs=catalog.map(tool=>{const text=searchText(tool);return {tool,text,key:hash(tag+'\n'+text)}})
 if(!docs.length)return {mode:'keyword',matches:[]}
 const lexical=docs.map(doc=>{const nameTerms=new Set(tokens(doc.tool.name)),all=new Set(tokens(doc.text));return {...doc,score:qTerms.reduce((s,t)=>s+(nameTerms.has(t)?3:all.has(t)?1:0),0)}}).filter(t=>t.score>0).sort((a,b)=>b.score-a.score||a.tool.name.localeCompare(b.tool.name))
 if(/(?:\bsk-[\w-]{12,}|\bgithub_pat_|\bgh[pousr]_[\w]{15,}|\bBearer\s+\S+|(?:api[_-]?key|password|token)\s*[:=]\s*\S+)/i.test(q))return result(lexical,'keyword',limit,'Sensitive-looking query not sent to embedding provider.')
 const store=cache??cacheDefault()
 try{
   const key=hash(tag+'\n'+q),now=Date.now()
   let queryVector=queryCache.get(key)
   if(!queryVector||queryVector.until<=now){
     const [v]=await embed([q],signal);const vector=norm(v);if(!vector)throw Error('Invalid query vector')
     queryVector={vector,until:now+600000}
     if(queryCache.size>=128)queryCache.delete(queryCache.keys().next().value)
     queryCache.set(key,queryVector)
   }
   const queryUnit=queryVector.vector,missing=[]
   for(const doc of docs){doc.vector=norm(store.get(doc.key));if(doc.vector?.length!==queryUnit.length){doc.vector=null;missing.push(doc)}}
   for(let i=0;i<missing.length;i+=24){
     const batch=missing.slice(i,i+24),values=await embed(batch.map(d=>d.text),signal)
     if(values.length!==batch.length)throw Error('Incomplete index')
     batch.forEach((d,j)=>{const v=norm(values[j]);if(!v||v.length!==queryUnit.length)throw Error('Invalid vector');d.vector=v;store.set(d.key,v)})
   }
   const similarities=docs.map(d=>({...d,similarity:d.vector.reduce((s,v,i)=>s+v*queryUnit[i],0)})).filter(d=>d.similarity>=.25).sort((a,b)=>b.similarity-a.similarity||a.tool.name.localeCompare(b.tool.name))
   const fused=new Map()
   for(const [rank,d] of similarities.entries())fused.set(d.tool.name,{tool:d.tool,score:.7/(61+rank)})
   for(const [rank,d] of lexical.entries())fused.set(d.tool.name,{tool:d.tool,score:(fused.get(d.tool.name)?.score||0)+.3/(61+rank)})
   return result([...fused.values()].sort((a,b)=>b.score-a.score||a.tool.name.localeCompare(b.tool.name)),'hybrid',limit)
 }catch{
   signal.throwIfAborted()
   return result(lexical,'keyword',limit,'Embedding provider or index unavailable.')
 }finally{store.close?.()}
}
