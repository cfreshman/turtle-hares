/** Only the actual scheduled owner run may request this context. No phone
 * message, thread impersonation or newly granted capability is manufactured. */
export function resolveAutomationContext({args,read,mobile}){
 const runId=args.automationRun;
 if(runId===undefined)return null;
 const inspect=()=>{
  try{
   const job=read(runId),a=job.automation;
   if(job.type!=='pi-automation'||job.status!=='running'||a?.run!==runId||a.agent!=='pi/'+args.caller||!a.actor||!mobile.owns(a.owner)||!mobile.piAutomationActive(runId,args.caller,a.owner))return null;
   return job;
  }catch{return null}
 };
 const job=inspect();
 if(!job)throw Error('The scheduled owner run is not active or is assigned to another agent.');
 return {job,actor:job.automation.actor,agentKey:job.automation.agent,owner:job.automation.owner,active:()=>!!inspect(),ownsJob:id=>id===job.id&&!!inspect()};
}
