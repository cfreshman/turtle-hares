import {strict as assert} from 'node:assert'
import {randomUUID as id} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {peerQuestions} from '../control/ask-peer.mjs'
import {teamRun} from '../team.mjs'
const db=new DatabaseSync(':memory:')
const caller=id(),other=id(),coordinator=id(),device=id(),job=id(),agent=id(),conversation=id()
const a={threadId:caller,model:'gpt-6.3-astra',actor:'Astra',state:'acknowledged'}
const b={threadId:other,model:'gpt-6-luna',slot:'low',thinking:'medium'}
const task={id:job,query:'PRIVATE-ROOT',phone:{device},desktop:{threadId:coordinator,worker:a},status:'needs_controller'}
const profiles=[a,b]
const desk={pool:{primary:()=>coordinator,profiles:()=>profiles},pending:j=>j.status==='needs_controller'}
let active=true,ready=true,runs=0,grants=[{device,agent,conversation}],close=false
const models=()=>['spark4','qwen4'].map(model=>({id:model,name:model,installed:true,windows:[32768]}))
const execute=async (body,signal,send)=>{
 assert(!body.team&&!body.think&&!body.files&&!body.allowJev&&!body.allowResearch)
 assert.equal(body.messages.length,1);assert.doesNotMatch(JSON.stringify(body),/PRIVATE-ROOT/)
 runs++
 if(close)task.status='answered'
 send({text:'Verified peer answer.'});send({done:true})
}
execute.ready=()=>ready
const setup={db,desk,models,execute,read:key=>{assert.equal(key,job);return task},registry:async()=>grants,
 mobile:{owns:v=>v===device&&active,connected:()=>active,currentDevice:()=>device,send:()=>assert.fail()}}
let broker=peerQuestions(setup)
const call=(args,who=caller)=>broker.call({job,caller:who,...args})
const first={id:id(),peer:'Hares',question:'How many hours in one day?'}
await assert.rejects(call(first,other));await assert.rejects(call(first,id()))
await assert.rejects(call({...first,question:'password: example'}))
await assert.rejects(call({...first,peer:'Astra'}))
await assert.rejects(call({...first,peer:'missing'}))
const [r1,r2]=await Promise.all([call(first),call(first)])
assert.equal(r1.status,'queued');assert.equal(r2.id,r1.id)
await assert.rejects(call({...first,question:'Changed'}))
await assert.rejects(call({id:first.id},other))
ready=false;await broker.tick();assert.equal(runs,0)
broker=peerQuestions(setup);ready=true;await Promise.all([broker.tick(),broker.tick()])
assert.equal(runs,1);assert.equal((await call({id:first.id})).answer,'Verified peer answer.')
assert.equal((await call(first)).status,'answered')
const p=await call({peer:'Luna',question:'Which example?'})
assert.equal(p.status,'inbox')
assert.equal(broker.count(other,device),1);assert.equal(broker.count(caller,device),0)
assert.equal((await call({inbox:true})).items.length,0)
assert.equal((await call({inbox:true},other)).items[0].question,'Which example?')
await assert.rejects(call({id:p.id,reply:'Wrong'},coordinator))
await call({id:p.id,reply:'Second.'},other)
await call({id:p.id,reply:'Second.'},other)
await assert.rejects(call({id:p.id,reply:'Edited'},other))
assert.equal((await call({id:p.id})).answer,'Second.')
assert.equal(broker.count(other,device),0)
assert.equal(runs,1)
const mac={job,fromAgent:agent,conversation,device,id:id(),peer:'Turtle',question:'How many hours in a week?'}
await broker.call(mac,true);await broker.tick()
assert.equal((await broker.call(mac,true)).answer,'Verified peer answer.')
grants=[];await assert.rejects(broker.call(mac,true))
active=false;await assert.rejects(call({id:first.id}));active=true
const stopped=await call({peer:'Hares',question:'Stop during reply.'})
close=true;await broker.tick()
await assert.rejects(call({id:stopped.id}));assert.equal(db.prepare('select status from peer_questions where id=?').get(stopped.id).status,'cancelled')
db.close()
console.log('PASS scoped inbox, authenticated reply, no paid wake, busy and restored queue, revoked Mac and closed job')

const turtle={id:'qwen4',name:'Turtle',ctx:8192},hares={id:'spark4',name:'Hares',worker:true,ctx:8192}
for(const [model,peer] of [[turtle,hares],[hares,turtle]]){
 const signals=[],checkpoints=[]
 let peerRuns=0,rootRuns=0
 const run=async (resume,explicit=false)=>teamRun({model,peers:[model,peer],roster:[model],state:{id:model.id,ctx:model.ctx,slots:1},
   signal:new AbortController().signal,body:{team:!!model.worker,agentChat:true,haresTeam:!!model.worker,retainLead:true,resume},
   messages:[{role:'system',content:'PRIVATE-ROOT'},{role:'user',content:explicit?JSON.stringify({previous:[{text:'Ask Hares: do something else'}],request:'Ask '+peer.name+': Which source?'}):'Ask the other local model for a fact.'}],
   switchTo:async(id,slots,ctx)=>({id,slots,ctx}),remaining:async()=>4000,send:e=>{if(e.text)signals.push(e.text);if(e.checkpoint)checkpoints.push(structuredClone(e.checkpoint))},
   infer:async({model:m,body,messages,send,schema})=>{
     if(schema){
       assert(!explicit);assert(schema.properties.action.enum.includes('ask'))
       send({text:JSON.stringify({action:'ask',note:'Check a fact',assignments:[{title:'Fact',model:peer.id,brief:'Which source?'}]})})
     }else if(m.id===peer.id){
       peerRuns++;assert(!body.team&&!body.allowJev&&!body.files)
       assert.doesNotMatch(JSON.stringify(messages),/PRIVATE-ROOT/)
       assert.equal(messages.at(-1).content,'Which source?')
       send({text:'Confirmed in the manual.'})
     }else{
       rootRuns++;assert.equal(m.id,model.id)
       assert.match(messages.at(-1).content,/Confirmed in the manual/)
       send({text:'The final answer.'})
     }
     send({done:true})
   }})
 await run()
 assert.deepEqual(signals,['The final answer.'])
 assert.equal(peerRuns,1);assert.equal(rootRuns,1)
 const receipt=checkpoints.find(b=>b.tasks[0].advice)
 assert.equal(receipt.tasks.length,1);assert.equal(receipt.tasks[0].owner,model.id)
 await run(receipt)
 assert.equal(peerRuns,1);assert.equal(rootRuns,2)
 await run(undefined,true)
 assert.equal(peerRuns,2);assert.equal(rootRuns,3)
}
console.log('PASS Turtle to Hares and Hares to Turtle, direct and team routes, no new task or phone text, restored answer reused')
