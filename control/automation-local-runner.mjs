import {randomUUID} from 'node:crypto'
import {automationFailureSummary} from './chat-diagnostics.mjs'
const terminal={completed:'completed',failed:'failed',cancelled:'failed',paused:'uncertain',needs_input:'uncertain'}
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function decodeRun(run,message){
 const payload=JSON.parse(message.body)
 if(message.kind!=='automation-definition'||!uuid(run.id)||run.id!==run.dispatch_id||payload.agent!==run.agent||typeof payload.instruction!=='string'||!payload.instruction.trim()||
    payload.busyPolicy!==run.busy_policy||payload.queueExpiryMs!==run.queue_expiry_ms||!same(payload.schedule,JSON.parse(run.schedule||'null')))throw Error('Automation authorization does not match this run')
 return payload
}
// The local worker runs an ordinary durable local job ID, with automation
// provenance and no phone receipt, simulated chat or external agent dispatch.
export function createLocalAutomationRunner({api,open,owns,device,targetActivity,findJob,createJob,clock=Date.now,isSuspended=()=>false}){
 let busy=false
 async function pump(){
  if(busy)return
  const owner=device();if(!owner||!owns(owner))return
  busy=true
  try{
   const report=(run,expected,state,error)=>api('automation-report',{id:run.id,expected,state,...(error?{error}:{})})
   const unresolved=await api('automation-reconcile',{})
   for(const run of unresolved.runs||[]){
    if(!owns(owner))return
    const job=findJob(run.id)
    if(run.state==='dispatching'){
     if(job)await report(run,'dispatching','accepted')
     else await report(run,'dispatching','queued') // no job reserved; safe, same durable run ID
    }else if(job&&terminal[job.status]&&run.state!=='uncertain')await report(run,run.state,terminal[job.status],job.status==='failed'&&job.piFailure?automationFailureSummary(job.piFailure):undefined)
   }
   if(isSuspended())return
   const targets=await targetActivity()
   if(!owns(owner))return
   const response=await api('automation-claim',{targets})
   const run=response.run
   if(!run)return
   if(run.owner!==owner||!owns(owner))return
   if(isSuspended()){await report(run,'dispatching','discarded','System hibernation');return}
   let payload
   try{payload=decodeRun(run,await open(JSON.parse(run.envelope)))}catch{await report(run,'dispatching','failed','Invalid encrypted automation definition');return}
   // Recheck real target status after the hub claim. No double reservation or
   // dispatch on pairing change, expired queue or stale UI state.
   const latest=await targetActivity()
   if(!owns(owner))return
   if(isSuspended()){await report(run,'dispatching','discarded','System hibernation');return}
   if(run.busy_policy==='queue'&&clock()-run.due>=run.queue_expiry_ms){await report(run,'dispatching','expired');return}
   if(latest[run.agent]!=='idle'){
    const state=latest[run.agent]==='busy'&&run.busy_policy==='discard'?'discarded':'queued'
    await report(run,'dispatching',state);return
   }
   try{await createJob(run,payload,owner);await report(run,'dispatching','accepted')}
   catch(e){if(findJob(run.id))await report(run,'dispatching','accepted');else if(e?.message==='Automation expired.')await report(run,'dispatching','expired');else if(e?.message==='Local engine busy.')await report(run,'dispatching',run.busy_policy==='discard'?'discarded':'queued');else await report(run,'dispatching','failed','Local job was not created')}
  }finally{busy=false}
 }
 return {pump}
}
