import {mkdir,readFile,readdir,writeFile,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
export const WIDTH=1600,HEIGHT=900;
const here=dirname(fileURLToPath(import.meta.url));
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const validSha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const validSeed=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
export function defaultArchive(){
 if(process.env.KIOSK2_ARCHIVE)return resolve(process.env.KIOSK2_ARCHIVE);
 if(process.platform==='win32'&&existsSync('D:\\'))return 'D:\\turtle-hares\\kiosk2-archive';
 return resolve(here,'..','work','kiosk-2-archive');
}
const builtIn={title:'Architectural shoal',model:'Muse Glimmer 1.5 30B',effort:'medium',defaultSeed:41647};
function pngDimensions(b){
 const signature=Buffer.from([137,80,78,71,13,10,26,10]);
 if(!Buffer.isBuffer(b)||b.length<33||!b.subarray(0,8).equals(signature)||b.toString('ascii',12,16)!=='IHDR'||b.readUInt32BE(8)!==13)throw Error('Expected a PNG frame.');
 const width=b.readUInt32BE(16),height=b.readUInt32BE(20);
 if(!((width===WIDTH&&height===HEIGHT)||(width===1280&&height===720)))throw Error('Expected the entire 16:9 canvas frame.');
 return {width,height};
}
function sourceMeta(meta,sourceSha256){
 if(!meta||typeof meta.title!=='string'||!meta.title.trim()||typeof meta.model!=='string'||!meta.model.trim()||!validSeed(meta.defaultSeed))throw Error('Invalid artwork metadata.');
 return {sourceSha256,title:meta.title.trim(),model:meta.model.trim(),...(typeof meta.effort==='string'?{effort:meta.effort}:{}),defaultSeed:meta.defaultSeed,...(typeof meta.generatedAt==='string'?{generatedAt:meta.generatedAt}:{}),...(Number.isFinite(meta.generationMs)?{generationMs:meta.generationMs}:{})};
}
async function immutable(file,bytes){
 const b=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
 try{await writeFile(file,b,{flag:'wx'});return true;}
 catch(e){if(e.code!=='EEXIST')throw e;const old=await readFile(file);if(!old.equals(b))throw Error('Immutable archive content conflict.');return false;}
}
async function once(file,bytes){try{await writeFile(file,bytes,{flag:'wx'});return true}catch(e){if(e.code!=='EEXIST')throw e;return false}}
export async function openGallery({root=defaultArchive(),builtinFile=join(here,'artworks','architectural-shoal.js')}={}){
 root=resolve(root);const sources=join(root,'sources'),frames=join(root,'frames'),records=join(root,'records');
 for(const dir of [sources,frames,records])await mkdir(dir,{recursive:true});
 const original=await readFile(builtinFile),originalMeta=sourceMeta(builtIn,hash(original));
 async function storeSource(source,meta){
  const bytes=Buffer.isBuffer(source)?source:Buffer.from(source,'utf8');
  if(!bytes.length)throw Error('Artwork source is empty.');
  const id=hash(bytes),entry=sourceMeta(meta,id);
  await immutable(join(sources,id+'.js'),bytes);
  // Preserve the first catalogue metadata for identical source bytes.
  const metadata=join(sources,id+'.json');await once(metadata,Buffer.from(JSON.stringify(entry,null,2)+'\n'));
  return JSON.parse(await readFile(metadata,'utf8'));
 }
 async function list(){
  const items=new Map();
  for(const name of await readdir(sources)){
   if(!name.endsWith('.json')||!validSha(name.slice(0,-5)))continue;
   try{
    const id=name.slice(0,-5),entry=sourceMeta(JSON.parse(await readFile(join(sources,name),'utf8')),id);
    // Reject stale or mismatched source records without exposing unrelated files.
    if(hash(await readFile(join(sources,id+'.js')))!==id)continue;
    items.set(id,entry);
   }catch{}
  }
  // The bundled work remains the initial/default seed even after it is archived.
  items.delete(originalMeta.sourceSha256);
  const imported=Array.from(items.values()).sort((a,b)=>(b.generatedAt||'').localeCompare(a.generatedAt||'')||a.title.localeCompare(b.title));
  return imported.concat(originalMeta);
 }
 async function getSource(id){
  if(!validSha(id))return null;
  if(id===originalMeta.sourceSha256)return {entry:originalMeta,source:original};
  try{
   const entry=sourceMeta(JSON.parse(await readFile(join(sources,id+'.json'),'utf8')),id),source=await readFile(join(sources,id+'.js'));
   return hash(source)===id?{entry,source}:null;
  }catch{return null;}
 }
 async function archiveFrame({sourceSha256,seed,bytes,provenance='viewer'}){
  if(!['viewer','verified-experiment'].includes(provenance))throw Error('Invalid frame provenance.');
  if(!validSeed(seed))throw Error('Invalid seed.');
  const art=await getSource(sourceSha256);if(!art)throw Error('Artwork not found.');
  const {width,height}=pngDimensions(bytes),frameSha256=hash(bytes);
  await storeSource(art.source,art.entry);
  await immutable(join(frames,frameSha256+'.png'),bytes);
  const id=hash(JSON.stringify([sourceSha256,seed,frameSha256]));
  const recordFile=join(records,id+'.json');
  const archivedAt=new Date().toISOString();
  const record={id,sourceSha256,frameSha256,title:art.entry.title,model:art.entry.model,seed,width,height,archivedAt,provenance,...(provenance==='viewer'?{displayedAt:archivedAt}:{}),bytes:bytes.length};
  const created=await once(recordFile,Buffer.from(JSON.stringify(record,null,2)+'\n'));
  return {created,record:created?record:JSON.parse(await readFile(recordFile,'utf8'))};
 }
 return {root,list,getSource,storeSource,archiveFrame};
}
