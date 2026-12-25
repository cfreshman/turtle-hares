import {readFileSync,lstatSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {localRecallEmbedding,recallDimensions} from './recall-embedding.mjs'

// Deliberately ignore process-wide keys and other projects' configuration.
function projectKey(){
  const file=new URL('../.env.local',import.meta.url)
  const stat=lstatSync(file,{throwIfNoEntry:false})
  if(!stat?.isFile()||stat.nlink!==1||stat.size>65536)return
  const key=parseEnv(readFileSync(file,'utf8')).OPENAI_API_KEY?.trim()
  return /^sk-[^\s]{20,}$/.test(key||'')?key:undefined
}

const model='text-embedding-3-small',dimensions=512
const privateText=/(?:\bsk-[\w-]{16,}|\bgithub_pat_|\bgh[pousr]_[\w]{20,}|-----BEGIN .*PRIVATE KEY|\bBearer\s+\S{10,}|(?:api[_-]?key|password|token)\s*[:=]\s*\S+)/i
function field(s,max){
  if(typeof s!=='string'||!s.trim()||s.length>max||privateText.test(s))throw Error('Use short, non-secret memory text.')
  return s.trim()
}
function unit(a){
  if(!Array.isArray(a)||a.length!==dimensions||!a.every(Number.isFinite))throw Error('Bad vector')
  const norm=Math.hypot(...a)
  if(!norm||!Number.isFinite(norm))throw Error('Bad vector')
  return a.map(n=>n/norm)
}
async function vectors(key,input,signal){
  const r=await fetch('https://api.openai.com/v1/embeddings',{
    method:'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({model,dimensions,input,encoding_format:'float'})
  })
  if(!r.ok)throw Error('Embedding request failed')
  const {data}=await r.json()
  if(!Array.isArray(data)||data.length!==input.length)throw Error('Incomplete embeddings')
  return data.sort((a,b)=>a.index-b.index).map((v,i)=>{
    if(v.index!==i)throw Error('Unexpected embedding index')
    return unit(v.embedding)
  })
}

export async function embedToolSearchText(input,signal=new AbortController().signal){
  const key=projectKey()
  if(!key)throw Error('Embedding provider unavailable.')
  if(!Array.isArray(input)||!input.length||input.length>24||input.some(s=>typeof s!=='string'||s.length>8000||privateText.test(s)))throw Error('Invalid tool search text.')
  return vectors(key,input,signal)
}

function cachedVectors(value){
  if(!Array.isArray(value)||!value.length||!value.every(v=>Array.isArray(v)&&v.length===recallDimensions&&v.every(Number.isFinite)&&Math.abs(Math.hypot(...v)-1)<0.001))throw Error('Invalid local cached vectors')
  return value
}
function parseCached(row,tag){
  if(row.model!==tag||!row.embedding)return
  try{return cachedVectors(JSON.parse(row.embedding))}catch{}
}
function closest(a,b){
  return Math.max(...a.flatMap(x=>b.map(y=>x.reduce((sum,v,i)=>sum+v*y[i],0))))
}

export function createRecall(db,{loadEmbedding=localRecallEmbedding}={}){
  db.exec(`CREATE TABLE IF NOT EXISTS th_memory(
    name TEXT PRIMARY KEY, layer TEXT NOT NULL, note TEXT NOT NULL, source TEXT NOT NULL,
    updated INTEGER NOT NULL, embedding TEXT, model TEXT)`)
  const select='SELECT name,layer,note,source,updated FROM th_memory'
  const core=()=>db.prepare(select+" WHERE layer='core' ORDER BY name").all()
  function write({name,layer,note,source}){
    if(!['core','context'].includes(layer))throw Error('Choose core or context.')
    note=field(note,1200);source=field(source,160)
    const record={name,layer,note,source,updated:Date.now()}
    if(layer==='core'&&JSON.stringify([...core().filter(m=>m.name!==name),record]).length>5000)
      throw Error('Core memory is full. Move less critical notes to context.')
    db.prepare(`INSERT INTO th_memory(name,layer,note,source,updated) VALUES(?,?,?,?,?)
      ON CONFLICT(name) DO UPDATE SET layer=excluded.layer,note=excluded.note,source=excluded.source,
      updated=excluded.updated,embedding=NULL,model=NULL`).run(name,layer,note,source,record.updated)
    return record
  }
  async function search(args,signal){
    const query=field(args.query,600)
    const limit=args.limit??5
    if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('Choose 1 to 20 results.')
    const rows=db.prepare("SELECT * FROM th_memory WHERE layer='context' ORDER BY updated DESC").all()
    const terms=new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
    let mode='keyword',reason,queryVector,modelTag
    const indexed=new Map()
    if(args.semantic!==false&&rows.length){
      try{
        signal.throwIfAborted()
        const {tag,encode}=await loadEmbedding()
        const save=db.prepare("UPDATE th_memory SET embedding=?,model=? WHERE name=? AND note=? AND layer='context'")
        // Only saved context text and the query enter the local CPU encoder.
        for(const row of rows){
          signal.throwIfAborted()
          let value=parseCached(row,tag)
          if(!value){
            value=cachedVectors(await encode(row.note,signal))
            save.run(JSON.stringify(value),tag,row.name,row.note)
          }
          indexed.set(row.name,value)
        }
        queryVector=cachedVectors(await encode(query,signal))
        modelTag=tag
        mode='semantic'
      }catch{
        signal.throwIfAborted()
        queryVector=undefined
        reason='Local embedding model unavailable'
      }
    }
    const results=[]
    for(const {embedding,model:tag,...m} of rows){
      const words=new Set((m.name+' '+m.note).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
      const hits=[...terms].filter(t=>words.has(t)).length
      const score=queryVector?closest(indexed.get(m.name),queryVector):hits
      if(score>0)results.push({...m,score})
    }
    return {mode,reason,model:modelTag,items:results.sort((a,b)=>b.score-a.score).slice(0,limit)}
  }
  function handle(op,args,signal=new AbortController().signal){
    if(op==='memory_core')return {items:core()}
    if(op==='memory_search')return search(args,signal)
    if(op==='memory_list'){
      const offset=args.offset??0
      if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid offset.')
      return {items:db.prepare(select+' ORDER BY name LIMIT 50 OFFSET ?').all(offset)}
    }
    if(typeof args.name!=='string'||!/^[-a-z0-9._]{1,64}$/i.test(args.name))throw Error('Use a short memory name.')
    if(op==='memory_put')return write(args)
    if(op==='memory_forget')return {removed:db.prepare('DELETE FROM th_memory WHERE name=?').run(args.name).changes===1}
    throw Error('Unknown memory operation.')
  }
  return {core,handle}
}
