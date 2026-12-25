import {createHash,randomUUID} from 'node:crypto';
import {access,mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {openKiosk3DArchive,defaultKiosk3DArchive,validKiosk3DId,validHash} from './kiosk3d-reader.mjs';

export const KIOSK3D_EMBEDDING_MODEL='sentence-transformers/all-MiniLM-L6-v2@826711e54e001c83835913827a843d8dd0a1def9:onnx-mean-l2-v1';
const dimensions=384, schema=1;
const digest=text=>createHash('sha256').update(text).digest('hex');
const normalize=text=>typeof text==='string'?text.trim().replace(/\s+/g,' '):'';
const validVector=v=>Array.isArray(v)&&v.length===dimensions&&v.every(Number.isFinite)&&Math.abs(Math.sqrt(v.reduce((s,x)=>s+x*x,0))-1)<0.01;
const similarity=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function bounded(value, fallback, max){if(value===undefined)return fallback;if(!Number.isInteger(value)||value<1||value>max)throw Error('Invalid semantic limit.');return value}

// Same installed, pinned, offline 384-dimensional Kiosk embedding backend.
// Source checkout need not contain model dependencies; deployed copy does.
async function installedEmbedding(text){
 const installed=new URL('./embed-env/Scripts/python.exe',import.meta.url);
 let module;
 try{await access(installed);module=new URL('./kiosk-embedding.mjs',import.meta.url)}catch{module=new URL('../work/dot-kiosk-archive/kiosk-embedding.mjs',import.meta.url)}
 return (await import(module.href)).localEmbedding(text);
}
function split(text,max=600){
 const result=[];let remaining=normalize(text);
 while(remaining.length>max){let cut=remaining.lastIndexOf(' ',max);if(cut<max/2)cut=max;result.push(remaining.slice(0,cut));remaining=remaining.slice(cut).trim()}
 if(remaining)result.push(remaining);return result;
}
export function semanticDocument(record){
 // The idea is the complete final subject, and caption is factual. Prompt
 // first paragraph is the actual source image's requested visual description,
 // not evidence that every detail was rendered. Exclude generic image specs.
 const idea=normalize(record.idea),caption=normalize(record.caption);
 const prompt=normalize(String(record.prompt||'').split(/\r?\n\s*\r?\n/,1)[0]);
 const content=[idea&&'Subject: '+idea,caption&&'Caption: '+caption,prompt&&'Image description (requested): '+prompt].filter(Boolean).join('\n');
 return {digest:digest(content),chunks:split(content)};
}
export function openKiosk3DSemantic({root=defaultKiosk3DArchive(),archive=openKiosk3DArchive(root),embed=installedEmbedding}={}){
 const sidecar=join(root,'semantic-index-v1');
 const pathFor=(id,sha)=>{if(!validKiosk3DId(id)||!validHash(sha))throw Error('Invalid semantic identity.');return join(sidecar,id+'-'+sha+'.json')};
 async function existing(rec){
  const {digest:sourceDigest,chunks}=semanticDocument(rec);
  let entry;try{entry=JSON.parse(await readFile(pathFor(rec.id,rec.archive.manifestSha256),'utf8'))}catch{return null}
  if(entry.schema!==schema||entry.id!==rec.id||entry.manifestSha256!==rec.archive.manifestSha256||entry.sourceDigest!==sourceDigest||entry.model!==KIOSK3D_EMBEDDING_MODEL||!Array.isArray(entry.vectors)||entry.vectors.length!==chunks.length||!entry.vectors.every(validVector))return null;
  return entry;
 }
 async function vector(text){const v=await embed(text);if(v?.model!==KIOSK3D_EMBEDDING_MODEL||!validVector(v.values))throw Error('Kiosk embedding model/dimensions mismatch.');return v.values}
 async function index({limit}={}){
  const budget=bounded(limit,4,20),catalog=await archive.list(),results={indexed:0,alreadyIndexed:0,total:catalog.items.length,remaining:0,invalid:catalog.invalid,failed:[]};
  let attempted=0;
  for(const item of catalog.items){
   const record=await archive.read(item.id),doc=semanticDocument(record);
   if(await existing(record)){results.alreadyIndexed++;continue}
   if(attempted>=budget){results.remaining++;continue}
   attempted++;
   try{
    if(!doc.chunks.length)throw Error('No archive text');
    const vectors=[];for(const chunk of doc.chunks)vectors.push(await vector(chunk));
    const entry={schema,id:record.id,manifestSha256:record.archive.manifestSha256,sourceDigest:doc.digest,model:KIOSK3D_EMBEDDING_MODEL,vectors};
    await mkdir(sidecar,{recursive:true});
    const final=pathFor(record.id,record.archive.manifestSha256),tmp=join(sidecar,'.'+randomUUID()+'.tmp');
    try{await writeFile(tmp,JSON.stringify(entry)+'\n',{flag:'wx',flush:true});await rename(tmp,final)}finally{await unlink(tmp).catch(()=>{})}
    results.indexed++;
   }catch(error){results.failed.push({id:record.id,error:String(error?.message||error)});results.remaining++}
  }
  return {...results,model:KIOSK3D_EMBEDDING_MODEL,dimensions};
 }
 async function search({query,limit}={}){
  const top=bounded(limit,10,50);
  if(typeof query!=='string'||!query.trim()||query.length>600)throw Error('Search query must be 1 to 600 characters.');
  const catalog=await archive.list(),matches=[];let indexed=0,needle;
  for(const item of catalog.items){
   const record=await archive.read(item.id),entry=await existing(record);if(!entry)continue;
   needle??=await vector(query.trim());indexed++;
   const score=Math.max(...entry.vectors.map(v=>similarity(needle,v)));
   matches.push({id:record.id,score,caption:record.caption,idea:record.idea,model:record.model,at:record.at});
  }
  matches.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  return {model:KIOSK3D_EMBEDDING_MODEL,dimensions,indexed,unindexed:catalog.items.length-indexed,invalid:catalog.invalid,matches:matches.slice(0,top)};
 }
 return {index,search};
}
