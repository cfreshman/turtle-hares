import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {piAgentChat,piRuntimeModulePaths,readOwnerProfiles} from '../messages/pi-agent-chat.mjs'
import {piDevelopmentTools,piConversationTurn,disposePiSession} from '../messages/pi-conversation-turn.mjs'
import {openPiTranscript} from '../messages/pi-native-storage.mjs'

const db=new DatabaseSync(':memory:')
let refuseSnapshot=false
const keys={seal:async v=>{if(refuseSnapshot&&v.kind==='piSession')throw Error('synthetic snapshot write failure');return {data:structuredClone(v)}},open:async v=>structuredClone(v.data)}
let owner={device:'phone-a',keys}
const second=randomUUID()
const model={id:'~openai/gpt-sol-latest',provider:'openrouter',name:'Sol Latest',api:'openai-completions',input:['text','image'],reasoning:true,contextWindow:1050000,maxTokens:128000}
const profiles=[...(await readOwnerProfiles()).filter(profile=>profile.name==='Dumbo'),{id:second,name:'Sol text',provider:model.provider,model:model.id,inputs:['text'],workspace:process.cwd()}]
const first=profiles[0].id
assert.equal(profiles[0].name,'Dumbo')
assert(profiles[0].workspace)
let calls=0,creates=0,photos=0
const histories=[],created=[],activities=[],sent=[],jobs=new Map(),refreshes=[],groups=[],checkpoints=[]
let releaseSlow,releasePhoto,photoReading=false,holdPhoto=false
const pi={
 createMcpExtension:options=>()=>({options}),createToolSearchExtension:()=>()=>({}),
 SessionManager:{inMemory(cwd,_options,entries){return{messages:(entries||[]).filter(e=>!e.type||e.type==='message').map(e=>e.message||e),appendMessage(message){this.messages.push({type:'message',message})},getHeader:()=>null,getEntries(){return this.messages},buildSessionContext(){return{messages:this.messages.filter(entry=>!entry.type||entry.type==='message').map(entry=>entry.message||entry)}}}}},
 SettingsManager:{inMemory:()=>({})},DefaultResourceLoader:class{async reload(){}},
 async createAgentSession(options){
   creates++;created.push(options)
   const manager=options.sessionManager,listeners=new Set()
   const session={messages:manager.messages,sessionManager:manager,thinkingLevel:options.thinkingLevel,
     subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
     async prompt(text,options){
       assert(!this.disposed,'a disposed Pi session must never be resumed')
       const steering=this.isStreaming===true
       options.preflightResult?.(steering?'queued':'started')
       if(steering)return
       this.isStreaming=true
       try{
       const {images}=options
       calls++;histories.push(this.messages.map(m=>m.message?.role||m.role));if(images.length)photos++
       this.messages.push({role:'user',content:text})
       if(text.includes('fixture failed turn'))throw Error('Fixture session failure')
       if(text.includes('fixture tool reply only')){
         const id=text.match(/phone wake ([0-9a-f-]+)/)[1]
         const job=jobs.get(id)
         await work({op:'controller_reply',id,answer:'Delivered by existing reply tool',caller:job.desktop.worker.threadId})
         this.messages.push({role:'assistant',content:[{type:'text',text:''}],stopReason:'stop'})
         return
       }
       if(text.includes('work slowly'))await new Promise(resolve=>{this.release=resolve;releaseSlow=resolve})
       const emit=event=>listeners.forEach(fn=>fn(event))
       emit({type:'message_end',message:{role:'assistant',content:[{type:'thinking',thinking:'PRIVATE_FIXTURE'},{type:'text',text:'I am inspecting the workspace before answering.'},{type:'toolCall',name:'read',arguments:{path:'fixture'}}],stopReason:'toolUse'}})
       emit({type:'tool_execution_start',toolName:'read'});emit({type:'tool_execution_end',toolName:'read',isError:false})
       const message={role:'assistant',content:[{type:'text',text:'answer '+calls}],stopReason:'stop',usage:{input:1,output:1,totalTokens:2,cost:{total:0}}}
       this.messages.push(message);emit({type:'message_end',message})
       }finally{this.isStreaming=false}
     },
     getLastAssistantText(){return this.messages.findLast(m=>m.role==='assistant')?.content[0].text},
     setThinkingLevel(level){this.thinkingLevel=level},async abort(){this.release?.()},async bindExtensions(){},dispose(){this.disposed=true},
   }
   return{session}
 },
}
const runtime={refresh:async({providers})=>{refreshes.push(...providers)},getAvailable:async()=>[model],
 getModel:(p,m)=>p===model.provider&&m===model.id?model:undefined,dispose:async()=>{}}
const work=async({op,id,answer,caller,work:checkpoint,ids,answeredBy})=>{
 if(op==='accept_handoff')return{id,status:'acknowledged'}
 if(op==='read')return structuredClone(jobs.get(id))
 if(op==='work_checkpoint'){checkpoints.push({id,work:checkpoint});jobs.get(id).work=checkpoint;return{id}}
 if(op==='phone_group_reply'){groups.push({ids,answeredBy});for(const jobId of ids){jobs.get(jobId).status='answered';jobs.get(jobId).answer=jobs.get(answeredBy).answer}return{answered:ids.length}}
 if(op==='dismiss_phone'){jobs.get(id).status='answered';return{id}}
 if(op==='controller_reply'){
   const job=jobs.get(id),profile=profiles.find(p=>p.id===caller)
   sent.push({message:{body:answer,reply:job.phone.message,agentKey:'pi/'+profile.id},key:'reply.'+id,device:job.phone.device})
   job.status='answered';job.answer=answer;return{id,status:'answered'}
 }
 throw Error('Unexpected work operation '+op)
}
const agent=piAgentChat({db,identity:()=>owner,work,loadRuntime:async()=>({runtime,pi}),loadProfiles:async()=>profiles,
 loadDurablePilot:async({pi,runtime,profile,native,history,signal})=>{
   let session
   const adapter={
     usage:async()=>null,
     async submit(job,{prompt,images,steer}){
       const pending=piConversationTurn(runtime,profile,{pi,history,prompt,images,workspace:profile.workspace,transcript:native,session,signal,allowToolReply:true,retainOnError:true,onSession:value=>{session=value}})
       return{wait:async()=>({answer:(await pending).answer})}
     },
     async wait(_job,submission){return submission.wait()},
     async abort(){await session?.abort()},
   }
   return{adapter,async close(){await disposePiSession(session)}}
 },
 activity:async(...args)=>activities.push(args),
 readImages:async(message,scope)=>{assert.equal(scope.device,'phone-a');if(holdPhoto){photoReading=true;await new Promise(resolve=>{releasePhoto=resolve})};return[{mimeType:'image/jpeg',data:'fixture'}]},send:async()=>{throw Error('Direct sends must use controller replies')}})
const wait=async f=>{for(let i=0;i<180&&!f();i++)await new Promise(r=>setTimeout(r,5));assert(f())}
function makeJob(profile,body='hello',photo=false){
 const id=randomUUID(),message=randomUUID()
 const job={id,pairedRequest:true,query:body,status:'needs_controller',phone:{device:owner.device,message,agentKey:'pi/'+profile.id,agentModel:profile.model,photo,photoCount:photo?1:0},
  desktop:{state:'delivered',worker:{threadId:profile.id,kind:'pi',state:'acknowledged',actor:profile.name,model:profile.model}}}
 jobs.set(id,job);return job
}
const runtimePaths=piRuntimeModulePaths()
assert(runtimePaths.some(path=>/work[/\\]puli-pi-sdk-check[/\\]node_modules/.test(path)))
assert.equal(agent.request,undefined,'phone roster must not provision API profiles')
assert.deepEqual((await agent.rows()).map(row=>row.name),['Dumbo','Sol text'])
assert.equal(refreshes.length,0,'listing configured names must not refresh provider catalogs')
const one=makeJob(profiles[0]),two=makeJob(profiles[1]),three=makeJob(profiles[0])
await agent.run(one.id);await agent.run(two.id);await agent.run(three.id)
assert.deepEqual(histories,[[],[],['user','assistant']],JSON.stringify({sent,jobs:[...jobs.values()],created:created.length}))
assert.equal(creates,3,'each Durable run opens a harness and restores native history')
assert(created.every(options=>options.tools.slice(0,-1).join(',')===piDevelopmentTools.join(',')))
assert(created.every(options=>options.tools.includes('tool_search')))
assert.deepEqual([...new Set(refreshes)],['openrouter'])
assert(activities.some(args=>args[0]==='I am inspecting the workspace before answering.'))
assert(!activities.some(args=>args[0]==='Reading workspace files'||args[0]==='Checked the local tool result'||args[0].includes('PRIVATE_FIXTURE')))
assert(activities.some(args=>args[2]==='idle'))
assert.equal(sent.length,3)
await agent.run(one.id);assert.equal(calls,3,'duplicate job recovery cannot repeat tool side effects')
owner={device:'phone-b',keys}
const separate=makeJob(profiles[0]);await agent.run(separate.id)
assert.deepEqual(histories[3],[],'a different pairing receives a separate conversation')
owner={device:'phone-a',keys}
const photo=makeJob(profiles[0],'what is this?',true);await agent.run(photo.id)
assert.equal(photos,1)
const slow=makeJob(profiles[0],'work slowly'),slowPromise=agent.run(slow.id)
await wait(()=>histories.length===6)
const steering=makeJob(profiles[0],'use this correction instead')
assert.equal(await agent.run(steering.id),'queued')
assert(!sent.some(item=>item.message.reply===steering.phone.message),'admission must not send a synthetic answer')
assert(checkpoints.some(item=>item.id===steering.id),'admitted steering keeps its own job open')
releaseSlow()
await Promise.all([slowPromise])
assert(sent.some(item=>item.message.reply===steering.phone.message&&/^answer /.test(item.message.body)))
assert(groups.some(group=>group.answeredBy===steering.id&&group.ids.includes(slow.id)),'earlier phone job is grouped to the steered response')
assert(jobs.get(slow.id).status==='answered'&&jobs.get(steering.id).status==='answered')
const cancelledSlow=makeJob(profiles[0],'work slowly'),cancelledPromise=agent.run(cancelledSlow.id)
await wait(()=>histories.length===7)
const cancellation=makeJob(profiles[0],'stop');await agent.run(cancellation.id);await cancelledPromise
assert(sent.some(item=>item.message.reply===cancellation.phone.message&&item.message.body==='Stopped.'))
assert(jobs.get(cancelledSlow.id).status==='answered')
assert(activities.some(args=>args[1]===cancelledSlow.phone.message&&args[2]==='withdrawn'))
const nativeRow=db.prepare('SELECT box,conversation FROM pi_sessions WHERE device=?').get('phone-a')
assert(nativeRow,'native session snapshot must be persisted')
const native=await openPiTranscript(keys,JSON.parse(nativeRow.box),nativeRow.conversation)
assert.equal(native.kind,'piSession')
assert(native.entries.some(entry=>entry.role==='assistant')&&native.entries.some(entry=>entry.role==='user'))
refuseSnapshot=true
const snapshotFailure=makeJob(profiles[1],'a valid answer despite snapshot failure')
await agent.run(snapshotFailure.id)
assert.equal(jobs.get(snapshotFailure.id).status,'answered')
assert.match(jobs.get(snapshotFailure.id).answer,/^answer /)
assert.equal(db.prepare('SELECT stage FROM pi_turn_failures WHERE request=?').get(snapshotFailure.id).stage,'save-transcript')
refuseSnapshot=false
const toolOnly=makeJob(profiles[0],'fixture tool reply only')
await agent.run(toolOnly.id)
assert.equal(jobs.get(toolOnly.id).answer,'Delivered by existing reply tool')
assert.equal(db.prepare('SELECT state FROM pi_turns WHERE request=?').get(toolOnly.id).state,'done')
assert.equal(db.prepare('SELECT stage FROM pi_turn_failures WHERE request=?').get(toolOnly.id),undefined)
const failedRun=makeJob(profiles[0],'fixture failed turn')
await agent.run(failedRun.id)
assert.equal(db.prepare('SELECT state FROM pi_turns WHERE request=?').get(failedRun.id).state,'failed')
const oldCreates=creates
const recovery=makeJob(profiles[0],'next message after failure')
await agent.run(recovery.id)
assert.equal(creates,oldCreates+1,'failed cached session must be replaced')
assert.match(jobs.get(recovery.id).answer,/^answer /)
// A later photo steering job is still preparing when the active turn ends.
const raceFirst=makeJob(profiles[0],'work slowly')
const racePromise=agent.run(raceFirst.id)
const raceCalls=calls
await wait(()=>calls>raceCalls)
holdPhoto=true
const raceFollow=makeJob(profiles[0],'please check this photo',true)
const followPromise=agent.run(raceFollow.id)
await wait(()=>photoReading)
releaseSlow()
await racePromise
holdPhoto=false
releasePhoto()
await followPromise
assert.equal(jobs.get(raceFirst.id).status,'answered')
assert.match(jobs.get(raceFirst.id).answer,/^answer /)
assert.equal(jobs.get(raceFollow.id).status,'answered')
assert.match(jobs.get(raceFollow.id).answer,/^answer /,'late preparation is a normal new turn, not an interrupted reservation')
assert(!groups.some(g=>g.ids.includes(raceFirst.id)&&g.answeredBy===raceFollow.id),'a completed turn must not be re-grouped')
assert.equal(db.prepare('SELECT state FROM pi_turns WHERE request=?').get(raceFollow.id).state,'done')
// The coordinator originally owns this request and writes the Pi assignment
// to storage separately from the snapshot passed to dispatch.
const handedOff=makeJob(profiles[1],'a handoff from the coordinator')
delete handedOff.phone.agentKey
delete handedOff.desktop.worker
const initial=structuredClone(handedOff)
const callCount=calls
const target=await agent.dispatch(initial,()=>true,worker=>{
 handedOff.desktop.worker={...worker,state:'sending'}
},'pi/'+profiles[1].id)
assert.equal(calls,callCount,'Pi must wait for the sent receipt')
handedOff.desktop.worker={...target,state:'sent'}
await wait(()=>sent.some(item=>item.message.reply===handedOff.phone.message))
assert.equal(calls,callCount+1)
const stranded=makeJob(profiles[1],'a sent handoff that never started')
delete stranded.phone.agentKey
Object.assign(stranded.desktop.worker,{state:'sent',sentAt:Date.now(),turnId:randomUUID()})
const strandedSnapshot=structuredClone(stranded)
const recoveryCount=calls
const attempts=await Promise.allSettled([agent.recover(strandedSnapshot,()=>true),agent.recover(strandedSnapshot,()=>true)])
assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1)
await wait(()=>sent.some(item=>item.message.reply===stranded.phone.message))
assert.equal(calls,recoveryCount+1)
await assert.rejects(agent.recover(strandedSnapshot,()=>true),/no longer eligible/)
await agent.stop()
db.close()
console.log('PASS paired Pi jobs, providers, MCP sessions, development tools, progress, images, cancellation and pairing isolation')
