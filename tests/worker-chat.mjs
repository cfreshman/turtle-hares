import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {relay} from './board-relay.mjs'
import {issueInvite,packRow} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {fleet} from '../control/fleet.mjs'
const d1=process.argv.includes('--d1')
const env=await relay({d1}),{desk,mobile,secret,pc,client}=env
const call=(method,args)=>fleet(method,args,env)
const request=id()
const responses=[]
async function station(label,system){
 const invite=await issueInvite(secret,label)
 await mobile('board-invite',invite.request)
 const login=await pair(invite.code,client)
 const chat={link:id(),attached:true,access:label==='One'?'full':'workspace-write'},info={system,arch:'test',ramGiB:16,local:[]}
 const log=[]
 const start=async()=>receiver(login,{mode:'codex',model:'test',chat},info,{publicKey:pc.pk,client,
   generate:async(_p,body)=>{
     log.push(body);responses.push(label)
     assert(!body.includes('Other confidential data'))
     if(body.includes('ask me'))return '[question] Should I compare the two configurations?'
     return 'Verified at '+label
   }})
 const runner=await start()
 await runner.open()
 return {label,runner,login,info,log,chat,start}
}
try{
 const left=await station('One','TestMachineOne'),right=await station('Two','TestMachineTwo')
 const {agents}=await mobile('board-agents')
 assert.equal(agents.find(t=>t.id===left.login.id).access,'full')
 assert.equal(agents.find(t=>t.id===right.login.id).access,'workspace-write')
 const msg={computer:'One',job:request,id:id(),goal:'Preserve the chosen project goal',body:'Please ask me before comparing',waitSeconds:0}
 const offered=await call('worker_chat',msg)
 assert.equal(offered.status,'offered')
 assert.equal((await right.runner.poll()).offer,null)
 const {offer,now}=await left.runner.poll()
 assert(!offer.request.includes(msg.body))
 await assert.rejects(call('worker_chat',{...msg,id:id()}),/busy/)
 await assert.rejects(mobile('board-mailbox',{agent:left.login.id}),e=>e.status===403)
 await assert.rejects(env.post(right.login.token)('board-mailbox',{agent:left.login.id}),e=>e.status===403)
 const take=await left.runner.handle(offer,now)
 assert.equal(take.state,'question')
 assert(left.log[0].includes(request)&&left.log[0].includes(msg.goal))
 const reply=await call('computer_result',msg)
 assert.equal(reply.job,request);assert.equal(reply.status,'question')
 assert.equal(reply.output,'Should I compare the two configurations?')
 assert.equal((await call('worker_chat',msg)).status,'question')
 const task=id()
 await desk('board-write',await packRow(secret,{kind:'card',version:0,id:task,title:'Actual task'}))
 await call('send_to_computer',{computer:'One',id:id(),task,mode:'codex',objective:'Use the same role for this task.'})
 const job=await left.runner.poll()
 await left.runner.handle(job.offer,job.now)
 assert.equal(left.log.length,2)
 const wave={computers:['One','Two'],id:id(),job:request,body:'Suggest a role for this computer.',inventory:true,waitSeconds:0}
 const sent=await call('ask_workers',wave)
 assert(sent.answers.every(r=>r.status==='offered'))
 assert.notEqual(sent.answers[0].id,sent.answers[1].id)
 await Promise.all([left,right].map(async({runner})=>{
   const current=await runner.poll();await runner.handle(current.offer,current.now)
 }))
 const final=await call('ask_workers',wave)
 assert(final.answers.every(x=>x.status==='answered'&&x.output==='Verified at '+x.computer))
 assert(left.log.at(-1).includes('TestMachineOne')&&!left.log.at(-1).includes('TestMachineTwo'))
 assert(right.log.at(-1).includes('TestMachineTwo')&&!right.log.at(-1).includes('TestMachineOne'))
 assert.equal(responses.length,4)
 const history=await call('worker_history',{computer:'One',job:request})
 assert.equal(history.turns.length,2)
 assert.equal(history.turns[0].reply,reply.output)
 assert.equal(history.turns[1].reply,'Verified at One')
 assert(!JSON.stringify(history).includes('TestMachineTwo'))
 const taskIds=[id(),id()]
 for(const k of taskIds)await desk('board-write',await packRow(secret,{kind:'card',version:0,id:k,title:'Assess machine'}))
 const round={...wave,id:id(),taskIds}
 const dispatched=await call('ask_workers',round)
 assert(dispatched.answers.every(r=>r.status==='offered'))
 await Promise.all([left,right].map(async({runner},n)=>{
   const current=await runner.poll()
   assert.equal(current.offer.task,taskIds[n]);await runner.handle(current.offer,current.now)
 }))
 const done=await call('ask_workers',round)
 assert(done.answers.every((r,n)=>r.task===taskIds[n]&&r.status==='review'&&r.output==='Verified at '+r.computer))
 assert.equal(responses.length,6)
 await assert.rejects(call('ask_workers',{...round,taskIds:[taskIds[0],taskIds[0]]}),/distinct task/)
 console.log('PASS a single request fans out to distinct board tasks, retaining worker context and retry-safe delivery IDs')
 await left.runner.close()
 left.chat.link=id()
 const next=await left.start()
 await next.open()
 assert.equal((await call('worker_history',{computer:'One'})).turns.length,0)
 await next.close();await right.runner.close()
 console.log('PASS direct chat without task churn, response and question acknowledgements, same session for work, two-device parallel round, per-device privacy, selection change and duplicate safety on '+(d1?'Worker/D1':'SQLite'))
}finally{await env.close()}
