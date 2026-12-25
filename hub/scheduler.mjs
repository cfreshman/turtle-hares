import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min
const fail=m=>{throw Error(m)}
const nonempty=s=>typeof s==='string'&&s.trim().length>0
const scalar=x=>x===null||typeof x==='boolean'||typeof x==='string'||typeof x==='number'&&Number.isFinite(x)
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k)
const keyFor=(owner,id,trigger)=>createHash('sha256').update(JSON.stringify([owner,id,trigger])).digest('hex')
const formatter=new Map()
function wall(at,zone){
 let f=formatter.get(zone)
 if(!f){try{f=new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});f.format(0)}catch{fail('Invalid IANA timezone')}formatter.set(zone,f)}
 const p=Object.fromEntries(f.formatToParts(at).map(({type,value})=>[type,value]))
 return {day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday),hour:+p.hour,minute:+p.minute,date:p.year+'-'+p.month+'-'+p.day}
}
export function validateSchedule(s){
 if(!s||typeof s!=='object')fail('Schedule required')
 if(s.kind==='once'&&int(s.at,1))return {kind:'once',at:s.at}
 if(s.kind==='interval'&&int(s.everyMs,1)&&int(s.startAt,1)&&(s.count===undefined||s.count===null||int(s.count,1)))return {kind:'interval',everyMs:s.everyMs,startAt:s.startAt,count:s.count??null}
 if(s.kind==='weekly'&&Array.isArray(s.days)&&s.days.length&&s.days.every(d=>int(d)&&d<=6)&&int(s.hour)&&s.hour<=23&&int(s.minute)&&s.minute<=59&&nonempty(s.zone)){wall(Date.now(),s.zone);return {kind:'weekly',days:[...new Set(s.days)],hour:s.hour,minute:s.minute,zone:s.zone}}
 if(s.kind==='event'&&nonempty(s.topic)){
  if(s.condition==null)return {kind:'event',topic:s.topic,condition:null}
  const c=s.condition
  if(!Array.isArray(c.path)||!c.path.length||!c.path.every(nonempty)||!['eq','ne','gt','gte','lt','lte','exists'].includes(c.op)||c.op!=='exists'&&!scalar(c.value))fail('Invalid typed event condition')
  if(['gt','gte','lt','lte'].includes(c.op)&&typeof c.value!=='number')fail('Numeric comparison requires numeric value')
  return {kind:'event',topic:s.topic,condition:{path:c.path,op:c.op,...(c.op!=='exists'?{value:c.value}:{})}}
 }
 fail('Invalid schedule')
}
export function nextWeekly(s,after){
 // Search actual UTC minutes, not synthetic wall time. Missing DST wall slots skip,
 // duplicate folded slots run once (the earlier occurrence).
 const prior=wall(after,s.zone)
 const start=Math.floor(after/60000)*60000+60000
 for(let t=start;t<=start+8*86400000;t+=60000){
  const w=wall(t,s.zone)
  if(s.days.includes(w.day)&&s.hour===w.hour&&s.minute===w.minute){
   if(prior.date===w.date&&prior.hour*60+prior.minute>=s.hour*60+s.minute)continue
   return t
  }
 }
 fail('No weekly occurrence within eight days')
}
function first(s,now){if(s.kind==='once')return s.at;if(s.kind==='interval')return s.startAt;if(s.kind==='weekly')return nextWeekly(s,now-1);return null}
function resumeAt(s,due,ordinal,now){
 if(s.kind==='event'||due===null)return null
 if(s.kind==='once')return due>now?due:null
 if(s.kind==='weekly')return due>now?due:nextWeekly(s,now)
 if(s.count!==null&&ordinal>=s.count)return null
 const at=due>now?due:due+(Math.floor((now-due)/s.everyMs)+1)*s.everyMs
 return int(at,1)?at:null
}
function next(s,due,ordinal){if(s.kind==='once'||s.kind==='event')return null;if(s.kind==='interval'){if(s.count!==null&&ordinal>=s.count)return null;const v=due+s.everyMs;return int(v,1)?v:null}return nextWeekly(s,due)}
export function matches(condition,payload){
 if(!condition)return true
 let v=payload
 for(const k of condition.path){if(v===null||typeof v!=='object'||!own(v,k))return false;v=v[k]}
 if(condition.op==='exists')return true
 if(condition.op==='eq')return v===condition.value
 if(condition.op==='ne')return scalar(v)&&v!==condition.value
 if(typeof v!=='number'||!Number.isFinite(v))return false
 return {gt:()=>v>condition.value,gte:()=>v>=condition.value,lt:()=>v<condition.value,lte:()=>v<=condition.value}[condition.op]()
}
export function createAutomationStore(path,{clock=Date.now}={}){
 const db=new DatabaseSync(path)
 db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS automations(owner TEXT,id TEXT,agent TEXT NOT NULL,envelope TEXT NOT NULL,schedule TEXT NOT NULL,enabled INTEGER NOT NULL,next_at INTEGER,ordinal INTEGER NOT NULL,version INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,busy_policy TEXT NOT NULL,queue_expiry_ms INTEGER NOT NULL,PRIMARY KEY(owner,id)); CREATE TABLE IF NOT EXISTS automation_runs(owner TEXT,id TEXT,automation TEXT,run_key TEXT NOT NULL,agent TEXT NOT NULL,envelope TEXT NOT NULL,origin TEXT NOT NULL,due INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,state TEXT NOT NULL,dispatch_id TEXT,error TEXT,busy_policy TEXT NOT NULL,queue_expiry_ms INTEGER NOT NULL,schedule TEXT NOT NULL,PRIMARY KEY(owner,id),UNIQUE(owner,automation,run_key),FOREIGN KEY(owner,automation) REFERENCES automations(owner,id)); CREATE TABLE IF NOT EXISTS automation_events(owner TEXT,topic TEXT,event_id TEXT,at INTEGER,PRIMARY KEY(owner,topic,event_id)); CREATE INDEX IF NOT EXISTS automation_due ON automations(enabled,next_at); CREATE INDEX IF NOT EXISTS automation_run_state ON automation_runs(owner,state,due);')
 db.exec('CREATE TABLE IF NOT EXISTS automation_cancellations(owner TEXT NOT NULL,id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(owner,id),FOREIGN KEY(owner,id) REFERENCES automations(owner,id))')
 db.exec("CREATE TABLE IF NOT EXISTS hibernate_state(owner TEXT PRIMARY KEY,enabled INTEGER NOT NULL,version INTEGER NOT NULL,changed_at INTEGER NOT NULL,hosts TEXT NOT NULL)")
 db.exec("CREATE TABLE IF NOT EXISTS receiver_boots(owner TEXT NOT NULL,boot TEXT NOT NULL,generation INTEGER NOT NULL,PRIMARY KEY(owner,boot),UNIQUE(owner,generation)); CREATE TABLE IF NOT EXISTS restart_holds(owner TEXT PRIMARY KEY,boot TEXT NOT NULL,held_at INTEGER NOT NULL,cleared_at INTEGER); CREATE TABLE IF NOT EXISTS restart_requests(owner TEXT NOT NULL,request TEXT NOT NULL,boot TEXT NOT NULL,PRIMARY KEY(owner,request))")
 // Old databases retain live holds; a nullable identity keeps migration non-destructive.
 if(!db.prepare('PRAGMA table_info(restart_holds)').all().some(c=>c.name==='hold_id'))db.exec('ALTER TABLE restart_holds ADD COLUMN hold_id TEXT')
 const sql=(q,...a)=>db.prepare(q).run(...a)
 const one=(q,...a)=>db.prepare(q).get(...a)
 const all=(q,...a)=>db.prepare(q).all(...a)
 const atomic=f=>{db.exec('BEGIN IMMEDIATE');try{let x=f();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}
 const hostStates=new Set(['pending','draining','hibernated','resuming','active','offline','error','unsupported'])
 const baselineHosts=()=>[{id:'pc',label:'PC',state:'pending',updatedAt:null}]
 const hibernateRow=owner=>one('SELECT * FROM hibernate_state WHERE owner=?',owner)
 const restartHoldRow=owner=>one('SELECT * FROM restart_holds WHERE owner=?',owner)
 const restartHeld=owner=>restartHoldRow(owner)?.cleared_at===null
 const suspended=owner=>hibernateRow(owner)?.enabled===1||restartHeld(owner)
 const bootId=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)
 const currentBoot=owner=>one('SELECT * FROM receiver_boots WHERE owner=? ORDER BY generation DESC LIMIT 1',owner)
 const holdIdentity=row=>row?(row.hold_id??('legacy:'+row.boot+':'+row.held_at)):null
 function restartHoldState(owner,{bootId:boot}){
  if(!bootId(boot))fail('Invalid receiver boot identity')
  const row=restartHoldRow(owner),current=currentBoot(owner)?.boot===boot
  return {held:row?.cleared_at===null,bootId:boot,current,holdId:holdIdentity(row),heldAt:row?.held_at??null}
 }
 function receiverBoot(owner,{bootId:boot}){
  if(!bootId(boot))fail('Invalid receiver boot identity')
  return atomic(()=>{
   let row=one('SELECT * FROM receiver_boots WHERE owner=? AND boot=?',owner,boot)
   if(!row){const generation=(currentBoot(owner)?.generation??0)+1;sql('INSERT INTO receiver_boots VALUES(?,?,?)',owner,boot,generation);row={boot,generation}}
   return {bootId:boot,generation:row.generation,current:currentBoot(owner)?.boot===boot,restartHeld:restartHeld(owner)}
  })
 }
 function holdForRestart(owner,{bootId:boot,requestId:request}){
  if(!bootId(boot)||!bootId(request))fail('Invalid restart request')
  return atomic(()=>{
   if(currentBoot(owner)?.boot!==boot)fail('Receiver boot superseded')
   const previous=one('SELECT * FROM restart_requests WHERE owner=? AND request=?',owner,request)
   const row=restartHoldRow(owner),now=clock()
   // Retries are observational, including after a same-boot cancellation.
   if(previous)return {held:previous.boot===boot&&row?.boot===boot&&row.cleared_at===null,duplicate:true}
   sql('INSERT INTO restart_requests VALUES(?,?,?)',owner,request,boot)
   if(row?.boot!==boot||row.cleared_at!==null)sql('INSERT INTO restart_holds(owner,boot,held_at,cleared_at,hold_id) VALUES(?,?,?,NULL,?) ON CONFLICT(owner) DO UPDATE SET boot=excluded.boot,held_at=excluded.held_at,cleared_at=NULL,hold_id=excluded.hold_id',owner,boot,now,randomUUID())
   sql("UPDATE automation_runs SET state='discarded',error='Receiver restart requested',updated=? WHERE owner=? AND state='queued' AND json_extract(schedule,'$.kind')<>'once'",now,owner)
   return {held:true,duplicate:false,bootId:boot,holdId:holdIdentity(restartHoldRow(owner))}
  })
 }
 function clearRestartHold(owner,hold,now){
    sql('UPDATE restart_holds SET cleared_at=? WHERE owner=?',now,owner)
    // A valid queued one-time request keeps its identity and receives its
    // normal queue grace after the healthy restart. Its original schedule
    // remains unchanged and auditable.
    sql("UPDATE automation_runs SET due=?,updated=? WHERE owner=? AND state='queued' AND json_extract(schedule,'$.kind')='once' AND ?-due<queue_expiry_ms",now,now,owner,hold.held_at)
    sql("UPDATE automations SET next_at=?,updated=? WHERE owner=? AND enabled=1 AND json_extract(schedule,'$.kind')='once' AND next_at<=?",now,now,owner,now)

    // Recurrent schedules skip the maintenance window. A single due occurrence
    // remains eligible once; accepted work is never cancelled by this hold.
    for(const r of all("SELECT * FROM automations WHERE owner=? AND enabled=1 AND json_extract(schedule,'$.kind')<>'once'",owner)){
     const nextAt=resumeAt(JSON.parse(r.schedule),r.next_at,r.ordinal,now)
     sql('UPDATE automations SET next_at=?,updated=? WHERE owner=? AND id=?',nextAt,now,owner,r.id)
    }
 }
 function cancelRestartHold(owner,{bootId:boot,holdId}){
  if(!bootId(boot)||typeof holdId!=='string'||!holdId||holdId.length>100)fail('Invalid restart hold identity')
  return atomic(()=>{
   if(currentBoot(owner)?.boot!==boot)fail('Receiver boot superseded')
   const hold=restartHoldRow(owner)
   if(!hold||hold.boot!==boot||holdIdentity(hold)!==holdId)fail('Restart hold changed')
   if(hold.cleared_at===null)clearRestartHold(owner,hold,clock())
   return {...restartHoldState(owner,{bootId:boot}),cancelled:true}
  })
 }
 function receiverReady(owner,{bootId:boot}){
  if(!bootId(boot))fail('Invalid receiver boot identity')
  return atomic(()=>{
   if(currentBoot(owner)?.boot!==boot)fail('Receiver boot superseded')
   const hold=restartHoldRow(owner),now=clock()
   if(hold?.cleared_at===null&&hold.boot!==boot)clearRestartHold(owner,hold,now)
   return {bootId:boot,ready:true,restartHeld:restartHeld(owner)}
  })
 }
 const hibernateState=owner=>{
  const r=hibernateRow(owner),hosts=r?JSON.parse(r.hosts):baselineHosts()
  return {enabled:!!r?.enabled,version:r?.version??0,changedAt:r?.changed_at??null,hosts:hosts.map(h=>h.updatedAt!==null&&clock()-h.updatedAt>90000&&!['offline','unsupported'].includes(h.state)?{...h,state:'offline',lastState:h.state}:h)}
 }
 function hibernateSet(owner,{enabled,version}){
  if(typeof enabled!=='boolean'||!int(version))fail('Invalid hibernate state or version')
  return atomic(()=>{
   const previous=hibernateRow(owner),current=hibernateState(owner),now=clock()
   if(current.version!==version)fail('Hibernate version conflict')
   if(current.enabled===enabled)return current
   const hosts=(previous?JSON.parse(previous.hosts):baselineHosts()).map(h=>({id:h.id,label:h.label,state:'pending',updatedAt:null}))
   sql('INSERT INTO hibernate_state VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled,version=excluded.version,changed_at=excluded.changed_at,hosts=excluded.hosts',owner,+enabled,version+1,now,JSON.stringify(hosts))
   // Definitions and their enabled flags are never changed. Explicitly discard
   // queued work, never replay it after a sleep; active work is reconciled by PC.
   sql("UPDATE automation_runs SET state='discarded',error='System hibernation',updated=? WHERE owner=? AND state='queued'",now,owner)
   if(!enabled){
    for(const r of all('SELECT * FROM automations WHERE owner=? AND enabled=1',owner)){
      const nextAt=resumeAt(JSON.parse(r.schedule),r.next_at,r.ordinal,now)
      sql('UPDATE automations SET next_at=?,updated=? WHERE owner=? AND id=?',nextAt,now,owner,r.id)
    }
   }
   return hibernateState(owner)
  })
 }
 function hibernateReport(owner,{version,hosts}){
  if(!int(version)||!Array.isArray(hosts)||hosts.length>32)fail('Invalid hibernate report')
  return atomic(()=>{
   const previous=hibernateRow(owner),state=hibernateState(owner)
   if(version!==state.version)fail('Hibernate version conflict')
   const known=new Map((previous?JSON.parse(previous.hosts):baselineHosts()).map(h=>[h.id,h]))
   const seen=new Set()
   for(const h of hosts){
    if(!h||typeof h.id!=='string'||!/^[a-zA-Z0-9_.:-]{1,80}$/.test(h.id)||seen.has(h.id)||typeof h.label!=='string'||!h.label.trim()||h.label.length>80||!hostStates.has(h.state)||h.detail!==undefined&&(typeof h.detail!=='string'||h.detail.length>180))fail('Invalid host status')
    seen.add(h.id)
    if(state.enabled&&['active','resuming'].includes(h.state)||!state.enabled&&['hibernated','draining'].includes(h.state))fail('Host status conflicts with desired state')
    known.set(h.id,{id:h.id,label:h.label,state:h.state,updatedAt:clock(),...(h.detail?{detail:h.detail}:{})})
   }
   if(known.size>32)fail('Too many host statuses')
   sql('INSERT INTO hibernate_state VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET hosts=excluded.hosts',owner,+state.enabled,version,state.changedAt??clock(),JSON.stringify([...known.values()]))
   return hibernateState(owner)
  })
 }
 const read=(owner,id)=>one('SELECT a.*,c.at AS cancelled_at FROM automations a LEFT JOIN automation_cancellations c ON a.owner=c.owner AND a.id=c.id WHERE a.owner=? AND a.id=?',owner,id)
 const pub=r=>r&&({...r,schedule:JSON.parse(r.schedule),enabled:!!r.enabled})
 const list=owner=>all('SELECT a.*,c.at AS cancelled_at FROM automations a LEFT JOIN automation_cancellations c ON a.owner=c.owner AND a.id=c.id WHERE a.owner=? ORDER BY a.created,a.id',owner).map(pub)
 function save(owner,{id,version,agent,envelope,schedule,enabled=true,busyPolicy='queue',queueExpiryMs=900000}){
  if(!nonempty(owner)||!nonempty(agent)||!nonempty(envelope)||typeof enabled!=='boolean'||!['queue','discard'].includes(busyPolicy)||!int(queueExpiryMs,1))fail('Invalid automation')
  const s=validateSchedule(schedule),now=clock()
  return atomic(()=>{
   const old=id&&read(owner,id)
   if(id&&(!old||old.version!==version))fail('Automation version conflict')
   if(!id)id=randomUUID()
   if(old?.cancelled_at!==null&&old?.cancelled_at!==undefined)fail('Automation is cancelled')
   const changed=!old||JSON.stringify(s)!==old.schedule
   const due=changed?first(s,now):old.enabled===0&&enabled?resumeAt(s,old.next_at,old.ordinal,now):old.next_at
   if(old)sql('UPDATE automations SET agent=?,envelope=?,schedule=?,enabled=?,next_at=?,ordinal=?,version=version+1,updated=?,busy_policy=?,queue_expiry_ms=? WHERE owner=? AND id=?',agent,envelope,JSON.stringify(s),+enabled,due,changed?0:old.ordinal,now,busyPolicy,queueExpiryMs,owner,id)
   else sql('INSERT INTO automations(owner,id,agent,envelope,schedule,enabled,next_at,ordinal,version,created,updated,busy_policy,queue_expiry_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',owner,id,agent,envelope,JSON.stringify(s),+enabled,due,0,1,now,now,busyPolicy,queueExpiryMs)
   if(old&&old.enabled!==+enabled)sql("UPDATE automation_runs SET state='discarded',error='Paused before dispatch',updated=? WHERE owner=? AND automation=? AND state='queued'",now,owner,id)
   return pub(read(owner,id))
  })
 }
 function cancel(owner,id,version){return atomic(()=>{
  const old=read(owner,id);if(!old||old.version!==version)fail('Automation version conflict')
  sql('UPDATE automations SET enabled=0,next_at=NULL,updated=?,version=version+1 WHERE owner=? AND id=?',clock(),owner,id)
  sql('INSERT OR IGNORE INTO automation_cancellations(owner,id,at) VALUES(?,?,?)',owner,id,clock())
  sql("UPDATE automation_runs SET state='cancelled',updated=? WHERE owner=? AND automation=? AND state='queued'",clock(),owner,id)
  return pub(read(owner,id))
 })}
 function insert(r,trigger,due,origin){
  const id=randomUUID(),now=clock()
  const result=sql("INSERT OR IGNORE INTO automation_runs(owner,id,automation,run_key,agent,envelope,origin,due,created,updated,state,busy_policy,queue_expiry_ms,schedule) VALUES(?,?,?,?,?,?,?,?,?,?,'queued',?,?,?)",r.owner,id,r.id,keyFor(r.owner,r.id,trigger),r.agent,r.envelope,JSON.stringify(origin),due,now,now,r.busy_policy,r.queue_expiry_ms,r.schedule)
  return result.changes?id:null
 }
 function due(owner,batch=100){
  if(!int(batch,1))fail('Invalid batch')
  const now=clock()
  return atomic(()=>{
   if(suspended(owner))return []
   let ids=[]
   // Bounded transaction; never discard missed occurrences. Later ticks drain backlog.
   for(let i=0;i<batch;i++){
    const r=one('SELECT * FROM automations WHERE owner=? AND enabled=1 AND next_at<=? ORDER BY next_at,id LIMIT 1',owner,now)
    if(!r)break
    const s=JSON.parse(r.schedule),ordinal=r.ordinal+1
    const id=insert(r,['time',r.version,r.next_at],r.next_at,{kind:'time',ordinal})
    const upcoming=next(s,r.next_at,ordinal)
    sql('UPDATE automations SET ordinal=?,next_at=?,updated=? WHERE owner=? AND id=?',ordinal,upcoming,now,owner,r.id)
    if(id)ids.push(id)
   }
   return ids
  })
 }
 // Call only from an authenticated internal event publisher, never arbitrary remote user payload routing.
 function event(owner,{topic,id,at,payload}){
  if(!nonempty(topic)||!nonempty(id)||!int(at,1))fail('Invalid event identity')
  return atomic(()=>{
   if(!sql('INSERT OR IGNORE INTO automation_events VALUES(?,?,?,?)',owner,topic,id,at).changes||suspended(owner))return []
   return all("SELECT * FROM automations WHERE owner=? AND enabled=1 AND json_extract(schedule,'$.kind')='event' AND json_extract(schedule,'$.topic')=? AND created<=?",owner,topic,at)
    .filter(r=>matches(JSON.parse(r.schedule).condition,payload))
    .map(r=>insert(r,['event',topic,id],at,{kind:'event',topic,eventId:id})).filter(Boolean)
  })
 }
 function claim(owner,targets={}){return atomic(()=>{
  if(suspended(owner))return null
  const now=clock()
  const waiting=all("SELECT r.* FROM automation_runs r JOIN automations a ON a.owner=r.owner AND a.id=r.automation WHERE r.owner=? AND r.state='queued' AND a.enabled=1 ORDER BY r.due,r.id",owner)
  let selected=null
  for(const r of waiting){
   const status=own(targets,r.agent)?targets[r.agent]:null
   const busy=status==='busy'||!!one("SELECT 1 FROM automation_runs WHERE owner=? AND agent=? AND state IN ('dispatching','accepted')",owner,r.agent)
   if(r.busy_policy==='queue'&&now-r.due>=r.queue_expiry_ms){
    sql("UPDATE automation_runs SET state='expired',updated=? WHERE owner=? AND id=?",now,owner,r.id);continue
   }
   if(busy){
    if(r.busy_policy==='discard')sql("UPDATE automation_runs SET state='discarded',updated=? WHERE owner=? AND id=?",now,owner,r.id)
    continue
   }
   if(status!=='idle'||selected)continue // Unknown/offline is NOT idle.
   sql("UPDATE automation_runs SET state='dispatching',dispatch_id=id,updated=? WHERE owner=? AND id=?",now,owner,r.id)
   selected=one('SELECT * FROM automation_runs WHERE owner=? AND id=?',owner,r.id)
  }
  return selected
 })}
 function report(owner,id,expected,state,error=null){
  const allowed={dispatching:['accepted','failed','queued','discarded','expired','uncertain'],accepted:['completed','failed','uncertain'],uncertain:['accepted','completed','failed']}
  if(!allowed[expected]?.includes(state))fail('Invalid run transition')
  return atomic(()=>{
   if(state==='queued'){
    const mode=hibernateRow(owner),hold=restartHoldRow(owner),run=one('SELECT created,schedule FROM automation_runs WHERE owner=? AND id=?',owner,id)
    if(mode?.enabled===1||mode?.version>0&&run&&run.created<=mode.changed_at){state='discarded';error='System hibernation'}
    else if(run&&JSON.parse(run.schedule).kind!=='once'&&hold&&(hold.cleared_at===null||run.created<=hold.cleared_at)){state='discarded';error='Receiver restart requested'}
   }
   if(sql('UPDATE automation_runs SET state=?,updated=?,error=? WHERE owner=? AND id=? AND state=?',state,clock(),error,owner,id,expected).changes!==1)fail('Run state conflict')
   return one('SELECT * FROM automation_runs WHERE owner=? AND id=?',owner,id)
  })
 }
 const history=(owner,id)=>all('SELECT * FROM automation_runs WHERE owner=? AND automation=? ORDER BY due DESC,id DESC',owner,id)
 const unresolved=owner=>all("SELECT * FROM automation_runs WHERE owner=? AND state IN ('dispatching','accepted','uncertain') ORDER BY due",owner)
 return {save,cancel,list,due,event,claim,report,history,unresolved,hibernateState,hibernateSet,hibernateReport,receiverBoot,holdForRestart,receiverReady,restartHoldState,cancelRestartHold,close:()=>db.close()}
}






