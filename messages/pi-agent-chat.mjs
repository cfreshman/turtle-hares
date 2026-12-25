import {join,resolve,isAbsolute,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {access,readFile,stat} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {piPublicCatalog,piConversationIdentity} from './pi-model-profiles.mjs'
import {piConversationTurn,disposePiSession} from './pi-conversation-turn.mjs'
import {openDurablePilot,durableUsage} from './pi-durable-pilot.mjs'
import {createLocalPiRuntime,isLocalPiProfile,isMacPiProfile,validPiProvider} from './pi-local-provider.mjs'
import {validRepeatReadCutoff} from './pi-repeat-read-projection.mjs'
import {stationLocalStream} from '../control/station-local-stream.mjs'
import {publicPiActivity,observePublicPiRuntime} from './pi-public-activity.mjs'
import {runPiMaintenance} from './pi-automation.mjs'
import {retrySavedSteeringReply,SCHEDULED_RECOVERY_MESSAGE,findScheduledAdmission} from './pi-scheduled-admission.mjs'
import {RESTART_WRAP_UP} from '../control/restart-wrapup.mjs'
import {safePiFailure,classifyPiFailure} from '../control/chat-diagnostics.mjs'
import {recordPiUsage} from '../control/settings-health.mjs'
import {sealPiTranscript,openPiTranscript} from './pi-native-storage.mjs'

const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
const stopRequest=text=>/^(?:please\s+)?(?:stop|cancel)(?:\s+(?:now|this|that|it|working|what you(?:'re| are) doing))?[!.\s]*$/i.test(text.trim())
const promptFor=(job,profile)=>isLocalPiProfile(profile)?'Current paired request '+job.id+':\n\n'+job.query:'turtle-hares phone wake '+job.id+'. Use read_local_task for this exact job, follow the worker and handoff guidance, and finish with reply_to_chat. The current paired request is:\n\n'+job.query
const projectRoot=fileURLToPath(new URL('..',import.meta.url))
// Named profiles and workspaces are owner-edited on this computer; the phone cannot provision them.
const ownerProfilesPath=new URL('./pi-agent-profiles.json',import.meta.url)
export function piRuntimeModulePaths(){
 const packagePath='@earendil-works/pi-coding-agent/dist/index.js'
 return [join(projectRoot,'messages','node_modules',packagePath),join(projectRoot,'work','puli-pi-sdk-check','node_modules',packagePath)]
}
async function openPiModule(){
 for(const path of piRuntimeModulePaths()){
   try{await access(path)}catch{continue}
   return import(pathToFileURL(path).href)
 }
 throw Error('Pi is not installed on this computer.')
}
export async function openPiRuntime(){
 const pi=await openPiModule()
 return pi.ModelRuntime.create({allowModelNetwork:true,refreshOnCreate:false})
}
export async function openPiAgentRuntime(){
 const pi=await openPiModule()
 const runtime=await pi.ModelRuntime.create({allowModelNetwork:true,refreshOnCreate:false})
 return {pi,runtime}
}

async function openLocalPiAgentRuntime(lease,observe){
 const pi=await openPiModule();
 for(const path of piRuntimeModulePaths()){
   const module=join(dirname(path),'..','..','pi-ai','dist','index.js');
   try{await access(module)}catch{continue}
   const ai=await import(pathToFileURL(module).href);
   return {pi,runtime:await createLocalPiRuntime(pi,ai,lease,observe)}
 }
 throw Error('Local Pi provider runtime unavailable.');
}
export async function readOwnerProfiles(){
 const profiles=JSON.parse(await readFile(ownerProfilesPath,'utf8'))
 if(!Array.isArray(profiles))throw Error('Invalid owner API agent configuration.')
 return profiles.map(profile=>{
   if(!uuid(profile?.id)||typeof profile.name!=='string'||!profile.name.trim()||profile.name.length>96||
      !validPiProvider(profile)||typeof profile.model!=='string'||!profile.model.trim())
     throw Error('Invalid owner API agent configuration.')
   const inputs=Array.isArray(profile.inputs)?[...new Set(profile.inputs.filter(x=>x==='text'||x==='image'))]:['text']
   if(!inputs.includes('text')||isLocalPiProfile(profile)&&inputs.includes('image')||profile.workspace!==undefined&&(typeof profile.workspace!=='string'||!isAbsolute(profile.workspace)))
     throw Error('Invalid owner API agent configuration.')
   return {id:profile.id,name:profile.name.trim(),provider:profile.provider,model:profile.model,
     inputs,workspace:resolve(profile.workspace||projectRoot),...(profile.runtime==='durable'?{runtime:'durable'}:{}),...(typeof profile.thinking==='string'?{thinking:profile.thinking}:{}),...(isMacPiProfile(profile)&&validRepeatReadCutoff(profile.repeatReadProjectionSince)?{repeatReadProjectionSince:profile.repeatReadProjectionSince}:{})}
 })
}

// Pi is another worker kind in the existing paired job/handoff system. Its MCP
// child receives only the locally configured profile UUID; bridge authorization
// derives the current job and pairing from that identity, never model arguments.
export function piAgentChat({db,identity,send,readImages,activity,work,leaseLocalPiModel,loadLocalRuntime=openLocalPiAgentRuntime,loadRuntime=()=>openPiAgentRuntime(),loadProfiles=readOwnerProfiles,loadDurablePilot=openDurablePilot,runMaintenance=runPiMaintenance,clock=Date.now}){
 db.exec('CREATE TABLE IF NOT EXISTS pi_turns (device TEXT NOT NULL, request TEXT NOT NULL, conversation TEXT NOT NULL, seq INTEGER NOT NULL, state TEXT NOT NULL, box TEXT, PRIMARY KEY(device,request));')
 db.exec('CREATE TABLE IF NOT EXISTS pi_sessions (device TEXT NOT NULL, conversation TEXT NOT NULL, box TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(device,conversation));')
 const turns=db.prepare("SELECT rowid AS cursor,box FROM pi_turns WHERE device=? AND conversation=? AND state='done' AND rowid>? ORDER BY rowid")
 const reserve=db.prepare("INSERT OR IGNORE INTO pi_turns VALUES(?,?,?,?, 'started', NULL)")
 const putTurn=db.prepare("UPDATE pi_turns SET state=?,box=? WHERE device=? AND request=? AND state='started'")
 const reqRow=db.prepare('SELECT state,box FROM pi_turns WHERE device=? AND request=?')
 // Only remove this invocation's newly reserved receipt when the SDK explicitly refused before any submission write.
 const releaseUnadmitted=db.prepare("DELETE FROM pi_turns WHERE device=? AND request=? AND conversation=? AND state='started' AND box IS NULL")
 db.exec('CREATE TABLE IF NOT EXISTS pi_turn_failures (device TEXT NOT NULL, request TEXT NOT NULL, stage TEXT NOT NULL, status INTEGER, at INTEGER NOT NULL, PRIMARY KEY(device,request));')
 const failureColumns=new Set(db.prepare('PRAGMA table_info(pi_turn_failures)').all().map(c=>c.name))
 if(!failureColumns.has('category'))db.exec('ALTER TABLE pi_turn_failures ADD COLUMN category TEXT')
 if(!failureColumns.has('code'))db.exec('ALTER TABLE pi_turn_failures ADD COLUMN code TEXT')
 const putFailure=db.prepare('INSERT OR REPLACE INTO pi_turn_failures(device,request,stage,status,at,category,code) VALUES(?,?,?,?,?,?,?)')
 const getFailure=db.prepare('SELECT stage,status,at,category,code FROM pi_turn_failures WHERE device=? AND request=?')
 const getTurnState=db.prepare('SELECT state FROM pi_turns WHERE device=? AND request=?')
 const getNative=db.prepare('SELECT box,updated FROM pi_sessions WHERE device=? AND conversation=?')
 const lastTranscriptFailure=db.prepare("SELECT max(f.at) AS at FROM pi_turn_failures f JOIN pi_turns t ON t.device=f.device AND t.request=f.request WHERE t.device=? AND t.conversation=? AND f.stage IN ('save-transcript','start-turn','resume-turn')")
 const putNative=db.prepare('INSERT OR REPLACE INTO pi_sessions VALUES(?,?,?,?)')
 const active=new Map(),sessions=new Map();let publicActivity;try{publicActivity=publicPiActivity({db,clock})}catch{}
 let runtimePromise,catalogCache=new Map(),catalogPending=new Map(),stopped=false
 const current=()=>{const value=identity();if(stopped||!value?.device||!value?.keys)throw Error('No active pairing.');return value}
 const valid=owner=>!stopped&&identity()?.device===owner.device&&identity()?.keys===owner.keys
 const ensure=owner=>{if(!valid(owner))throw Error('Pairing changed.')}
 const lockFor=(owner,id)=>owner.device+'/'+id
 function beginPublic(operation,p,owner,job){
   if(p.runtime!=='durable')return;
   try{operation.publicActivity=publicActivity?.begin(owner,p.id,()=>valid(owner));}catch{}
   const stream=stationLocalStream({modelId:p.model,onPublicEvent:event=>operation.publicActivity?.append(event)});
   if(stream.begin({...job,model:p.model}))operation.station=stream;
 }
 function observed(runtime,p,operation){return observePublicPiRuntime(runtime,p,operation.station?event=>operation.station.observe(event):undefined)}
 async function endPublic(operation,state){try{await operation.station?.end(state)}finally{await operation.publicActivity?.finish(state)}}
 async function readPublic(agentKey,query,device){const owner=current();if(device!==owner.device||typeof agentKey!=='string'||!agentKey.startsWith('pi/'))throw Error('Invalid paired profile');const p=await readProfile(owner,agentKey.slice(3));if(!publicActivity||!p||p.runtime!=='durable')throw Error('No public activity stream');return publicActivity.read(owner,p.id,query,()=>valid(owner))}
 async function runtime(){
   if(!runtimePromise)runtimePromise=Promise.resolve().then(loadRuntime).catch(error=>{runtimePromise=null;throw error})
   return runtimePromise
 }
 async function available(owner,provider){
   ensure(owner)
   if(provider!=='openrouter')throw Error('API agents use the configured OpenRouter provider.')
   const cached=catalogCache.get(provider)
   if(cached&&clock()-cached.at<60000)return cached.models
   if(!catalogPending.has(provider))catalogPending.set(provider,(async()=>{
     const loaded=await runtime(),rt=loaded.runtime||loaded
     await rt.refresh({providers:['openrouter'],allowNetwork:true})
     const models=await piPublicCatalog(rt,provider)
     catalogCache.set(provider,{at:clock(),models})
     return models
   })().finally(()=>{catalogPending.delete(provider)}))
   const models=await catalogPending.get(provider)
   ensure(owner)
   return models
 }
 async function readProfile(owner,id){
   const profile=(await loadProfiles()).find(item=>item.id===id)||null
   ensure(owner)
   return profile
 }
 async function rows(){
   const owner=current(),items=[]
   for(const p of await loadProfiles()){
     const running=active.get(lockFor(owner,p.id)),busy=!!running; const stopToken=running?.automation?running.runId:running?.job?.id
     items.push({key:'pi/'+p.id,name:p.name,role:isMacPiProfile(p)?'Local worker':isLocalPiProfile(p)?'Local lead':'Worker',host:isMacPiProfile(p)?'Macbroke':'PC',provider:p.provider,model:p.model,
       ...(isLocalPiProfile(p)?{localModel:true,monikers:isMacPiProfile(p)?['Neutrino-2','Neutrino']:['Glimmer','Muse Glimmer']}:{}),color:isLocalPiProfile(p)?'#52c8a8':'#92c9f4',acceptsImage:p.inputs?.includes('image')===true,detail:isMacPiProfile(p)?'Neutrino-2':isLocalPiProfile(p)?'Muse Glimmer 1.5 30B':p.model,thinking:p.thinking||'off',status:busy?'Working':'Ready',busy,...(publicActivity&&p.runtime==='durable'?{publicActivity:true}:{}),...(busy&&!running.controller.signal.aborted&&uuid(stopToken)?{stopToken}:{})})
   }
   ensure(owner);return items
 }
 async function progress(owner,profile,request,summary,phase='working'){
   ensure(owner)
   if(activity)await activity(summary,request,phase,profile.name,clock(),true,'pi/'+profile.id)
 }
 async function finish(profile,job,answer){
   if(work)return work({op:'controller_reply',id:job.id,answer,caller:profile.id})
   return send({author:'system',agentKey:'pi/'+profile.id,agentLabel:profile.name,body:answer,reply:job.phone.message},'reply.'+job.id,job.phone.device)
 }
 async function dismiss(profile,job){
   if(work)return work({op:'dismiss_phone',id:job.id,caller:profile.id}).catch(()=>{})
 }
 async function legacyHistory(owner,conversation,after=0){
   const history=[]
   for(const row of turns.all(owner.device,conversation,after)){
     const item=await owner.keys.open(JSON.parse(row.box))
     if(item.kind!=='piTurn')throw Error('Invalid API conversation entry.')
     history.push({role:'user',content:item.prompt},{role:'assistant',content:item.answer})
   }
   return history
 }
 async function nativeTranscript(owner,conversation){
   const row=getNative.get(owner.device,conversation)
   if(!row)return null
   const value=await openPiTranscript(owner.keys,JSON.parse(row.box),conversation)
   if(value.kind!=='piSession'||!Array.isArray(value.entries))throw Error('Invalid Pi session entry.')
   ensure(owner)
   // Legacy snapshots lack a verified high-water mark. Keep their old fallback
   // rule; newer snapshots supplement only completed turns recorded afterwards.
   if(!Number.isSafeInteger(value.throughRow)||value.throughRow<0){
     if((lastTranscriptFailure.get(owner.device,conversation)?.at||0)>row.updated)return null
   }
   return value
 }
 async function saveTranscript(owner,conversation,session,operation){
   if(!session?.sessionManager)return
   const entries=[session.sessionManager.getHeader(),...session.sessionManager.getEntries()].filter(Boolean)
   // The cursor covers only accepted requests that are represented in this
   // native session, not an incoming request being prepared for a later run.
   const cursor=db.prepare('SELECT rowid AS cursor FROM pi_turns WHERE device=? AND conversation=? AND request=?')
   const throughRow=Math.max(0,...operation.jobs.map(({job})=>cursor.get(owner.device,conversation,job.id)?.cursor||0))
   const box=await sealPiTranscript(owner.keys,{kind:'piSession',body:'Native Pi conversation',entries,throughRow},conversation)
   ensure(owner)
   putNative.run(owner.device,conversation,JSON.stringify(box),clock())
 }
 async function steer(running,p,supplied,eligible){
   const owner=running.owner
   let job=supplied
   await work({op:'accept_handoff',id:job.id,caller:p.id})
   job=await work({op:'read',id:job.id,caller:p.id})
   if(!eligible()||job.pairedRequest===false)throw new DOMException('The paired job closed.','AbortError')
   const conversation=piConversationIdentity(p),previous=reqRow.get(owner.device,job.id)
   if(previous?.state==='done'){
     const entry=await owner.keys.open(JSON.parse(previous.box));await finish(p,job,entry.answer);return 'duplicate'
   }
   const lock=lockFor(owner,p.id)
   let reserved=false
   // Preparing an incoming photo or receiving a checkpoint can outlive the
   // earlier run. Do not reserve its job until the actual native admission.
   // If that run is finished, start an ordinary new turn instead.
   const next=async()=>{await running.done;ensure(owner);return run(job.id,job,eligible)}
   try{
     await running.ready.catch(()=>{})
     ensure(owner)
     if(!eligible()||job.pairedRequest===false)throw new DOMException('The paired job closed.','AbortError')
     if(active.get(lock)!==running||!running.session?.isStreaming)return next()
     const images=job.phone.photo?await readImages({id:job.phone.message,photo:{count:job.phone.photoCount||1}},owner):[]
     ensure(owner)
     const loaded=await runtime(),rt=loaded.runtime||loaded,pi=loaded.pi
     await work({op:'work_checkpoint',id:job.id,caller:p.id,work:{title:'Pi response',next:'Incorporate the latest steering message and verify the result.'}})
     if(!eligible())throw new DOMException('The paired job closed.','AbortError')
     ensure(owner)
     if(active.get(lock)!==running||!running.session?.isStreaming)return next()
     if(!reserve.run(owner.device,job.id,conversation,job.phone.seq||0).changes)return 'duplicate'
     reserved=true
     running.jobs.push({job})
     void progress(owner,p,job.phone.message,'Steering the current Pi turn').catch(()=>{})
     const result=await piConversationTurn(rt,p,{pi,prompt:promptFor(job),images,workspace:p.workspace,session:running.session,signal:running.controller.signal,allowToolReply:true,retainOnError:true})
     if(!['queued','handled'].includes(result.disposition))throw Error('Pi did not admit the steering message.')
     return result.disposition
   }catch(error){
     running.jobs=running.jobs.filter(item=>item.job.id!==job.id)
     if(valid(owner)){
       if(reserved)putTurn.run('failed',null,owner.device,job.id)
       if(error?.name==='AbortError')await dismiss(p,job)
       else await finish(p,job,'The steering message could not be added to the current Pi turn.').catch(()=>{})
     }
     return 'failed'
   }
 }
 async function steerDurable(running,p,job,eligible){
   const owner=running.owner;
   await work({op:'accept_handoff',id:job.id,caller:p.id});
   job=await work({op:'read',id:job.id,caller:p.id});
   await running.ready.catch(()=>{});ensure(owner);
   if(!eligible()||job.pairedRequest===false)throw Error('Current paired request closed.');
   if(!running.durable||active.get(lockFor(owner,p.id))!==running){await running.done;return run(job.id,job,eligible)}
   if(isLocalPiProfile(p)&&job.phone.photo)throw Error('The local Pi profile is text-only.');
   const images=job.phone.photo?await readImages({id:job.phone.message,photo:{count:job.phone.photoCount||1}},owner):[];
   if(!eligible())throw Error('Current paired request closed.');
   if(!running.durable||active.get(lockFor(owner,p.id))!==running){await running.done;return run(job.id,job,eligible)}
   const next=async()=>{await running.done;ensure(owner);if(!eligible())throw Error('Current paired request closed.');return run(job.id,job,eligible)};
   // Serialize SDK admission against the host's settlement/close boundary.
   // Never wait for the next host operation while holding this admission chain.
   const admission=running.steerAdmissions.then(async()=>{
     if(!running.steeringOpen||!running.durable||active.get(lockFor(owner,p.id))!==running)return 'next';
     ensure(owner);if(!eligible()||job.pairedRequest===false)throw Error('Current paired request closed.');
     if(!reserve.run(owner.device,job.id,piConversationIdentity(p),job.phone.seq||0).changes)return 'duplicate';
     running.jobs.push({job});
     try{
       await work({op:'work_checkpoint',id:job.id,caller:p.id,work:{title:'Durable response',next:'Incorporate the latest steering message and verify the result.'}})
       const sub=await running.durable.adapter.submit(job,{prompt:promptFor(job,p),images,steer:true});
       if(sub?.unadmitted==='conversation-idle'){
         running.jobs=running.jobs.filter(x=>x.job.id!==job.id);
         // The adapter verified SDK ConversationIdle by class identity. No admission was written.
         if(valid(owner)&&eligible()&&releaseUnadmitted.run(owner.device,job.id,piConversationIdentity(p)).changes===1)return 'next';
         throw Error('The unadmitted steering receipt changed.');
       }
       running.steering.push({job,sub});return 'queued'
     }catch(error){
       running.jobs=running.jobs.filter(x=>x.job.id!==job.id);
       const failure=classifyPiFailure(error,clock(),{stage:'steering-admission'});
       try{putFailure.run(owner.device,job.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
       console.error('[pi-turn-failure]',JSON.stringify({request:job.id,profile:p.id,...failure}));
       putTurn.run('failed',null,owner.device,job.id);await finish(p,job,'Could not safely steer this Durable request. Please send a new message.').catch(()=>{});return 'failed'
     }
   });
   running.steerAdmissions=admission.catch(()=>{});
   const disposition=await admission;
   return disposition==='next'?next():disposition
 }
 async function group(operation,parent,answer){
   const earlier=operation.jobs.filter(item=>item.job.id!==parent.id)
   if(earlier.length)await work({op:'phone_group_reply',ids:earlier.map(item=>item.job.id),answeredBy:parent.id})
   for(const item of earlier){
     const entry=await parent.keys.seal({kind:'piTurn',body:'API conversation',prompt:item.job.query,answer})
     putTurn.run('done',JSON.stringify(entry),parent.device,item.job.id)
   }
 }
 async function steerAutomation(running,p,job,eligible){
   const owner=running.owner,conversation=piConversationIdentity(p),lock=lockFor(owner,p.id);
   await work({op:'accept_handoff',id:job.id,caller:p.id});job=await work({op:'read',id:job.id,caller:p.id});ensure(owner);
   if(!eligible()||job.pairedRequest===false)throw Error('Current paired request closed.');if(job.phone.photo)throw Error('The local Pi profile is text-only.');
   const previous=reqRow.get(owner.device,job.id);if(previous?.state==='done'){const old=await owner.keys.open(JSON.parse(previous.box));await finish(p,job,old.answer);return 'duplicate'}
   const hook=await running.userReady;if(!hook||active.get(lock)!==running||running.controller.signal.aborted){await finish(p,job,'The scheduled run ended before this message could steer it. Please send a new message.');return 'ended'}
   if(!reserve.run(owner.device,job.id,conversation,job.phone.seq||0).changes)return 'duplicate';
   try{await work({op:'work_checkpoint',id:job.id,caller:p.id,work:{title:'Steering scheduled work',next:'Incorporate the current paired message into the active agent conversation.'}});
    const status=await hook(job,promptFor(job,p));if(status==='delivered'){void progress(owner,p,job.phone.message,'Steering the current scheduled run').catch(()=>{});return 'queued'}
    if(status==='ended'||status==='invalid'){if(releaseUnadmitted.run(owner.device,job.id,conversation).changes!==1)throw Error('Steering receipt changed.');await finish(p,job,'The scheduled run ended before this message could steer it. Please send a new message.');return 'ended'}if(status!=='duplicate')putTurn.run('failed',null,owner.device,job.id);return status;
   }catch(error){if(valid(owner))putTurn.run('failed',null,owner.device,job.id);throw error}
 }
 async function run(id,supplied,eligible=()=>true){
   const owner=current()
   let job=supplied||await work({op:'read',id})
   const worker=job.desktop?.worker
   if(!job.phone||!uuid(job.id)||worker?.kind!=='pi'||!uuid(worker.threadId)||job.phone.device!==owner.device)throw Error('Invalid Pi job.')
   const p=await readProfile(owner,worker.threadId)
   if(!p||worker.model!==p.model||!supplied&&job.phone.agentKey!=='pi/'+p.id)throw Error('That API agent no longer exists.')
   const lock=lockFor(owner,p.id),running=active.get(lock)
   if(running){
     if(running.automation){if(stopRequest(job.query)){running.controller.abort();await running.done;await finish(p,job,"Stopped.");return}return steerAutomation(running,p,job,eligible)}
     if(stopRequest(job.query)){
       running.stopping=true;running.controller.abort();await running.done
       await finish(p,job,'Stopped.')
     }else if(p.runtime==='durable')return steerDurable(running,p,job,eligible);else return steer(running,p,job,eligible)
     return
   }
   const previous=reqRow.get(owner.device,job.id)
   if(previous?.state==='done'){
     const entry=await owner.keys.open(JSON.parse(previous.box))
     if(job.stage!=='Work in progress'||findScheduledAdmission(db,owner.device,piConversationIdentity(p),job.id)?.kind==='user')await finish(p,job,entry.answer)
     return
   }
   const conversation=piConversationIdentity(p),seq=job.phone.seq||0
   const newlyReserved=!!reserve.run(owner.device,job.id,conversation,seq).changes;
   if(!newlyReserved&&(p.runtime!=='durable'||previous?.state!=='started')){
     await finish(p,job,'The previous request was interrupted; send a new message if you want to retry.');return
   }
   const controller=new AbortController(),operation={controller,stopping:false,session:null,sessionKey:null,job,jobs:[{job}],owner}
   operation.ready=new Promise((resolve,reject)=>{operation.resolveReady=resolve;operation.rejectReady=reject})
   operation.ready.catch(()=>{})
   active.set(lock,operation)
   operation.done=(async()=>{
     let stage='handoff'
     try{
       await work({op:'accept_handoff',id:job.id,caller:p.id})
       job=await work({op:'read',id:job.id,caller:p.id})
       if(!eligible()||job.pairedRequest===false)throw new DOMException('The paired job closed.','AbortError')
       stage='workspace'
       const info=await stat(p.workspace)
       if(!info.isDirectory())throw Error('The configured workspace is unavailable.')
       stage='restore-session'
       const key=lock+'/'+conversation+'/'+p.workspace
       operation.sessionKey=key
       operation.session=sessions.get(key)||null
       // A live native Pi session already contains its own history and
       // compaction. Avoid decrypting the entire saved transcript on every turn.
       const native=operation.session?null:await nativeTranscript(owner,conversation)
       const after=native&&Number.isSafeInteger(native.throughRow)?native.throughRow:null
       const local=isLocalPiProfile(p);
       if(local){
         stage='provider-availability';
         if(typeof leaseLocalPiModel!=='function')throw Error('Local Pi engine unavailable.');
         operation.localLease=await leaseLocalPiModel({model:p.model,signal:controller.signal,progress:text=>{if(text&&valid(owner))void progress(owner,p,job.phone.message,text).catch(()=>{})}});
         operation.localRuntime=await loadLocalRuntime(isMacPiProfile(p)?{...operation.localLease,repeatReadProjectionSince:p.repeatReadProjectionSince}:operation.localLease);
       }
       const [restored,loaded]=await Promise.all([operation.session||native&&after===null?[]:legacyHistory(owner,conversation,after??0),local?operation.localRuntime:runtime()])
       beginPublic(operation,p,owner,job);
       const rt=observed(loaded.runtime||loaded,p,operation),pi=loaded.pi
       stage='provider-availability'
       if(!local)await available(owner,p.provider)
       ensure(owner)
       stage='read-attachments'
       if(local&&job.phone.photo)throw Error('The local Pi profile is text-only.');
       const images=job.phone.photo?await readImages({id:job.phone.message,photo:{count:job.phone.photoCount||1}},owner):[]
       ensure(owner)
       await progress(owner,p,job.phone.message,'Thinking').catch(()=>{})
       const prompt=promptFor(job,p)
       stage=operation.session?'resume-turn':'start-turn'
       let result;
       if(p.runtime==='durable'){
         const lookupJob=async id=>work({op:'read',id,caller:p.id}).catch(()=>null);
         const authorized=async candidate=>{
           if(!valid(owner)||controller.signal.aborted||!eligible())return false;
           const latest=await lookupJob(candidate.id);
           return latest?.pairedRequest===true&&latest.phone?.device===owner.device&&latest.desktop?.worker?.threadId===p.id&&latest.desktop.worker.model===p.model;
         };
         operation.steering=[];operation.steeringOpen=false;operation.steerAdmissions=Promise.resolve();
         const pilot=await loadDurablePilot({pi,runtime:rt,profile:p,db,owner,conversation,native,history:restored,newRequestId:newlyReserved?job.id:undefined,operation,isCurrent:()=>valid(owner),lookupJob,eligible:authorized,signal:controller.signal,observe:operation.station?event=>operation.station.observe(event):undefined});
         if(pilot.recovered){operation.resolveReady(null);result=pilot.recovered}
         else{
           operation.durable=pilot;
           const abort=()=>{void pilot.adapter.abort().catch(()=>{})};
           controller.signal.addEventListener('abort',abort,{once:true});
           try{
             controller.signal.throwIfAborted();
             const beforeUsage=await pilot.adapter.usage().catch(()=>null);
             const submission=await pilot.adapter.submit(job,{prompt,images});operation.steeringOpen=true;operation.resolveReady(pilot);
             let settled=await pilot.adapter.wait(job,submission),steerIndex=0;
             for(;;){
               const pending=operation.steerAdmissions;await pending;
               if(pending!==operation.steerAdmissions)continue;
               const item=operation.steering[steerIndex++];
               if(!item){operation.steeringOpen=false;break;}
               if(item.operator){try{const advisory=await pilot.adapter.waitWrapUp(item.sub);if(advisory?.answer)settled=advisory}catch{controller.signal.throwIfAborted();/* Advisory failure must not replace the already settled user job. */}}else settled=await pilot.adapter.wait(item.job,item.sub);
             }
             const afterUsage=await pilot.adapter.usage().catch(()=>null);
             result={answer:settled.answer,usage:beforeUsage&&afterUsage?durableUsage(beforeUsage,afterUsage,p):undefined};
           }finally{operation.steeringOpen=false;await operation.steerAdmissions;controller.signal.removeEventListener('abort',abort);await pilot.close();operation.durable=null}
         }
       }else result=await piConversationTurn(rt,p,{pi,history:restored,transcript:native,prompt,images,workspace:p.workspace,session:operation.session,signal:controller.signal,allowToolReply:true,retainOnError:true,
         onSession:session=>{operation.session=session;sessions.set(key,session);operation.resolveReady(session)},
         onProgress:(summary,phase)=>{if(valid(owner)&&!controller.signal.aborted)void progress(owner,p,operation.jobs.at(-1).job.phone.message,summary,phase).catch(()=>{})}})
       ensure(owner)
       stage='save-and-deliver'
       const delivery=operation.jobs.at(-1).job
       // Numeric provider estimates only; telemetry never blocks a real reply.
       try{recordPiUsage(db,{device:owner.device,request:delivery.id,agent:p.name,usage:result.usage,at:clock()})}catch{}
       const reads=await Promise.all(operation.jobs.map(item=>work({op:'read',id:item.job.id,caller:p.id})))
       const latest=reads.findLast(item=>item.status==='answered'&&typeof item.answer==='string')||reads.at(-1)
       const completed=latest.status==='answered'&&typeof latest.answer==='string'
       const answer=completed?latest.answer:result.answer||(latest.stage==='Work in progress'?latest.phone?.ack?.body:undefined)
       if(typeof answer!=='string'||!answer.trim())throw Error('The Pi turn ended without text or a recorded Chat reply.')
       operation.station?.final(answer);
       const entry=await owner.keys.seal({kind:'piTurn',body:'API conversation',prompt:delivery.query,answer,usage:result.usage})
       putTurn.run('done',JSON.stringify(entry),owner.device,delivery.id)
       stage='save-transcript'
       try{await saveTranscript(owner,conversation,result.session,operation)}catch(error){
         // A failed local snapshot must not discard an already valid model reply.
         const failure=classifyPiFailure(error,clock(),{stage})
         try{putFailure.run(owner.device,job.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
         console.error('[pi-turn-failure]',JSON.stringify({request:job.id,profile:p.id,...failure}))
       }
       ensure(owner)
       stage='deliver-reply'
       if(!completed&&result.answer&&latest.desktop?.worker?.threadId===p.id)await finish(p,delivery,result.answer)
       await group(operation,{...latest,keys:owner.keys,device:owner.device},answer)
       operation.completed=true;
     }catch(error){
       operation.rejectReady?.(error)
       // The cache must never retain a failed or disposed Pi session. Retain the last verified snapshot.
       if(operation.sessionKey&&sessions.get(operation.sessionKey)===operation.session)sessions.delete(operation.sessionKey)
       if(operation.session)await disposePiSession(operation.session).catch(()=>{})
       if(valid(owner)){
         if(error?.name!=='AbortError'){
           const status=error?.status??error?.statusCode
           // Record only normalized diagnostics, even if delivery failed after the turn was saved.
           const failure=classifyPiFailure(error,clock(),{stage})
           try{putFailure.run(owner.device,job.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
           console.error('[pi-turn-failure]',JSON.stringify({request:job.id,profile:p.id,...failure}))
         }
         const aborted=error?.name==='AbortError'
         const delivery=operation.jobs.at(-1).job
         const latest=aborted?null:await work({op:'read',id:delivery.id,caller:p.id}).catch(()=>null)
         if(valid(owner)){
           // Keep a real reply that was already delivered even when later model bookkeeping failed.
           let recovered=false
           if(latest?.status==='answered'&&typeof latest.answer==='string'&&latest.answer.trim()){
             try{
               const entry=await owner.keys.seal({kind:'piTurn',body:'API conversation',prompt:job.query,answer:latest.answer})
               ensure(owner)
               putTurn.run('done',JSON.stringify(entry),owner.device,delivery.id);recovered=true
             }catch{}
           }
           if(!recovered)putTurn.run('failed',null,owner.device,delivery.id)
           if(aborted)for(const item of operation.jobs)await dismiss(p,item.job)
           else if(latest&&latest.status!=='answered'&&(error?.scheduledRecovery||latest.stage!=='Work in progress'))
             await finish(p,delivery,error?.scheduledRecovery?SCHEDULED_RECOVERY_MESSAGE:'The Pi agent could not complete the request. Check its workspace or try again.').catch(()=>{})
         }
       }
     }finally{
       try{await operation.localRuntime?.runtime?.dispose?.()}catch{}try{await endPublic(operation,operation.completed?'completed':controller.signal.aborted?'cancelled':'failed')}catch{}finally{operation.localLease?.close()}
       active.delete(lock)
       if(valid(owner))await progress(owner,p,operation.jobs.at(-1).job.phone.message,'',operation.stopping?'withdrawn':'idle').catch(()=>{})
     }
   })()
   return operation.done
 }
 async function profile(key){
   const owner=current(),id=String(key||'').slice(3)
   if(!uuid(id))return null
   return readProfile(owner,id)
 }
 async function startAutomation(run,instruction,{eligible,onStart,onEnd}){
   const owner=current(),p=await profile(run.agent);
   if(!isLocalPiProfile(p)||run.owner!==owner.device||!uuid(run.id)||!eligible())throw Error('Local automation target unavailable.');
   const lock=lockFor(owner,p.id);
   if(active.has(lock))throw Error('Local engine busy.');
   const controller=new AbortController(),operation={controller,owner,automation:true,runId:run.id};
   let registerWrapUp,registerUserSteer;operation.wrapReady=new Promise(resolve=>{registerWrapUp=resolve});operation.userReady=new Promise(resolve=>{registerUserSteer=resolve});
   const currentRun=()=>valid(owner)&&!controller.signal.aborted&&active.get(lock)===operation&&eligible();
   active.set(lock,operation);
   let releaseReady,rejectReady;const ready=new Promise((res,rej)=>{releaseReady=res;rejectReady=rej});
   operation.done=(async()=>{
     let started=false,completed=false,stage='provider-availability';
     try{
       operation.localLease=await leaseLocalPiModel({model:p.model,signal:controller.signal,rejectIfBusy:true});
       if(!currentRun())throw Error('Automation inactive.');
       if(run.busy_policy==='queue'&&Date.now()-run.due>=run.queue_expiry_ms)throw Error('Automation expired.');
       onStart(p);started=true;releaseReady();
       beginPublic(operation,p,owner,{type:'pi-automation',model:p.model,automation:{id:run.id,agent:run.agent,owner:owner.device}});
       const observe=event=>operation.station?.observe(event);
       operation.localRuntime=await loadLocalRuntime(isMacPiProfile(p)?{...operation.localLease,repeatReadProjectionSince:p.repeatReadProjectionSince}:operation.localLease);
       const runtime=observed(operation.localRuntime.runtime||operation.localRuntime,p,operation),pi=operation.localRuntime.pi;
       stage='start-turn';
       const conversation=piConversationIdentity(p),exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pi_durable_commits'").get()&&db.prepare('SELECT 1 FROM pi_durable_commits WHERE device=? AND conversation=? LIMIT 1').get(owner.device,conversation);
       const native=exists?null:await nativeTranscript(owner,conversation),after=native&&Number.isSafeInteger(native.throughRow)?native.throughRow:null;const history=exists||native&&after===null?[]:await legacyHistory(owner,conversation,after??0);
       const lookupJob=async id=>work({op:'read',id,caller:p.id}).catch(()=>null);const authorizeUser=async job=>{if(!currentRun())return false;const latest=await lookupJob(job.id);return latest?.pairedRequest===true&&latest.phone?.device===owner.device&&latest.desktop?.worker?.threadId===p.id&&latest.desktop.worker.model===p.model};
       const onUserResult=async(job,answer)=>{ensure(owner);const actual=await lookupJob(job.id);if(!actual)throw Error('Paired steering receipt unavailable.');const final=actual.status==='answered'&&typeof actual.answer==='string'?actual.answer:answer||(actual.stage==='Work in progress'?actual.phone?.ack?.body:undefined);if(!final?.trim())throw Error('Steering ended without a verified reply.');const box=await owner.keys.seal({kind:'piTurn',body:'API conversation',prompt:job.query,answer:final});putTurn.run('done',JSON.stringify(box),owner.device,job.id);if(actual.status!=='answered'&&answer)await finish(p,job,final)};
       const onUserFailure=async(job,error)=>{if(!valid(owner))return false;const saved=reqRow.get(owner.device,job.id);const authorized=actual=>valid(owner)&&actual?.pairedRequest===true&&actual.phone?.device===owner.device&&actual.desktop?.worker?.threadId===p.id&&actual.desktop.worker.model===p.model;if(saved?.state==='done')return retrySavedSteeringReply({saved,open:box=>owner.keys.open(JSON.parse(box)),lookup:()=>lookupJob(job.id),authorize:authorized,finish:answer=>finish(p,job,answer),checkpoint:()=>work({op:'work_checkpoint',id:job.id,caller:p.id,work:{title:'Saved reply awaiting delivery',next:'Retry the exact saved response; no new inference is needed.'}})});putTurn.run('failed',null,owner.device,job.id);const actual=await lookupJob(job.id);if(authorized(actual)&&actual.status!=='answered')await finish(p,job,'The scheduled steering could not be confirmed; no separate model run was started.').catch(()=>{});return false};
       const result=await runMaintenance({profile:p,owner,db,runtime,pi,run,instruction,active:currentRun,signal:controller.signal,observe,registerWrapUp,registerUserSteer,isOwnerCurrent:()=>valid(owner),native,history,lookupJob,authorizeUser,onUserResult,onUserFailure});
       operation.station?.final(result.answer);completed=true;onEnd('completed',result.answer);
     }catch(error){
       if(!started)rejectReady(error);
       else if(controller.signal.aborted)onEnd('needs_input');
       else{
         const failure=classifyPiFailure(error,clock(),{stage:error?.piDiagnostic?.stage||stage});
         try{putFailure.run(owner.device,run.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
         console.error('[pi-automation-failure]',JSON.stringify({run:run.id,profile:p.id,...failure}));
         onEnd('failed',undefined,failure);
       }
     }
     finally{registerWrapUp(null);registerUserSteer(null);try{await operation.localRuntime?.runtime?.dispose?.()}catch{}try{await endPublic(operation,completed?'completed':controller.signal.aborted?'cancelled':'failed')}catch{}finally{operation.localLease?.close();active.delete(lock)}}
   })();
   await ready;return {accepted:true};
 }
 const recovering=new Set()
 async function recover(job,eligible){
   const owner=current(),expected=job.desktop.worker
   const assigned=await work({op:'read',id:job.id})
   const worker=assigned?.desktop?.worker
   if(!valid(owner)||!eligible()||!assigned?.pairedRequest||assigned.phone?.device!==owner.device||assigned.phone.sent||assigned.answer||
      worker?.kind!=='pi'||worker.state!=='sent'||!worker.sentAt||worker.threadId!==expected.threadId||worker.turnId!==expected.turnId||
      recovering.has(job.id)||reqRow.get(owner.device,job.id)||getFailure.get(owner.device,job.id))throw Error('The original Pi assignment is no longer eligible for recovery.')
   recovering.add(job.id)
   void run(job.id,assigned,eligible).catch(error=>{
     const failure=classifyPiFailure(error,clock(),{stage:'handoff'})
     try{putFailure.run(owner.device,job.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
   }).finally(()=>recovering.delete(job.id))
 }
 async function dispatch(job,eligible,ready,agentKey){
   const owner=current(),p=await profile(agentKey)
   if(!p)throw Error('The selected Pi agent is unavailable.')
   const target={threadId:p.id,turnId:randomUUID(),actor:p.name,model:p.model,thinking:p.thinking||'off',slot:'api',kind:'pi',mode:'delivered'}
   ready(target)
   // Let the handoff commit its sent receipt before Pi acknowledges it.
   setImmediate(async()=>{
     try{
       if(!valid(owner)||!eligible())return
       const assigned=await work({op:'read',id:job.id})
       const worker=assigned?.desktop?.worker
       if(!valid(owner)||!eligible()||assigned?.pairedRequest===false||
          worker?.kind!=='pi'||worker.threadId!==target.threadId||worker.turnId!==target.turnId||worker.state!=='sent')return
       await run(job.id,assigned,eligible)
     }catch(error){
       const failure=classifyPiFailure(error,clock(),{stage:'handoff'})
       try{putFailure.run(owner.device,job.id,failure.stage,failure.status??null,failure.at??0,failure.category??null,failure.code??null)}catch{}
     }
   })
   return target
 }
 async function wrapUp(requestId){
   const owner=current(),profiles=await loadProfiles();ensure(owner);const results=[];
   for(const [lock,operation] of active){if(!lock.startsWith(owner.device+'/'))continue;const p=profiles.find(x=>lock===lockFor(owner,x.id));if(!p){results.push(Promise.resolve({agent:'Pi profile',state:'unavailable'}));continue}
    const currentRun=()=>valid(owner)&&active.get(lock)===operation&&!operation.controller.signal.aborted;
    if(!operation.wrapUp){operation.wrapUp=(async()=>{if(!currentRun())return 'ended';if(operation.automation){const hook=await operation.wrapReady;if(!hook||!currentRun())return 'ended';return hook(requestId)}
      await operation.ready.catch(()=>{});if(!currentRun())return 'ended';if(p.runtime==='durable'){if(!operation.durable||!operation.steerAdmissions||!operation.steeringOpen)return 'ended';const next=operation.steerAdmissions.then(async()=>{if(!currentRun()||!operation.steeringOpen||!operation.durable)return 'ended';const sub=await operation.durable.adapter.submitWrapUp(requestId);if(sub?.unadmitted==='conversation-idle')return 'ended';operation.steering.push({operator:true,sub});operation.station?.observe({stage:'Wrap-up requested.'});return 'delivered'});operation.steerAdmissions=next.catch(()=>{});return next}
      if(!operation.session?.isStreaming)return 'ended';if(typeof operation.session.steer!=='function')return 'unsupported';const disposition=await operation.session.steer(RESTART_WRAP_UP);return ['queued','handled'].includes(disposition)?'delivered':'uncertain'
    })().catch(()=> 'uncertain')};results.push(operation.wrapUp.then(state=>({agent:p.name,state})))}
   return Promise.all(results)
 }
 function stopNamed(key,text,device,expected){
   // Existing deterministic stop vocabulary; never create or prompt a session.
   if(typeof key!=='string'||!key.startsWith('pi/')||typeof text!=='string'||!stopRequest(text.trim()))return false
   const id=key.slice(3)
   if(!uuid(id)||stopped||identity()?.device!==device)return false
   const owner=current(),running=active.get(lockFor(owner,id))
   if(!running)return false; const token=running.automation?running.runId:running.job?.id; if(expected!==undefined&&(running.controller.signal.aborted||!uuid(expected)||token!==expected))return false
   running.stopping=true;running.controller.abort();return true
 }
 async function stop(){
   if(stopped)return
   stopped=true
   for(const operation of active.values())operation.controller.abort()
   await Promise.all([...active.values()].map(operation=>operation.done))
   await Promise.all([...sessions.values()].map(disposePiSession))
   sessions.clear()
   const loaded=await runtimePromise?.catch(()=>null)
   await (loaded?.runtime||loaded)?.dispose?.()
 }
 function diagnostic(id,device){
   const owner=current()
   if(device!==owner.device||!uuid(id))throw Error('No current paired request.')
   const turn=getTurnState.get(device,id),failure=getFailure.get(device,id)
   if(!turn&&!failure)return {state:'no-recorded-turn'}
   ensure(owner)
   return {state:turn?.state||'unknown',...(failure?{failure:safePiFailure(failure.stage,failure.status,failure.at,failure)}:{})}
 }
 function automationActive(runId,profileId,ownerId){try{const owner=current(),o=active.get(lockFor(owner,profileId));return owner.device===ownerId&&o?.automation===true&&o.runId===runId&&!o.controller.signal.aborted}catch{return false}}
 return {rows,profile,run,dispatch,recover,stop,diagnostic,stopNamed,wrapUp,startAutomation,automationActive,readPublic}
}
