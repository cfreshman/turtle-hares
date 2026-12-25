import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createAutomationLane} from '../hub/hub-lane.mjs'
import {randomUUID} from 'node:crypto'
const folder=mkdtempSync(join(tmpdir(),'th-hibernate-fixture-')),path=join(folder,'state.sqlite')
let now=1000000,wakes=[],owner='fixture-owner',maintenance=false
const identity=role=>({device:owner,role,token:role,scope:'general'})
const paired=async(token,device)=>device===owner&&['pc','phone'].includes(token)?identity(token):null
const create=()=>createAutomationLane({path,paired,currentOwner:async()=>owner,wake:(d,k)=>wakes.push(k),clock:()=>now,admissionsPaused:()=>maintenance})
let lane=create()
const req=(role,route,data={})=>lane.request(identity(role),route,{device:owner,...data})
const save=(schedule,enabled=true)=>req('phone','automation-save',{agent:'fixture',envelope:{id:randomUUID(),device:owner,from:'phone',iv:'fixture',box:'fixture'},schedule,enabled})
try {
 assert.deepEqual((await req('phone','hibernate-state')).body.hibernate,{enabled:false,version:0,changedAt:null,hosts:[{id:'pc',label:'PC',state:'pending',updatedAt:null}]})
 assert.equal((await req('pc','hibernate-set',{enabled:true,version:0})).status,403)
 const interval=(await save({kind:'interval',everyMs:1000,startAt:now})).body.automation
 const paused=(await save({kind:'interval',everyMs:1000,startAt:now},false)).body.automation
 const event=(await save({kind:'event',topic:'fixture'})).body.automation
 const once=(await save({kind:'once',at:now+3000})).body.automation
 maintenance=true;await lane.tick();assert.equal((await req('pc','automation-claim',{targets:{fixture:'idle'}})).body.run,null);assert.deepEqual(await lane.publish('fixture',{id:'maintenance',at:now,payload:{}}),[]);maintenance=false
 const active=(await req('pc','automation-claim',{targets:{fixture:'idle'}})).body.run
 assert(active);assert.equal(active.state,'dispatching')
 await lane.publish('fixture',{id:'before',at:now,payload:{}})
 const first=(await req('phone','hibernate-set',{enabled:true,version:0})).body.hibernate
 assert(first.enabled);assert.equal(first.version,1);assert.equal(first.hosts[0].state,'pending')
 assert.equal((await req('phone','hibernate-set',{enabled:false,version:0})).status,409)
 assert.equal((await req('phone','hibernate-report',{version:1,hosts:[]})).status,403)
 const report=(await req('pc','hibernate-report',{version:1,hosts:[{id:'pc',label:'PC',state:'hibernated'},{id:'mac',label:'Mac',state:'offline'}]})).body.hibernate
 assert.equal(report.hosts[0].state,'hibernated');assert.equal(report.hosts[1].state,'offline')
 assert.deepEqual(await lane.publish('fixture',{id:'during',at:now+1,payload:{}}),[])
 now+=6000;await lane.tick()
 assert.equal((await req('pc','automation-claim',{targets:{fixture:'idle'}})).body.run,null)
 assert.equal((await req('phone','automation-history',{id:event.id})).body.runs[0].state,'discarded')
 lane.close();lane=create()
 assert((await req('phone','hibernate-state')).body.hibernate.enabled)
 const list=(await req('phone','automation-list')).body.automations
 assert.equal(list.find(x=>x.id===paused.id).enabled,false);assert.equal(list.find(x=>x.id===interval.id).enabled,true)
 const resumed=(await req('phone','hibernate-set',{enabled:false,version:1})).body.hibernate
 assert.equal(resumed.version,2);assert(resumed.hosts.every(x=>x.state==='pending'))
 assert.equal((await req('pc','hibernate-report',{version:1,hosts:[{id:'pc',label:'PC',state:'hibernated'}]})).status,409)
 assert.equal((await req('pc','automation-report',{id:active.id,expected:'dispatching',state:'queued'})).body.run.state,'discarded')
 assert.equal((await req('pc','automation-claim',{targets:{fixture:'idle'}})).body.run,null)
 assert.equal((await req('phone','automation-list')).body.automations.find(x=>x.id===once.id).next_at,null)
 assert.deepEqual(await lane.publish('fixture',{id:'during',at:now,payload:{}}),[])
 now+=1000;assert((await req('pc','automation-claim',{targets:{fixture:'idle'}})).body.run)
 assert.equal((await req('pc','hibernate-report',{version:2,hosts:[{id:'pc',label:'PC',state:'active'}]})).status,200)
 now+=91000;assert.equal((await req('phone','hibernate-state')).body.hibernate.hosts[0].state,'offline')
 assert.equal((await req('phone','hibernate-state')).body.hibernate.hosts[0].lastState,'active')
 console.log('PASS actual durable lane/scheduler with synthetic auth and clock: owner-only toggle, auth/report fences, persistence restart, stale ack rejection, paused flag preservation, no event/interval/once backlog, claimed retry fence, offline report expiry.')
}finally{lane.close();rmSync(folder,{recursive:true,force:true})}
