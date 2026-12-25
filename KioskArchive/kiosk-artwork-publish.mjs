import {mkdir,lstat,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {defaultArchive} from './kiosk-archive.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const hash=v=>createHash('sha256').update(v).digest('hex');
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const label=v=>typeof v==='string'&&v.trim()&&v.length<=120&&!/[\x00-\x1f\x7f]/.test(v);
const secret=/(?:\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[A-Za-z0-9_-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._-]{12,}|(?:api[_-]?key|password|token)\s*[:=]\s*["']?[^\s"'\;]{8,})/i;
const maxSource=131072;
export async function artworkInstructions(){return (await readFile(new URL('../Kiosk/Gallery/agent-artwork-instructions.txt',import.meta.url),'utf8')).trim()}
export async function openArtworkPublisher(root=defaultArchive){
 if(typeof root!=='string'||!root)throw Error('Kiosk archive location unavailable.');
 root=resolve(root);await mkdir(root,{recursive:true});const st=await lstat(root);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe Kiosk archive root.');
 const file=join(root,'agent-publish.sqlite');
 try{const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink())throw Error('Unsafe publish store.')}catch(e){if(e.code!=='ENOENT')throw e}
 const db=new DatabaseSync(file);db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS artworks(id TEXT PRIMARY KEY, source TEXT NOT NULL, source_sha TEXT NOT NULL, agent TEXT NOT NULL, model TEXT NOT NULL, job TEXT NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL, displayed_at TEXT, image_sha TEXT, reason TEXT, record_sha TEXT); CREATE INDEX IF NOT EXISTS artwork_pending ON artworks(state,created,id)");
 const get=id=>db.prepare('SELECT * FROM artworks WHERE id=?').get(id);
 const brief=r=>r&&({id:r.id,sourceSha256:r.source_sha,state:r.state,displayedAt:r.displayed_at||undefined,imageSha256:r.image_sha||undefined,archived:!!r.record_sha,reason:r.reason||undefined});
 function enqueue({id,source,agent,model,job},active){
  if(!uuid(id)||!uuid(job)||!label(agent)||!label(model)||typeof source!=='string'||Buffer.byteLength(source,'utf8')>maxSource||!source.startsWith('<svg')||!source.endsWith('</svg>')||secret.test(source))throw Error('Provide the original self-contained SVG and stable artwork UUID within the renderer limit.');
  if(typeof active!=='function'||!active())throw Error('Current artwork assignment closed.');
  const digest=hash(source);
  db.prepare("INSERT OR IGNORE INTO artworks(id,source,source_sha,agent,model,job,created,state) VALUES(?,?,?,?,?,?,?,'pending')").run(id,source,digest,agent,model,job,Date.now());
  const r=get(id);if(!r||r.source_sha!==digest||r.job!==job||r.agent!==agent||r.model!==model)throw Error('Artwork ID already belongs to another source or assignment.');
  return brief(r)
 }
 function pending(){
  const r=db.prepare("SELECT * FROM artworks WHERE state='pending' ORDER BY created,id LIMIT 1").get();
  return r?{id:r.id,source:r.source,sourceSha256:r.source_sha,agent:r.agent,model:r.model,createdAt:new Date(r.created).toISOString()}:null
 }
 function ack(v){
  if(!v||!uuid(v.id)||!sha(v.sourceSha256)||!['displayed','rejected'].includes(v.status))throw Error('Invalid artwork acknowledgement.');
  const r=get(v.id);if(!r||r.source_sha!==v.sourceSha256)throw Error('Artwork digest mismatch.');
  const shown=v.status==='displayed'?v.displayedAt:null, image=v.status==='displayed'?v.imageSha256:null,reason=v.status==='rejected'?v.reason:null;
  if(v.status==='displayed'&&(!sha(image)||typeof shown!=='string'||!Number.isFinite(Date.parse(shown))||Date.parse(shown)<r.created-120000||Date.parse(shown)>Date.now()+120000))throw Error('Invalid displayed receipt.');
  if(v.status==='rejected'&&!['invalid-svg','render-failed','archive-spool-unavailable'].includes(reason))throw Error('Invalid rejection reason.');
  if(r.image_sha&&image&&r.image_sha!==image)throw Error('Artwork image receipt mismatch.');
  if(r.state!=='pending'){if(r.state!==v.status||r.displayed_at!==shown||r.image_sha!==image||r.reason!==reason)throw Error('Conflicting acknowledgement.');return brief(r)}
  db.prepare('UPDATE artworks SET state=?,displayed_at=?,image_sha=coalesce(?,image_sha),reason=? WHERE id=? AND state=?').run(v.status,shown,image,reason,v.id,'pending');return brief(get(v.id))
 }
 function verifyArtwork({id,sourceSha256,imageSha256}){
  const r=get(id);return !!(r&&r.state!=='rejected'&&r.source_sha===sourceSha256&&(!r.image_sha||!imageSha256||r.image_sha===imageSha256))
 }
 function archived(id,imageSha256,recordSha){
  const r=get(id);if(!r||r.state==='rejected'||!sha(imageSha256)||!sha(recordSha)||r.image_sha&&r.image_sha!==imageSha256||r.record_sha&&r.record_sha!==recordSha)throw Error('Artwork archive receipt mismatch.');
  db.prepare('UPDATE artworks SET image_sha=?,record_sha=? WHERE id=?').run(imageSha256,recordSha,id)
 }
 return {enqueue,pending,ack,verifyArtwork,archived,status:id=>brief(get(id)),close:()=>db.close()}
}
export async function publishArtwork(input,{active,signal,root,waitMs=15000}={}){
 const p=await openArtworkPublisher(root);
 try{
  let record=p.enqueue(input,active),end=Date.now()+waitMs;
  while(record.state==='pending'&&Date.now()<end&&!signal?.aborted&&active()){await delay(500,undefined,{signal});record=p.status(input.id)}
  return {...record,note:record.state==='displayed'?'Kiosk confirmed actual display.':record.state==='rejected'?'Kiosk rejected the artwork; revise the original SVG.':'Queued for the paired Kiosk; display not yet confirmed. Reuse this artwork UUID to check.'}
 }finally{p.close()}
}
export async function handleArtworkRoute(req,reply,{root}={}){
 if(req.method==='GET'&&req.url==='/kiosk_artwork_pending'){
  const p=await openArtworkPublisher(root);try{reply(200,{artwork:p.pending()})}finally{p.close()}return true
 }
 if(req.method==='POST'&&req.url==='/kiosk_artwork_ack'){
  try{
   const size=Number(req.headers['content-length']);if(!Number.isSafeInteger(size)||size<1||size>2048||req.headers['content-type']!=='application/json')throw Error();
   const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>size)throw Error();chunks.push(c)}if(n!==size)throw Error();
   const p=await openArtworkPublisher(root);try{reply(200,p.ack(JSON.parse(Buffer.concat(chunks).toString('utf8'))))}finally{p.close()}
  }catch{reply(422,{error:'Invalid artwork acknowledgement'})}return true
 }
 return false
}
