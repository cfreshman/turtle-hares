import {readFile,writeFile,rename,unlink,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const accepted=new Set(['pending','firing']);
// Existing Rain transport timeout, not a speech-duration limit.
const dispatchTimeout=17000;
const validText=t=>typeof t==='string'&&t.trim()&&t.length<=220&&!/[\u0000-\u001f\u007f]/.test(t);
const pathFor=(root,id)=>join(root,'station-talk-'+id+'.json');
const validId=x=>typeof x==='string'&&uuid.test(x);
function validate(v){return v&&validId(v.id)&&validText(v.text)&&accepted.has(v.state)&&Number.isSafeInteger(v.at)&&Date.now()-v.at>=0?v:null}
async function atomic(root,target,value){
 const tmp=join(root,'station-talk-'+randomUUID()+'.tmp');
 try{await writeFile(tmp,value,{flag:'wx',mode:0o600});await rename(tmp,target)}
 finally{await unlink(tmp).catch(()=>{})}
}
async function record(root,id){try{const raw=await readFile(pathFor(root,id),'utf8');if(raw.length>2000)return null;const v=validate(JSON.parse(raw));return v?.id===id?v:null}catch{return null}}
async function records(root){
 try{const names=await readdir(root);const found=[];
  for(const n of names){const m=/^station-talk-([0-9a-f-]+)\.json$/.exec(n);if(!m||!validId(m[1]))continue;const v=await record(root,m[1]);if(v)found.push(v)}
  return found
 }catch{return []}
}
export function stationTalkProjection(root){
 let chain=Promise.resolve();
 return function project({id,text,result,phase,receiptList,observedAt}){
  if(!validId(id)||!validText(text))return Promise.resolve(false);
  const t=result?.timer;
  if(!phase&&(!t||t.id!==id||t.kind!=='speak'||!accepted.has(t.status)))return Promise.resolve(false);
  if(phase&&!['begin','accepted','failed'].includes(phase))return Promise.resolve(false);
  const work=chain.then(async()=>{
   if(phase==='begin'){
    if(Array.isArray(receiptList)&&Number.isSafeInteger(observedAt))await readStationTalk(root,receiptList,observedAt);
    const at=Date.now(),v={id,text,state:'pending',at,dispatching:true};
    await atomic(root,pathFor(root,id),JSON.stringify(v)+'\n');
    await atomic(root,join(root,'station-talk-current-id'),id+'\n');return true
   }
   const existing=await record(root,id);
   // The receiver may observe completion before the slow submit response.
   // Do not recreate a removed exact ID or overwrite another queued item.
   if(phase&&!existing)return false;
   if(phase==='failed'){
    await atomic(root,pathFor(root,id),JSON.stringify({...existing,dispatching:false,dispatchFailed:true})+'\n');return true
   }
   if(!t||t.id!==id||t.kind!=='speak'||!accepted.has(t.status)){
    if(existing)await unlink(pathFor(root,id)).catch(()=>{});return false
   }
   const v={id,text,state:t.status,at:existing?.at??Date.now(),dispatching:false};
   await atomic(root,pathFor(root,id),JSON.stringify(v)+'\n');
   if(!phase)await atomic(root,join(root,'station-talk-current-id'),id+'\n');
   return true;
  });chain=work.catch(()=>{});return work
 }
}
/** Only current submitted text, never history or speech content from receipts.
 * Actual firing takes precedence over pending; all current queued IDs are
 * returned so the visual ticker can serialize them independently. */
export async function readStationTalk(root,receipts,observedAt=Date.now()){
 if(!Array.isArray(receipts))return null;
 const visible=[],failedIds=[];
 for(const v of await records(root)){
  const r=receipts.find(x=>x.id===v.id&&x.kind==='speak');
  if(observedAt<v.at){visible.push({id:v.id,text:v.text,state:v.state,at:v.at});continue}
  if(r&&accepted.has(r.status)){
   visible.push({id:v.id,text:v.text,state:r.status,at:v.at,...(Number.isSafeInteger(r.startedAt)?{startedAt:r.startedAt}:{})});continue
  }
  if(!r&&v.dispatching===true&&Date.now()-v.at<dispatchTimeout){visible.push({id:v.id,text:v.text,state:'pending',at:v.at});continue}
  if((r&&r.status!=='fired')||(!r&&v.dispatchFailed===true))failedIds.push(v.id);
  await unlink(pathFor(root,v.id)).catch(()=>{});
 }
 visible.sort((a,b)=>(a.state==='firing'?0:1)-(b.state==='firing'?0:1)||(a.startedAt??a.at)-(b.startedAt??b.at));
 return visible.length?{...visible[0],queue:visible.slice(1),failedIds}:failedIds.length?{queue:[],failedIds}:null
}
