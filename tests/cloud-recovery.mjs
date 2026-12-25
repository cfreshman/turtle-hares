import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'
import {desktopQueue} from '../control/desktop.mjs'
import {withNativeChat} from '../control/native-chat.mjs'
const live=process.argv.includes('--live')
const threadId=id(),transportId=id()
const sent=[],posts=[],signals=[]
let attempts=0,simulate='down',owner=id(),desk,receive,connections=0
const mobile={owns:v=>v===owner,currentDevice:()=>owner,connected:()=>true,setReceiver:f=>{receive=f},recent:async()=>[],
 activity:async (summary,ref,phase)=>signals.push({summary,ref,phase}),send:async msg=>{posts.push(msg);return {id:id()}}}
const execute=async()=>assert.fail('No local routing for Cloud')
execute.ready=()=>false
const enqueue=desktopQueue({
 ...(!live?{config:()=>({threadId,transportId}),locate:async()=>true}:{}),
 connect:async(exe,setup,action)=>{
   connections++
   if(simulate==='down')throw Error('transient connector failure')
   const boundary=chat=>action({...chat,send:async prompt=>{
     assert(prompt.startsWith('turtle-hares phone wake '))
     assert(!prompt.includes('fixture body'))
     sent.push(prompt);attempts++
     if(simulate==='uncertain')throw Error('Lost acknowledgement')
     return {threadId:chat.threadId,turnId:id()}
   }})
   // Probe the real registered coordinator with the production connector,
   // substituting only the final send, so testing cannot trigger a user turn.
   if(live)return withNativeChat(exe,setup,boundary)
   return boundary({threadId,status:'idle',model:'gpt-6.2-sol'})
 }
})
const fixture=(ms=180000)=>{
 const root=mkdtempSync(resolve('work/cloud-connection-'))
 return createBridge({root,mobile,execute,models:()=>[],notify:async()=>{},makeDesk:o=>desk=createDesk({...o,handlerEnabled:true,enqueue,connectWindowMs:ms})})
}
let bridge=fixture()
const state=async()=>bridge({op:'status'},new AbortController().signal)
const until=async pred=>{
 for(let i=0;i<500;i++){
   const value=await pred()
   if(value)return value
   await delay(50)
 }
 throw Error('Expected delivery state did not arrive')
}
const send=async()=>{
 const message={id:id(),body:'fixture body',to:'cloud',author:'you'}
 await receive({message,device:owner,prior:[]})
 return message
}
const original=await send()
await until(()=>signals.find(x=>x.ref===original.id&&x.summary.includes('Reconnecting')))
const job=(await state()).jobs[0]
assert.equal(job.status,'needs_controller')
assert.equal(attempts,0);assert.equal(posts.length,0)
simulate='ready'
await Promise.all([desk.restore(),desk.restore()])
await until(()=>signals.find(x=>x.ref===original.id&&['delivered','steered'].includes(x.phase)))
assert.equal(attempts,1);assert(sent[0].includes(job.id))
await receive({message:original,device:owner,prior:[]})
await desk.restore()
assert.equal(attempts,1)
console.log('PASS Cloud retry reused the ID and delivered exactly once to the '+(live?'live coordinator at the intercepted send boundary':'test coordinator'))
if(!live){
 simulate='uncertain'
 await send()
 await until(()=>posts.some(m=>m.body.includes('did not confirm')))
 await desk.restore();assert.equal(attempts,2)
 simulate='down'
 const stale=await send()
 await until(()=>signals.some(x=>x.ref===stale.id&&x.summary.includes('Reconnecting')))
 owner=id();simulate='ready';await desk.restore()
 await delay(1300);assert.equal(attempts,2)
 bridge=fixture();simulate='down'
 const withdrawn=await send()
 await until(()=>signals.find(x=>x.ref===withdrawn.id&&x.summary.includes('Reconnecting')))
 const target=(await state()).jobs[0]
 await bridge({op:'dismiss_phone',id:target.id},new AbortController().signal)
 simulate='ready';await desk.restore();assert.equal(attempts,2)
 assert.equal((await state()).jobs[0].status,'completed')
 bridge=fixture(55);simulate='down'
 const expires=await send()
 await until(()=>posts.some(m=>m.reply===expires.id&&m.body.includes('could not reach')))
 assert.equal((await state()).jobs[0].status,'failed')
 simulate='ready';await desk.restore();assert.equal(attempts,2)
 bridge=fixture()
 simulate='down'
 const retry=await send()
 await until(()=>signals.some(x=>x.ref===retry.id&&x.summary.includes('Reconnecting')))
 simulate='ready'
 await until(()=>attempts===3)
 assert.equal(posts.length,2)
 console.log('PASS timer recovery, replacement, timeout, no replay after a lost receipt or closed request')
}
process.exit(0)
