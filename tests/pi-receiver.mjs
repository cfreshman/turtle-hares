import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createBridge} from '../bridge.mjs'

const root=await mkdtemp(join(tmpdir(),'th-pi-receiver-'))
const device='phone-a',agent={id:randomUUID(),name:'Dumbo',provider:'openrouter',model:'fixture',thinking:'high'}
let receive,launched
const mobile={
 owns:d=>d===device,currentDevice:()=>device,connected:()=>true,dreams:{enabled:()=>false},
 setReceiver(fn){receive=fn},conversationMemory:async()=>null,agentAliases:async()=>({}),
 activity:async()=>{},send:async()=>{throw Error('The receiver must not send a fallback reply.')},
 piAgent:async key=>key==='pi/'+agent.id?agent:null,runPi:async id=>{launched=id},
}
const desk={pool:{profiles:()=>[],primary:()=>randomUUID()},pending:job=>job.status==='needs_controller',handoffs:{context:()=>({})},restore:async()=>{},acknowledge:()=>{}}
let fixtureDb
const bridge=await createBridge({execute:{ready:()=>true},models:()=>[],root,mobile,makeDesk:()=>{
 fixtureDb=new DatabaseSync(join(root,'coordination.sqlite'))
 fixtureDb.exec('CREATE TABLE IF NOT EXISTS cloud_tickets(job TEXT PRIMARY KEY, source TEXT UNIQUE, device TEXT, target TEXT, created INTEGER, phase TEXT, log TEXT)')
 fixtureDb.close()
 return desk
}})
const message=randomUUID()
await receive({message:{id:message,author:'you',body:'Inspect the workspace',to:'agent',agentKey:'pi/'+agent.id,agentModel:agent.model,agentProvider:agent.provider},prior:[],device})
for(let i=0;i<50&&!launched;i++)await new Promise(resolve=>setTimeout(resolve,10))
assert(launched,'selected Pi agent must be launched from the ordinary receiver')
const job=await bridge({op:'read',id:launched},new AbortController().signal)
assert.equal(job.phone.message,message)
assert.equal(job.desktop.worker.kind,'pi')
assert.equal(job.desktop.worker.threadId,agent.id)
assert.equal(job.pairedRequest,true)
console.log('PASS phone-selected Pi message creates a durable paired job, receipt and first-class worker identity')
