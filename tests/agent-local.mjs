import {createBridge} from '../bridge.mjs'
import {strict as assert} from 'node:assert'
import {DatabaseSync} from 'node:sqlite'
import {localSession} from '../control/local-session.mjs'
import {mkdtempSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {resolve} from 'node:path'
const root=mkdtempSync(resolve('work/agent-local-'))
const device=randomUUID(),out=[],runs=[]
let receive
const mobile={setReceiver:f=>{receive=f},owns:d=>d===device,connected:()=>true,currentDevice:()=>device,
 conversationMemory:async d=>d===device?{throughSeq:22,summary:'Earlier shared-chat corrections.',model:'qwen4'}:null,
 activity:async()=>{},send:async m=>{out.push(m);return {stored:true,id:randomUUID()}}}
const execute=async(input,signal,report)=>{runs.push(input);report({text:'Answer from '+input.model});report({done:true})}
execute.ready=()=>true
const models=()=>['qwen4','spark4'].map((id,i)=>({id,name:id,installed:true,worker:!!i,windows:[65536]}))
globalThis.fetch=async()=>{throw Error('External request during isolated local message')}
createBridge({root,mobile,execute,models,notify:async()=>assert.fail()})
for(const choice of ['qwen4','spark4','retired']){
 const request={message:{id:randomUUID(),to:'agent',agentKey:'local/'+choice,author:'you',body:'One direct request.'},device,prior:[{id:randomUUID(),body:'Separate conversation',author:'astra',at:Date.now()}]}
 await receive(request)
 await receive(request)
 for(let i=0;i<60&&!out.some(item=>item.reply===request.message.id);i++)await wait(80)
 const matching=out.filter(item=>item.reply===request.message.id)
 assert.equal(matching.length,1)
 if(choice==='retired')assert.equal(matching[0].author,'system')
 else {
   assert.equal(matching[0].author,choice)
   assert.equal(matching[0].agentKey,'local/'+choice)
   const input=runs.at(-1)
   assert.equal(input.model,choice);assert.equal(input.team,choice==='spark4');assert.equal(input.agentChat,true)
   if(choice==='spark4'){
     assert.deepEqual([input.haresTeam,input.workerModel,input.workers],[true,'spark4',2])
     assert.match(input.system,/Rabbit and Rabbits address the team/)
     assert.match(input.system,/two Spark4 helpers/)
     assert.match(input.system,/Turtle is Qwen4 escalation, not a helper/)
   }
   assert(JSON.stringify(input.messages).includes('Separate conversation'),'direct local agents should receive recent shared-chat context')
   assert(!input.allowJev&&!input.allowResearch)
   assert.match(input.system,/Never invent work status/)
 }
}
assert.equal(runs.length,2)
async function named(choice,body,prior=[]){
 const request={device,message:{id:randomUUID(),to:'agent',agentKey:'local/'+choice,author:'you',dictated:true,body},prior}
 await receive(request)
 for(let i=0;i<60&&!out.some(item=>item.reply===request.message.id);i++)await wait(80)
 const response=out.find(item=>item.reply===request.message.id)
 assert(response,body)
 return response
}
await named('qwen4','Keep amber lantern as Turtle’s project marker.')
await named('spark4','Keep the blue flag as the Hares’ private marker.')
await named('qwen4','What did we decide for my project marker?')
assert(runs.at(-1).messages.some(r=>r.role==='user'&&r.content.includes('amber lantern')))
assert(runs.at(-1).messages.some(r=>r.role==='assistant'&&r.content.includes('Answer from qwen4')))
assert(!JSON.stringify(runs.at(-1).messages).includes('blue flag'))
const correctionContext=[
 {id:randomUUID(),author:'you',dictated:true,body:'Rabbits, there was never any hairs work.',at:Date.now()},
 {id:randomUUID(),author:'spark4',body:'I see — there is no Hairs work to run right now on the board.',at:Date.now()},
 {id:randomUUID(),author:'you',dictated:true,body:'Rabbits, there was never any hairs work. Do you understand hairs is a different word than H-A-R-E-S and that was your previous name and I am using dictation and I kept saying H-A-R-E-S and it kept saying H-A-I-R-S.',at:Date.now()}
]
await named('spark4',"Yo Rabbits, what's good? Are you finally with it? Can you see what's going on in this project and conversation in the chat?",correctionContext)
assert.equal(runs.at(-1).model,'spark4')
assert.match(runs.at(-1).system,/dictated/)
assert(runs.at(-1).system.length<=1500,'Dictated Rabbits must fit the engine system limit')
const shared=JSON.parse(runs.at(-1).messages.at(-1).content)
assert.equal(shared.compactedHistory?.summary,'Earlier shared-chat corrections.')
assert(shared.previous.some(m=>m.text==='Rabbits, there was never any hairs work.'),'shared correction must reach Rabbits')
assert(shared.previous.at(-1).text.includes('H-A-I-R-S'),'the newest spelling clarification must reach Rabbits')
const beforeHistory=runs.length
const page=await named('qwen4','/history amber lantern')
assert.match(page.body,/amber lantern/)
const cursor=page.body.match(/\/history show (\d+)/)?.[1]
assert(cursor)
assert.match((await named('qwen4','/history show '+cursor)).body,/Keep amber lantern/)
assert.match((await named('spark4','/history show '+cursor)).body,/unavailable/)
assert.equal(runs.length,beforeHistory)
await named('qwen4','Remember the decision.')
assert(!JSON.stringify(runs.at(-1).messages).includes('/history show'))
const reopened=new DatabaseSync(resolve(root,'coordination.sqlite'),{readOnly:true})
const saved=localSession(reopened,d=>d===device)
assert(saved.context({device,model:'qwen4'}).some(turn=>turn.text.includes('amber lantern')))
assert.deepEqual(saved.context({device:'another phone',model:'qwen4'}),[])
reopened.close()
console.log('PASS separate durable local conversations, older message lookup, no model turn for history and no leakage between agents')
console.log('PASS direct Qwen and Spark, shared recent chat context and separate saved history, no fallback on missing model')
process.exit(0)
