import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {createDesk} from '../control/dispatch.mjs'
import {recipientIntent} from '../control/handler-intelligence.mjs'
import {addressedAgents} from '../control/agent-directory.mjs'

const db=new DatabaseSync(':memory:'),jobs=new Map(),device='phone-a',source=randomUUID(),launched=[],activities=[],spoken=[]
db.exec('CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT,PRIMARY KEY(device,message));CREATE TABLE jobs(id TEXT PRIMARY KEY,modified INTEGER,data TEXT)')
const read=id=>jobs.get(id),write=job=>jobs.set(job.id,structuredClone(job))
const mobile={owns:()=>true,measure:async()=>{},send:async()=>({stored:true}),activity:async(...args)=>activities.push(args),runPi:async id=>{launched.push(id);const job=read(id);job.status='answered';write(job)}}
const pi=key=>({key,kind:'pi',enabled:true,ref:'a_'+key,row:{key,name:key,role:'Worker',host:'PC'},aliases:[key.toLowerCase()],qualifiers:[]})
const targets=[pi('Leaf'),pi('Dumbo')]
const handler={decide:async()=>({reason:'named-multiple',recipients:targets}),capture:()=>[],voiceReplyAnchor:()=>null}
const queueRecipient=(parent,target)=>{const id=randomUUID();return{id,type:'controller',status:'needs_controller',phone:{...parent.phone,agentKey:target.key},query:parent.query,desktop:{state:'delivered',apiAgent:true,worker:{kind:'pi',threadId:id,model:'fixture'}}}}
const desk=createDesk({db,read,write,mobile,models:()=>[],handlerEnabled:true,handler:undefined,queueRecipient,
 enqueue:{pool:{profiles:()=>[],primary:()=>randomUUID()},turnStatus:async()=>null},routeSpeaker:(job,actor)=>spoken.push(actor)})
desk.handler.decide=handler.decide
const message={id:source,author:'you',body:'Leaf and Dumbo, can you both say hi to me in chat?',to:'auto'}
const phone={device,message:source,jev:true,recent:[]}
const id=desk.authorize(message,phone)
db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(device,source,id)
await desk.intake(id)
for(let i=0;i<50&&launched.length<2;i++)await new Promise(resolve=>setTimeout(resolve,5))
assert.equal(launched.length,2,'both explicitly named Pi agents are launched')
assert.deepEqual(new Set(launched).size,2)
assert.equal(read(id).recipients.length,2)
assert(read(id).recipients.every(r=>r.status==='queued'),'Queued agent admissions are not fabricated delivery receipts')
assert(activities.filter(a=>a[2]==='multiple').every(a=>a[7]===2),'Recipient count is complete before any send')
assert.deepEqual(spoken,['Leaf and Dumbo'])
assert.equal(read(id).phone.message,source,'one original user message')

const votes={contactAny:{type:'noul',noul:.95},noContact:{type:'noul',noul:.02},responseExpected:{type:'noul',noul:.95},specificRecipient:{type:'noul',noul:.95},select_a:{type:'noul',noul:.91},select_b:{type:'noul',noul:.84},select_c:{type:'noul',noul:.12}}
const decision=recipientIntent(votes,{a:1,b:1,c:1},{contactAny:true,noContact:true,select_a:true,select_b:true,select_c:true})
assert.equal(decision.kind,'multiple')
assert.deepEqual(decision.chosen,['a','b'])
assert.equal(recipientIntent({...votes,contactAny:{noul:.95},noContact:{type:'noul',noul:.96}},{a:1,b:1,c:1},{contactAny:true,noContact:true,select_a:true,select_b:true,select_c:true}).kind,'conflict')
assert.equal(recipientIntent({...votes,responseExpected:{type:'noul',noul:.05}},{a:1,b:1,c:1},{contactAny:true,noContact:true,select_a:true,select_b:true,select_c:true}).kind,'none','ordinary no-response remarks are not contact')
assert.equal(recipientIntent({...votes,specificRecipient:{type:'noul',noul:.1}},{a:1,b:1,c:1},{contactAny:true,noContact:true,select_a:true,select_b:true,select_c:true}).kind,'conflict','specific intent is required before fan-out')
const named=addressedAgents('Leaf and Dumbo, can you both say hi?',[{key:'pi/leaf',kind:'pi',enabled:true,row:{name:'Leaf',role:'Worker',host:'PC'},aliases:['leaf'],qualifiers:[]},{key:'pi/dumbo',kind:'pi',enabled:true,row:{name:'Dumbo',role:'Worker',host:'PC'},aliases:['dumbo'],qualifiers:[]}])
assert.deepEqual(named.map(x=>x.key),['pi/leaf','pi/dumbo'])
console.log('PASS two-recipient fan-out, one parent message, Multiple ×2 activity, one committed spoken cue, no cap and no-contact conflict handling')
