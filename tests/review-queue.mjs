import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createBridge} from '../bridge.mjs'
import {formatStatus} from '../control/continuity.mjs'

const root=mkdtempSync(resolve('work/review-queue-'))
const launched=[],ids=[],calls=[]
let allowStart=false,releaseJob,peak=0,busy=0
const execute=async(body,signal,send)=>{
  const ordinal=launched.length
  launched.push(body.messages[0].content)
  peak=Math.max(peak,++busy)
  try{
    send({stage:'Planning · Reading 120 / 736 tokens',progress:{processed:120,total:736,unrelated:'not a metric'}})
    await new Promise(resolve=>{releaseJob=resolve})
    send({stage:'Writing…'})
    send({done:true,text:'review '+ordinal})
  }finally{busy--}
}
execute.ready=()=>allowStart
const models=()=>[{id:'lead',name:'Local lead',installed:true,windows:[4096],pending:'',slots:1,loaded:true}]
const serve=createBridge({root,execute,models,inspect:()=>({repository:'initialized',commit:'a123456'}),notify:async()=>{}})
const call=(op,data={})=>serve({op,...data},new AbortController().signal)
const started=async n=>{
 for(let i=0;i<65;i++){
   if(launched.length===n)return
   await wait(45)
 }
 throw Error('The next job was not claimed')
}
for(let i=0;i<16;i++){
  const prompt='Keep scope '+i
  calls.push(prompt)
  const j=await call('submit',{title:'Review '+i,prompt,quiet:true,team:false,review:true})
  ids.push(j.id)
  await call('pause',{id:j.id})
}
assert.equal((await call('work_status')).paused,16)
const resume=i=>call('resume',{id:ids[i],requestKey:'resume.review.'+i})
await resume(0)
allowStart=true
await started(1)
for(let i=1;i<16;i++)await resume(i)
await resume(3)
const state=await call('work_status')
assert.deepEqual(state.active.map(t=>t.id),ids)
assert.equal(state.counts.running,1)
assert.equal(state.counts.queued,15)
assert.equal(state.paused,0)
assert.deepEqual(Object.keys(state.active[0].progress).sort(),['at','processed','total'])
assert.equal(state.active[0].progress.processed,120)
assert.equal(state.active[0].progress.total,736)
assert.match(formatStatus(state),/Review 0 · Planning · Reading 120/)
const all=await call('status')
assert.equal(all.scheduler.running,ids[0])
assert.equal(all.scheduler.queued,15)
assert.equal(all.models[0].pending,'')
assert.equal(all.jobs[0].id,ids[0])
assert.equal(all.jobs[0].startedAt,state.active[0].startedAt)
const compact=await call('work_status',{compact:true})
assert.equal(compact.active.length,8)
assert.equal(compact.moreActive,8)
assert.equal(compact.active[0].id,ids[0])
for(let i=1;i<16;i++){
 releaseJob()
 await started(i+1)
 const s=await call('work_status')
 assert.equal(s.active[0].id,ids[i])
 assert.equal(s.counts.running,1)
 assert.equal(s.counts.queued,15-i)
 assert.equal(s.counts.awaiting_review,i)
 assert.equal(s.active.at(-1).id,ids[15])
}
allowStart=false
releaseJob()
await wait(35)
const end=await call('work_status')
assert.equal(end.counts.awaiting_review,16)
assert.equal(end.counts.queued,0)
assert.equal(end.counts.running,0)
assert.equal(peak,1)
assert.deepEqual(launched,calls)
console.log('PASS 16 resumed reviews, preserved scopes, live prompt progress, 15 FIFO transitions, no starvation or duplicate calls')
