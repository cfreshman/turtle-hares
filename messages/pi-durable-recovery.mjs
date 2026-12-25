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
 const conflicts=[],pending=[],settled=[],orphanSchedules=[];
 const startedIds=new Set(started.map(r=>r.request));
 const byId=new Map(),taskById=new Map(tasks.map(t=>[String(t.id),t])),seenWrites=new Set();
 // SDK compaction writes are internal passive admissions, not paired requests.
 // Accept only the exact completed native task/result/entry relationship.
 async function completedCompaction(record){
   if(record.type!=='write'||record.status!=='done'||typeof record.requestId!=='string'||!record.requestId.startsWith('compaction:')||seenWrites.has(record.requestId))return false;
   const task=taskById.get(record.requestId.slice('compaction:'.length));
   if(!task||task.kind!=='pi.compaction'||task.version!==1||task.owner!==undefined||task.conversationId!==record.conversationId||task.state?.status!=='terminal'||task.state.outcome?.status!=='completed'||task.state.outcome.result?.submissionId!==record.id)return false;
   const entry=(await storage.entry(record.entry,context))?.entry;check();
   if(entry?.id!==record.entry||entry.conversationId!==record.conversationId||entry.kind!=='pi.compaction'||entry.data?.reason!==task.input?.reason)return false;
   seenWrites.add(record.requestId);return true;
 }
 for(const record of records){
   if(await completedCompaction(record))continue;
   if(record.type!=='input'||!uuid(record.requestId)||byId.has(record.requestId)){conflicts.push('Unexpected or duplicate Durable admission');continue}
   byId.set(record.requestId,record);
   if(!['queued','placed'].includes(record.status))continue;
   const scheduled=findScheduledAdmission(db,owner.device,conversation,record.requestId);
   if(scheduled&&scheduled.profile===profile.id){
     const job=await lookupJob(record.requestId);check();
     // An exact prior schedule whose host receipt is already terminal can
     // be terminalized, never resumed. Steered paired user inputs are not
     // discarded by this path, even when their original schedule ended.
     if(scheduled.kind==='schedule'&&scheduled.run===record.requestId&&['admitted','uncertain','reserved'].includes(scheduled.state)&&job?.id===record.requestId&&job.type==='pi-automation'&&job.model===profile.model&&job.automation?.owner===owner.device&&job.automation?.agent==='pi/'+profile.id&&job.automation?.run===record.requestId&&['completed','failed','cancelled','canceled','discarded'].includes(job.status)){
       orphanSchedules.push({requestId:record.requestId,submissionId:record.id,conversationId:record.conversationId,receiptState:scheduled.state});continue;
     }
     conflicts.push('Interrupted scheduled input requires reconciliation; no automatic replay');continue
   }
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
 // A background, conversation-owned native compaction may survive a
 // completed paired input. It has no authority to resume inference. The
 // SDK's own abort protocol removes its status and appends terminal history.
 const backgroundCompaction=t=>t.kind==='pi.compaction'&&t.version===1&&t.owner===undefined&&t.background===true&&['pending','running','sleeping'].includes(t.state?.status);
 const noOtherInputs=pending.length===0&&settled.length===0&&conflicts.length===0;
 const onlyOrphanCompactions=active.length&&noOtherInputs&&!orphanSchedules.length&&active.every(backgroundCompaction);
 const generation=active.filter(t=>t.kind==='pi.generation'&&t.version===3&&t.owner===undefined&&t.background===false&&['pending','running','sleeping'].includes(t.state?.status));
 const onlyClosedSchedule=noOtherInputs&&orphanSchedules.length===1&&generation.length===1&&generation[0].conversationId===orphanSchedules[0].conversationId&&active.every(t=>t===generation[0]||backgroundCompaction(t));
 const orphanCompactions=onlyOrphanCompactions||onlyClosedSchedule?active.map(t=>t.id):[];
 if(orphanSchedules.length&&!onlyClosedSchedule)conflicts.push('Interrupted scheduled input requires reconciliation; no automatic replay');
 if(active.length&&!pending.length)conflicts.push('Durable has active work without an authorized pending input');
 // Settlement is a separate host bookkeeping step; do not run a new model
 // generation until the existing paired receipt is reconciled.
 check();
 return {verified:conflicts.length===0&&settled.length===0,pending,settled,conflicts,activeTasks:active.length,orphanCompactions,orphanSchedules:onlyClosedSchedule?orphanSchedules:[]};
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

// This route is entered only after exclusive paired recovery proved that all
// active work is orphan native compaction. Open starts paused; mark all tasks
// before the first wait (which resumes scheduling). An empty registry and
// non-network model facade forbid any accidental generation or tool invocation.
export async function abortOrphanCompactions({sdk,storage,context,plan,isCurrent,reopen}){
 if(!plan.orphanCompactions?.length)return {storage,repaired:false};
 if(!isCurrent())throw Error('Pairing changed.');
 let harness;
 try{
   harness=await sdk.Harness.open(storage,{models:new Proxy({getModel:()=>undefined,getModels:()=>[],getAuth:()=>undefined,getAvailable:async()=>[],getProviders:()=>[],getProvider:()=>undefined},{get:(target,key)=>target[key]??(()=>{throw Error('Inference forbidden during recovery')})}),registry:sdk.createRegistry()},context);
   const before=await harness.inspect(context);
   if(before.scheduling!=='paused')throw Error('Native recovery scheduler was not paused.');
   for(const id of plan.orphanCompactions){
     if(!isCurrent())throw Error('Pairing changed.');
     await harness.abortTask(id,context);
     const task=await harness.getTask(id,context);if(task.state?.status!=='terminal'&&!task.abortRequested)throw Error('Native abort was not marked.');
   }
   for(const id of plan.orphanCompactions){
     if(!isCurrent())throw Error('Pairing changed.');
     const result=await harness.waitForTask(id,context);
     if(result.state?.status!=='terminal'||result.state.outcome?.status!=='aborted')throw Error('Native compaction did not abort.');
   }
 }finally{await harness?.close(context)}
 if(!isCurrent())throw Error('Pairing changed.');
 const next=await reopen();
 for(const item of plan.orphanSchedules||[]){
   const settled=await next.submission(item.submissionId,context);
   if(settled?.status!=='unanswered'||settled.requestId!==item.requestId)throw Error('Interrupted schedule did not settle without replay.');
 }
 return {storage:next,repaired:true};
}
