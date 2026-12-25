import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createBridge} from '../bridge.mjs'
import {DatabaseSync} from 'node:sqlite'
let enabled=false
const events=[]
const root=mkdtempSync(resolve('work/cutoff-check-'))
async function execute(body,signal,send){
 events.push({prompt:body.messages[0].content,think:body.think})
 send({text:body.think?'an incomplete item...':'complete report'})
 send({done:true,limited:body.think})
}
execute.ready=()=>enabled
const serve=createBridge({root,execute,models:()=>[{id:'qwen4',windows:[32768],think:true,installed:true}],inspect:()=>({}),notify:async()=>{}})
const run=(op,args)=>serve({op,...args},new AbortController().signal)
const add=title=>run('submit',{prompt:title,title,model:'qwen4',team:true,think:true,quiet:true})
const j=await add('Automatic retry')
enabled=true
for(let i=0;i<60&&events.length<2;i++)await wait(60)
enabled=false
assert.deepEqual(events,[{prompt:'Automatic retry',think:true},{prompt:'Automatic retry',think:false}])
const result=await run('read',{id:j.id})
assert.equal(result.status,'completed')
assert.equal(result.result,'complete report')
assert.equal(result.cutoff.result,'an incomplete item...')
assert(!result.stats.limited)
await assert.rejects(run('resume',{id:j.id,recoverTruncated:true}),/not a recoverable/)
const db=new DatabaseSync(resolve(root,'coordination.sqlite'))
const read=db.prepare('SELECT data FROM jobs WHERE id=?')
const set=db.prepare('UPDATE jobs SET data=? WHERE id=?')
for(const mode of ['limited','complete','files','effect','stopped','alreadyRetried']){
 const {id}=await add(mode)
 const item=JSON.parse(read.get(id).data)
 item.result='prior output'
 item.stats={limited:mode!=='complete'}
 item.status='completed'
 if(mode==='files')item.body.files=true
 if(mode==='effect')item.persistence.effect=true
 if(mode==='stopped')item.persistence.enabled=false
 if(mode==='alreadyRetried')item.cutoff={at:1}
 set.run(JSON.stringify(item),id)
 if(mode!=='limited'){await assert.rejects(run('resume',{id,recoverTruncated:true}));continue}
 assert.equal((await run('resume',{id,recoverTruncated:true})).status,'queued')
 const next=JSON.parse(read.get(id).data)
 assert.deepEqual(next.body,item.body)
 assert.equal(next.cutoff.result,item.result)
 await assert.rejects(run('resume',{id,recoverTruncated:true}))
}
db.close()
console.log('PASS one bounded answer-only retry on the same job, preserved original input and partial result, no replay of complete or side-effecting work')
