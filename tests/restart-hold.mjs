import assert from 'node:assert/strict'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createAutomationLane} from '../hub/hub-lane.mjs'
const root=mkdtempSync(join(tmpdir(),'th-restart-hold-')),path=join(root,'scheduler.sqlite'),owner='fixture'
let now=1000000
const auth=role=>({device:owner,role,token:role,scope:'general'})
const create=()=>createAutomationLane({path,clock:()=>now,paired:async(t,d)=>d===owner&&['pc','phone'].includes(t)?auth(t):null,currentOwner:async()=>owner})
let lane=create()
const req=(route,data={},role='pc')=>lane.request(auth(role),route,data)
const save=(schedule,enabled=true)=>req('automation-save',{agent:'fixture',enabled,schedule,envelope:{id:randomUUID(),device:owner,from:'phone',iv:'fixture',box:'fixture'}},'phone')
try {
 const bootA=randomUUID(),bootB=randomUUID(),requestId=randomUUID()
 assert((await req('receiver-boot',{bootId:bootA})).body.current)
 assert((await req('receiver-ready',{bootId:bootA})).body.ready)
 const interval=(await save({kind:'interval',everyMs:1000,startAt:now})).body.automation
 const paused=(await save({kind:'interval',everyMs:1000,startAt:now},false)).body.automation
 const once=(await save({kind:'once',at:now+5000})).body.automation
 const active=(await req('automation-claim',{targets:{fixture:'idle'}})).body.run
 assert(active);await req('automation-report',{id:active.id,expected:'dispatching',state:'accepted'})
 assert.equal((await req('restart-hold',{bootId:bootA,requestId},'phone')).status,403)
 assert((await req('restart-hold',{bootId:bootA,requestId})).body.held)
 assert((await req('restart-hold',{bootId:bootA,requestId})).body.duplicate)
 assert((await req('receiver-ready',{bootId:bootA})).body.restartHeld)
 now+=3600000;await lane.tick();assert.equal((await req('automation-claim',{targets:{fixture:'idle'}})).body.run,null)
 assert.equal((await req('automation-history',{id:active.automation})).body.runs[0].state,'accepted')
 await req('automation-report',{id:active.id,expected:'accepted',state:'completed'})
 lane.close();lane=create()
 assert((await req('receiver-boot',{bootId:bootA})).body.restartHeld)
 assert((await req('receiver-boot',{bootId:bootB})).body.current)
 assert(!(await req('receiver-boot',{bootId:bootA})).body.current)
 assert.equal((await req('receiver-ready',{bootId:bootA})).status,409)
 assert((await req('receiver-ready',{bootId:bootB})).body.ready)
 const oldRetry=(await req('restart-hold',{bootId:bootB,requestId})).body
 assert.deepEqual(oldRetry,{held:false,duplicate:true})
 const onceRun=(await req('automation-claim',{targets:{fixture:'idle'}})).body.run
 assert.equal(onceRun.automation,once.id);assert.equal(onceRun.due,now)
 await req('automation-report',{id:onceRun.id,expected:'dispatching',state:'accepted'})
 await req('automation-report',{id:onceRun.id,expected:'accepted',state:'completed'})
 assert.equal((await req('automation-claim',{targets:{fixture:'idle'}})).body.run,null)
 const list=(await req('automation-list')).body.automations
 assert.equal(list.find(x=>x.id===paused.id).enabled,false)
 assert.equal(list.find(x=>x.id===interval.id).enabled,true)
 assert.equal(list.find(x=>x.id===interval.id).next_at,now+1000)
 now+=1000;assert.equal((await req('automation-claim',{targets:{fixture:'idle'}})).body.run.automation,interval.id)
 const repeatRequest=randomUUID()
 assert((await req('restart-hold',{bootId:bootB,requestId:repeatRequest})).body.held)
 const status=(await req('restart-hold-state',{bootId:bootB})).body
 assert(status.held&&status.current&&status.holdId)
 assert.equal((await req('restart-hold-state',{bootId:bootB},'phone')).status,403)
 assert.equal((await req('restart-hold-cancel',{bootId:bootB,holdId:status.holdId},'phone')).status,403)
 assert.equal((await req('restart-hold-cancel',{bootId:bootA,holdId:status.holdId})).status,409)
 assert.equal((await req('restart-hold-cancel',{bootId:bootB,holdId:randomUUID()})).status,409)
 now+=3600000
 await lane.tick()
 assert.equal((await req('automation-claim',{targets:{fixture:'idle'}})).body.run,null)
 const canceled=(await req('restart-hold-cancel',{bootId:bootB,holdId:status.holdId})).body
 assert.equal(canceled.held,false);assert(canceled.cancelled)
 assert((await req('restart-hold-cancel',{bootId:bootB,holdId:status.holdId})).body.cancelled)
 assert.deepEqual((await req('restart-hold',{bootId:bootB,requestId:repeatRequest})).body,{held:false,duplicate:true})
 const fresh=(await req('restart-hold',{bootId:bootB,requestId:randomUUID()})).body
 assert(fresh.held&&fresh.holdId!==status.holdId)
 assert.equal((await req('restart-hold-cancel',{bootId:bootB,holdId:status.holdId})).status,409)
 assert((await req('restart-hold-cancel',{bootId:bootB,holdId:fresh.holdId})).body.cancelled)
 assert.equal((await req('automation-list')).body.automations.find(x=>x.id===interval.id).next_at,now+1000)
 console.log('PASS durable restart hold survives relay restart, same/stale boot cannot clear, old request retry cannot rehold fresh boot, accepted work untouched, recurring no backlog, overdue one-time dispatches once, individual enable flags preserved.')
}finally{lane.close();for(const suffix of ['','-wal','-shm'])try{unlinkSync(path+suffix)}catch{};rmdirSync(root)}
