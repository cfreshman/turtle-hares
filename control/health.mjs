import {machine as thMachineConfig} from "../config/machines.mjs"
// Read-only status for the local operator. Never load a task with read_local_task:
// reading one that way can acknowledge a phone handoff. No model calls or retries.
import {DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {fleet as remoteFleet} from './fleet.mjs'

const origin=(thMachineConfig.hubOrigin)
const endpoint='http://127.0.0.1:3210/api/'
// These windows label observations only. They never trigger retries, release
// claims or decide whether work actually stalled.
const quietSeconds=120,oldSeconds=3600
const root=()=>join(process.env.LOCALAPPDATA||'', 'OrbitLocal')
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s)?s:undefined
const label=s=>typeof s==='string'&&/^[\p{L}\p{N}_ .:@+-]{1,64}$/u.test(s)&&!/(?:sk-|gh[pousr]_|github_pat_|bearer |[a-z0-9_-]{36,})/i.test(s)?s:undefined
const version=s=>typeof s==='string'&&/^\d{4}\.\d{2}\.\d{2}\.\d{1,8}$/.test(s)?s:undefined
const number=v=>Number.isSafeInteger(v)&&v>=0?v:0
const age=(now,at)=>number(at)?Math.max(0,Math.floor((now-at)/1000)):undefined
const settle=fn=>Promise.resolve().then(fn).catch(()=>null)
const known=(v,allowed)=>allowed.includes(v)?v:undefined

// The live controller's normal connect() helper can start an absent service.
// A diagnostic should observe that absence instead.
export function healthBridge(request=fetch){
 let ping
 return async (op,args={})=>{
   if(!['work_status','desktop_link_status','worker_chats'].includes(op))throw Error('Unknown health probe.')
   ping??=request(endpoint+'ping',{signal:AbortSignal.timeout(2400),redirect:'error'}).then(r=>r.json())
   const {key,app}=await ping
   if(!key||app!=='orbit-local-v1')throw Error('Bridge unavailable.')
   const result=await request(endpoint+'bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},
     body:JSON.stringify({...args,op}),redirect:'error',signal:AbortSignal.timeout(15000)})
   if(!result.ok)throw Error('Probe failed.')
   return result.json()
 }
}
async function relayAccess(path){
 const pc=await loadDesk(path)
 if(!pc)throw Error('No PC identity.')
 const post=link(origin)
 return {pc,desk:(name,data)=>post(name,data,pc.token,AbortSignal.timeout(8000))}
}
async function liveVersion(){
 const r=await fetch((thMachineConfig.hubOrigin+"/receiver.json"),{signal:AbortSignal.timeout(6000),redirect:'error',cache:'no-store'})
 if(!r.ok)return
 const manifest=await r.json()
 return manifest.product==='turtle-hares-receiver'?version(manifest.version):undefined
}
function select(path,name,fn){
 const db=new DatabaseSync(join(path,name),{readOnly:true})
 try{return fn(db)}finally{db.close()}
}

// Only the active, matching pairing is eligible. Neither source identifiers nor
// public keys are returned. A disconnected snapshot can show saved queue data
// but must not point to a potentially replaced phone's outstanding requests.
export function ledger(path,relay,now){
 let current
 try{current=select(path,'phone-messages.sqlite',db=>{
   const p=db.prepare("SELECT code,pk FROM pairing WHERE id=1 AND state='active'").get()
   if(!p)return {state:relay?.paired?'mismatch':'unpaired'}
   if(!relay)return {state:'unverified'}
   if(!relay.paired||p.code!==relay.code||p.pk!==relay.pk)return {state:'mismatch'}
   const outbox=db.prepare('SELECT count(*) AS n FROM outgoing WHERE device=? AND seq IS NULL').get(p.code).n
   return {state:'paired',outbox,device:p.code}
 })}catch{current={state:'unknown'}}
 const {device,...phone}=current
 return select(path,'coordination.sqlite',db=>{
   const truncated=db.prepare("SELECT id FROM jobs WHERE json_extract(data,'$.type')='local' AND json_extract(data,'$.status')='completed' AND json_extract(data,'$.stats.limited')=1 AND json_extract(data,'$.phone') IS NULL AND json_extract(data,'$.sourceRequest') IS NULL ORDER BY modified DESC").all()
   const saved=db.prepare("SELECT json_extract(data,'$.status') AS state,count(*) AS n FROM jobs WHERE json_extract(data,'$.type')='local' AND json_extract(data,'$.phone') IS NULL AND json_extract(data,'$.sourceRequest') IS NULL AND (json_extract(data,'$.persistence.version') IS NOT NULL OR json_extract(data,'$.status') IN ('running','queued','paused')) GROUP BY state").all()
   const result={phone,truncated,saved:Object.fromEntries(saved.map(v=>[v.state,v.n]))}
   if(!device)return result
   const grouped=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='board_links'").get()
   const parent=grouped?'(SELECT parent FROM board_links WHERE id=j.id)':'NULL'
   result.receipts=db.prepare('SELECT j.id,'+parent+' AS parent,c.created,c.phase,json_extract(j.data,\'$.desktop.state\') AS delivery,'+
     'json_extract(j.data,\'$.desktop.worker.state\') AS worker,json_extract(j.data,\'$.desktop.worker.sentAt\') AS sent,'+
     'json_extract(j.data,\'$.desktop.worker.startedAt\') AS started,json_extract(j.data,\'$.work.state\') AS checkpoint,'+
     'json_type(j.data,\'$.phone.ack\') AS ack FROM phone_receipts p JOIN jobs j ON j.id=p.job '+
     'JOIN cloud_tickets c ON c.job=j.id AND c.device=p.device AND c.source=p.message '+
     "WHERE p.device=? AND json_extract(j.data,'$.phone.device')=p.device AND json_extract(j.data,'$.phone.message')=p.message "+
     "AND json_extract(j.data,'$.type')='controller' AND json_extract(j.data,'$.status')=c.phase "+
     "AND (c.phase='needs_controller' OR (c.phase='failed' AND c.created>=?)) "+
     "AND json_extract(j.data,'$.desktop.state') NOT IN ('cancelled','withdrawn','answered') "+
     "AND json_extract(j.data,'$.phone.sent') IS NULL ORDER BY c.created DESC").all(device,now-3600000)
   return result
 })
}

function phaseOf(item){
 if(item.progress&&item.progress.total>0)return 'reading'
 const s=String(item.stage||'')
 for(const step of ['writing','thinking','loading','planning','starting','reading','waiting','preparing']){
   if(s.toLowerCase().includes(step))return step
 }
 return 'running'
}
function computerInfo(host,now,published){
 const seen=age(now,host.lastContact),release=version(host.version)
 const state=host.problem?'unverified':!host.mode?'board-only':host.mode==='check'?'check-only':
   host.online?'online':seen===undefined?'offline':'stale'
 const role=known(host.mode,['local','codex-local','codex','check'])
 const status=known(host.running?.status,['offered','running','stopping'])
 const update=host.stagedAt&&age(now,host.stagedAt)<900?'staged':
   !release?(role?'unreported':undefined):!published?undefined:release===published?'current':
   Number(release.split('.').at(-1))<Number(published.split('.').at(-1))?'behind':'different'
 return {computer:label(host.computer)||'unnamed',state,seenSeconds:seen,mode:role,model:label(host.model),
   conversation:!!host.chat?.link,access:known(host.chat?.access,['full','workspace-write']),
   imageRenderer:state==='online'?known(host.renderer,['ming-image-0.2-design']):undefined,
   version:release||null,update,assignment:status,assignmentSeconds:status?age(now,host.running.updated):undefined}
}
function delivery(rows,now,alert){
 const counts={}
 const open=new Set(rows.filter(r=>r.phase==='needs_controller'&&r.checkpoint).map(r=>r.id))
 const blocked=new Set()
 const add=k=>{counts[k]=(counts[k]||0)+1}
 for(const row of rows){
   const seconds=age(now,row.created)
   if(row.phase==='failed'){add('deliveryFailed1h');alert('Check failed desktop delivery before resending.',row.id);continue}
   if(row.checkpoint==='blocked')blocked.add(open.has(row.parent)?row.parent:row.id)
   if(row.worker==='acknowledged'){
     add('acknowledged')
     if(seconds>=oldSeconds)add('olderAcknowledged')
     continue
   }
   if(!row.worker&&!row.ack&&!row.checkpoint&&seconds>=oldSeconds){
     add(row.delivery==='queued'?'olderQueued':row.delivery==='unconfirmed'?'olderUnconfirmed':'olderUnassigned')
     continue
   }
   if(row.worker==='uncertain'||row.delivery==='unconfirmed'||row.delivery==='queued'){
     add('uncertain');alert('Check the existing desktop conversation before any resend.',row.id);continue
   }
   if(row.worker==='unavailable'){add('unavailable');alert('Check the selected worker profile.',row.id);continue}
   if(row.worker==='sent'||row.worker==='sending'||row.delivery==='sending'){
     const elapsed=age(now,row.sent||row.started||row.created)
     if(elapsed>=quietSeconds){add('unconfirmed2m');alert('Check handoff_status for the unconfirmed delivery.',row.id)}
     else add('sending')
     continue
   }
   if(row.ack||row.checkpoint){add('withCoordinator');continue}
   // A routine coordinator reply does not require delegation. Report only age
   // and missing disposition; never infer a new assignment from an old receipt.
   if(seconds>=quietSeconds){add('unassigned2m');alert('Check the open phone request for a missed handoff.',row.id)}
   else add('received')
 }
 if(blocked.size)counts.blockedGroups=blocked.size
 return counts
}

export function summary({now,work,desktop,pool,store,hosts,release,storedOnly=false}){
 const seen=new Set(),next=[]
 function alert(action,id){
   if(!seen.has(action)){seen.add(action);next.push({action,...(uuid(id)?{id}:{})})}
 }
 const live=!!work?.counts
 const knownWork=live||!!store?.saved
 const source=live?'live':knownWork?'saved':'unknown'
 const counts=work?.counts||store?.saved||{}
 const current=live?work.active?.find(j=>j.status==='running'):null
 const heartbeat=current?age(now,current.updated):undefined
 const progress=current?.progress
 const running=number(counts.running),queued=number(counts.queued)
 const limited=store?.truncated
 const queue={source,...(knownWork?{running,queued,awaitingReview:number(counts.awaiting_review),
   failed:number(counts.failed),paused:number(work?.paused??counts.paused),interrupted:number(counts.interrupted),
   needsInput:number(counts.needs_input),waitingResearch:number(counts.waiting_for_research)}:{}),
   blockedCheckpoints:live?number(counts.blocked):undefined,pausedByUser:number(work?.userPaused)||undefined,
   legacyUntracked:number(work?.untrackedBlockers)||undefined,
   truncated:Array.isArray(limited)?limited.length:undefined}
 if(current){
   queue.current={id:uuid(current.id),model:label(current.model),phase:phaseOf(current),heartbeatSeconds:heartbeat,
     elapsedSeconds:age(now,current.startedAt)}
   if(progress&&number(progress.total)>0&&Number.isSafeInteger(progress.processed)&&progress.processed>=0&&progress.processed<=progress.total){
     queue.current.input={processed:progress.processed,total:progress.total,ageSeconds:age(now,progress.at)}
   }
 }
 const coordinator={state:!desktop?'unknown':!desktop.live?'offline':known(desktop.status,['active','idle'])||'online',
   actor:label(desktop?.actor),model:label(desktop?.model),thinking:label(desktop?.thinking)}
 const worker=pool?.default?{model:label(pool.default.model),thinking:label(pool.default.thinking),registered:pool.workers?.length}:undefined
 const phone={state:known(store?.phone?.state,['paired','unpaired','unverified','mismatch'])||'unknown',outbox:store?.phone?.outbox}
 if(!storedOnly){
   if(!live)alert('Check the local bridge. Saved counters do not confirm execution.')
   if(!desktop?.live)alert('Check the desktop connection before dispatch.')
   if(phone.state!=='paired')alert('Check the current phone pairing and relay.')
   if(phone.outbox)alert('Check the phone outbox and relay connection.')
   if(!hosts?.computers)alert('Check computer availability with computers.')
 }
 if(!store)alert('Local history unavailable. Check the controller data directory.')
 if(work?.enabled===false)alert('Local recovery is disabled. Check whether this was intentional.')
 if(live&&running&&(!current||heartbeat===undefined||heartbeat>=quietSeconds))alert('Inspect the quiet worker before interrupting it.',current?.id)
 if(live&&!running&&queued)alert('Check local_status.scheduler and engine availability.')
 if(limited?.length)alert('Check the truncated result before counting it as complete.',limited[0].id)
 for(const status of ['failed','interrupted','needs_input','waiting_for_research']){
   if(!number(counts[status]))continue
   alert('Inspect '+status.replaceAll('_',' ')+' in work_status.',work?.attention?.find(j=>j.status===status)?.id)
 }
 const handoffs=Array.isArray(store?.receipts)?delivery(store.receipts,now,alert):undefined
 if(handoffs?.blockedGroups)alert('Review grouped blockers in Tasks before resuming work.')
 const receivers=hosts?.computers?.map(h=>computerInfo(h,now,release))
 for(const r of receivers||[]){
   if(r.state==='unverified')alert('Check the receiver identity before sending work.')
   if(r.state!=='online'&&r.assignment)alert('Check an offline worker before releasing its claim.')
   if(r.update==='behind')alert('Check receiver update progress at an idle boundary.')
   if(r.update==='unreported'&&release&&r.state==='online')alert('Verify the running receiver release before relying on new features.')
 }
 return {state:storedOnly?'snapshot':!live?'degraded':next.length?'attention':'online',
   coordinator,worker,phone,handoffs,queue,receiverRelease:version(release),receivers,...(next.length?{next}:{}),at:now}
}

// All service access goes through injected functions. A partial outage still
// yields a usable report and no exception text, message body or credentials.
export async function health({bridge=healthBridge(),fleet=remoteFleet,access=relayAccess,read=ledger,latest=liveVersion,now=Date.now,dataRoot=root(),storedOnly=false}={}){
 const connected=storedOnly?Promise.resolve(null):settle(()=>access(dataRoot))
 const probe=(op,args={})=>storedOnly?null:settle(()=>bridge(op,args))
 const [work,desktop,pool,relay,hosts,release]=await Promise.all([
   probe('work_status',{compact:true}),probe('desktop_link_status'),probe('worker_chats'),
   settle(async()=>(await connected)?.desk('status',{})),
   storedOnly?null:settle(async()=>{const c=await connected;return c?fleet('computers',{},c):null}),
   storedOnly?null:settle(latest)
 ])
 const at=now(),store=await settle(()=>read(dataRoot,relay,at))
 return summary({now:at,work,desktop,pool,store,hosts,release,storedOnly})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const args=process.argv.slice(2)
 if(args.some(v=>v!=='--stored')){
   console.error('Use node control/health.mjs [--stored]');process.exitCode=2
 }else{
   try{console.log(JSON.stringify(await health({storedOnly:args.includes('--stored')})))}
   catch{console.error('Health report unavailable.');process.exitCode=1}
 }
}

