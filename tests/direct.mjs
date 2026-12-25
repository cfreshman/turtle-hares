// Exercise Windows direct dispatch entirely in a scratch workspace. Never
// start an installed model, touch production receipts or contact a real chat.
import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {desktopDirect} from '../control/direct.mjs'
import {desktopQueue} from '../control/desktop.mjs'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'

globalThis.fetch=()=>assert.fail('No network access in the direct message fixtures')
const root=mkdtempSync(resolve('work/direct-check-'))
const coordinator=id(),worker=id(),transportId=id(),unrelated=id()
const a={model:'gpt-6.3-astra',thinking:'xhigh',slot:'default'}
let settings={primary:coordinator,default:a,workers:[{...a,threadId:worker}]}
const catalog=[{model:a.model,efforts:['high','xhigh','persistent'],defaultThinking:'medium'},{model:'gpt-6.1-terra',efforts:['low','high'],defaultThinking:'low'}]
const messages=[],created=[],submissions=[],executions=[],phone=[],notices=[]
let lose=false,quick=false,active=false,paired='owner',discard=false,busyRace=false
let creating
const chats=new Map([[worker,{model:a.model,thinking:'persistent'}],[coordinator,{model:'gpt-6.2-sol',thinking:'xhigh'}]])
const adapter={
 config:()=>({threadId:coordinator,autoThreadIds:[worker],transportId}),
 locate:async()=>true,loadWorkers:()=>structuredClone(settings),saveWorkers:p=>{settings=p},
 connect:async(_,setup,use)=>{
   const target=setup.threadId
   const metadata=chats.get(target)
   assert(metadata)
   return use({threadId:target,...metadata,status:'active',models:async()=>catalog,
     send:async(prompt,options)=>{
       messages.push({target,prompt,options})
       if(quick){
         const ref=prompt.match(/[0-9a-f-]{36}/)?.[0]
         assert(ref)
         await call('read_model_message',{id:ref},target)
         await call('reply_model_message',{id:ref,body:'Before delivery receipt'},target)
       }
       if(lose)throw Error('Unknown receipt.')
       return {threadId:target,turnId:id()}
     },
     createAuthorizedWorker:async({model,thinking,title,prompt})=>{
       assert(setup.allowNew)
       const threadId=id()
       created.push({threadId,model,thinking,title,prompt})
       chats.set(threadId,{model,thinking})
       if(creating)await creating(threadId,prompt)
       return {threadId,turnId:id()}
     }})
 }
}
const enqueue=desktopQueue(adapter)
const execute=async(body,_signal,send)=>{
 executions.push(body)
 assert(!body.team&&!body.files&&!body.allowJev&&!body.allowResearch&&!body.tools)
 assert(!('coreMemory' in body)&&!('currentWork' in body))
 send({text:'A local answer'})
 send({done:true,limited:false})
}
execute.ready=()=>!active
let receive,desk
const mobile={owns:dev=>dev===paired,currentDevice:()=>paired,connected:()=>true,setReceiver:f=>{receive=f},
  conversationMemory:async dev=>dev===paired?{summary:'Private compressed context.',throughSeq:2}:null,
  recent:async()=>[],activity:async(...info)=>notices.push(info),send:async data=>{phone.push(data);return {id:id()}}}
const models=()=>[{id:'qwen4',name:'Qwen4',installed:true,think:true,windows:[1048576,32768]},
 {id:'spark4',name:'Spark',worker:true,think:true,installed:true,windows:[65536,32768]},{id:'absent',installed:false}]
const serve=createBridge({root,execute,models,mobile,makeDesk:o=>desk=createDesk({...o,enqueue}),inspect:()=>({}),notify:()=>assert.fail('Unexpected phone notification')})
const direct=(op,args)=>serve({op,...args},new AbortController().signal)
const bridge=async(op,args)=>{
 if(op==='submit'){
   submissions.push(args)
   if(busyRace)return {status:'busy'}
 }
 const r=await direct(op,args)
 if(discard&&op==='submit')throw Error('Lost receipt')
 return r
}
const call=(op,args,caller=coordinator)=>desktopDirect(op,args,{caller,bridge,root,pool:enqueue.pool})
const goal='A quick internal question'
const message=(input={})=>({computer:'desktop',provider:'codex',model:a.model,id:id(),job:id(),body:'A private direct fixture',goal,...input})
const local=(input={})=>message({provider:'local',model:'spark4',...input})

const menu=await call('model_catalog',{})
assert.deepEqual(menu.models.map(m=>[m.provider,m.model]),[['local','qwen4'],['local','spark4'],['codex',a.model],['codex','gpt-6.1-terra']])
assert(!JSON.stringify(menu).includes('persistent'))
assert.deepEqual(menu.models[2].profiles,[{slot:a.slot,effort:a.thinking}])
assert(!JSON.stringify(menu).includes(worker))
const partial=await desktopDirect('model_catalog',{},{root,bridge:async(op,args)=>{
  if(op==='worker_chats')throw Error('Sensitive connector details')
  return bridge(op,args)
}})
assert.deepEqual(partial.unavailable,['codex'])
assert(partial.models.length===2&&!JSON.stringify(partial).includes('Sensitive'))
assert.equal(messages.length,0);assert.equal(submissions.length,0)
const first=message()
await assert.rejects(call('message_model',first,worker),/coordinator/)
await assert.rejects(call('message_model',{...first,body:'Bearer xxxxxxxxxxxxxxxxxxxx'}),/non-secret/)
await assert.rejects(call('message_model',message({model:'auto'})),/exact/)
await assert.rejects(call('message_model',message({model:'not-installed',effort:'high'})),/unavailable/)
await assert.rejects(call('message_model',message({effort:'invalid'})),/effort/)
const concurrent=await Promise.all([call('message_model',first),call('message_model',first)])
assert(concurrent.some(r=>r.status==='sent'))
assert.equal(messages.length,1)
assert.equal(messages[0].target,worker)
assert(messages[0].prompt.includes(first.id))
assert.match(messages[0].prompt,/read_model_message/)
assert(!messages[0].prompt.includes(first.body)&&!messages[0].prompt.includes(first.goal))
assert(!messages[0].prompt.includes(first.job))
assert.deepEqual(messages[0].options,{})
await assert.rejects(call('message_model',{...first,body:'Do not silently replace'}))
await assert.rejects(call('model_result',{id:first.id,job:id()}))
await assert.rejects(call('model_result',{id:first.id},worker))
await assert.rejects(call('read_model_message',{id:first.id},coordinator))
await assert.rejects(call('read_model_message',{id:first.id},unrelated))
await assert.rejects(call('reply_model_message',{id:first.id,body:'No pickup'},worker))
const received=await call('read_model_message',{id:first.id},worker)
assert.equal(received.body,first.body)
assert.equal(received.goal,first.goal)
assert.equal(received.job,first.job)
assert.equal(received.status,'received')
assert.equal((await call('model_result',{id:first.id})).status,'received')
const reply={id:first.id,body:'Worker answer'}
await assert.rejects(call('reply_model_message',reply,unrelated))
await call('reply_model_message',reply,worker)
await call('reply_model_message',reply,worker)
await assert.rejects(call('reply_model_message',{...reply,body:'Changed answer'},worker))
const answered=await call('message_model',first)
assert.equal(answered.output,reply.body);assert.equal(answered.status,'answered')
assert.equal(messages.length,1)
assert(!JSON.stringify(answered).includes(first.body))
assert(!(await call('read_model_message',{id:first.id},worker)).body)
assert.equal(phone.length+notices.length,0)
console.log('PASS exact coordinator and worker identity, direct reference, original ID, duplicate safety, private reply and disabled phone output')

quick=true
const rapid=await call('message_model',message())
quick=false
assert.equal(rapid.output,'Before delivery receipt')
lose=true
const ambiguous=message()
assert.equal((await call('message_model',ambiguous)).status,'uncertain')
const count=messages.length
assert.equal((await call('message_model',ambiguous)).status,'uncertain')
assert.equal(messages.length,count)
lose=false
await call('read_model_message',{id:ambiguous.id},worker)
await call('reply_model_message',{id:ambiguous.id,body:'Confirmed'},worker)
assert.equal((await call('model_result',{id:ambiguous.id})).output,'Confirmed')
const alternate=message({model:'gpt-6.1-terra',effort:'low',slot:'analysis'})
await call('message_model',alternate)
assert.equal(created.length,1)
assert.equal(created[0].model,alternate.model)
assert.equal(created[0].thinking,'low')
assert(!created[0].prompt.includes(alternate.body))
const more=message({model:alternate.model,effort:'low',slot:'analysis'})
await call('message_model',more)
assert.equal(messages.at(-1).target,created[0].threadId)
await call('message_model',message({model:alternate.model}))
assert.equal(messages.at(-1).target,created[0].threadId)
assert.equal(created.length,1)
const another=message({model:alternate.model,effort:'low',slot:'other'})
await call('message_model',another)
await assert.rejects(call('message_model',message({model:alternate.model})),/Several worker chats/)
assert.equal(created.length,2)
assert.equal(phone.length+notices.length,0)
console.log('PASS early reply, no retry on uncertain delivery, specific profile creation and reuse')

const race=message({model:alternate.model,effort:'high',slot:'race'})
let earlyRead
creating=async thread=>{
 earlyRead=call('read_model_message',{id:race.id},thread)
 const competing=desktopQueue(adapter)
 await assert.rejects(desktopDirect('message_model',{...race,id:id()},{root,caller:coordinator,bridge,pool:competing.pool}),/creation is in progress/)
}
assert.equal((await call('message_model',race)).status,'sent')
creating=undefined
assert.equal((await earlyRead).body,race.body)
assert.equal(created.length,3)
assert.equal((await call('model_result',{id:race.id})).status,'received')
console.log('PASS competing controllers cannot create duplicate chats, a very early worker read waits for verified registration')

const expired=message(),pending=message()
await call('message_model',expired)
await call('message_model',pending)
const beforeRestart=messages.length
const db=new DatabaseSync(join(root,'model-messages.sqlite'))
try{
 const simulate=db.prepare('UPDATE messages SET status=?,updated=1,target=NULL WHERE id=?')
 simulate.run('preparing',expired.id)
 simulate.run('sending',pending.id)
}finally{db.close()}
assert.equal((await call('model_result',{id:expired.id})).status,'not_sent')
assert.equal((await call('message_model',expired)).submitted,false)
assert.equal((await call('model_result',{id:pending.id})).status,'uncertain')
assert.equal((await call('message_model',pending)).status,'uncertain')
assert.equal(messages.length,beforeRestart)
console.log('PASS partial catalogs, ambiguous chat refusal and restart classification without replay')

active=true
const test=local()
assert.equal((await call('message_model',test)).status,'busy')
assert.equal(submissions.length,0)
await assert.rejects(call('message_model',local({model:'absent'})),/not installed/)
await assert.rejects(call('message_model',local({effort:'xhigh'})),/effort/)
active=false;busyRace=true
assert.equal((await call('message_model',test)).status,'busy')
busyRace=false
const started=await call('message_model',test)
assert.equal(started.status,'queued')
const committed=await direct('operation_receipt',{requestKey:submissions.at(-1).requestKey})
assert.equal(committed.operation,'submit')
assert.equal(committed.result.id,started.task)
assert.equal(started.effort,'off')
assert.equal(submissions.at(-1).model,test.model)
assert.equal(submissions.at(-1).context,32768)
assert(!submissions.at(-1).title.includes(test.body))
assert(submissions.at(-1).onlyIfIdle&&!submissions.at(-1).persistent&&submissions.at(-1).isolatedContext)
assert.equal((await call('message_model',test)).task,started.task)
await assert.rejects(call('model_result',{id:started.task}),/matching model message/)
await assert.rejects(desktopDirect('model_result',{id:test.id},{root,caller:coordinator,pool:enqueue.pool,
 bridge:async(op,args)=>({...await bridge(op,args),finalModel:'qwen4'})}),/requested local model/)
const result=await call('model_result',{id:test.id,waitSeconds:4})
assert.equal(result.status,'answered')
assert.equal(result.output,'A local answer')
assert.equal(executions.length,1)
active=true
const opt=local({job:test.job,body:'Continue',queueIfBusy:true})
const waiting=await call('message_model',opt)
assert.equal(waiting.status,'queued')
assert(submissions.at(-1).prompt.includes('A local answer'))
assert.equal(submissions.at(-1).onlyIfIdle,false)
assert.equal((await direct('submit',{...submissions.at(-1),requestKey:'direct.local.'+id(),onlyIfIdle:true})).status,'busy')
const outside=local({queueIfBusy:true})
discard=true
const lost=await call('message_model',outside)
discard=false
assert(!submissions.at(-1).prompt.includes('A local answer'))
assert.equal(lost.status,'queued')
assert.equal(lost.task,(await call('message_model',outside)).task)
assert.equal(executions.length,1)
assert.equal(phone.length+notices.length,0)
console.log('PASS busy refusal, opt-in wait, no local tools, exact model, scoped context and recovery from a lost local submit receipt')

// Scope is derived from the original paired record, never an assertion in
// the message. Nothing here reads or mutates a production device.
const mobileJob=async()=>{
 const source={id:id(),author:'you',body:'Review my repositories locally',to:'cloud'}
 await receive({message:source,device:paired,prior:[]})
 await desk.wake()
 const db=new DatabaseSync(join(root,'coordination.sqlite'),{readOnly:true})
 try{return db.prepare('SELECT job FROM phone_receipts WHERE message=?').get(source.id).job}finally{db.close()}
}
const origin=await mobileJob()
assert.equal((await direct('read',{id:origin})).conversationSummary?.summary,'Private compressed context.')
const scoped=message({job:origin,body:'Identify the requested external reference.'})
await call('message_model',scoped)
const info=await call('read_model_message',{id:scoped.id},worker)
assert(info.desktopScope&&info.reviewOwner)
assert(!JSON.stringify(info).includes('Review my repositories locally'))
await assert.rejects(call('message_model',local({job:origin,queueIfBusy:true})),/checkpoint/)
await direct('work_checkpoint',{id:origin,work:{title:'Verify local model',next:'Read the returned answer.'}})
const linked=local({job:origin,queueIfBusy:true})
await call('message_model',linked)
assert.equal(submissions.at(-1).sourceRequest,origin)
assert(!submissions.at(-1).prompt.includes('Private compressed context.'))
await direct('dismiss_phone',{id:origin})
await assert.rejects(call('reply_model_message',{id:scoped.id,body:'This is stale.'},worker),/closed/)
await assert.rejects(call('model_result',{id:linked.id}),/closed/)
const retired=await mobileJob()
const ledger=new DatabaseSync(join(root,'coordination.sqlite'))
try{ledger.prepare("UPDATE cloud_tickets SET phase='answered' WHERE job=?").run(retired)}finally{ledger.close()}
await assert.rejects(call('message_model',message({job:retired})),/closed/)
const second=await mobileJob()
const change=message({job:second})
await call('message_model',change)
paired='replacement'
await assert.rejects(call('read_model_message',{id:change.id},worker),/paired request/)
await assert.rejects(call('message_model',message({job:second})),/paired request/)
console.log('PASS scope and phone checkpoint preserved, closed and replaced-device work refused')
