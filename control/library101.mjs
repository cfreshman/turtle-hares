import {machine as thMachineConfig} from "../config/machines.mjs"
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {filesAt,fileName,chunkSize,sha,hashOK} from '../messages/library-files.mjs'
import {fleet} from './fleet.mjs'
import {requireWriting} from './library-plan.mjs'
import {storedCard} from './board.mjs'

const machines=['macbroke','macold']
const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
const redact=s=>/-----BEGIN .*PRIVATE KEY|(?:\bBearer\s+|\bgh[pousr]_|github_pat_|\bsk-)[\w-]{12}/i.test(s)
export function library({root,dbPath,transport=(computer,file)=>fleet('library_file',{id:randomUUID(),computer,file}),background=true,lookup=storedCard}){
  mkdirSync(root,{recursive:true})
  const files=filesAt(root),db=new DatabaseSync(dbPath)
  db.exec('PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS writes(id TEXT PRIMARY KEY,file TEXT,input TEXT,hash TEXT,bytes INTEGER,done INTEGER); CREATE TABLE IF NOT EXISTS copies(file TEXT,machine TEXT,base TEXT,wanted TEXT,state TEXT,error TEXT,PRIMARY KEY(file,machine));')
  let chain=Promise.resolve(),active=false,closed=false
  const send=(computer,args)=>transport(computer,args)
  const status=key=>db.prepare('SELECT machine,base as hash,wanted,state,error FROM copies WHERE file=? ORDER BY machine').all(key)
  function queue(key,hash){
    for(const pc of machines)db.prepare("INSERT INTO copies VALUES(?,?,NULL,?,'pending',NULL) ON CONFLICT(file,machine) DO UPDATE SET wanted=excluded.wanted,state=CASE WHEN base=excluded.wanted THEN 'synced' ELSE 'pending' END,error=NULL").run(key,pc,hash)
  }
  async function mirror({file,machine,base,wanted}){
    const [edition,...parts]=file.split('/'),path=parts.join('/')
    const meta=op=>({edition,path,op})
    let state='pending',error=null
    try{
      const current=await files.stat(file)
      if(current.hash!==wanted)throw Error('Local file changed outside the tools.')
      const remote=await send(machine,meta('stat'))
      if(remote.hash!==wanted){
        if(remote.hash!==base)throw Error('Replica has independent changes.')
        for(let offset=0;offset<current.bytes||offset===0;offset+=chunkSize){
          const data=await files.read(file,offset)
          const receipt=await send(machine,{...meta('put'),expected:base,hash:wanted,bytes:current.bytes,offset,data:data.toString('base64')})
          if(receipt.next!==offset+data.length&&receipt.hash!==wanted)throw Error('Retry transfer.')
        }
      }
      const check=await send(machine,meta('stat'))
      if(check.hash!==wanted||check.bytes!==current.bytes)throw Error('Readback mismatch.')
      state='synced'
    }catch(e){
      if(/independent changes|outside the tools/.test(e.message))state='conflict'
      error=state==='conflict'?e.message:'Awaiting verified readback'
    }
    if(!closed){
      if(state==='synced')db.prepare("UPDATE copies SET base=?,state=CASE WHEN wanted=? THEN 'synced' ELSE 'pending' END,error=NULL WHERE file=? AND machine=?").run(wanted,wanted,file,machine)
      else db.prepare('UPDATE copies SET state=?,error=? WHERE file=? AND machine=? AND wanted=?').run(state,error,file,machine,wanted)
    }
  }
  async function flush(){
    if(active||closed)return
    active=true
    try{
      const pending=db.prepare("SELECT * FROM copies WHERE state='pending' ORDER BY rowid").all()
      await Promise.all(machines.map(async name=>{
        for(const row of pending.filter(r=>r.machine===name)){
          if(closed)break
          await mirror(row)
          if(!closed&&status(row.file).some(r=>r.machine===name&&r.state==='pending'))break
        }
      }))
    }finally{active=false}
  }
  const timer=background?setInterval(()=>void flush().catch(()=>{}),18000):null
  timer?.unref()
  function schedule(){if(background)setImmediate(()=>void flush().catch(()=>{}))}
  async function action(a){
    const {op,edition,path,expected,key,computer='pc'}=a
    if(op==='list'){
      const entries=await files.list(edition)
      const start=Math.max(0,a.offset||0)
      return {total:entries.length,bytes:entries.reduce((v,x)=>v+x.bytes,0),entries:entries.slice(start,start+30)}
    }
    const file=fileName(edition,path)
    const current=await files.stat(file)
    if(op==='status')return {file,...current,copies:status(file)}
    if(op==='read'){
      const offset=a.offset||0
      if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid byte offset.')
      if(computer!=='pc'&&!machines.includes(computer))throw Error('Unknown replica.')
      const meta=computer==='pc'?current:await send(computer,{op:'stat',edition,path})
      if(!meta.hash)return {file,computer,...meta}
      const bytes=computer==='pc'?await files.read(file,offset):Buffer.from((await send(computer,{op:'read',edition,path,offset})).data,'base64')
      const text=bytes.toString('utf8')
      return {file,computer,...meta,offset,next:offset+bytes.length<meta.bytes?offset+bytes.length:null,chunkHash:sha(bytes),...(a.binary?{base64:bytes.toString('base64')}:{text})}
    }
    if(op==='sync'){
      if(!current.hash||current.hash!==expected)throw Error('Read the file before synchronizing.')
      queue(file,current.hash)
      db.prepare("UPDATE copies SET state='pending' WHERE file=?").run(file)
      schedule()
      return {file,...current,copies:status(file)}
    }
    if(!['write','replace'].includes(op)||!uuid(key)||typeof a.text!=='string'||expected!==null&&!hashOK(expected))throw Error('Use write or replace with text, an expected hash (null for a new file) and a stable UUID key.')
    if(!/\.(?:jsonl?|md|txt|tsv|csv)$/i.test(file))throw Error('Only text records can be edited.')
    const fingerprint=sha(JSON.stringify([op,file,expected,a.find,a.text]))
    const prior=db.prepare('SELECT * FROM writes WHERE id=?').get(key)
    if(prior){
      if(prior.input!==fingerprint)throw Error('That operation ID belongs to a different edit.')
      if(prior.done||prior.hash===current.hash){
        if(!prior.done){queue(file,prior.hash);db.prepare('UPDATE writes SET done=1 WHERE id=?').run(key);schedule()}
        return {file,hash:prior.hash,bytes:prior.bytes,replay:true,copies:status(file)}
      }
    }
    await requireWriting(edition,lookup)
    if(expected!==current.hash)throw Error('Concurrent change. Read the file and reconcile.')
    let value=a.text
    if(op==='replace'){
      if(!expected||!a.find||typeof a.find!=='string')throw Error('Choose a unique passage to replace.')
      const chunks=[]
      for(let offset=0;offset<current.bytes;offset+=chunkSize)chunks.push(await files.read(file,offset))
      const source=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
      if(source.split(a.find).length!==2)throw Error('The passage must match exactly once.')
      value=source.replace(a.find,()=>a.text)
    }
    if(!value.trim()||redact(value))throw Error('Write nonempty library content without secrets.')
    const data=Buffer.from(value),hash=sha(data)
    db.prepare('INSERT OR IGNORE INTO writes VALUES(?,?,?,?,?,0)').run(key,file,fingerprint,hash,data.length)
    const receipt=await files.put(file,expected,data)
    db.exec('BEGIN IMMEDIATE')
    try{queue(file,receipt.hash);db.prepare('UPDATE writes SET done=1 WHERE id=?').run(key);db.exec('COMMIT')}
    catch(e){db.exec('ROLLBACK');throw e}
    schedule()
    return {file,...receipt,copies:status(file)}
  }
  const call=a=>{const result=chain.then(()=>action(a));chain=result.catch(()=>{});return result}
  return {call,flush,close(){closed=true;clearInterval(timer);db.close()}}
}
let live
export function library101(args){
 live??=library({root:join(process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB")),dbPath:join(process.env.LOCALAPPDATA,'OrbitLocal','library101.sqlite')})
 return live.call(args)
}
