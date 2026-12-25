// Read-only preflight, before Harness.open/submit/wait schedules anything.
// Jobs are obtained through the existing PC paired-job store, never through a
// model/tool argument. A refused recovery does not change either journal.
import {findScheduledAdmission} from './pi-scheduled-admission.mjs';
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
// The ordinary paired reply is an exact receipt, not a model assertion or text.
function matchingReply(db,owner,profile,job,request){
 if(job?.id!==request||job.status!=='answered'||job.pairedRequest!==false||job.phone?.device!==owner.device||job.desktop?.state!=='answered'||job.desktop.worker?.kind!=='pi'||job.desktop.worker.threadId!==profile.id||job.desktop.worker.model!==profile.model||!uuid(job.phone.sent)||!Number.isSafeInteger(job.updated))return null;
 const receipt=db.prepare('SELECT seq,at FROM outgoing WHERE device=? AND id=? AND k=?').get(owner.device,job.phone.sent,owner.device+':reply.'+request);
 if(!Number.isSafeInteger(receipt?.seq)||receipt.seq<1||!Number.isSafeInteger(receipt.at))return null;
 return {id:job.phone.sent,seq:receipt.seq,at:receipt.at,modified:job.updated};
}
async function scan(read,query,context){
 const out=[];let cursor;
 do{const page=await read(query,100,cursor,context);out.push(...page.items);cursor=page.next;if(out.length>100000)throw Error('Durable recovery inspection limit.')}while(cursor);
 return out;
}
export async function inspectPairedRecovery({storage,context,db,owner,profile,conversation,isCurrent,lookupJob,eligible,newRequestId}){
 const check=()=>{if(!isCurrent())throw Error('Pairing changed.')};check();
 const started=db.prepare("SELECT request FROM pi_turns WHERE device=? AND conversation=? AND state='started'").all(owner.device,conversation);
 const records=await scan(storage.scanSubmissions.bind(storage),{},context);
 const tasks=await scan(storage.scanTasks.bind(storage),{},context);
 check();
 const conflicts=[],pending=[],settled=[];
 const startedIds=new Set(started.map(r=>r.request));
 const byId=new Map();
 for(const record of records){
   if(record.type!=='input'||!uuid(record.requestId)||byId.has(record.requestId)){conflicts.push('Unexpected or duplicate Durable admission');continue}
   byId.set(record.requestId,record);
   if(!['queued','placed'].includes(record.status))continue;
   const scheduled=findScheduledAdmission(db,owner.device,conversation,record.requestId);
   if(scheduled&&scheduled.profile===profile.id){conflicts.push('Interrupted scheduled input requires reconciliation; no automatic replay');continue}
   if(!startedIds.has(record.requestId)){conflicts.push('Pending Durable admission has no paired started receipt');continue}
   const job=await lookupJob(record.requestId);check();
   if(!job||job.id!==record.requestId||job.phone?.device!==owner.device||job.desktop?.worker?.kind!=='pi'||job.desktop.worker.threadId!==profile.id||job.desktop.worker.model!==profile.model||await eligible(job)!==true){conflicts.push('Pending paired request is closed or reassigned');continue}
   pending.push({requestId:record.requestId,submissionId:record.id});
 }
 for(const row of started){
   const record=byId.get(row.request);
   if(!record){if(row.request!==newRequestId)conflicts.push('Started paired receipt has no Durable admission (native or interrupted migration)');continue}
   if(['done','unanswered'].includes(record.status)){
     const job=await lookupJob(row.request);check();
     if(!job||job.id!==row.request||job.phone?.device!==owner.device||job.desktop?.worker?.kind!=='pi'||job.desktop.worker.threadId!==profile.id||job.desktop.worker.model!==profile.model){conflicts.push('Settled admission lacks its matching paired task');continue}
     // Existing reply receipt must be used, or its stored answer must be
     // delivered once through the host's normal verified delivery path.
     settled.push({requestId:row.request,submissionId:record.id,status:record.status,...(record.status==='done'?{recordedReply:matchingReply(db,owner,profile,job,row.request)}:{})});
   }
 }
 const active=tasks.filter(t=>t.state?.status!=='terminal');
 if(active.length&&!pending.length)conflicts.push('Durable has active work without an authorized pending input');
 // Settlement is a separate host bookkeeping step; do not run a new model
 // generation until the existing paired receipt is reconciled.
 check();
 return {verified:conflicts.length===0&&settled.length===0,pending,settled,conflicts,activeTasks:active.length};
}

// Reconcile ONLY an earlier terminal Durable admission whose exact paired reply
// already has a durable outgoing receipt. This changes bookkeeping, never the
// Durable journal, provider, delivery, current job, or any authorization.
export async function settleAnsweredDurableReceipts({plan,db,owner,profile,conversation,currentRequestId,isCurrent,lookupJob,clock=Date.now}){
 if(!isCurrent()||plan.conflicts.length||plan.pending.length||plan.activeTasks!==0||!plan.settled.length)return false;
 const older=plan.settled.filter(x=>x.requestId!==currentRequestId);
 if(!older.length||older.some(x=>x.status!=='done'||!x.recordedReply))return false;
 const proof=[];
 for(const item of older){
   if(!isCurrent())return false;
   const job=await lookupJob(item.requestId);
   if(!isCurrent())return false;
   const reply=matchingReply(db,owner,profile,job,item.requestId);
   if(!reply||['id','seq','at','modified'].some(k=>reply[k]!==item.recordedReply[k]))return false;
   proof.push({item,job,reply});
 }
 if(!isCurrent())return false;
 db.exec('BEGIN IMMEDIATE');
 try{
   db.exec('CREATE TABLE IF NOT EXISTS pi_legacy_reconciliation (device TEXT NOT NULL, request TEXT NOT NULL, conversation TEXT NOT NULL, old_state TEXT NOT NULL, new_state TEXT NOT NULL, job_status TEXT NOT NULL, job_modified INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(device,request))');
   for(const {item,job,reply} of proof){
     const currentReply=matchingReply(db,owner,profile,job,item.requestId);
     if(!isCurrent()||!currentReply||['id','seq','at','modified'].some(k=>currentReply[k]!==reply[k]))throw Error('Recorded reply changed.');
     const updated=db.prepare("UPDATE pi_turns SET state='legacy-settled' WHERE device=? AND conversation=? AND request=? AND state='started' AND box IS NULL").run(owner.device,conversation,item.requestId);
     if(updated.changes!==1)throw Error('Started receipt changed.');
     db.prepare('INSERT INTO pi_legacy_reconciliation VALUES(?,?,?,?,?,?,?,?)').run(owner.device,item.requestId,conversation,'started','legacy-settled','answered',reply.modified,clock());
   }
   db.exec('COMMIT');return true;
 }catch(error){db.exec('ROLLBACK');throw error}
}
