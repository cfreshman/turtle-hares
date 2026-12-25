// Local-only archive primitive for completed individual kiosk iterations.
// Caller MUST pass a rendered kiosk-only image, not OS, browser chrome, private
// pages, arbitrary file paths or a screen recording. No inference or network.
import {mkdir,open,readFile,link,unlink,readdir,lstat} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
export const defaultArchive=process.platform==='win32'?'E:\\turtle-hares\\kiosk-archive':null
const uid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const secret=/(?:\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[A-Za-z0-9_-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._-]{12,}|(?:api[_-]?key|password|token)\s*[:=]\s*["']?[^\s"'\;]{8,})/i
const hash=b=>createHash('sha256').update(b).digest('hex')
function text(s,name,max,optional=false){
 if(s==null&&optional)return null
 if(typeof s!=='string'||s.length>max||!s.trim()||secret.test(s))throw Error('Invalid or sensitive '+name)
 return s
}
function identifier(value,name,optional=false){if(value==null&&optional)return null;if(typeof value!=='string'||!uid.test(value))throw Error('Invalid '+name);return value.toLowerCase()}
function vector(v){
 if(!v||typeof v.model!=='string'||v.model.length>120||secret.test(v.model)||!Array.isArray(v.values)||v.values.length<2||v.values.length>4096||!v.values.every(Number.isFinite))throw Error('Invalid note embedding')
 let norm=Math.hypot(...v.values);if(!norm||!Number.isFinite(norm))throw Error('Invalid note embedding norm')
 return {model:v.model,values:v.values.map(n=>n/norm)}
}
function imageInfo(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<24||bytes.length>8*1024*1024)throw Error('Provide one rendered kiosk image no larger than 8 MiB')
 if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.toString('ascii',12,16)==='IHDR'){
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20)
  return checked('png',width,height)
 }
 if(bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217){
  let p=2
  while(p+8<bytes.length){
   if(bytes[p++]!==255)break
   while(bytes[p]===255)p++
   const marker=bytes[p++];if(marker===0xda||marker===0xd9)break
   const len=bytes.readUInt16BE(p);if(len<2||p+len>bytes.length)break
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&len>=8)return checked('jpg',bytes.readUInt16BE(p+5),bytes.readUInt16BE(p+3))
   p+=len
  }
 }
 throw Error('Archive requires a PNG or JPEG kiosk frame')
}
function checked(ext,width,height){
 if(width<1||height<1||width>4096||height>4096||width*height>10000000)throw Error('Render frame exceeds archival resolution limits')
 return {ext,width,height}
}
async function ensureDir(path){
 await mkdir(path,{recursive:true})
 const st=await lstat(path)
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe archive path')
}
async function atomicExclusive(path,bytes){
 const temp=path+'.'+randomUUID()+'.partial'
 const f=await open(temp,'wx',0o600)
 try{await f.writeFile(bytes);await f.sync()}finally{await f.close()}
 try{await link(temp,path);return true}
 catch(e){if(e.code==='EEXIST')return false;throw e}
 finally{await unlink(temp).catch(()=>{})}
}
function timing(v){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>86400000)throw Error('Invalid elapsed milliseconds');return v}
function record(input,frame){
 const id=identifier(input.id,'iteration id'),runId=identifier(input.runId,'run id'),parentId=identifier(input.parentId,'parent id',true)
 if(parentId===id)throw Error('Iteration cannot be its own parent')
 if(!Number.isSafeInteger(input.at)||input.at<0)throw Error('Invalid iteration timestamp')
 const timingMs={}
 for(const key of ['generate','render','review','embed'])if(input.timingMs?.[key]!=null)timingMs[key]=timing(input.timingMs[key])
 const embedding=input.embedding==null?null:vector(input.embedding)
 if(input.iteration!=null&&(!Number.isSafeInteger(input.iteration)||input.iteration<1))throw Error("Invalid ordinal");
 return {schema:1,id,runId,parentId,at:input.at,iteration:input.iteration??null,generator:text(input.generator,'generator',120),
   reviewModel:text(input.reviewModel,'review model',120,true),prompt:text(input.prompt,'generated prompt',12000,true),
   generatedSource:text(input.generatedSource,'generated source',500000,true),notes:text(input.notes,'visual-review notes',20000,true),
   timingMs,frame,embedding}
}
export async function openKioskArchive(root=defaultArchive){
 if(typeof root!=='string'||!root.trim())throw Error('Choose an explicit local archive directory')
 root=resolve(root);const objects=join(root,'objects'),iterations=join(root,'iterations')
 await ensureDir(root);await ensureDir(objects);await ensureDir(iterations)
 const db=new DatabaseSync(join(root,'index.sqlite'))
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS kiosk_iterations (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, at INTEGER NOT NULL, record_sha TEXT NOT NULL, model TEXT, vector TEXT); CREATE INDEX IF NOT EXISTS kiosk_iteration_model ON kiosk_iterations(model,at)')
 const insert=db.prepare('INSERT OR IGNORE INTO kiosk_iterations VALUES(?,?,?,?,?,?)'),get=db.prepare('SELECT record_sha FROM kiosk_iterations WHERE id=?')
 function index(r,digest){
  insert.run(r.id,r.runId,r.at,digest,r.embedding?.model??null,r.embedding?JSON.stringify(r.embedding.values):null)
  if(get.get(r.id)?.record_sha!==digest)throw Error('Archive index conflict')
 }
 async function append(input,bytes){
  const info=imageInfo(bytes),imageHash=hash(bytes),frame={sha256:imageHash,bytes:bytes.length,width:info.width,height:info.height,mime:info.ext==='png'?'image/png':'image/jpeg'}
  const r=record(input,frame)
  const source=Buffer.from(JSON.stringify(r)+'\n','utf8'),digest=hash(source)
  const imageDir=join(objects,imageHash.slice(0,2));await ensureDir(imageDir)
  const imagePath=join(imageDir,imageHash+'.'+info.ext)
  if(!await atomicExclusive(imagePath,bytes)){
   const previous=await readFile(imagePath);if(previous.length!==bytes.length||hash(previous)!==imageHash)throw Error('Immutable image archive conflict')
  }
  const path=join(iterations,r.id+'.json'),created=await atomicExclusive(path,source)
  if(!created&&hash(await readFile(path))!==digest)throw Error('Immutable iteration already exists with different content')
  index(r,digest)
  return {id:r.id,created,sha256:digest,imageSha256:imageHash,path}
 }
 // Index is derived; a crash after manifest write can be repaired with this
 // bounded, explicit call (never starts a model or interprets record content).
 async function repairIndex({limit=500,after=''}={}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('Choose a bounded repair page')
  const names=(await readdir(iterations)).filter(n=>n.endsWith('.json')&&uid.test(n.slice(0,-5))&&n>after).sort().slice(0,limit)
  for(const name of names){const bytes=await readFile(join(iterations,name)),r=JSON.parse(bytes.toString('utf8'));if(name!==r.id+'.json'||r.schema!==1)throw Error('Invalid stored record');index(r,hash(bytes))}
  return {repaired:names.length,next:names.length===limit?names.at(-1):null}
 }
 function similar({model,values,limit=10}){
  const q=vector({model,values});if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw Error('Choose 1–50 matches')
  const best=[]
  // Only compare vectors made by the same embedding model and dimension.
  for(const r of db.prepare('SELECT id,run_id,at,vector FROM kiosk_iterations WHERE model=?').iterate(q.model)){
    const v=JSON.parse(r.vector);if(v.length!==q.values.length)continue
    const score=v.reduce((s,x,i)=>s+x*q.values[i],0)
    best.push({id:r.id,runId:r.run_id,at:r.at,score});best.sort((a,b)=>b.score-a.score||b.at-a.at);if(best.length>limit)best.pop()
  }
  return best
 }
 return {root,append,repairIndex,similar,close:()=>db.close()}
}


