// Called only after the existing enrolled Mac certificate pin succeeds.
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,open,statfs,stat,link,unlink} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join,resolve} from 'node:path';
import {openKiosk3DArchive,inspectKiosk3DTar,validKiosk3DId,validHash,defaultKiosk3DArchive} from './kiosk3d-reader.mjs';
export {openKiosk3DArchive,readCurrentKiosk3D,readKiosk3DArtifact,defaultKiosk3DArchive} from './kiosk3d-reader.mjs';
import {openKiosk3DSemantic} from './kiosk3d-semantic.mjs';
async function hashFile(path){const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex')}
async function currentBody(req){
 const length=Number(req.headers['content-length']);
 if(req.headers['content-type']!=='application/json'||!Number.isSafeInteger(length)||length<1||length>2048)throw Error('Invalid display receipt.');
 const chunks=[];let count=0;for await(const chunk of req){count+=chunk.length;if(count>length)throw Error('Invalid display receipt.');chunks.push(chunk)}
 if(count!==length)throw Error('Invalid display receipt.');return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function makeKiosk3DArchive(root=defaultKiosk3DArchive(),{autoIndex=false,semanticFactory=openKiosk3DSemantic}={}){
 const base=resolve(root),archive=openKiosk3DArchive(base);let active=false;
 let semantic,indexChain=Promise.resolve(),pendingAuto=false;
 const semantics=()=>semantic??=semanticFactory({root:base,archive});
 const index=options=>{const task=indexChain.then(()=>semantics().index(options));indexChain=task.catch(()=>{});return task};
 // Archive acknowledgement is independent of the local embedding worker. Serialize
 // explicit and automatic indexing, and coalesce receipts without changing any tar.
 const requestIndex=()=>{if(!autoIndex||pendingAuto)return;pendingAuto=true;queueMicrotask(()=>{pendingAuto=false;void index({limit:20}).then(result=>{if(result.failed?.length)console.warn('Kiosk 3D semantic records pending:',result.failed.length)}).catch(()=>console.warn('Kiosk 3D semantic indexing deferred'))})};
 requestIndex();
 return async function handle(req,reply,sendArtifact){
  const raw=req.url||'',split=raw.indexOf('?'),pathname=split<0?raw:raw.slice(0,split),query=new URLSearchParams(split<0?'':raw.slice(split+1));
  if(pathname!=='/kiosk3d_archive'&&!pathname.startsWith('/kiosk3d_archive/'))return false;
  if(pathname==='/kiosk3d_archive'&&req.method==='GET'){
   try{reply(200,await archive.list({query:query.get('query')||''}))}catch{reply(503,{error:'3D catalogue unavailable'})}return true;
  }
  if(pathname==='/kiosk3d_archive/semantic'){
   if(req.method!=='GET'){reply(405,{error:'Unsupported semantic operation'});return true}
   const text=query.get('query'),limit=query.has('limit')?Number(query.get('limit')):undefined;
   if(!text?.trim()||text.length>600||limit!==undefined&&(!Number.isInteger(limit)||limit<1||limit>50)){reply(400,{error:'Invalid semantic query'});return true}
   try{reply(200,await semantics().search({query:text,limit}))}catch{reply(503,{error:'Local semantic search unavailable'})}return true;
  }
  if(pathname==='/kiosk3d_archive/semantic/index'){
   if(req.method!=='POST'){reply(405,{error:'Unsupported semantic operation'});return true}
   let args;try{args=await currentBody(req);if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>k!=='limit')||args.limit!==undefined&&(!Number.isInteger(args.limit)||args.limit<1||args.limit>20))throw Error()}catch{reply(400,{error:'Invalid semantic index request'});return true}
   try{reply(200,await index(args))}catch{reply(503,{error:'Local semantic indexing unavailable'})}return true;
  }
  if(pathname==='/kiosk3d_archive/current'){
   if(req.method==='GET'){reply(200,await archive.readCurrent());return true}
   if(req.method==='POST'){
    try{reply(200,await archive.recordCurrent(await currentBody(req)))}
    catch(e){reply(e.mismatch?409:400,{error:'Invalid current display receipt'})}return true;
   }
   reply(405,{error:'Unsupported 3D archive operation'});return true;
  }
  const match=/^\/kiosk3d_archive\/([^/]+)(?:\/(file|download))?$/.exec(pathname);
  if(!match||!validKiosk3DId(match[1])){reply(400,{error:'Invalid 3D archive ID'});return true}
  const id=match[1],action=match[2];
  if(req.method==='GET'){
   try{
    if(!action){reply(200,await archive.read(id));return true}
    if(typeof sendArtifact!=='function'){reply(503,{error:'Archive download unavailable'});return true}
    const item=action==='download'?await archive.download(id):await archive.artifact(id,query.get('name'));
    await sendArtifact(item);return true;
   }catch{reply(404,{error:'Completed archive or member unavailable'});return true}
  }
  const sha=req.headers['x-archive-sha256'],size=Number(req.headers['content-length']);
  if(req.method!=='POST'||action||req.headers['content-type']!=='application/x-tar'||!validHash(sha)||!Number.isSafeInteger(size)||size<1){reply(400,{error:'Invalid 3D archive'});return true}
  if(active){reply(429,{error:'Busy; retry'});return true}
  active=true;let temp,handleFile;
  try{
   await mkdir(base,{recursive:true});const dir=join(base,id);await mkdir(dir,{recursive:true});
   const final=join(dir,id+'-archive.tar');
   try{
    const existing=await stat(final);
    if(existing.size===size&&await hashFile(final)===sha){await inspectKiosk3DTar(final,id,{expectedSha256:sha});reply(200,{ok:true,id,sha256:sha,bytes:size,existing:true});requestIndex();return true}
    reply(409,{error:'Archive ID already exists'});return true;
   }catch(e){if(e.code!=='ENOENT')throw e}
   const disk=await statfs(base);if(disk.bavail*disk.bsize<size){reply(507,{error:'Archive storage low'});return true}
   temp=join(dir,'.incoming-'+randomUUID());handleFile=await open(temp,'wx');
   let count=0;const h=createHash('sha256');
   for await(const chunk of req){count+=chunk.length;if(count>size)throw Error('Size mismatch');h.update(chunk);await handleFile.writeFile(chunk)}
   if(count!==size||h.digest('hex')!==sha)throw Error('Checksum mismatch');
   await handleFile.sync();await handleFile.close();handleFile=null;
   // Completed production archives must contain and prove the entire declared
   // model, original source image(s), factual caption, prompt and metadata.
   await inspectKiosk3DTar(temp,id,{expectedSha256:sha});
   try{await link(temp,final)}catch(e){
    if(e.code!=='EEXIST')throw e;
    const existing=await stat(final);
    if(existing.size===size&&await hashFile(final)===sha){reply(200,{ok:true,id,sha256:sha,bytes:size,existing:true});requestIndex();return true}
    reply(409,{error:'Archive ID already exists'});return true;
   }
   await unlink(temp).then(()=>{temp=null}).catch(()=>{});
   reply(200,{ok:true,id,sha256:sha,bytes:size});requestIndex();return true;
  }catch{reply(422,{error:'3D archive not committed'});return true}
  finally{if(handleFile)await handleFile.close().catch(()=>{});if(temp)await unlink(temp).catch(()=>{});active=false}
 };
}
