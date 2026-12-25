import assert from 'node:assert/strict'
import {turnActivity} from '../control/turn-activity.mjs'
let now=2000,device='old',state='active',probes=0
const history=[],jobs=new Map()
const mobile={activity:async(...a)=>history.push(a),connected:()=>true,owns:d=>d===device}
function add(id){
 const job={id,open:true,phone:{message:id,device},desktop:{worker:{threadId:'A',state:'acknowledged',actor:'Astra',model:'example',slot:'default',thinking:'medium',acknowledgedAt:now}}}
 jobs.set(id,job);return job
}
const service=turnActivity({mobile,read:k=>jobs.get(k),pending:j=>j.open,clock:()=>now,probe:async(t,m)=>{
 assert.equal(t,'A');assert.equal(m,'example');probes++;return state
}})
const job=add('original')
service.record(job);service.record(job)
assert.equal(service.visible(job),undefined)
assert.equal(history.length,1);assert.equal(history[0][0],'Thinking')
service.record(job,'Checking the new toolbar','checking')
assert.equal(service.visible(job),'Checking the new toolbar')
for(let i=0;i<4;i++){now+=40000;await service.refresh()}
assert.equal(history.length,5)
assert(history.slice(1).every(r=>r[0]==='Checking the new toolbar'&&r[1]==='original'&&r[3]==='Astra'))
state='idle';await service.refresh();assert.equal(service.visible(job),undefined)
assert.equal(history.at(-1)[2],'idle')
assert(history.every(row=>row[6]==='worker/example/default/medium'))
const calls=probes;await service.refresh();assert.equal(calls,probes)
state='active';await service.restore([job])
assert.equal(history.at(-1)[0],'Thinking')
job.open=false;await service.refresh();assert.equal(history.at(-1)[2],'idle')
service.record(add('next'));device='replacement'
const n=history.length;await service.refresh();assert.equal(history.length,n)
const blocked=add('blocked');blocked.work={state:'blocked'}
service.record(blocked);await service.refresh();assert.equal(history.length,n)
console.log('PASS verified turn, status renewal after 160s, recovery, idle transition, closed request, blocker and changed phone')
