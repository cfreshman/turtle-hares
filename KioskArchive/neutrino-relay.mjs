// A single, model-specific private reverse relay; callers already passed the archive mTLS pin.
import http from 'node:http';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {macbrokeModeFiles} from './neutrino-hibernate.mjs';
import {mingActivityFiles} from './ming-activity.mjs';
const MODEL='neutrino-2', PORT=18770, MAX_CHUNK=256*1024;
export const relayRoutes=new Set(['/neutrino_poll','/neutrino_chunk','/neutrino_management']);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
async function body(req,max=Infinity){const len=Number(req.headers['content-length']);if(!Number.isSafeInteger(len)||len<1||len>max)throw Error('Invalid envelope');let n=0;const chunks=[];for await(const chunk of req){n+=chunk.length;if(n>len||n>max)throw Error('Invalid envelope');chunks.push(chunk)}if(n!==len)throw Error('Invalid envelope');return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
function json(res,status,value){if(res.destroyed)return;res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
export function makeNeutrinoRelay({keyFile,port=PORT,clock=Date.now,managementRoot=process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'OrbitLocal')}={}){
 if(typeof keyFile!=='string'||!keyFile)throw Error('Private loopback key file required');
 let token;
 try{token=loadRelayToken(keyFile)}catch(error){
  if(error?.code!=='ENOENT')throw error;
  const next=randomBytes(48).toString('base64url');
  try{writeFileSync(keyFile,next+'\n',{mode:0o600,flag:'wx'});token=next}
  catch(e){if(e?.code!=='EEXIST')throw e;token=loadRelayToken(keyFile)}
 }
 let lastSeen=0,contextWindow=0,computeBusy=false,job=null,closed=false;
 const management=managementRoot?macbrokeModeFiles(managementRoot,clock):null;
 const ming=managementRoot?mingActivityFiles(managementRoot,clock):null;
 const hibernating=()=>{try{return management?.desired()?.enabled===true}catch{return true}};
 const modeReady=()=>{try{const mode=management?.desired();return !mode||!mode.enabled&&management.status(mode).state==='active'}catch{return false}};
 const secret=Buffer.from('Bearer '+token);
 const auth=req=>{const incoming=Buffer.from(String(req.headers.authorization||''));return incoming.length===secret.length&&timingSafeEqual(incoming,secret)};
 function state(){const fresh=clock()-lastSeen<45000&&contextWindow>0,occupied=fresh&&computeBusy,modelReady=fresh&&!computeBusy&&modeReady();return {available:!hibernating()&&(modelReady||occupied),modelReady,computeBusy:occupied,context:contextWindow,busy:!!job}}
 function finish(j,reason){if(job!==j)return;job=null;if(j.res.destroyed)return;if(reason==='error')j.res.destroy();else j.res.end()}
 const proxy=http.createServer(async(req,res)=>{
  if(!auth(req)){json(res,401,{error:'Unauthorized'});return}
  if(req.method==='GET'&&req.url==='/health'){json(res,200,state());return}
  if(req.method!=='POST'||req.url!=='/v1/chat/completions'||req.headers['content-type']?.split(';')[0]!=='application/json'){json(res,404,{error:'Not found'});return}
  if(!state().available||job){json(res,503,{error:'Mac model unavailable or busy'});return}
  try{const input=await body(req);if(input.model!==MODEL||input.stream!==true||!Array.isArray(input.messages)||!input.messages.length)throw Error('Invalid local model request');
   // Another request may have claimed the single engine while this body was read.
   // This is transient availability, not a malformed provider request.
   if(job||!state().available){json(res,503,{error:'Mac model unavailable or busy'});return}
   const j={id:randomUUID(),input,res,worker:null,seq:0,lastAt:clock()};job=j;
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive'});res.flushHeaders();
   res.once('close',()=>{if(job===j)job=null});
  }catch{if(!res.headersSent)json(res,400,{error:'Invalid local model request'})}
 });
 proxy.requestTimeout=0;proxy.headersTimeout=10000;proxy.keepAliveTimeout=1000;
 proxy.on('error',()=>{closed=true;if(job)finish(job,'error')});
 proxy.listen(port,'127.0.0.1');
 const pulse=setInterval(()=>{if(!job)return;if(clock()-job.lastAt>90000){finish(job,'error');return}if(!job.res.destroyed&&!job.res.writableNeedDrain)job.res.write(': host-link heartbeat\n\n')},15000);pulse.unref();
 async function handle(req,res){
  if(!relayRoutes.has(req.url))return false;
  if(req.method!=='POST'||req.headers['content-type']!=='application/json'){json(res,404,{error:'Not found'});return true}
  try{
   if(closed){json(res,503,{error:'Relay unavailable'});return true}
   const v=await body(req,req.url==='/neutrino_management'?2048:MAX_CHUNK*2);
   if(req.url==='/neutrino_management'){
    if(!management||!uuid(v.worker)||Object.keys(v).some(k=>!['worker','ack','ming'].includes(k)))throw Error('Invalid management envelope');
    const mode=management.heartbeat(v.ack);
    if(ming&&Object.hasOwn(v,'ming'))try{ming.record(v.ming)}catch{}
    json(res,200,mode);return true;
   }
   if(req.url==='/neutrino_poll'){
    if(v.model!==MODEL||!uuid(v.worker)||!Number.isSafeInteger(v.context)||v.context<8192||v.context>131072)throw Error('Invalid Mac status');
    if(Object.hasOwn(v,'waitingForCompute')&&typeof v.waitingForCompute!=='boolean')throw Error('Invalid Mac compute status');
    lastSeen=clock();contextWindow=v.context;computeBusy=v.waitingForCompute===true;
    // A pinned live Mac relay may claim a request while its shared compute slot is occupied.
    // It heartbeats during the wait and only starts native inference after owning that slot.
    if(hibernating()||(!computeBusy&&!modeReady())){json(res,200,{job:null});return true;}
    if(job&&!job.worker){job.worker=v.worker;job.lastAt=clock()}
    const assigned=job&&job.worker===v.worker&&job.seq===0?{id:job.id,body:job.input}:null;
    json(res,200,{job:assigned});return true;
   }
   if(!uuid(v.id)||!uuid(v.worker)||!Number.isSafeInteger(v.seq)||typeof v.kind!=='string')throw Error('Invalid Mac stream');
   const j=job;if(!j||j.id!==v.id||j.worker!==v.worker){json(res,410,{error:'Request closed'});return true}
   if(v.seq!==j.seq){json(res,409,{error:'Unexpected stream sequence'});return true}
   j.lastAt=lastSeen=clock();
   if(v.kind==='heartbeat'){json(res,200,{next:j.seq});return true}
   if(v.kind==='chunk'){
    if(typeof v.data!=='string'||v.data.length>Math.ceil(MAX_CHUNK*4/3)+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(v.data))throw Error('Invalid chunk');
    const bytes=Buffer.from(v.data,'base64');if(!bytes.length||bytes.length>MAX_CHUNK||j.res.destroyed)throw Error('Invalid chunk');
    j.seq++;j.res.write(bytes);json(res,200,{next:j.seq});return true;
   }
   if(v.kind==='done'||v.kind==='error'){j.seq++;json(res,200,{next:j.seq});finish(j,v.kind);return true}
   throw Error('Invalid stream type');
  }catch{json(res,422,{error:'Invalid Mac relay envelope'});return true}
 }
 return {handle,state,address:()=>proxy.address(),close(){closed=true;clearInterval(pulse);if(job)finish(job,'error');proxy.close()}};
}
export function loadRelayToken(keyFile){const key=readFileSync(keyFile,'utf8').trim();if(!/^[A-Za-z0-9_-]{64}$/.test(key))throw Error('Private Mac model relay unavailable');return key}

