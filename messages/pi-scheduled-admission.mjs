// Same owner/profile Durable conversation; schedule receipts are separate from phone jobs.
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
export function scheduledAdmissions(db){
 db.exec('CREATE TABLE IF NOT EXISTS pi_scheduled_admissions(device TEXT NOT NULL,conversation TEXT NOT NULL,request TEXT NOT NULL,profile TEXT NOT NULL,run TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(device,conversation,request))');
 const get=db.prepare('SELECT profile,run,kind,state FROM pi_scheduled_admissions WHERE device=? AND conversation=? AND request=?');
 const reserve=db.prepare("INSERT OR IGNORE INTO pi_scheduled_admissions VALUES(?,?,?,?,?,?,'reserved',?)");
 const update=db.prepare('UPDATE pi_scheduled_admissions SET state=?,at=? WHERE device=? AND conversation=? AND request=?');
 return {get:(owner,conversation,id)=>get.get(owner,conversation,id),reserve(owner,conversation,id,profile,run,kind){if(!uuid(id)||!uuid(profile)||!uuid(run)||!['schedule','user','operator'].includes(kind))throw Error('Invalid scheduled admission');return reserve.run(owner,conversation,id,profile,run,kind,Date.now()).changes===1},state(owner,conversation,id,value){if(!['reserved','admitted','settled','unadmitted','uncertain'].includes(value))throw Error('Invalid scheduled receipt');update.run(value,Date.now(),owner,conversation,id)}}
}
export function findScheduledAdmission(db,device,conversation,request){if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_scheduled_admissions'").get())return null;return db.prepare('SELECT profile,run,kind,state FROM pi_scheduled_admissions WHERE device=? AND conversation=? AND request=?').get(device,conversation,request)||null}
// Serialize operator/user admission against the same root's settlement boundary.
// A user reply is separate from the automation answer; never create a replacement run on idle.
export function scheduledInputLane({root,sdk,context,active,commit,authorizeUser,onReserved,onAdmitted,onUnadmitted,onUserResult,onUserFailure}){
 let admission=Promise.resolve(),open=true,index=0;const pending=[],seen=new Map();
 function admit(kind,id,content,job){
  if(seen.has(id))return seen.get(id);
  const next=admission.then(async()=>{if(!open||!active())return 'ended';if(kind==='user'&&!await authorizeUser(job))return 'invalid';if(!open||!active())return 'ended';if(!await onReserved(kind,id,job))return 'duplicate';if(!open||!active()){await onUnadmitted(kind,id,job);return 'ended'}
   let sub;try{sub=await root.submit({type:'input',content,requestId:id,whenBusy:'steer',whenIdle:'reject'},context)}catch(error){if(sdk.ConversationIdle&&error instanceof sdk.ConversationIdle){await onUnadmitted(kind,id,job);return 'ended'}await onUserFailure(kind,id,job,error);return 'uncertain'}
   pending.push({kind,id,job,sub});try{await onAdmitted(kind,id,job)}catch{/* Actual SDK admission is retained; never replay on bookkeeping failure. */}return 'delivered';
  });admission=next.catch(()=>{});seen.set(id,next);return next;
 }
 async function drain(original){let answer,originalError;try{answer=await commit(original)}catch(error){originalError=error}
  for(;;){const current=admission;await current;if(current!==admission)continue;const item=pending[index++];if(!item){open=false;break}
   try{const result=await commit(item.sub);await onUserResult(item.kind,item.id,item.job,result)}catch(error){await onUserFailure(item.kind,item.id,item.job,error)}
  }
  if(originalError)throw originalError;return answer;
 }
 return {admit,drain}
}

export const SCHEDULED_RECOVERY_CONFLICT='Interrupted scheduled input requires reconciliation; no automatic replay';
export const SCHEDULED_RECOVERY_MESSAGE='An interrupted scheduled run has unresolved Durable work. Nothing was replayed. Review the previous run and its receipts before resuming this agent; retrying alone will not clear it.';
export async function retrySavedSteeringReply({saved,open,lookup,authorize,finish,checkpoint=async()=>{}}){
 if(saved?.state!=='done')return false;
 const actual=await lookup();if(!actual||!authorize(actual))return false;
 if(actual.status==='answered')return true;
 const entry=await open(saved.box);
 if(entry.kind!=='piTurn'||typeof entry.answer!=='string'||!entry.answer.trim())return false;
 try{await finish(entry.answer);return true}catch{await checkpoint().catch(()=>{});return false}
}
