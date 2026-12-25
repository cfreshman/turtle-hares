import {createAutomationStore} from './scheduler.mjs'
const routes=new Set(['automation-list','automation-save','automation-cancel','automation-history','automation-claim','automation-report','automation-reconcile','hibernate-state','hibernate-set','hibernate-report','receiver-boot','restart-hold','receiver-ready','restart-hold-state','restart-hold-cancel'])
export const automationRoute=name=>routes.has(name)
const body=(status,value)=>({status,body:value})
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)
function validEnvelope(e,device,role){
 return e&&typeof e==='object'&&e.device===device&&e.from===role&&uuid(e.id)&&typeof e.iv==='string'&&/^[\w-]+$/.test(e.iv)&&typeof e.box==='string'&&/^[\w-]+$/.test(e.box)
}
export function createAutomationLane({path,paired,currentOwner,wake=()=>{},clock=Date.now,admissionsPaused=()=>false}){
 const store=createAutomationStore(path,{clock})
 async function request(auth,route,data){
  if(!automationRoute(route))return body(404,{error:'Unknown automation operation'})
  if(!auth||auth.scope==='speech')return body(403,{error:'General pairing required'})
  // Revalidate every call, including WebSocket sessions and changes of pairing.
  const actual=await paired(auth.token,auth.device)
  if(!actual||actual.role!==auth.role||actual.device!==auth.device)return body(401,{error:'Pairing changed'})
  const owner=actual.device
  const pc=actual.role==='pc'
  try{
   if(route==='hibernate-state')return body(200,{hibernate:store.hibernateState(owner)})
   if(route==='hibernate-set'){
    if(pc)return body(403,{error:'Only the paired Companion may change hibernate mode'})
    try{const hibernate=store.hibernateSet(owner,data);wake(owner,'hibernate');return body(200,{hibernate})}
    catch(e){return body(409,{error:'Hibernate state changed or invalid request',hibernate:store.hibernateState(owner)})}
   }
   if(route==='hibernate-report'){
    if(!pc)return body(403,{error:'Only the paired receiver may report host status'})
    try{const hibernate=store.hibernateReport(owner,data);wake(owner,'hibernate-status');return body(200,{hibernate})}
    catch(e){return body(409,{error:'Hibernate report is stale or invalid',hibernate:store.hibernateState(owner)})}
   }
   if(['receiver-boot','restart-hold','receiver-ready','restart-hold-state','restart-hold-cancel'].includes(route)){
    if(!pc)return body(403,{error:'Only the paired receiver may report its boot lifecycle'})
    const value=route==='receiver-boot'?store.receiverBoot(owner,data):route==='restart-hold'?store.holdForRestart(owner,data):route==='restart-hold-state'?store.restartHoldState(owner,data):route==='restart-hold-cancel'?store.cancelRestartHold(owner,data):store.receiverReady(owner,data)
    if(route!=='restart-hold-state')wake(owner,'automations');return body(200,value)
   }
   if(route==='automation-list')return body(200,{automations:store.list(owner)})
   if(route==='automation-history')return body(200,{runs:store.history(owner,data.id)})
   if(route==='automation-save'){
    // The relay stores ciphertext, never an instruction string. The receiving PC
    // must decrypt and compare the protected target/schedule to these scheduling fields.
    if(!validEnvelope(data.envelope,owner,actual.role))return body(400,{error:'Encrypted paired instruction required'})
    const result=store.save(owner,{...data,envelope:JSON.stringify(data.envelope)})
    wake(owner,'automations')
    return body(200,{automation:result})
   }
   if(route==='automation-cancel'){const result=store.cancel(owner,data.id,data.version);wake(owner,'automations');return body(200,{automation:result})}
   if(!pc)return body(403,{error:'Only the paired receiver may dispatch automation runs'})
   if(route==='automation-claim'){if(admissionsPaused())return body(200,{run:null});store.due(owner);return body(200,{run:store.claim(owner,data.targets)})}
   if(route==='automation-reconcile')return body(200,{runs:store.unresolved(owner)})
   if(route==='automation-report'){const result=store.report(owner,data.id,data.expected,data.state,data.error);wake(owner,'automations');return body(200,{run:result})}
  }catch(e){return body(409,{error:'Automation operation failed',reason:e.message})}
 }
 // Only the internal hub event bus may supply event identities; there is no public event publish endpoint.
 async function publish(topic,event){const owner=await currentOwner();if(!owner||admissionsPaused())return [];const ids=store.event(owner,{...event,topic});if(ids.length)wake(owner,'automation-due');return ids}
 let running=false
 async function tick(){
  if(running)return
  running=true
  try{const owner=await currentOwner();if(owner&&!admissionsPaused()&&store.due(owner).length)wake(owner,'automation-due')}finally{running=false}
 }
 const timer=setInterval(()=>void tick().catch(()=>{}),1000);timer.unref()
 // Internal typed Rain capability only: its authenticated lane cannot
 // change desired mode or report any other host.
 async function rainMode(owner){if(owner!==await currentOwner())return null;return store.hibernateState(owner)}
 async function rainStatus(owner,{version,state}){
   if(owner!==await currentOwner()||!['unloaded','ready','pending','unavailable','unsupported'].includes(state))return false
   const mode=store.hibernateState(owner);if(version!==mode.version)return false
   const mapped=state==='unloaded'&&mode.enabled?'hibernated':state==='ready'&&!mode.enabled?'active':state==='pending'?mode.enabled?'draining':'resuming':state==='unsupported'?'unsupported':state==='unavailable'?'error':'pending'
   const detail=state==='unsupported'?'Installed Rain client has no verified model lifecycle.':state==='unavailable'?'Supertonic lifecycle could not be verified.':'Supertonic only; timers, playback and management remain available.'
   store.hibernateReport(owner,{version,hosts:[{id:'rain',label:'Rain',state:mapped,detail}]});wake(owner,'hibernate-status');return true
 }
 return {request,publish,tick,rainMode,rainStatus,close(){clearInterval(timer);store.close()}}
}

