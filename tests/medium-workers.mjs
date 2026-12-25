import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {workerPool} from '../control/workers.mjs'
import {addressedAgent,routingRoster} from '../control/agent-directory.mjs'
import {wakeMessage} from '../control/desktop.mjs'
import {DatabaseSync} from 'node:sqlite'
const setup={threadId:randomUUID(),transportId:randomUUID()}
const defaults={model:'gpt-6.3-astra',slot:'default',thinking:'xhigh'}
const pool={version:1,default:defaults,primary:setup.threadId,workers:[
 {...defaults,threadId:randomUUID()},
 {model:'gpt-6-luna',slot:'low',thinking:'medium',threadId:randomUUID()},
 {model:'gpt-6.2-sol',slot:'default',thinking:'medium',threadId:randomUUID()},
 {model:'gpt-6.3-astra',slot:'repo-discovery',thinking:'high',threadId:randomUUID()}
]}
const calls=[]
const workers=workerPool({config:()=>setup,load:()=>pool,locate:async()=>'',wake:wakeMessage,connect:async(_,visit,cb)=>{
 const w=pool.workers.find(x=>x.threadId===visit.threadId)
 assert(w)
 return cb({threadId:visit.threadId,status:'idle',thinking:'low',model:w.model,send:async(text,settings)=>{
   calls.push({settings,text});return {threadId:w.threadId,turnId:randomUUID()}
 }})
}})
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE jobs(id TEXT,modified INTEGER,data TEXT)')
const roster=await routingRoster({db,device:'example',models:()=>[],pool:workers})
assert.equal(addressedAgent('Sol, hello.',roster).kind,'coordinator')
assert.equal(addressedAgent('Astra, hello.',roster).worker.threadId,pool.workers[0].threadId)
assert.equal(addressedAgent('Repo Scout, hello.',roster).worker.threadId,pool.workers[3].threadId)
assert.equal(addressedAgent('Repo discovery, hello.',roster).row.role,'Public projects')
for(const [i,name] of ['Luna Medium','Horse'].entries()){
 const j={id:randomUUID()}
 const hit=addressedAgent('Hey '+name+', please take this.',roster)
 assert.equal(hit.worker.threadId,pool.workers[i+1].threadId)
 assert.equal(hit.row.name,name)
 assert.equal(addressedAgent((i?'Sol Medium':name.replace('Medium','Light'))+', help.',roster).worker.threadId,hit.worker.threadId)
 const r=await workers.dispatch(setup.threadId,j,hit.worker,()=>true,()=>{})
 assert.equal(r.threadId,hit.worker.threadId)
 assert.equal(calls[i].settings.thinking,'medium')
 assert.equal(!!r.nativeAnswer,false)
 const wake=calls[i].text
 assert.match(wake,/paired Chat tools/)
 assert.match(wake,/reply_to_chat/)
 assert.match(wake,/phone_send_layered/)
 assert(!wake.includes('PHONE_REPLY'))
}
pool.workers[1].thinking='max'
const maxRoster=await routingRoster({db,device:'example',models:()=>[],pool:workers})
const max=addressedAgent('Luna Max, hello.',maxRoster)
assert.equal(max.key,'worker/gpt-6-luna/low/low')
assert.equal(max.worker.threadId,pool.workers[1].threadId)
assert.equal(addressedAgent('Luna, hello.',maxRoster).key,max.key)
const maxTurn=await workers.dispatch(setup.threadId,{id:randomUUID()},max.worker,()=>true,()=>{})
assert.equal(calls.at(-1).settings.thinking,'max')
assert.equal(!!maxTurn.nativeAnswer,false)
console.log('PASS named Horse and Luna Medium send Medium to the same registered threads, plain Sol stays coordinator, Luna uses the paired Chat tools')
db.close()
