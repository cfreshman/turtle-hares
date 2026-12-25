// Settings telemetry: no prompts, replies, tokens/keys, or individual job IDs leave the PC.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,statSync,statfsSync} from 'node:fs'
import {join} from 'node:path'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {localAgentName} from './models.mjs'
const day=86400000, ranges=[1,7,30]
const n=v=>Number.isSafeInteger(v)&&v>=0?v:null
const dollars=v=>Number.isFinite(v)&&v>0&&v<1e6?v:null
const name=v=>typeof v==='string'&&/^[\p{L}\p{N} _./+·:—–-]{1,64}$/u.test(v)&&!/(?:[a-z0-9_-]{32,}|sk-|bearer|github_pat_|gh[pousr]_)/i.test(v)?v:null
const iso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v)&&Number.isFinite(Date.parse(v))?v:null
const code=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)
function safe(fn){return Promise.resolve().then(fn).catch(()=>null)}
function table(db,name){return !!db.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get('table',name)}
function readonly(path,fn){const db=new DatabaseSync(path,{readOnly:true});try{return fn(db)}finally{db.close()}}

// An admitted Pi turn may serve several steering jobs. Record once using the delivery
// job id as idempotency key, independently of the encrypted transcript. Positive values
// only are counted until Pi exposes reliable zero-cost/zero-token coverage.
export function recordPiUsage(db,{device,request,agent,usage,at=Date.now()}){
 if(typeof device!=='string'||!device||!code(request)||!name(agent)||n(at)===null)return false
 const output=n(usage?.output),cost=dollars(usage?.cost),input=n(usage?.input),total=n(usage?.totalTokens)
 // A zero-filled SDK result can mean no reported usage; do not call it free.
 const known=total>0||output>0||input>0
 db.exec('CREATE TABLE IF NOT EXISTS settings_pi_usage(device TEXT NOT NULL,request TEXT NOT NULL,agent TEXT NOT NULL,at INTEGER NOT NULL,output INTEGER,cost REAL,PRIMARY KEY(device,request))')
 return db.prepare('INSERT OR IGNORE INTO settings_pi_usage VALUES(?,?,?,?,?,?)').run(device,request,agent,at,known?output:null,cost).changes===1
}

const kinds=['local','api','codex','other']
function labels(row){
 if(row.type==='local')return {kind:'local',agent:row.model?localAgentName(name(row.model)||'Local'):'Local model'}
 const actor=name(row.actor)
 if(row.kind==='pi'||row.api===1)return {kind:'api',agent:actor||name(row.model)||'API agent'}
 if(row.type==='controller'&&actor)return {kind:'codex',agent:actor}
 if(row.type==='cloud')return {kind:'other',agent:actor||'Cloud routing'}
 if(row.type==='agent')return {kind:'other',agent:actor||name(row.model)||'Computer / tool'}
 return {kind:'other',agent:actor||name(row.model)||'Other'}
}
function summarize(rows,piRows){
 const result={}
 for(const d of ranges){
  const map=new Map()
  const item=(kind,agent)=>{
   agent=name(agent)||'Other'
   const key=kind+'\0'+agent
   if(!map.has(key))map.set(key,{kind,agent,jobs:0,output:0,tokenJobs:0,cost:0,costRuns:0})
   return map.get(key)
  }
  for(const r of rows||[]){
   if(r.days!==d)continue
   const {kind,agent}=labels(r),x=item(kind,agent)
   x.jobs+=n(r.jobs)||0
   if(kind==='local'){x.output+=n(r.output)||0;x.tokenJobs+=n(r.tokenJobs)||0}
  }
  for(const r of piRows||[]){
   if(r.days!==d)continue
   const x=item('api',r.agent)
   x.output+=n(r.output)||0;x.tokenJobs+=n(r.tokenJobs)||0
   x.cost+=dollars(r.cost)||0;x.costRuns+=n(r.costRuns)||0
  }
  // Preserve all totals if an unusually large roster exceeds the bounded reply.
  const sorted=[...map.values()].sort((a,b)=>b.jobs-a.jobs||b.cost-a.cost||b.output-a.output||a.agent.localeCompare(b.agent))
  const visible=sorted.slice(0,16),other=new Map()
  for(const r of sorted.slice(16)){
   if(!other.has(r.kind))other.set(r.kind,{kind:r.kind,agent:'Other '+r.kind,jobs:0,output:0,tokenJobs:0,cost:0,costRuns:0})
   const x=other.get(r.kind)
   for(const k of ['jobs','output','tokenJobs','cost','costRuns'])x[k]+=r[k]
  }
  result[d]=[...visible,...other.values()]
 }
 return result
}
export function jobRows(db,now){
 // Fixed SQL: select only numeric usage metadata and model/actor labels.
 // One materialized scan (not three passes over large message-shaped job JSON).
 const sql=`WITH source AS MATERIALIZED (
 SELECT modified,
 json_extract(data,'$.type') AS type,
 json_extract(data,'$.status') AS status,
 json_extract(data,'$.model') AS model,
 coalesce(json_extract(data,'$.desktop.worker.actor'),json_extract(data,'$.desktop.actor'),json_extract(data,'$.name')) AS actor,
 json_extract(data,'$.desktop.worker.kind') AS kind,
 json_extract(data,'$.desktop.apiAgent') AS api,
 coalesce(json_extract(data,'$.workerUsage.output'),json_extract(data,'$.stats.tokens')) AS output
 FROM jobs WHERE modified BETWEEN ? AND ?
 ),
 windows(days) AS (VALUES(1),(7),(30))
 SELECT days,type,model,actor,kind,api,count(*) AS jobs,
 sum(CASE WHEN type='local' AND typeof(output)='integer' AND output>=0 THEN output ELSE 0 END) AS output,
 sum(CASE WHEN type='local' AND typeof(output)='integer' AND output>=0 THEN 1 ELSE 0 END) AS tokenJobs
 FROM source,windows WHERE modified>?-days*86400000
 AND status IN ('answered','completed','failed','cancelled','interrupted')
 GROUP BY days,type,model,actor,kind,api`
 return db.prepare(sql).all(now-30*day,now,now)
}
export function piRows(db,device,now){
 if(!table(db,'settings_pi_usage'))return []
 return db.prepare(`WITH windows(days) AS (VALUES(1),(7),(30))
 SELECT days,agent,coalesce(sum(output),0) AS output,count(output) AS tokenJobs,
 coalesce(sum(cost),0) AS cost,count(cost) AS costRuns
 FROM settings_pi_usage,windows WHERE device=? AND at<=? AND at>?-days*86400000 GROUP BY days,agent`).all(device,now,now)
}
function nightly(root){
 try{
  const path=join(root,'nightly-functional.json')
  if(statSync(path).size>1024*1024)return null
  const o=JSON.parse(readFileSync(path,'utf8'))
  if(!['running','passed','failed','interrupted'].includes(o.state)||!iso(o.started)||!Array.isArray(o.cases))return null
  const counts={passed:0,failed:0,interrupted:0,other:0}
  for(const c of o.cases.slice(0,1000)){const k=Object.hasOwn(counts,c?.status)?c.status:'other';counts[k]++}
  return {state:o.state,at:iso(o.ended)||o.started,...counts}
 }catch{return null}
}
function storage(db,device,root,archiveRoot){
 const get=sql=>{try{return n(db.prepare(sql).get(device)?.n)}catch{return null}}
 const archive={dictations:get("SELECT count(*) AS n FROM recording_files WHERE device=? AND kind='dictation'"),pending:get('SELECT count(*) AS n FROM recording_archive_pending WHERE device=?')}
 try{const s=statfsSync(archiveRoot);archive.free=Number(s.bavail)*Number(s.bsize);archive.capacity=Number(s.blocks)*Number(s.bsize)}catch{}
 // Indexed counts do not claim contents verified, and free space does not imply cloud cleanup.
 return archive
}
export function readStored({root,device,archiveRoot,now}){
 let rows=null,api=null,archive=null
 try{rows=readonly(join(root,'coordination.sqlite'),db=>jobRows(db,now))}catch{}
 try{readonly(join(root,'phone-messages.sqlite'),db=>{api=piRows(db,device,now);archive=storage(db,device,root,archiveRoot)})}catch{}
 return {usage:{ranges:summarize(rows,api),jobHistory:rows!==null,apiHistory:api!==null&&api.some(r=>r.costRuns||r.tokenJobs),basis:'Recorded terminal jobs by last update; not a billing statement'},archive,nightly:nightly(root)}
}
function stored(args){
 return new Promise(resolve=>{
  let settled=false,worker
  const finish=x=>{if(settled)return;settled=true;clearTimeout(timer);worker?.terminate().catch(()=>{});resolve(x||null)}
  const timer=setTimeout(()=>finish(null),9000);timer.unref?.()
  try{worker=new Worker(new URL(import.meta.url),{workerData:args,execArgv:[]});worker.on('message',finish);worker.once('error',()=>finish(null));worker.once('exit',()=>finish(null))}
  catch{finish(null)}
 })
}
if(!isMainThread&&parentPort){try{parentPort.postMessage(readStored(workerData))}catch{parentPort.postMessage(null)}}

const within=(fn,ms)=>Promise.race([safe(fn),new Promise(resolve=>{const timer=setTimeout(()=>resolve(null),ms);timer.unref?.()})])
function receiverRows(report){
 if(!Array.isArray(report?.computers))return null
 return report.computers.slice(0,20).map(h=>({name:name(h.computer)||'Computer',state:h.problem?'unverified':h.online?'online':h.mode==='check'?'check-only':'offline',model:name(h.model),activity:['offered','running','stopping'].includes(h.running?.status)?h.running.status:null,version:/^\d{4}\.\d{2}\.\d{2}\.\d{1,8}$/.test(h.version||'')?h.version:null}))
}
function queueCounts(work){
 if(!work?.counts)return null
 return Object.fromEntries(['running','queued','paused','failed','needs_input','needs_controller'].map(k=>[k,n(work.counts[k])]))
}
export function createSettingsReader({root,archiveRoot,readFleet,readQueue,readModel,readNetwork,readMedia,readProviderUsage,now=Date.now}){
 let cached=null,inFlight=null
 return async ({device,realtime})=>{
  if(cached?.device===device&&now()-cached.at<45000)return {...cached.value,realtime:!!realtime}
  if(inFlight?.device===device)return inFlight.promise
  const at=now()
  const p=Promise.all([stored({root,device,archiveRoot,now:at}),within(readFleet,4500),within(readQueue,3500),within(readModel,3500),within(readNetwork,3500),within(readMedia,3500),within(readProviderUsage,8500)]).then(([saved,fleet,queue,local,net,media,providers])=>{
   const network=net?.latest&&n(net.latest.at)!==null&&['online','independent-probe-failed','turtle-hares-probe-failed','internet-unreachable-router-unmeasured','internet-unreachable','router-and-internet-unreachable'].includes(net.latest.state)?{...net.latest,stale:at-net.latest.at>60000}:null
   const value={at,realtime:!!realtime,fleet:receiverRows(fleet),queue:queueCounts(queue),model:name(local?.local),network,archive:saved?.archive??null,media:media?{objects:n(media.objects),retained:n(media.retained),retainedBytes:n(media.retainedBytes),cloudBytes:n(media.cloudBytes)}:null,nightly:saved?.nightly??null,usage:saved?.usage??null,providers:providers??null}
   // Pairing changes isolate snapshots and ensure stale work is not sent.
   cached={device,at,value};return value
  }).finally(()=>{if(inFlight?.promise===p)inFlight=null})
  inFlight={device,promise:p};return p
 }
}
export async function sendSettingsReport({id,read,keys,connected,send}){
 if(!code(id)||!connected())return
 const snapshot=await read()
 if(!snapshot||!connected())return
 const box=await keys.seal({kind:'settingsHealth',reply:id,body:'Settings health',snapshot})
 if(connected())await send(box)
}
export {summarize as summarizeUsage}


