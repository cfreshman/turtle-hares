// Called only after the existing enrolled Mac certificate pin succeeds.
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,open,statfs,stat,link,unlink} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {join,resolve} from 'node:path'
const identifier=/^(first-object|run-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/
const shaPattern=/^[a-f0-9]{64}$/
async function hashFile(path){const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex')}
export function makeKiosk3DArchive(root){
 const base=resolve(root);let active=false
 return async function handle(req,reply){
   const match=/^\/kiosk3d_archive\/([^/]+)$/.exec(req.url||'')
   if(!match)return false
   const id=match[1],sha=req.headers['x-archive-sha256'],size=Number(req.headers['content-length'])
   if(req.method!=='POST'||req.headers['content-type']!=='application/x-tar'||!identifier.test(id)||!shaPattern.test(sha||'')||!Number.isSafeInteger(size)||size<1){reply(400,{error:'Invalid 3D archive'});return true}
   if(active){reply(429,{error:'Busy; retry'});return true}
   active=true;let temp,handle
   try{
     await mkdir(base,{recursive:true});const dir=join(base,id);await mkdir(dir,{recursive:true})
     const final=join(dir,id+'-archive.tar')
     try{const existing=await stat(final);if(existing.size===size&&await hashFile(final)===sha){reply(200,{ok:true,id,sha256:sha,bytes:size,existing:true});return true}reply(409,{error:'Archive ID already exists'});return true}catch(e){if(e.code!=='ENOENT')throw e}
     const disk=await statfs(base);if(disk.bavail*disk.bsize<size){reply(507,{error:'Archive storage low'});return true}
     temp=join(dir,'.incoming-'+randomUUID());handle=await open(temp,'wx')
     let count=0;const h=createHash('sha256')
     for await(const chunk of req){count+=chunk.length;if(count>size)throw Error('Size mismatch');h.update(chunk);await handle.writeFile(chunk)}
     if(count!==size||h.digest('hex')!==sha)throw Error('Checksum mismatch')
     await handle.sync();await handle.close();handle=null
     try{await link(temp,final)}catch(e){
       if(e.code!=='EEXIST')throw e
       const existing=await stat(final)
       if(existing.size===size&&await hashFile(final)===sha){reply(200,{ok:true,id,sha256:sha,bytes:size,existing:true});return true}
       reply(409,{error:'Archive ID already exists'});return true
     }
     // Atomically committed without overwriting an independent transfer.
     await unlink(temp).then(()=>{temp=null}).catch(()=>{})
     reply(200,{ok:true,id,sha256:sha,bytes:size});return true
   }catch(e){reply(422,{error:'3D archive not committed'});return true}
   finally{if(handle)await handle.close().catch(()=>{});if(temp)await unlink(temp).catch(()=>{});active=false}
 }
}
