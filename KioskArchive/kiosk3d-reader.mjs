import {createHash,randomUUID} from 'node:crypto';
import {open,stat,readdir,readFile,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {join,resolve} from 'node:path';

export const validKiosk3DId=id=>typeof id==='string'&&/^(first-object|run-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id);
export const validHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const defaultKiosk3DArchive=()=>resolve(process.env.TH_KIOSK3D_ARCHIVE_ROOT||'E:/turtle-hares/kiosk3d-archive');
const textDecoder=new TextDecoder('utf-8',{fatal:true});
const cache=new Map();
const zero=b=>b.every(x=>x===0);
const decode=b=>textDecoder.decode(b);
const field=b=>decode(b.subarray(0,b.indexOf(0)>=0?b.indexOf(0):b.length));
function numberField(b){
 if(b[0]&128){let value=BigInt(b[0]&0x7f);for(const c of b.subarray(1))value=(value<<8n)|BigInt(c);if(value>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Tar size exceeds numeric range.');return Number(value)}
 const s=field(b).trim();if(!/^[0-7]+$/.test(s))throw Error('Invalid tar numeric field.');const n=Number.parseInt(s,8);if(!Number.isSafeInteger(n))throw Error('Invalid tar size.');return n;
}
function safeName(name){
 return typeof name==='string'&&name.length>0&&!name.startsWith('/')&&!/[\\:\x00-\x1f\x7f]/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
}
function validateHeader(header){
 const expected=numberField(header.subarray(148,156));let actual=0;for(let i=0;i<header.length;i++)actual+=i>=148&&i<156?32:header[i];
 if(expected!==actual)throw Error('Invalid tar header checksum.');
}
async function exactRead(handle,position,size){
 const buffer=Buffer.alloc(size);let offset=0;
 while(offset<size){const {bytesRead}=await handle.read(buffer,offset,size-offset,position+offset);if(!bytesRead)throw Error('Truncated archive.');offset+=bytesRead;}
 return buffer;
}
async function hashRegion(handle,start,size){
 const h=createHash('sha256'),buffer=Buffer.alloc(Math.min(256*1024,Math.max(1,size)));let offset=0;
 while(offset<size){const wanted=Math.min(buffer.length,size-offset),{bytesRead}=await handle.read(buffer,0,wanted,start+offset);if(!bytesRead)throw Error('Truncated archive member.');h.update(buffer.subarray(0,bytesRead));offset+=bytesRead}
 return h.digest('hex');
}
async function zeroPadding(handle,position,size){
 const buffer=Buffer.alloc(256*1024);let next=position;
 while(next<size){const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,size-next),next);if(!bytesRead||!zero(buffer.subarray(0,bytesRead)))throw Error('Unexpected archive data after terminator.');next+=bytesRead}
}
function paxFields(bytes){
 const fields=Object.create(null);let offset=0;
 while(offset<bytes.length){
  const blank=bytes.indexOf(32,offset);if(blank<0)throw Error('Invalid PAX record.');const lenStr=bytes.toString('ascii',offset,blank);if(!/^\d+$/.test(lenStr))throw Error('Invalid PAX record length.');
  const len=Number(lenStr),end=offset+len;if(!Number.isSafeInteger(len)||end>bytes.length||end<=blank+2||bytes[end-1]!==10)throw Error('Malformed PAX metadata.');
  const body=decode(bytes.subarray(blank+1,end-1)),equals=body.indexOf('=');if(equals<1)throw Error('Invalid PAX field.');
  const key=body.slice(0,equals);if(Object.hasOwn(fields,key)||key==='linkpath'||/^GNU\.sparse|^SCHILY\.realsize/.test(key))throw Error('Unsupported PAX member.');
  fields[key]=body.slice(equals+1);offset=end;
 }
 return fields;
}
async function indexTar(handle,size){
 let offset=0,pax=null,ended=false;const files=new Map(),folded=new Set();
 while(offset+512<=size){
  const header=await exactRead(handle,offset,512);if(zero(header)){if(pax||offset+1024>size)throw Error('Incomplete archive terminator.');await zeroPadding(handle,offset,size);ended=true;break}
  validateHeader(header);
  const type=header[156]===0?'0':String.fromCharCode(header[156]);
  const rawSize=numberField(header.subarray(124,136));let n=rawSize;
  const memberStart=offset+512;
  if(type==='x'){
   if(pax||memberStart+n>size)throw Error('Invalid PAX extension.');
   pax=paxFields(await exactRead(handle,memberStart,n));offset=memberStart+Math.ceil(n/512)*512;continue;
  }
  if(type!=='0')throw Error('Only completed regular archive files are supported.');
  const prefix=field(header.subarray(345,500)),rawName=field(header.subarray(0,100));
  const name=pax?.path??(prefix?prefix+'/'+rawName:rawName);
  if(pax?.size!==undefined){if(!/^\d+$/.test(pax.size))throw Error('Invalid PAX size.');n=Number(pax.size)}
  pax=null;
  if(!Number.isSafeInteger(n)||n<0||memberStart+n>size||!safeName(name)||folded.has(name.toLowerCase()))throw Error('Invalid or duplicate archive member.');
  folded.add(name.toLowerCase());files.set(name,{name,offset:memberStart,bytes:n});
  offset=memberStart+Math.ceil(n/512)*512;
 }
 if(!ended||!files.size)throw Error('Incomplete tar archive.');
 return files;
}
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const mimeOf=name=>name.endsWith('.glb')?'model/gltf-binary':name.endsWith('.png')?'image/png':name.endsWith('.jpg')||name.endsWith('.jpeg')?'image/jpeg':name.endsWith('.mp4')?'video/mp4':name.endsWith('.json')?'application/json':name.endsWith('.txt')?'text/plain; charset=utf-8':'application/octet-stream';
const statKey=s=>[s.size,s.mtimeMs,s.ino].join('/');
export async function inspectKiosk3DTar(file,id,{expectedSha256}={}){
 if(!validKiosk3DId(id))throw Error('Invalid completed archive ID.');
 const info=await stat(file);if(!info.isFile())throw Error('Archive file not found.');
 const key=statKey(info),cached=cache.get(file);
 if(cached?.key===key&&cached.record.id===id){if(expectedSha256&&cached.record.archive.sha256!==expectedSha256)throw Error('Archive digest mismatch.');return cached}
 const handle=await open(file,'r');
 try{
  const stable=await handle.stat();if(statKey(stable)!==key)throw Error('Archive changed during read.');
  const indexed=await indexTar(handle,stable.size);
  const member=name=>{const f=indexed.get(name);if(!f)throw Error('Missing completed archive member: '+name);return f}
  const bytes=async name=>{const f=member(name);return exactRead(handle,f.offset,f.bytes)};
  const manifestBytes=await bytes('archive-manifest.json'),manifest=JSON.parse(decode(manifestBytes));
  if(manifest?.id!==id||!Array.isArray(manifest.files))throw Error('Invalid completed manifest.');
  const declared=new Map(),folded=new Set();
  for(const item of manifest.files){
   if(!safeName(item?.name)||item.name==='archive-manifest.json'||folded.has(item.name.toLowerCase())||!Number.isSafeInteger(item.bytes)||item.bytes<0||!validHash(item.sha256))throw Error('Invalid completed manifest file.');
   const f=member(item.name);if(f.bytes!==item.bytes)throw Error('Manifest size mismatch.');
   folded.add(item.name.toLowerCase());declared.set(item.name,{...f,sha256:item.sha256,mime:mimeOf(item.name)});
  }
  if(declared.size+1!==indexed.size)throw Error('Undeclared archive member.');
  for(const req of ['sculpture.glb','ming.png','prompt.txt','caption.json'])if(!declared.has(req))throw Error('Missing completed model, caption, prompt or source image.');
  for(const f of declared.values())if(await hashRegion(handle,f.offset,f.bytes)!==f.sha256)throw Error('Manifest member checksum mismatch: '+f.name);
  const glb=declared.get('sculpture.glb');if(glb.bytes<12)throw Error('Invalid GLB.');
  const glbHead=await exactRead(handle,glb.offset,12);
  if(glbHead.toString('ascii',0,4)!=='glTF'||glbHead.readUInt32LE(4)!==2||glbHead.readUInt32LE(8)!==glb.bytes)throw Error('Invalid GLB header.');
  // A published GLB must contain a real glTF JSON scene with mesh primitives,
  // not merely the correct container signature. Validate chunk boundaries.
  let at=12,document=null;
  while(at<glb.bytes){
   if(at+8>glb.bytes)throw Error('Truncated GLB chunk.');
   const chunk=await exactRead(handle,glb.offset+at,8),n=chunk.readUInt32LE(0),type=chunk.readUInt32LE(4);
   if(n%4||at+8+n>glb.bytes)throw Error('Invalid GLB chunk size.');
   if(at===12){if(type!==0x4e4f534a||!n)throw Error('Missing glTF JSON chunk.');document=JSON.parse(decode(await exactRead(handle,glb.offset+at+8,n)).trim())}
   at+=8+n;
  }
  if(at!==glb.bytes||!document||document.asset?.version!=='2.0'||!Array.isArray(document.meshes)||!document.meshes.some(mesh=>Array.isArray(mesh.primitives)&&mesh.primitives.length))throw Error('Completed GLB contains no mesh primitives.');
  const image=declared.get('ming.png'),png=Buffer.from([137,80,78,71,13,10,26,10]);
  if(image.bytes<33)throw Error('Invalid source image.');
  const pngHead=await exactRead(handle,image.offset,24);
  if(!pngHead.subarray(0,8).equals(png)||pngHead.toString('ascii',12,16)!=='IHDR'||!pngHead.readUInt32BE(16)||!pngHead.readUInt32BE(20))throw Error('Invalid source image.');
  const caption=JSON.parse(decode(await bytes('caption.json')));
  if(!nonempty(caption?.caption)||!nonempty(caption?.source))throw Error('Completed factual caption is missing.');
  const prompt=decode(await bytes('prompt.txt'));if(!nonempty(prompt))throw Error('Completed prompt is missing.');
  let idea=null,ideaMeta=null;if(declared.has('idea.txt'))idea=decode(await bytes('idea.txt'));
  if(declared.has('idea-metadata.json')){try{ideaMeta=JSON.parse(decode(await bytes('idea-metadata.json')))}catch{}}
  // Legacy archives have no producer name. New names are explicit, immutable
  // manifest data cross-checked against the SHA-declared name.txt member.
  let name=null;
  const named=Object.hasOwn(manifest,'name')||declared.has('name.txt')||!!(ideaMeta&&Object.hasOwn(ideaMeta,'name'))||Object.hasOwn(caption,'name');
  if(named){
   const n=manifest.name;
   if(typeof n!=='string'||n!==n.trim()||!n.length||!declared.has('name.txt'))throw Error('Invalid completed object name.');
   if(decode(await bytes('name.txt'))!==n+'\n')throw Error('Completed object name mismatch.');
   if(ideaMeta&&Object.hasOwn(ideaMeta,'name')&&ideaMeta.name!==n)throw Error('Completed object metadata name mismatch.');
   if(Object.hasOwn(caption,'name')&&caption.name!==n)throw Error('Completed object caption name mismatch.');
   name=n;
  }
  const archiveSha=await hashRegion(handle,0,stable.size);
  if(expectedSha256&&archiveSha!==expectedSha256)throw Error('Archive digest mismatch.');
  if(statKey(await handle.stat())!==key)throw Error('Archive changed during verification.');
  // Only return the factual caption and established provenance. Do not relabel
  // original flavor text as factual, or read any unrelated local file.
  const describe=f=>({name:f.name,bytes:f.bytes,sha256:f.sha256,mime:f.mime});
  const record={id,name,caption:caption.caption,captionSource:caption.source,prompt,idea,
   ...(nonempty(manifest.ideaModel||ideaMeta?.model)?{ideaModel:manifest.ideaModel||ideaMeta.model}:{}),
   ...(nonempty(manifest.imageModel)?{imageModel:manifest.imageModel}:{}),
   ...(nonempty(manifest.reconstruction)?{reconstruction:manifest.reconstruction}:{}),
   ...(manifest.timingsSeconds&&typeof manifest.timingsSeconds==='object'?{timingsSeconds:manifest.timingsSeconds}:{}),
   ...(manifest.at!==undefined?{at:manifest.at}:nonempty(ideaMeta?.startedUtc)?{at:ideaMeta.startedUtc}:{}),
   archive:{bytes:stable.size,sha256:archiveSha,manifestSha256:createHash('sha256').update(manifestBytes).digest('hex')},
   model:describe(glb),sourceImages:Array.from(declared.values()).filter(x=>x.name==='ming.png'||x.name==='opposite.png'||/^(?:source|primary|rear|front|opposite)[-_].*\.(?:png|jpe?g)$/i.test(x.name)).map(describe),
   files:Array.from(declared.values()).map(describe)};
  const result={key,record,indexed:declared,manifestMember:member('archive-manifest.json')};cache.set(file,result);return result;
 }finally{await handle.close()}
}
function dateValue(value){if(typeof value==='number'&&Number.isFinite(value))return value;const t=Date.parse(value);return Number.isFinite(t)?t:0}
async function atomicCurrent(root,value){
 await mkdir(root,{recursive:true});const final=join(root,'current.json'),temp=join(root,'.current-'+randomUUID());
 try{await writeFile(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',flush:true});await rename(temp,final)}
 finally{await unlink(temp).catch(()=>{})}
}
const receiptValid=value=>value&&validKiosk3DId(value.id)&&validHash(value.modelSha256)&&typeof value.observedAt==='string'&&Number.isFinite(Date.parse(value.observedAt));
export function openKiosk3DArchive(root=defaultKiosk3DArchive()){
 root=resolve(root);
 const tarFile=id=>{if(!validKiosk3DId(id))throw Error('Invalid completed archive ID.');return join(root,id,id+'-archive.tar')};
 const get=id=>inspectKiosk3DTar(tarFile(id),id);
 async function read(id){return (await get(id)).record}
 async function list({query=''}={}){
  let dirs;try{dirs=await readdir(root,{withFileTypes:true})}catch(e){if(e.code==='ENOENT')return {items:[],invalid:[]};throw e}
  const items=[],invalid=[],needle=String(query).trim().toLocaleLowerCase();
  for(const dir of dirs)if(dir.isDirectory()&&validKiosk3DId(dir.name)){
   try{const rec=await read(dir.name);if(needle&&![rec.name,rec.caption,rec.idea,rec.prompt,rec.id,rec.reconstruction].some(s=>typeof s==='string'&&s.toLocaleLowerCase().includes(needle)))continue;
    const {prompt,idea,files,...summary}=rec;items.push({...summary,fileCount:files.length})
   }catch{invalid.push(dir.name)}
  }
  items.sort((a,b)=>dateValue(b.at)-dateValue(a.at)||a.id.localeCompare(b.id));return {items,invalid};
 }
 async function artifact(id,name){
  const verified=await get(id);if(!safeName(name))throw Error('Invalid archive file name.');
  const f=name==='archive-manifest.json'?{...verified.manifestMember,sha256:verified.record.archive.manifestSha256,mime:'application/json'}:verified.indexed.get(name);if(!f)throw Error('Archive member is not declared.');
  const tar=tarFile(id),handle=await open(tar,'r');
  try{if(statKey(await handle.stat())!==verified.key||await hashRegion(handle,f.offset,f.bytes)!==f.sha256)throw Error('Archive member changed.')}finally{await handle.close()}
  return {name:f.name,bytes:f.bytes,sha256:f.sha256,mime:f.mime,stream:()=>f.bytes?createReadStream(tar,{start:f.offset,end:f.offset+f.bytes-1}):Readable.from([])};
 }
 async function download(id){const {record}=await get(id);return {name:id+'-archive.tar',bytes:record.archive.bytes,sha256:record.archive.sha256,mime:'application/x-tar',stream:()=>createReadStream(tarFile(id))}}
 async function readCurrent(){
  let current;try{current=JSON.parse(await readFile(join(root,'current.json'),'utf8'))}catch{return {current:null,available:false}}
  if(!receiptValid(current))return {current:null,available:false};
  try{const record=await read(current.id);if(record.model.sha256===current.modelSha256)return {current,available:true,record}}catch{}
  return {current,available:false};
 }
 async function recordCurrent(value){
  if(!value||Object.keys(value).length!==2||!validKiosk3DId(value.id)||!validHash(value.modelSha256))throw Error('Invalid current display receipt.');
  // Actual display acknowledgement may precede archive upload. Store the
  // identity now so the consumer cannot show a superseded older model.
  const observedAt=new Date().toISOString(),current={id:value.id,modelSha256:value.modelSha256,observedAt,provenance:'viewer-ack'};
  // If matching run already exists but has a different model hash, reject
  // rather than overwrite the confirmed identity with an invalid receipt.
  try{const rec=await read(value.id);if(rec.model.sha256!==value.modelSha256)throw Object.assign(Error('Display model hash mismatch.'),{mismatch:true})}catch(e){if(e.mismatch)throw e}
  await atomicCurrent(root,current);
  const state=await readCurrent();return {ok:true,id:value.id,modelSha256:value.modelSha256,archived:state.available};
 }
 return {root,list,read,artifact,download,readCurrent,recordCurrent};
}
export const readCurrentKiosk3D=(root)=>openKiosk3DArchive(root).readCurrent();
export const readKiosk3DArtifact=(root,id,name)=>openKiosk3DArchive(root).artifact(id,name);
