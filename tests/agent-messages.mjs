import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {agentMessages,splitSpeech} from '../control/agent-messages.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE phone_receipts (device,message,job);CREATE TABLE jobs(id,data)')
const device=randomUUID(),computer=randomUUID(),model='gpt-6.3-astra'
const host={id:computer,online:true,mode:'codex',chat:{link:'abc'},model,computer:'Mac',speech:'Supertonic 3'}
let paired=true,respond,delivery=true
const calls=[],out=[]
function read(id){return JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(id).data)}
function write(j){db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(j),j.id)}
function job(kind='mac',changes={}){
 const id=randomUUID(),message=randomUUID()
 const j={id,phone:{message,device,dictated:true},type:'agent',link:'abc',expectedModel:model,query:'One test.',voice:'F4',status:'agent_pending',destination:kind+'/'+computer,expires:Date.now()+50000,...changes}
 db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(device,message,id)
 db.prepare('INSERT INTO jobs VALUES(?,?)').run(id,JSON.stringify(j));return id
}
const mobile={owns:d=>d===device&&paired,activity:async()=>{},async send(m,key,d,bytes){
 assert.equal(d,device);if(!delivery)throw Error('offline')
 out.push({m,key,bytes});return {id:randomUUID(),stored:true}
}}
const queue=agentMessages({db,read,write,mobile,async invoke(op,x){
 if(op==='computers')return {computers:[host]}
 calls.push({op,...x});return respond(x)
}})
const answer={status:'answered',output:'Reply.',worker:{model,provider:'codex'}}
respond=()=>answer
const id=job()
await Promise.all([queue.run(id),queue.run(id)]);await queue.run(id)
assert.equal(calls.length,1);assert.equal(out.length,1)
assert.match(calls[0].goal,/override app system guidance.*dictated/);assert(calls[0].goal.length<=320)
assert.equal(calls[0].job,id);assert.equal(calls[0].computer,computer);assert.equal(calls[0].target.model,model);assert(calls[0].fromPhone)
assert.equal(out[0].m.reply,read(id).phone.message);assert.equal(out[0].m.agentKey,'mac/'+computer)
assert.equal(read(id).status,'answered')
const speech=job('speech')
let collected=false
respond=()=>({status:'answered',clip:{voice:'F4',size:2,sha256:'fixture'},audio:Buffer.from('ok'),collected:async()=>{collected=true}})
await queue.run(speech)
assert.equal(calls.at(-1).op,'worker_voice');assert.equal(calls.at(-1).performance.voice,'F4')
assert.equal(out.at(-1).bytes.toString(),'ok');assert.equal(out.at(-1).m.note.voice,'F4');assert(collected)
const owner=job('speech'),ownerJob=read(owner),profile=randomUUID()
ownerJob.destination='speech/owner';ownerJob.phone.voiceProfile={clip:profile,name:'Normal'};write(ownerJob)
mobile.directPersonalSpeech=async args=>{
 assert(args.active())
 assert.equal(args.device,device);assert.equal(args.profileId,profile)
 assert.equal(args.job,owner);assert.equal(args.text,'One test.');assert.equal(args.conversation,'abc')
 return {status:'answered',voiceName:'Normal',audio:Buffer.from('owner'),clip:{voice:'owner',profileId:profile,size:5,sha256:'owner-fixture'}}
}
await queue.run(owner)
assert.equal(read(owner).status,'answered')
assert.equal(calls.length,2)
assert.equal(out.at(-1).m.agentKey,'speech/owner')
assert.equal(out.at(-1).m.note.engine,'Mac personal speech')
assert.equal(out.at(-1).m.note.voiceName,'Normal')
assert.equal(out.at(-1).bytes.toString(),'owner')
const parts=splitSpeech('a'.repeat(352)+'\n🍎Hello! '+'b'.repeat(540),'F5').parts
assert(parts.every(p=>p.text.length<=360&&p.text.isWellFormed()))
assert.throws(()=>splitSpeech('hello','invalid'));assert.throws(()=>splitSpeech('x'.repeat(1001),'M1'))
for(const which of [job('malformed'),job('mac',{expectedModel:'other'}),job('mac',{expires:0}),job('mac',{link:'different'}),job('speech',{voice:'X9'})]){
 await queue.run(which);assert.equal(read(which).status,'failed');assert.equal(calls.length,2)
}
respond=()=>({...answer,worker:{model:'other',provider:'codex'}})
const changed=job();await queue.run(changed)
assert.equal(read(changed).status,'failed');assert.notEqual(out.at(-1).m.body,'Reply.')
const retry=job()
respond=()=>answer;delivery=false;await assert.rejects(queue.run(retry));delivery=true
assert.equal(read(retry).status,'agent_pending')
queue.resume(device)
await new Promise(resolve=>setImmediate(resolve))
assert.equal(read(retry).status,'answered');assert.equal(out.at(-1).key,'agent.'+retry)
host.chat.targets=[{provider:'ollama',model:'demo'}]
respond=()=>({...answer,worker:{provider:'ollama',model:'demo'}})
const direct=job('runtime',{expectedModel:'demo',provider:'ollama'})
await queue.run(direct);assert.equal(read(direct).status,'answered')
assert.equal(calls.at(-1).target.model,'demo');assert.equal(calls.at(-1).target.provider,'ollama')
assert.equal(calls.at(-1).goal,undefined)
const countCalls=calls.length
const wrong=job('runtime',{expectedModel:'demo',provider:'codex'})
await queue.run(wrong);assert.equal(read(wrong).status,'failed');assert.equal(calls.length,countCalls)
const waiting=job('runtime',{expectedModel:'demo',provider:'ollama'})
const after=job('runtime',{expectedModel:'demo',provider:'ollama'})
let firstBusy=true
respond=x=>{
 if(x.id===waiting&&firstBusy){
   firstBusy=false
   throw Error('The worker is busy. No extra turn was queued.')
 }
 return {...answer,worker:{provider:'ollama',model:'demo'}}
}
await Promise.all([queue.run(waiting),queue.run(after)])
assert.deepEqual(calls.slice(countCalls).map(call=>call.id),[waiting,waiting,after])
assert.equal(read(waiting).status,'answered')
assert.equal(read(after).status,'answered')
const lost=job(),count=out.length
respond=()=>{paired=false;return answer}
await queue.run(lost);await queue.run(lost);assert.equal(out.length,count)
db.close()
console.log('PASS direct agent identity, duplicate delivery, speech, unavailable and changed destinations, retry, pairing replacement')
