import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {activeThread} from '../control/native-chat.mjs'
import {desktopQueue,wakeMessage} from '../control/desktop.mjs'

const threadId=randomUUID(),id=randomUUID()
const calls=[]
const fake={
 config:()=>({threadId,executable:'packaged-application'}),
 locate:async x=>x,
 execute:async()=>{calls.push('queue');throw Error('Unexpected CLI queue')}
}
const queue=desktopQueue(fake)
await assert.rejects(queue(id,()=>true),/not configured/)
assert.match(wakeMessage(id),/pairedRequest/)
for(const role of ['orchestrator','worker']){
 const wake=wakeMessage(id,undefined,role)
 assert.match(wake,/paired Chat tools.*reply_to_chat with work.*phone_send.*phone_activity only for a brief current action.*reply_to_chat without work/)
 assert(!wake.includes('Send phone_activity at milestones'))
}
assert.match(wakeMessage(id,undefined,'worker'),/controller\.cjs accept_handoff -/)
assert.match(wakeMessage(id,undefined,'worker'),/reply_to_chat.*caller/)
assert(!wakeMessage(id).includes('accept_handoff'))
await assert.rejects(queue('invalid ID',()=>true))
await assert.rejects(queue(id,()=>false))
await assert.rejects(desktopQueue({...fake,config:()=>({threadId:'a different thread'})})(id,()=>true))
assert.equal(calls.length,0)
const transportId=randomUUID(),turnId=randomUUID()
const setup={...fake,config:()=>({threadId,transportId,executable:'installed'})}
const link=desktopQueue({...setup,connect:(_,ctx,use)=>use({threadId:ctx.threadId,status:'active',model:'gpt-6-luna',send:()=>assert.fail('No message in diagnostics')})})
const online=await link.diagnose()
assert.equal(online.live,true)
assert.equal(online.actor,'Luna')
const stale=await desktopQueue({...setup,connect:()=>{throw Error('sensitive cause')}}).diagnose()
assert.equal(stale.live,false)
assert(!JSON.stringify(stale).includes('sensitive cause'))
assert.equal(calls.length,0)
for(const status of ['active','idle','notLoaded']){
  const delivered=[]
  const send=async prompt=>{delivered.push(prompt);return {threadId,turnId}}
  const deliver=desktopQueue({...setup,connect:async(_,ctx,action)=>{assert.equal(ctx.threadId,threadId);return action({threadId,status,model:'gpt-6-luna',send})}})
  const result=await deliver(id,()=>true)
  assert.equal(result.mode,status==='active'?'steered':'delivered')
  assert.equal(result.turnId,turnId)
  assert.equal(result.actor,'Luna')
  assert.deepEqual(delivered,[wakeMessage(id)])
}
assert.equal(calls.length,0)
const offline=desktopQueue({...setup,connect:async()=>{throw Error('not connected')}})
await assert.rejects(offline(id,()=>true),/not connected/)
assert.equal(calls.length,0)
const uncertain=desktopQueue({...setup,connect:(_,ctx,action)=>action({threadId,status:'active',send:async()=>{throw Error('connection lost')}})})
await assert.rejects(uncertain(id,()=>true),e=>e.attempted===true)
assert.equal(calls.length,0)
let current=true
const changed=desktopQueue({...setup,connect:(_,ctx,action)=>{current=false;return action({threadId,status:'active',send:async()=>assert.fail()})}})
await assert.rejects(changed(id,()=>current))
assert.equal(calls.length,0)
console.log('PASS native-only delivery, no retry on uncertain receipts, strict IDs, no offline queue')

const older={status:{type:'active'},updatedAt:3,model:'first'}
const currentChat={status:{type:'active'},updatedAt:5,model:'second'}
assert.equal(activeThread([older,currentChat,{status:{type:'idle'},updatedAt:9}]),currentChat)
assert.equal(activeThread([null,{status:{type:'idle'}}]),undefined)
assert.equal(activeThread([{status:{type:'notLoaded'}}]),undefined)

const idle={status:{type:'idle'},model:'gpt-6-newcomer'}
assert.equal(activeThread([currentChat,idle],'newcomer'),idle)
assert.equal(activeThread([currentChat,idle,{...idle}],'newcomer'),currentChat)
await assert.rejects(queue(id,()=>true,undefined,randomUUID()),/no longer paired/)
