import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {createHandoffs} from '../control/handoffs.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT,PRIMARY KEY(device,message))')
const jobs=new Map(),device='phone-a',primary=randomUUID(),pi=randomUUID(),native=randomUUID()
const mobile={owns:d=>d===device,activity:async()=>{}}
const read=id=>jobs.get(id)
const write=job=>jobs.set(job.id,structuredClone(job))
const pending=job=>job.status==='needs_controller'&&mobile.owns(job.phone.device)
const pool={primary:()=>primary,
 async dispatch(caller,job,options,eligible,ready){
   assert.equal(caller,primary,'a verified Pi owner delegates through the existing coordinator path')
   assert(eligible())
   const target={threadId:native,turnId:randomUUID(),actor:'Horse',model:options.model,thinking:'high',slot:'default'}
   ready(target);return target
 },
 async resume(){throw Error('Unexpected native resume')}}
const apiAgents={async dispatchPi(job,eligible,ready,key){
 assert.equal(key,'pi/'+pi);assert(eligible())
 const target={threadId:pi,turnId:randomUUID(),actor:'Dumbo',model:'fixture',thinking:'off',slot:'api',kind:'pi'}
 ready(target);return target
}}
const handoffs=createHandoffs({db,mobile,read,write,pending,pool,turns:null,apiAgents})
const base=()=>({id:randomUUID(),type:'controller',status:'needs_controller',phone:{device,message:randomUUID()},desktop:{state:'delivered'}})
const incoming=base();jobs.set(incoming.id,incoming)
const delivered=await handoffs.delegate({id:incoming.id,caller:primary,agent:'pi/'+pi})
assert.equal(delivered.actor,'Dumbo')
assert.equal(delivered.status,'sent')
const accepted=await handoffs.accept(incoming.id,pi)
assert.equal(accepted.status,'acknowledged')
assert.doesNotThrow(()=>handoffs.workerWrite(read(incoming.id),pi))

const outgoing=base()
outgoing.desktop.worker={threadId:pi,state:'acknowledged',actor:'Dumbo',model:'fixture',kind:'pi'}
jobs.set(outgoing.id,outgoing)
const delegated=await handoffs.delegate({id:outgoing.id,caller:pi,model:'gpt-fixture'})
assert.equal(delegated.actor,'Horse')
assert.equal(read(outgoing.id).desktop.worker.threadId,native)
assert.throws(()=>handoffs.workerWrite(read(outgoing.id),pi),/assigned worker/)
console.log('PASS native-to-Pi and Pi-to-native handoffs preserve ownership, identity and acknowledgement')
