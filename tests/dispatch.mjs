import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createBridge,phoneContext} from '../bridge.mjs'
import {choose,conversationInput} from '../control/route.mjs'
import {createDesk,directTarget,localReview} from '../control/dispatch.mjs'
import {desktopQueue} from '../control/desktop.mjs'

globalThis.fetch=async()=>{throw Error('No network in test')}
const root=mkdtempSync(resolve('work/desktop-routing-'))
let receive,desk,owner='test',mode='ordinary',routes=0,interruptions=0
const threadId=randomUUID(),sent=[],commands=[],updates=[]
const mobile={
  connected:()=>true,owns:d=>owner===d,setReceiver:f=>{receive=f},recent:async()=>[],
  conversationMemory:async d=>d===owner?{device:d,throughSeq:12,summary:'Earlier shared-chat context.',model:'qwen4',updated:1}:null,
  activity:async(summary,id,phase)=>updates.push({id,phase,summary}),send:async(msg,key,device)=>{
    assert.equal(device,owner);sent.push({msg,key,device});return {id:randomUUID()}
  }
}
const astraId=randomUUID(),transportId=randomUUID(),direct=[]
let live=false
const enqueue=desktopQueue({
  connect:async(_,setup,use)=>{
    if(!live){
      if(mode==='missing'||setup.activeOnly)throw Error('offline')
      return use({threadId:setup.threadId,status:'idle',model:'gpt-6-luna',send:async message=>{
        commands.push([message])
        return {threadId:setup.threadId,turnId:randomUUID()}
      }})
    }
    const target=setup.activeOnly&&setup.autoThreadIds.includes(astraId)&&live!=='primary'?astraId:setup.threadId
    return use({threadId:target,model:target===astraId?'gpt-6.3-astra':'gpt-6-luna',status:live==='idle'||(live==='primary'&&target===astraId)?'idle':'active',send:async message=>{
      direct.push({target,message})
      if(live==='lost')throw Error('lost receipt')
      return {threadId:target,turnId:randomUUID()}
    }})
  },
  config:()=>({threadId,transportId,autoThreadIds:[astraId]}),locate:async()=>{if(mode==='rotate')owner='different';return 'desktop'},
  execute:async()=>assert.fail('CLI queue must not be used')
})
let routedContext,routedMessage
const route=async data=>{const {recent}=data;routedMessage=JSON.parse(conversationInput(data));routedContext=recent;routes++;if(mode==='assist')return choose(JSON.stringify({action:'assist',answer:''}));return mode==='local'?{wake:false,answer:'Local answer'}:{wake:true,answer:'Untrusted local draft'}}
const execute=()=>{};execute.ready=()=>false
const roster=[{id:'tiny',worker:true,installed:true},{id:'qwen4',name:'Qwen4',installed:true}]
const bridge=createBridge({root,execute,onWork:()=>interruptions++,models:()=>roster,mobile,notify:async()=>{},makeDesk:input=>desk=createDesk({...input,route,enqueue})})
const call=(op,args={})=>bridge({op,...args},new AbortController().signal)
const read=id=>call('read',{id})
const post=async(to,body='A private message',extra={},prior=[])=>{
  const message={author:'you',id:randomUUID(),body,to,...extra}
  await receive({message,device:'test',prior,reference:{body:'Quoted text'}})
  await delay(0)
  await desk.wake()
  const jobs=(await call('status')).jobs
  for(const job of jobs){
    const current=await read(job.id)
    if(current.phone?.message===message.id)return current
  }
  return jobs[0]
}
assert.throws(()=>desk.wake('not a message'))
assert.equal((await desk.wake()).launched,false)
assert.equal(directTarget({author:'qwen4',to:'cloud',id:'x',body:'go'}),null)
await assert.rejects(post('cloud','untrusted',{author:'qwen4'}))
const job=await post('cloud','A private message',{photo:true,dictated:true})
assert.equal(job.phone.dictated,true)
assert.match(job.phoneGuidance,/dictated.*best judgment/)
assert.equal(job.query,'A private message')
assert.equal(routes,0)
assert.equal(job.pairedRequest,true)
assert.equal(job.desktop.state,'delivered')
assert.equal(job.phone.photo,true)
assert.deepEqual(updates.filter(u=>u.id===job.phone.message).map(u=>u.phase),['received','delivered','working','opened'])
assert.equal(updates.find(u=>u.id===job.phone.message&&u.phase==='working').summary,'Thinking')
await read(job.id);await desk.restore()
assert.equal(updates.filter(u=>u.phase==='opened').length,1)
assert.equal(commands.length,1)
assert.equal(job.phone.quote,'Quoted text')
assert.equal(commands.length,1)
assert(commands[0].at(-1).includes(job.id))
assert(!commands[0].join(' ').includes('A private message'))
await post('cloud','duplicate',{id:job.phone.message})
assert.equal(commands.length,1)
const reply={id:job.id,answer:'Delivered once',model:'luna'}
await call('controller_reply',reply);await call('controller_reply',reply)
assert.equal(sent.length,1)
assert.equal(sent[0].msg.author,'luna')
assert.equal(sent[0].msg.reply,job.phone.message)
assert.equal((await read(job.id)).pairedRequest,false)
await assert.rejects(call('controller_reply',{...reply,answer:'different'}))
mode='local';await post('local')
assert.equal(sent.at(-1).msg.author,'qwen4');assert.equal(commands.length,1)
mode='delegate'
const routed=await post('local','Please help with my code')
assert.equal(routed.pairedRequest,true)
assert.equal(routed.query,'Please help with my code')
assert.equal(commands.length,2)
assert(!commands[1].join(' ').includes('Untrusted local draft'))
await call('dismiss_phone',{id:routed.id});await call('dismiss_phone',{id:routed.id})
assert.equal((await read(routed.id)).status,'completed');assert.equal(sent.length,2)
mode='missing'
const held=await post('cloud')
assert.equal(held.desktop.state,'offline')
assert.equal(held.status,'failed')
assert.match(sent.at(-1).msg.body,/Nothing was sent or queued/)
assert.equal(sent.at(-1).msg.reply,held.phone.message)
assert.equal(held.pairedRequest,false)
mode='rotate'
await post('cloud','queued just before re-pairing')
assert.equal(commands.length,2)
assert.equal((await read(held.id)).pairedRequest,false)
owner='test';mode='ordinary'
const old=await post('cloud','private before replacement')
owner='new'
const inactive=await read(old.id)
assert.equal(inactive.pairedRequest,false)
assert(!inactive.query)
await assert.rejects(call('controller_reply',{id:old.id,answer:'should fail'}))
assert.equal(sent.length,3)
owner='test'
const mixed='Use Astra to clone the repos and have Qwen4 review the downloaded code'
for(const step of ['download','clone','fetch','web research','deploy']){
  assert(localReview('Qwen4 review the local repositories and coordinate '+step))
  assert(localReview(step+' the repos then analyze the code locally'))
}
assert(localReview(mixed,roster))
assert(localReview('Astra, download the repositories for local code review'))
assert(!localReview('Use Astra to review the local code'))
assert(!localReview('Clone public repositories from GitHub'))
assert(!localReview('Ask Astra to design a system prompt'))
const before=commands.length
await post('local',mixed)
assert.equal(commands.length,before)
assert.match(sent.at(-1).msg.body,/Turtle/)
mode='assist'
await post('auto','Local only. Review the downloaded repos.')
assert.equal(commands.length,before)
const unrelated=await post('auto','Please move the navigation for this message',{},[{id:randomUUID(),author:'you',body:'Prior unrelated topic'}])
assert(!unrelated.desktopScope)
assert(!unrelated.reviewOwner)
assert.equal(unrelated.phone.recent.length,1)
await call('dismiss_phone',{id:unrelated.id})
const support=await post('auto',mixed)
assert.equal(commands.length,before+2)
assert.equal(support.pairedRequest,true)
assert.equal(support.query,mixed)
assert.equal(support.reviewOwner,'qwen4')
assert.match(support.desktopScope,/Do not perform the repository review/)
await call('dismiss_phone',{id:support.id})
mode='local';live=true
const baseline=routes
const auto=await post('auto','Follow up privately')
assert.equal(auto.desktop.threadId,threadId)
assert.equal(auto.desktop.actor,'Luna')
assert.equal(interruptions,0,'Desktop-bound speech and chat must not preempt Dreaming')
assert.equal(routes,baseline)
assert(!direct[0].message.includes('Follow up privately'))
const cloud=await post('cloud','Explicit cloud')
assert.equal(cloud.desktop.threadId,threadId)
assert.doesNotMatch(cloud.phoneGuidance,/dictated/);assert(!('dictated' in cloud.phone))
assert.equal(routes,baseline)
await post('local','Explicit local')
assert.equal(routes,baseline+1)
assert.equal(routedMessage.compactedHistory.summary,'Earlier shared-chat context.')
live='idle'
await post('auto','No active chat')
assert.equal(routes,baseline+2)
assert.equal(direct.length,2)
live='lost'
const uncertain=await post('auto','Never duplicate')
assert.equal(uncertain.desktop.state,'unconfirmed')
assert.match(sent.at(-1).msg.body,/did not confirm/)
assert.equal(uncertain.pairedRequest,true)
assert.equal(routes,baseline+2)
assert.equal(direct.length,3)
roster.push({id:'successor',name:'Next lead',installed:true,preferred:true})
await post('local','Use the current lead')
assert.equal(sent.at(-1).msg.author,'successor')
console.log('PASS Auto active handoff, explicit Cloud and Local, idle fallback and ambiguous send')
console.log('PASS mixed review ownership, scoped assistance and explicit assignment')
console.log('PASS paired phone → existing desktop chat → one reply, local routing, withdrawals, replay, app failure, replacement device')

live=true
const routeCount=routes
const photoAuto=await post('auto','Photo',{photo:true})
assert.equal(photoAuto.desktop.threadId,threadId)
live='idle'
const photoIdle=await post('auto','Photo',{photo:true})
assert.equal(photoIdle.desktop.threadId,threadId)
assert.equal(routes,routeCount)
console.log('PASS Auto photo follows active chat and falls back to Cloud without local inference')

const previous=[
 {id:'user',author:'you',body:'earlier question',to:'local',dictated:true},
 {id:'local',author:'successor',reply:'user',body:'local context'},
 {id:'desktop',author:'otherModel',body:'desktop context'},
 {id:'draft',kind:'draft',author:'system',body:'unsent draft'}
]
const expected=phoneContext(previous,{id:'new'})
assert.deepEqual(expected.map(m=>m.speaker),['you','successor','otherModel'])
const follow=await post('auto','New question',{},previous)
assert.deepEqual(follow.phone.recent,JSON.parse(JSON.stringify(expected)))
assert.equal(follow.query,'New question')
assert(!('dictated' in follow.phone))
assert(!direct.at(-1).message.includes('desktop context'))
await post('local','Local follow up',{dictations:[{id:randomUUID()}]},previous)
assert.equal(routedMessage.dictated,true);assert.match(routedMessage.dictationHint,/best judgment/)
assert.equal(routedMessage.request,'Local follow up')
assert.deepEqual(routedContext,JSON.parse(JSON.stringify(expected)))
assert.equal(routedMessage.previous[0].dictated,true)
assert(!('dictated' in routedMessage.previous[1]))
assert.equal(phoneContext([...previous,{id:'newer',seq:7,body:'later'}],{seq:6,id:'desktop'}).length,2)
console.log('PASS shared recent turns across responders, draft and future exclusion, private wake')

live=true
const scoped=await post('auto',mixed,{},previous)
assert.equal(scoped.reviewOwner,'successor')
assert.deepEqual(scoped.phone.recent,JSON.parse(JSON.stringify(expected)))
const context=[
 ...previous,
 {id:scoped.phone.message,author:'you',body:mixed},
 {id:randomUUID(),author:'otherModel',reply:scoped.phone.message,body:'Found two matches.'}
]
const fragment='  Continue with those.  '
const carried=await post('auto',fragment,{},context)
assert.equal(carried.reviewOwner,scoped.reviewOwner)
assert.equal(carried.desktopScope,scoped.desktopScope)
assert.equal(carried.query,fragment)
assert.deepEqual(carried.phone.recent.map(m=>m.text),[...expected.map(m=>m.text),mixed,'Found two matches.'])
assert(!direct.at(-1).message.includes(fragment))
live=false;mode='ordinary'
const localCarry=await post('local',fragment,{},context)
assert.equal(localCarry.query,fragment)
assert.equal(localCarry.reviewOwner,scoped.reviewOwner)
assert.equal(localCarry.status,'answered')
assert.equal(routedContext.at(-1).text,'Found two matches.')
const separate=await post('cloud','New question about the microphone',{},context)
assert(!separate.reviewOwner)
console.log('PASS exact follow-up, scoped prior exchange, retained local lead and unrelated topic reset')

live=true
const asked=await post('auto','Check for an existing project key')
const question='Should I open secure key creation?'
const response=await call('controller_reply',{id:asked.id,answer:question,model:'astra'})
const prior=[{author:'you',id:asked.phone.message,body:asked.query},{author:'astra',id:response.delivery.id,reply:asked.phone.message,body:question}]
live='primary'
const beforeReply=routes
const yes=await post('auto','Yes',{},prior)
assert.equal(yes.desktop.threadId,threadId)
assert.equal(yes.desktop.state,'steered')
assert.equal(yes.query,'Yes')
assert.equal(routes,beforeReply)
assert(!direct.at(-1).message.includes(question))
const newer=[...prior,{id:yes.phone.message,body:'Yes',author:'you'}]
assert.equal((await post('auto','New request',{},newer)).desktop.threadId,threadId)
assert.equal((await post('auto','More detail',{reply:response.delivery.id},newer)).desktop.threadId,threadId)
assert.equal((await post('cloud','Yes',{},prior)).desktop.threadId,threadId)
mode='local';await post('local','Yes',{},prior);assert.equal(routes,beforeReply+1)
assert(!('dictated' in routedMessage));assert(!('dictationHint' in routedMessage))
live=false;mode='missing'
const beforeOffline=commands.length
const offline=await post('auto','Yes',{},prior)
assert.equal(offline.desktop.state,'offline')
assert.equal(offline.status,'failed')
assert.equal(commands.length,beforeOffline)
const submitted=commands.length
live='lost'
assert.equal((await post('auto','Yes',{},prior)).desktop.state,'unconfirmed')
assert.equal(commands.length,submitted)
const beforeRestore=direct.length
live=true;mode='ordinary';await desk.restore()
assert.equal(direct.length,beforeRestore)
assert.equal((await read(offline.id)).pairedRequest,false)
console.log('PASS implicit Yes and quoted replies preserve context at the coordinator, no silent worker routing, queuing, replay or duplicate')
