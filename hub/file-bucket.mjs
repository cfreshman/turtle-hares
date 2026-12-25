import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {createReadStream,mkdirSync,writeFileSync,readFileSync,unlinkSync,renameSync,statSync} from 'node:fs'
import {Readable} from 'node:stream'
import {join} from 'node:path'
const digest=s=>createHash('sha256').update(s).digest('hex')
const keycheck=key=>{if(typeof key!=='string'||!key.length||key.length>1000||/[\x00-\x1f]/.test(key))throw Error('Invalid object key');return key}
export function fileBucket(dir,{maxTotalBytes=8*1024**3}={}){
 mkdirSync(dir,{recursive:true,mode:0o700})
 const data=join(dir,'objects');mkdirSync(data,{recursive:true,mode:0o700})
 const db=new DatabaseSync(join(dir,'index.sqlite'));db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS objects (key TEXT PRIMARY KEY, file TEXT NOT NULL, size INTEGER NOT NULL, metadata TEXT NOT NULL, etag TEXT NOT NULL)')
 const cols=db.prepare('PRAGMA table_info(objects)').all().map(r=>r.name)
 if(!cols.includes('pc_retained'))db.exec('ALTER TABLE objects ADD COLUMN pc_retained INTEGER NOT NULL DEFAULT 0')
 if(!cols.includes('cloud_present'))db.exec('ALTER TABLE objects ADD COLUMN cloud_present INTEGER NOT NULL DEFAULT 1')
 let archivedRead=async()=>null
 const get=key=>db.prepare('SELECT * FROM objects WHERE key=?').get(keycheck(key))
 const view=row=>row?{key:row.key,size:row.size,customMetadata:JSON.parse(row.metadata),etag:row.etag}:null
 const file=name=>{if(!/^[a-f0-9-]{101}$/.test(name))throw Error('Invalid object index');return join(data,name)}
 function discard(name){if(!name)return;try{unlinkSync(file(name))}catch(e){if(e.code!=='ENOENT')throw e}}
 async function put(key,input,{customMetadata={},onlyIf}={}){
   keycheck(key)
   const bytes=input instanceof ArrayBuffer?Buffer.from(input):ArrayBuffer.isView(input)?Buffer.from(input.buffer,input.byteOffset,input.byteLength):Buffer.from(await new Response(input).arrayBuffer())
   if(bytes.length>60_000_000)throw Error('Object too large')
   const old=get(key);const total=Number(db.prepare('SELECT coalesce(sum(CASE WHEN cloud_present=1 THEN size ELSE 0 END),0) AS n FROM objects').get().n);if(total-(old?.cloud_present?old.size:0)+bytes.length>maxTotalBytes)throw Object.assign(Error('Relay storage ceiling reached; archive older attachments on PC first.'),{status:507})
   if(onlyIf?.etagDoesNotMatch==='*'&&old)return null
   const name=digest(key)+'-'+randomUUID(),target=file(name),partial=target+'.tmp'
   const etag=digest(bytes)
   // Index changes only after a complete file has been placed; replacing keeps the old file until then.
   writeFileSync(partial,bytes,{mode:0o600,flag:'wx'})
   renameSync(partial,target)
   try{db.prepare('INSERT INTO objects(key,file,size,metadata,etag) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET file=excluded.file,size=excluded.size,metadata=excluded.metadata,etag=excluded.etag,pc_retained=0,cloud_present=1').run(key,name,bytes.length,JSON.stringify(customMetadata),etag)}
   catch(e){discard(name);throw e}
   discard(old?.file)
   return view(get(key))
 }
 async function head(key){return view(get(key))}
 async function cloudGet(key){
   const row=get(key)
   if(!row||!row.cloud_present)return null
   const path=file(row.file)
   if(statSync(path).size!==row.size)throw Error('Object size mismatch')
   return {...view(row),get body(){return Readable.toWeb(createReadStream(path))},arrayBuffer:async()=>{const b=readFileSync(path);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}}
 }
 async function read(key){
   const row=get(key);if(!row)return null
   if(row.pc_retained){
     const b=await archivedRead({...row,pcRetained:true,cloudPresent:!!row.cloud_present})
     if(b){if(digest(b)!==row.etag||b.length!==row.size)throw Error('Invalid PC object');return {...view(row),get body(){return Readable.toWeb(createReadStreamFromBuffer(b))},arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}}
     if(!row.cloud_present)throw Object.assign(Error('PC archive unavailable'),{status:503})
   }
   return cloudGet(key)
 }
 const createReadStreamFromBuffer=b=>Readable.from([b])
 const unretained=()=>db.prepare('SELECT key,etag AS hash,size FROM objects WHERE pc_retained=0 AND cloud_present=1 ORDER BY key LIMIT 32').all()
 const markRetained=(key,hash,size)=>{if(typeof key!=='string'||key.length>1000||! /^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(size))return false;return db.prepare('UPDATE objects SET pc_retained=1 WHERE key=? AND etag=? AND size=? AND cloud_present=1').run(key,hash,size).changes>0}
 const firstRetained=()=>db.prepare('SELECT * FROM objects WHERE pc_retained=1 ORDER BY size ASC LIMIT 1').get()||null
 const evictVerified=(key,hash)=>{const r=get(key);if(!r||r.etag!==hash||!r.pc_retained||!r.cloud_present)return false;const result=db.prepare('UPDATE objects SET cloud_present=0 WHERE key=? AND etag=? AND pc_retained=1 AND cloud_present=1').run(key,hash);if(!result.changes)return false;discard(r.file);return true}
 const evictBatch=()=>{let n=0;for(const r of db.prepare('SELECT key,etag FROM objects WHERE pc_retained=1 AND cloud_present=1 ORDER BY key LIMIT 32').all())if(evictVerified(r.key,r.etag))n++;return n}
 const stats=()=>db.prepare('SELECT count(*) AS objects,coalesce(sum(size),0) AS bytes,coalesce(sum(pc_retained),0) AS retained,coalesce(sum(CASE WHEN pc_retained=1 THEN size ELSE 0 END),0) AS retainedBytes,coalesce(sum(CASE WHEN cloud_present=1 THEN size ELSE 0 END),0) AS cloudBytes FROM objects').get()
 async function remove(keys){
   for(const key of Array.isArray(keys)?keys:[keys]){const row=get(key);if(row){db.prepare('DELETE FROM objects WHERE key=?').run(key);discard(row.file)}}
 }
 async function deleteIfDigest(key,digest){const row=get(key);if(!row||row.etag!==digest)return false;db.prepare('DELETE FROM objects WHERE key=? AND etag=?').run(key,digest);discard(row.file);return true}
 async function list({prefix='',limit=500,cursor}={}){
   if(typeof prefix!=='string'||prefix.length>1000||!Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('Invalid list')
   const after=cursor?Buffer.from(cursor,'base64url').toString('utf8'):''
   const rows=db.prepare('SELECT * FROM objects WHERE substr(key,1,?)=? AND key>? ORDER BY key LIMIT ?').all(prefix.length,prefix,after,limit+1)
   const truncated=rows.length>limit,objects=rows.slice(0,limit).map(view)
   return {objects,truncated,...(truncated?{cursor:Buffer.from(objects.at(-1).key).toString('base64url')}:{})}
 }
 return {put,head,get:read,cloudGet,delete:remove,deleteIfDigest,list,unretained,markRetained,firstRetained,stats,evictVerified,evictBatch,setArchivedRead:fn=>{archivedRead=fn},close:()=>db.close()}
}

