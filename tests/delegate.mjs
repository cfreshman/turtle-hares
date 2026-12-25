import assert from 'node:assert/strict'
import {resolve,join} from 'node:path'
import {randomUUID as id} from 'node:crypto'
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'
import {runWorker} from '../control/local-worker.mjs'
import {delegate} from '../control/delegate.mjs'
import {importFiles,waitForTask} from '../controller.cjs'
const root=mkdtempSync(resolve('work/one-call-')),source=join(root,'project')
mkdirSync(source)
const existing='// Original line\n'+'// Other implementation detail\n'.repeat(340)+'module.exports = value => value * 3;\n'
writeFileSync(join(source,'example.cjs'),existing)
writeFileSync(join(source,'checks.cjs'),"const f = require('./example.cjs'); if (f(5) !== 10 || f(-1) !== -2) throw Error('Check failed')\n")
writeFileSync(join(source,'unused.cjs'),'This is outside the handoff.')
const device=id(),threadId=id(),message=id()
let receive,desk,job,starts=0
const alerts=[]
const mobile={currentDevice:()=>device,connected:()=>true,owns:d=>device===d,setReceiver:f=>{receive=f},recent:async()=>[],activity:async(...args)=>alerts.push(args),send:async()=>({id:id()})}
const enqueue=async key=>{job=key;return {mode:'delivered',threadId,actor:'Sol',role:'orchestrator'}}
const actions=[
 ['read_chat',{}],['list_workspace',{}],['find_text',{text:'module.exports'}],['read_file',{path:'example.cjs',line:342}],
 ['replace_text',{path:'checks.cjs',find:'10',content:'15'}],['replace_text',{path:'example.cjs',find:'value * 3',content:'value * 2'}],
 ['run_checks',{}],['finish',{answer:'I changed the multiplier and ran the checks.'}]
]
const execute=async(body,signal,send,project)=>{
 starts++
 assert(body.toolWorker)
 assert.equal(project.find('outside the handoff.').matches.length,0)
 assert.throws(()=>project.find('text','unused.cjs'))
 assert.equal(project.find('module.exports').matches[0].line,342)
 const parts=[]
 for(let offset=0;offset<existing.length;){
   const page=project.file('example.cjs',offset)
   assert(page.content.length>0);parts.push(page.content);offset+=page.content.length
 }
 assert.equal(parts.join(''),existing)
 assert.throws(()=>project.file('example.cjs',0,999))
 let index=0
 await runWorker({model:body.model,project,body,signal,send,complete:async ({messages})=>{
   if(index===1)assert.equal(JSON.parse(messages.at(-1).content).messages[0].id,message)
   if(index===4)assert.match(JSON.parse(messages.at(-1).content).content,/^module.exports/)
   if(index===5)assert.equal(JSON.parse(messages.at(-1).content).ok,false)
   if(index===7)assert.equal(JSON.parse(messages.at(-1).content).ok,true)
   const [name,args]=actions[index++]
   return {usage:{prompt_tokens:100,completion_tokens:10},choices:[{message:{tool_calls:[{id:id(),function:{name,arguments:JSON.stringify(args)}}]}}]}
 }})
}
execute.ready=()=>true
const bridge=createBridge({root,mobile,execute,notify:async()=>{},models:()=>[{id:'qwen4',installed:true,windows:[32768]}],makeDesk:o=>desk=createDesk({...o,enqueue})})
const call=(name,args={})=>bridge({op:({read_local_task:'read',check_queue:'attention',wait_for_updates:'wait'})[name]||name,...args,...(['work_checkpoint','read_local_task'].includes(name)?{caller:threadId}:{})},new AbortController().signal)
await receive({message:{id:message,body:'Please correct the multiplier.',author:'you',to:'cloud'},device,prior:[]})
await desk.wake()
assert(job)
await call('work_checkpoint',{id:job,work:{title:'Fix example',next:'Check the example.'}})
const descriptor={sourceRequest:job,title:'Correct the multiplier',edit:['example.cjs'],checks:['checks.cjs'],root:source,requestKey:id()}
const send=a=>delegate(call,a,root,{importFiles,waitForTask})
await assert.rejects(send({...descriptor,checks:descriptor.edit}),/once/)
await assert.rejects(send({...descriptor,read:['unknown.cjs']}))
const first=await send({...descriptor,seconds:8})
assert(!first.timeout)
for(let n=0;n<100;n++){
 const status=(await call('task_summary',{id:first.id})).status
 if(!['running','queued'].includes(status))break
 await delay(60)
}
const final=await send(descriptor)
assert.equal(starts,1);assert.equal(final.id,first.id)
if(final.status!=='awaiting_review')console.error(final.stage)
assert.equal(final.status,'awaiting_review')
assert(alerts.some(a=>a[1]===message&&a[3]==='Sol'&&a[0]==='Thinking'))
const workerSignals=alerts.filter(a=>a[5]===true&&a[3]==='Turtle')
assert.equal(workerSignals[0][1],message)
assert.equal(workerSignals[0][3],'Turtle')
assert.equal(workerSignals[0][6],'local/qwen4')
assert(workerSignals.some(a=>a[2]==='checking'))
assert.equal(workerSignals.at(-1)[2],'idle')
assert(!JSON.stringify(workerSignals).includes('module.exports'))
assert.equal(final.revision,1);assert.deepEqual(final.changed,['example.cjs'])
assert.equal(final.localUsage.input,800);assert.equal(final.localUsage.output,80)
assert.equal(final.verification.revision,1);assert.equal(final.verification.passed,1)
assert(final.checks.length&&final.checks.every(x=>x.passed))
assert(!JSON.stringify(final).includes('multiplier'))
const checked=await call('candidate_verify',{id:final.id,revision:1})
assert(checked.result?.ok||checked.ok)
assert.equal(readFileSync(join(source,'example.cjs'),'utf8'),existing)
assert.match((await call('candidate_diff',{id:first.id,revision:1})).patch,/value \* 2/)
console.log('PASS one scoped handoff, only the original request, exact search beyond the first page, immutable checks, isolated edit, independent verification and duplicate retry')
console.log('Fixture bytes',existing.length,'dispatch bytes',JSON.stringify(descriptor).length,'receipt bytes',JSON.stringify(final).length)
process.exit(0)
