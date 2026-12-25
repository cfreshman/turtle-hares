import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID as id} from 'node:crypto'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'
import {desktopQueue} from '../control/desktop.mjs'
const root=mkdtempSync(resolve('work/handler-check-'))
const coordinator=id(),astra=id(),transportId=id()
const first={model:'gpt-6.3-astra',slot:'default',thinking:'xhigh'}
let profiles={primary:coordinator,default:first,workers:[{...first,threadId:astra}]}
const service=new Map([[coordinator,{model:'gpt-6.2-sol',thinking:'low'}],[astra,{model:first.model,thinking:'persistent'}]])
const sent=[],signals=[],messages=[],hosts=[],directRuns=[]
let paired='phone',receive,desk,lose=false
const profileAliases={}
const phoneToolCalls=[]
const mobile={agentAliases:async d=>d===paired?profileAliases:{},editProfile:async (agent,{aliases})=>{profileAliases[agent]=aliases},run:async(op,args)=>{phoneToolCalls.push({op,args});return {sent:true}},owns:dev=>dev===paired,currentDevice:()=>paired,connected:()=>true,setReceiver:f=>{receive=f},recent:async()=>[],
  activity:async(text,reply,phase,actor,at)=>signals.push({reply,phase,actor,at}),
  send:async(msg,key,device)=>{assert.equal(device,paired);messages.push({msg,key});return {id:id()}}}
const config=()=>({threadId:coordinator,transportId,autoThreadIds:[astra]})
const enqueue=desktopQueue({config,loadWorkers:()=>structuredClone(profiles),saveWorkers:next=>{profiles=next},locate:async()=>true,
  connect:async(_,setup,use)=>{
    const threadId=setup.threadId
    const existing=service.get(threadId)
    assert(existing&&threadId!==transportId)
    return use({threadId,...existing,status:'active',
      models:async()=>[{model:'gpt-6.2-sol',efforts:['low','medium'],defaultThinking:'low'},{model:'gpt-6.1-terra',efforts:['low','medium'],defaultThinking:'low'}],
      send:async(prompt,options)=>{
        sent.push({threadId,prompt,options})
        if(lose&&threadId!==coordinator)throw Error('Receipt lost')
        return {threadId,turnId:id()}
      },
      createAuthorizedWorker:async({model,thinking,title,prompt})=>{
        assert(setup.allowNew)
        const threadId=id()
        service.set(threadId,{model,thinking});sent.push({threadId,prompt,title})
        return {threadId,turnId:id()}
      }})
  }})
const execute=()=>{};execute.ready=()=>false
const observations=[],measurements=[],local=[]
const route=async input=>{local.push(input);return {wake:false,answer:'One verified local reply'}}
let race,testJudge
mobile.measure=async (...args)=>{measurements.push(args)}
globalThis.fetch=()=>assert.fail('No network or live Jev calls in the handler test')
const samples=JSON.parse(readFileSync(new URL('./jev-sample.json',import.meta.url),'utf8'))
async function assess(text,choices,signal,ask,turns,roster,transcribed){
  if(testJudge)return testJudge(text,choices,signal,turns,roster,transcribed)
  observations.push({text,topics:choices.map(c=>c.topic)})
  if(race)await race(choices)
  if(text==='What does the next edit change?')return {ok:true,match:.96,index:choices.findIndex(x=>x.local),intent:{key:'answer',p:.95},scores:{specific:.7}}
  if(text==='Build a mobile view for my tasks.')return {ok:true,match:.05,intent:{key:'build',p:.95},scores:{specific:.93}}
  if(text==='Create a new visual and interaction direction for Tasks.')return {ok:true,match:.05,intent:{key:'build',p:.95},scores:{specific:.93},majorDesign:.96}
  return samples.find(s=>s.text===text)?.result||{ok:false,reason:'unknown'}
}
const bridge=createBridge({root,mobile,models:()=>[{id:'qwen4',installed:true,name:'Qwen4',windows:[1000000,32768]},{id:'spark4',name:'Spark-X2.6 4B',worker:true,installed:true,windows:[32768]}],execute,notify:async()=>{},makeDesk:o=>desk=createDesk({...o,enqueue,handlerEnabled:true,assess,route,inventory:async()=>({computers:hosts}),runRecipient:async id=>directRuns.push(id)})})
const call=(op,args={},caller=coordinator)=>bridge({op,...args,caller},new AbortController().signal)

const topics=["Bring image thumbnails to the full display on tap; preserve their aspect ratio.","Narrate messages aloud with a selectable speaking voice and expressive emphasis.","Measure runtime and report how far a background image generation job has progressed."]
const send=async(body,{prior=[],reply,jev=false,to='cloud',agentKey,dictated=false,photo}={})=>{
 const m={id:id(),body,to,author:'you',reply,jev,agentKey,dictated,photo}
 const n=sent.length
 await receive({message:m,device:paired,prior})
 for(let i=0;i<80;++i){
   await desk.wake()
   const jobId=sent[n]?.prompt?.match(/phone wake ([\w-]+)/)?.[1]
   if(jobId){
     const status=await call('handler_status',{id:jobId})
     if(status.status==='needs_controller')return {m,id:jobId,status,threadId:sent[n].threadId}
   }
   await new Promise(r=>setTimeout(r,8))
 }
 throw Error('No wake for '+body+' '+JSON.stringify(sent.slice(n)).slice(0,100))
}
const active=[]
for(const topic of [...topics].reverse()){
 const job=await send('Astra, work on '+topic)
 assert.equal(job.threadId,astra)
 assert.equal(job.status.route.reason,'named')
 await call('accept_handoff',{id:job.id},astra)
 await call('handler_note',{id:job.id,topic},astra)
 active.unshift(job)
}
assert.equal(sent.length,3);assert.equal(observations.length,0)
const semantic=await send(samples[0].text,{jev:true})
assert.deepEqual(observations.at(-1).topics,topics)
assert.equal(semantic.status.route.reason,'coordinator')
assert.equal(semantic.status.route.fallback,'horse-unavailable')
assert.equal(semantic.threadId,coordinator)
assert.equal(sent.filter(s=>s.threadId===coordinator).length,1)
assert.equal(measurements.length,1)
assert.equal(measurements[0][2].match,.89)
const msg={author:'astra',id:id(),reply:active[2].m.id,body:'Would you like to see the image progress?',ask:true}
const via=await send('Yes',{reply:msg.id,prior:[msg]})
assert.equal(via.status.route.reason,'card')
assert.equal(via.status.route.prior,active[2].id)
assert.equal(via.threadId,astra)
assert.notEqual(via.id,active[2].id)
assert.equal(observations.length,1)
const before=sent.length
await receive({message:via.m,device:paired,prior:[msg]});await desk.wake()
assert.equal(sent.length,before)
assert((await call('handler_status',{id:active[2].id})).acknowledged)
console.log('PASS one wake per request, explicit Astra, linked controls and coordinator fallback for automatic work without Horse')
const uncertain=await send(samples[1].text,{jev:true})
assert.equal(uncertain.threadId,coordinator)
const no=await send(samples[0].text)
assert.equal(no.threadId,coordinator)
const sol=await send('Sol, please coordinate this',{jev:true,reply:msg.id,prior:[msg]})
assert.equal(sol.status.route.reason,'coordinator')
assert.equal(sol.threadId,coordinator)
assert.equal(observations.length,2)
const foreign={...msg,author:'terra'}
assert.equal((await send('Sure',{reply:foreign.id,prior:[foreign]})).threadId,coordinator)
race=async choices=>{
 await call('handler_note',{id:choices[1].id,topic:'Changed since classification'},astra)
}
const changed=await send(samples[0].text,{jev:true})
assert.equal(changed.threadId,coordinator)
race=null
lose=true
const lost=await send('Astra, can you check my draft?')
assert.equal(lost.threadId,astra)
await desk.wake()
assert.equal(sent.filter(s=>s.prompt.includes(lost.id)).length,1)
assert.equal((await call('handoff_status',{id:lost.id})).status,'uncertain')
console.log('PASS low-confidence, Jev opt-out, explicit Sol, mismatched author, changed task and unconfirmed receipt')
lose=false
const parent=active[2].id
await call('work_checkpoint',{id:parent,work:{title:'Progress reader',next:'Verify the local result'}},astra)
const child=await call('submit',{model:'qwen4',sourceRequest:parent,prompt:'Private source text',title:'Progress calculation'})
await assert.rejects(call('handler_note',{id:child.id,topic:'Secret value'},astra))
await assert.rejects(call('handler_note',{id:child.id,topic:'Calculate progress'},coordinator))
await call('handler_note',{id:child.id,topic:'Calculate progress'},astra)
const onDevice=async(body,to='auto')=>{
 const n=sent.length,before=messages.length
 await receive({message:{id:id(),author:'you',body,to,jev:true},device:paired,prior:[]})
 for(let i=0;i<70&&messages.length===before;++i)await new Promise(r=>setTimeout(r,12))
 assert.equal(messages.at(-1)?.msg.author,'qwen4')
 assert.equal(messages.length,before+1);assert.equal(sent.length,n)
}
await onDevice('What does the next edit change?')
assert.equal(local.at(-1).capabilities.linkedWork.id,child.id)
assert(!observations.at(-1).topics.includes('Private source text'))
const measures=measurements.length
await onDevice('No cloud. What is happening?','cloud')
await onDevice('Please tell me offline only.','auto')
assert.equal(measurements.length,measures)
await onDevice('Qwen4, can you check this?')
const implementationThread=id()
const implementationWorker={model:'gpt-6.2-sol',slot:'default',thinking:'medium',threadId:implementationThread}
profiles.workers.push(implementationWorker)
service.set(implementationThread,{model:implementationWorker.model,thinking:implementationWorker.thinking})
assert.deepEqual((await call('worker_chats')).default,{model:implementationWorker.model,thinking:'medium',slot:'default'})
assert.deepEqual((await call('worker_chats')).configuredDefault,first)

const direct=await send('Build a mobile view for my tasks.',{to:'auto',jev:true})
assert.equal(direct.threadId,implementationThread)
assert.equal(direct.status.route.reason,'jev-work')
assert.equal((await send('Create a new visual and interaction direction for Tasks.',{to:'auto',jev:true})).threadId,implementationThread)
const routedInstead=await send(samples[0].text,{jev:true})
assert.equal(routedInstead.threadId,implementationThread)
assert.equal(routedInstead.status.route.reason,'horse-automatic')
await call('accept_handoff',{id:routedInstead.id},implementationThread)
await call('controller_reply',{id:routedInstead.id,answer:'Fixture complete.'},implementationThread)
await call('phone_send',{reply:routedInstead.m.id,body:'Later update.',requestKey:id()},implementationThread)
assert.equal(phoneToolCalls.at(-1).args.model,'sol')
assert.equal(phoneToolCalls.at(-1).args.agentLabel,'Horse')
assert.equal(phoneToolCalls.at(-1).args.agentKey,'worker/gpt-6.2-sol/default/medium')

assert.equal((await send('Astra, implement this small change.',{to:'auto',jev:true})).threadId,astra)
profiles.workers=profiles.workers.filter(worker=>worker.threadId!==implementationThread)
assert.equal((await send('Build a mobile view for my tasks.',{to:'auto',jev:true})).threadId,coordinator)
console.log('PASS assigned Qwen continuation and status, explicit Qwen, local-only language, private prompt isolation and one direct new worker turn')
const picked=await send('Sol, is the wording clear?',{to:'agent',agentKey:'worker/gpt-6.3-astra/default/xhigh'})
assert.equal(picked.threadId,astra);assert.equal(picked.status.route.reason,'selected')
const main=await send('Astra, can you organize that?',{to:'agent',agentKey:'coordinator'})
assert.equal(main.threadId,coordinator)
const routedBefore=sent.length
await receive({message:{id:id(),author:'you',to:'agent',agentKey:'worker/removed/default/xhigh',body:'Do not reroute'},device:paired,prior:[]})
for(let i=0;i<40&&!messages.at(-1)?.msg?.body.includes('unavailable');i++){await desk.wake();await new Promise(resolve=>setTimeout(resolve,10))}
assert.equal(sent.length,routedBefore)
assert.match(messages.at(-1).msg.body,/unavailable/)
console.log('PASS direct worker and coordinator override content, missing profile fails closed')
const {localOnly}=await import('../control/handler.mjs')
assert(localOnly.test("Don't use Codex"))
assert(localOnly.test('Do not send it to the cloud'))
assert(localOnly.test('No cloud. Check the desktop app.'))
assert(!localOnly.test("I don't use the desktop app."))
assert(!localOnly.test('I never use the desktop editor.'))
let correction="Astra, I don't use the desktop app. I want voice notes to play in the phone app with an export."
let exchange=[{id:id(),author:'you',body:'Astra, animated voice notes go in the phone viewer.'},{id:id(),author:'astra',body:'The PC has an editor.'}]
if(process.argv.includes('--replay-ui')){
 const {DatabaseSync}=await import('node:sqlite')
 const db=new DatabaseSync(resolve(process.env.LOCALAPPDATA,'OrbitLocal','coordination.sqlite'),{readOnly:true})
 const source=JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get('a0c7acdf-005c-41db-ae8f-4b8f0161a3df').data)
 correction=source.query
 exchange=source.phone.recent.map(m=>({id:m.id,author:m.speaker,body:m.text,reply:m.reply}))
 db.close()
}
const countLocal=local.length
for(const to of ['cloud','auto']){
 const delivery=await send(correction,{to,prior:exchange})
 assert.equal(delivery.threadId,astra)
 const verified=await call('read',{id:delivery.id},astra)
 assert.equal(verified.query,correction)
 assert(verified.phone.recent.some(m=>m.speaker==='you'&&/voice note|viewer|agent tool/i.test(m.text)))
 assert(verified.phone.recent.some(m=>m.speaker==='astra'&&/editor/i.test(m.text)))
 assert(!verified.reviewOwner&&!verified.desktopScope)
}
assert.equal(local.length,countLocal)
console.log('PASS UI correction in Cloud and Auto reached the registered worker with original words and cross-agent context, zero local responses',exchange.length)
const lunaLight=id()
profiles.workers.push({model:'gpt-6-luna',thinking:'low',slot:'low',threadId:lunaLight})
service.set(lunaLight,{model:'gpt-6-luna',thinking:'low'})
for(const [query,options] of [['Luna Light, hello',{}],['Luna Lo, check this',{}],['hello',{to:'agent',agentKey:'worker/gpt-6-luna/low/low'}]]){
 const turn=await send(query,options)
 assert.equal(turn.threadId,lunaLight)
 await assert.rejects(call('accept_handoff',{id:turn.id},astra),/assigned/)
 await call('accept_handoff',{id:turn.id},lunaLight)
 const decision=await call('handler_status',{id:turn.id})
 assert.equal(decision.worker,'Luna Light')
 await call('controller_reply',{id:turn.id,answer:'Hello.'},lunaLight)
 assert.equal(messages.at(-1).msg.agentLabel,'Luna Light')
 assert.equal(messages.at(-1).msg.author,'luna')
}
assert.equal((await send('Astra, check the draft.')).threadId,astra)
console.log('PASS named Luna Light, dictation alias, existing key, native acknowledgement, labeled reply and unchanged Astra routing')

// Synthetic group conversation with real phone receipts and controlled judgments.
const {inspectMessage,questionFor}=await import('../control/handler-intelligence.mjs')
async function exchangeWith(name,threadId,question,answer){
 const job=await send(name+', '+question,{jev:true})
 assert.equal(job.threadId,threadId)
 if(threadId!==coordinator)await call('accept_handoff',{id:job.id},threadId)
 const result=await call('controller_reply',{id:job.id,answer,model:name.split(' ')[0].toLowerCase()},threadId)
 return {...job,a:{...messages.at(-1).msg,id:result.delivery.id}}
}
const voiceJob=await send('Sol, use this recording as my voice called Impassioned.',{jev:true})
const badVoice={job:voiceJob.id,source:id(),name:'Impassioned'}
await assert.rejects(call('phone_create_voice',badVoice,astra),/assigned/)
await assert.rejects(call('phone_create_voice',badVoice,null),/assigned/)
await call('controller_reply',{id:voiceJob.id,answer:'Fixture complete.',model:'sol'},coordinator)
await assert.rejects(call('phone_create_voice',badVoice,coordinator),/assigned/)
console.log('PASS profile creation rejects foreign, missing and closed callers')
const aa=await exchangeWith('Astra',astra,'should we keep the wide player?','Should I move Play next to the time?')
const ss=await exchangeWith('Sol',coordinator,'how is the archive?','The backup finished. Should I verify the archive?')
const ll=await exchangeWith('Luna Light',lunaLight,'can you name this?','How about Moonrise?')
const group=[ll.m,ll.a,aa.m,aa.a,ss.m,ss.a]
const chat=(body,prior=group)=>send(body,{prior,jev:true,to:'auto'})
let snapshot
testJudge=async(text,choices,signal,turns,roster)=>inspectMessage(text,choices,signal,async payload=>{
 snapshot=payload
 const target=text==='beside the timer, yes'?'Astra':text==='that title works'?'Luna Light':text==='check that backup'?'Sol':''
 const ref=Object.entries(payload.state.threads||{}).find(([,v])=>v.startsWith(target+' ('))?.[0]||'unclear'
 return {ok:true,answers:{continuation:{type:'noul',noul:.97},exchange:{type:'choice',choice:ref,confidence:.9,probabilities:{[ref]:text==='ambiguous'?.5:.96}},intent:{type:'choice',choice:'answer',confidence:.9,probabilities:{answer:.94}}}}
},turns,roster)
const routedA=await chat('beside the timer, yes')
assert.equal(routedA.threadId,coordinator)
assert.equal(routedA.status.route.contextTurns,5)
assert.equal(routedA.status.route.fallback,'horse-unavailable')
assert.equal((await call('read',{id:aa.id})).status,'answered')
assert.equal(Object.keys(snapshot.state.recent).length,5)
assert.deepEqual(Object.values(snapshot.state.recent).map(t=>t.speaker),['Luna Light','You','Astra','You','Sol'])
assert(!JSON.stringify(snapshot).match(/[a-f0-9]{8}-[a-f0-9]{4}-|worker\/|gpt-|threadId|access_token/))
assert.equal((await chat('that title works')).threadId,lunaLight)
assert.equal((await chat('check that backup')).status.route.reason,'jev-coordinator')
assert.equal((await chat('ambiguous')).threadId,coordinator)
const privateRows=[
 {...aa.a,body:'Do not share the account details.'},{...aa.a,body:'A normal sentence. '+ 'x '.repeat(650)+'secret'},
 {...aa.a,body:'The URL is https://example.test/'},{...aa.a,body:'A protected image',photo:{count:1}},
 {...aa.a,body:'A voice note',note:{engine:'THVN'}},{...aa.a,body:'Hidden title',detail:'more'},
 {...aa.a,body:'A different agent',agentKey:'worker/other'},{...aa.a,author:'sol'},
 {...aa.a,id:id()},{...aa.m,to:'local'}, {...aa.m,jev:false}
]
for(const hidden of privateRows){
 const result=await chat('beside the timer, yes',[hidden])
 assert.equal(snapshot.state.recent,undefined)
 assert.equal(result.threadId,coordinator)
}
assert.equal(questionFor('This is confidential',[],[]),undefined)
const denied=await exchangeWith('Astra',astra,'do not share this password','Private result.')
const privateFollow=await chat('beside the timer, yes',[denied.m,denied.a])
assert.equal(privateFollow.threadId,coordinator)
assert(!snapshot.state.recent)
const beforeExplicit=snapshot
assert.equal((await send('yes',{jev:true,reply:aa.a.id,prior:group})).threadId,astra)
assert.equal((await send('Sol, yes',{jev:true,reply:aa.a.id,prior:group})).threadId,coordinator)
assert.equal((await send('Luna Light, yes',{jev:true,prior:group})).threadId,lunaLight)
assert.equal(snapshot,beforeExplicit)
// Named routing uses the live panel records, even with an unrelated recent speaker.
const {addressedAgent,shortRef}=await import('../control/agent-directory.mjs')
const original="By the way, Astra, how are we doing? What's the status report?"
const mention="So why do I see Astra doing voice note work?"
const beforeByName=snapshot
for(const message of [original,'By the way Astra how are we doing?','Okay, so, by the way, Astra — how are we doing?','Hey @Astra, answer this.']){
 const result=await chat(message)
 assert.equal(result.status.route.reason,'named')
 assert.equal(result.threadId,astra)
 assert.equal((await call('read',{id:result.id})).query,message)
 assert.equal(snapshot,beforeByName)
}
assert.equal((await chat(mention)).threadId,coordinator)
assert.notEqual(snapshot,beforeByName)
const previous=snapshot
assert.equal((await chat('Also, Luna Light, could you take this?')).threadId,lunaLight)
assert.equal((await chat('By the way, Sol, please check.')).threadId,coordinator)
assert.equal(snapshot,previous)
const second=id(),newWorker=id()
profiles.workers.push({model:first.model,slot:'repo-discovery',thinking:'high',threadId:second})
profiles.workers.push({model:'gpt-6-comet',slot:'editor',thinking:'medium',threadId:newWorker})
for(const worker of profiles.workers)if(!service.has(worker.threadId))service.set(worker.threadId,{model:worker.model,thinking:worker.thinking})
const machine=id(),other=id()
hosts.push({id:machine,computer:'macold',model:first.model,mode:'codex',speech:'Supertonic 3',online:true,chat:{link:id()}},
 {id:other,computer:'macbroke',model:first.model,mode:'codex',renderer:'ming',online:true,chat:{link:id()}})
const directory=await desk.handler.directory(paired)
for(const [input,recipient] of [
 ['Astra, hello','worker/'+first.model+'/default/xhigh'],
 ['By the way, Astra repo-discovery, check that.','worker/'+first.model+'/repo-discovery/high'],
 ['Astra on macold, can you check this?','mac/'+machine],
 ['macbroke Astra, please help.','mac/'+other],
 ['Comet, hey','worker/gpt-6-comet/editor/medium'],
 ['Spark-X2.6, check this.','local/spark4'],['Turtle, hello','local/qwen4'],
 ['Hares, hello','local/spark4'],
 ['Ming, draw a cabin.','image/'+other],['Supertonic 3, read this.','speech/'+machine]
])assert.equal(addressedAgent(input,directory)?.key,recipient,input)
for(const text of [mention,'why do I see Astra doing…','By the way, Astra is handling the images.','I said Astra, what happened?','Did Sol see Astra?','AstraZeneca is a company.','The form says “Astra, hello”.'])assert.equal(addressedAgent(text,directory),undefined)
assert.equal((await chat('By the way, Comet, are you there?')).threadId,newWorker)
assert.equal((await chat('Astra repo-discovery, check this.')).threadId,second)
assert.equal((await chat(original)).threadId,astra)
const actualKeys=directory.map(x=>x.key)
const enabledChoices=directory.filter(x=>x.enabled)
assert(enabledChoices.some(x=>x.row.name==='Luna Light'))
const chooseRecipient=key=>async(text,choices,signal,turns,roster)=>inspectMessage(text,choices,signal,async payload=>{
 snapshot=payload
 const chosen=shortRef(key)
 return {ok:true,answers:{recipient:{type:'choice',choice:chosen,confidence:.92,probabilities:{[chosen]:.96}}}}
},turns,roster)
const storedJudge=testJudge
testJudge=chooseRecipient('worker/gpt-6-comet/editor/medium')
const selected=await chat('Can the editor look at this?',[])
assert.equal(selected.threadId,newWorker)
assert.equal(selected.status.route.reason,'jev-agent')
assert.equal(selected.status.route.agentCount,directory.length)
assert.deepEqual(Object.keys(snapshot.state.agents).sort(),actualKeys.map(shortRef).sort())
assert(enabledChoices.every(x=>snapshot.questions.recipient.criteria[x.ref]&&snapshot.state.agents[x.ref].name===x.row.name))
for(const key of [machine,other,astra,newWorker,'gpt-6-comet',hosts[0].chat.link,'worker/','local/','access_token'])assert(!JSON.stringify(snapshot).includes(key))
assert.deepEqual((await desk.handler.directory(paired)).map(x=>x.ref),directory.map(x=>x.ref))
const tool=await chat('Ming, draw a cabin.')
assert.equal(tool.threadId,coordinator)
assert.equal((await call('read',{id:tool.id})).phone.requestedAgent.key,'image/'+other)
const speech=await chat('Supertonic, say hello.')
assert.equal((await call('read',{id:speech.id})).phone.requestedAgent.key,'speech/'+machine)
const realSend=async(body,to='auto',{reply,prior=[],dictated=false}={})=>{
 const event={id:id(),body,to,author:'you',jev:true,reply,dictated}
 await receive({device:paired,message:event,prior})
 await desk.wake()
 const row=dbForProbe.prepare('SELECT job FROM phone_receipts WHERE message=?').get(event.id)
 return JSON.parse(dbForProbe.prepare('SELECT data FROM jobs WHERE id=?').get(row.job).data)
}
const {DatabaseSync:Probe}=await import('node:sqlite')
const dbForProbe=new Probe(resolve(root,'coordination.sqlite'),{readOnly:true})
testJudge=chooseRecipient('local/spark4')
assert.equal((await realSend('Have the light local worker answer.')).model,'spark4')
const localSpark=await realSend('Spark, what do you think?')
assert.equal(localSpark.model,'spark4')
assert.equal(localSpark.phone.agentKey,'local/spark4')
assert.equal(localSpark.type,'local')
assert.equal(localSpark.phone.jev,false)
const sharedRequest={id:localSpark.phone.message,author:'you',body:localSpark.query,jev:true,to:'auto'}
const sharedAnswer={id:id(),author:'spark4',agentKey:'local/spark4',body:'What would you like to talk about?',reply:sharedRequest.id}
const localWriter=new Probe(resolve(root,'coordination.sqlite'))
localWriter.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify({
 ...localSpark,status:'completed',result:sharedAnswer.body,phone:{...localSpark.phone,sent:sharedAnswer.id}
}),localSpark.id)
localWriter.close()
const sharedExchange=[sharedRequest,sharedAnswer]
const oldJudge=testJudge
testJudge=async(text,candidates,signal,turns)=>{
 assert.equal(turns.length,2)
 assert.deepEqual(turns.map(turn=>turn.speaker),['You','Hares'])
 assert.equal(turns[1].text,sharedAnswer.body)
 return {ok:true,reference:turns[1].request}
}
const continuation="I'm mostly just talking to you because I'm bored."
const localFollowup=await realSend(continuation,'auto',{prior:sharedExchange})
assert.equal(localFollowup.phone.agentKey,'local/spark4')
assert.equal(localFollowup.handled.reason,'jev-recent')
assert.equal((await send('Sol, '+continuation,{prior:sharedExchange,jev:true})).threadId,coordinator)
const privateWriter=new Probe(resolve(root,'coordination.sqlite'))
privateWriter.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify({
 ...localSpark,status:'completed',result:sharedAnswer.body,phone:{...localSpark.phone,sent:sharedAnswer.id,jevContext:false}
}),localSpark.id)
privateWriter.close()
testJudge=async(text,candidates,signal,turns)=>{
 assert.equal(turns.length,0)
 return {ok:false}
}
const isolated=await send(continuation,{prior:[{...sharedRequest,jev:false},sharedAnswer],jev:true})
assert.equal(isolated.threadId,coordinator)
testJudge=oldJudge
const sentBeforeNamed=sent.length
const measurementsBefore=measurements.length
assert.equal((await realSend('Spark, local only, what do you think?')).model,'spark4')
assert.equal((await realSend('Spark, what do you think?','local')).model,'spark4')
assert.equal(measurements.length,measurementsBefore)
const mac=await realSend('Astra on macold, how are you?')
assert.equal(mac.destination,'mac/'+machine)
assert.equal(mac.link,hosts[0].chat.link)
assert.equal(mac.type,'agent')
await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(directRuns,[mac.id])
hosts[0].online=false
const missing=await realSend('Astra on macold, can you help?')
assert.equal(missing.status,'failed')
assert.equal(sent.length,sentBeforeNamed)
assert((await desk.handler.directory(paired)).find(a=>a.key==='mac/'+machine).enabled===false)

testJudge=storedJudge
console.log('PASS conversational addresses, mentions, every panel agent, short stable IDs, duplicate names, late registration, local and Mac choice, media tools and unavailable agent')

// Five independently complete turns must survive the desktop chat's separate
// history budget. Exercise a natural quote in the tail of the last answer.
const full=(tail,count=5000)=>'This is ordinary prose. '.repeat(300).slice(0,count-tail.length-1)+' '+tail
const longReply=full('I’ve reviewed all 96 proposed questions for 101GB.',849)
const office=await exchangeWith('Astra',astra,'what is the status?',longReply)
const question="When you say I've reviewed all 96 proposed questions for 101GB, I don't know what that means."
const quoted=await chat(question,[ss.m,ss.a,office.m,office.a])
assert.equal(quoted.threadId,coordinator)
assert.equal(quoted.status.route.reason,'coordinator')
assert.equal(quoted.status.route.fallback,'horse-unavailable')
assert.equal((await call('read',{id:office.id})).status,'answered')
const identical=await exchangeWith('Sol',coordinator,'repeat the status?',longReply)
const unclear=await chat(question,[office.a,identical.a])
assert.equal(unclear.status.route.fallback,'unclear-exchange')
assert.equal(unclear.status.route.exchangeVote.key,'unclear')
assert.equal(unclear.threadId,coordinator)
assert.equal(Object.values(snapshot.state.recent).at(-1).text,longReply)
assert.equal((await chat('Sol, '+question,[office.a])).threadId,coordinator)
const longTurns=[]
for(let i=1;i<=5;i++){
 const value=full('Unique ending '+i+' for the full turn.')
 const request=await exchangeWith(i%2?'Astra':'Sol',i%2?astra:coordinator,'respond to part '+i,value)
 longTurns.push(request.a)
}
const fullMessage=full('What about the last request for Luna Light?')
await chat(fullMessage,longTurns)
assert.equal(snapshot.state.message,fullMessage)
assert.deepEqual(Object.values(snapshot.state.recent).map(t=>t.text),longTurns.map(m=>m.body))
const huge=full('Do we have a better answer for the final question?',6300)
await chat(huge,[{...longTurns[0],body:huge}])
assert.equal(snapshot.state.message.length,5000)
assert(snapshot.state.message.endsWith('the final question?'))
assert.equal(snapshot.state.recent.t1.text,snapshot.state.message)
for(const sensitive of ['Bearer password','do not use Jev','local only','https://example.test','\ndiff --git a/foo b/foo','\n'+String.fromCharCode(96).repeat(3)]){
 const raw=full('ordinary tail',5600)+' '+sensitive
 assert.equal(questionFor(raw),undefined)
 await chat('clarify this',[{...longTurns[0],body:raw}])
 assert.equal(snapshot.state.recent,undefined)
}
const openTask=await send('Astra, check why that routed wrong.',{jev:true})
await call('accept_handoff',{id:openTask.id},astra)
const finding='The prior answer was clipped to 420 characters.'
await call('phone_activity',{reply:openTask.m.id,summary:finding,phase:'checking'},astra)
await chat('Why are we clipping messages?',[openTask.m])
assert.equal(snapshot.state.recent.t1.update.speaker,'Astra')
assert.equal(snapshot.state.recent.t1.update.text,finding)
await call('phone_activity',{reply:openTask.m.id,summary:'Do not share this password',phase:'checking'},astra)
await chat('Why are we clipping messages?',[openTask.m])
assert.equal(snapshot.state.recent.t1.update,undefined)
const audioRow={id:id(),author:'sol',body:'Do not send this body',reply:ss.m.id,ongoing:true,note:{transcript:'do not send this transcript'}}
await chat('Interesting, right?',[audioRow])
assert.equal(snapshot.state.recent.t1.text,'[Voice note]')
assert(!JSON.stringify(snapshot).includes('do not send this transcript'))
for(const text of ['Do you think I said "hi jinx" two words or "hi jinx" one word?', "Also remove the ducking, it's bad.", "Can you use the original recording for that message? Turn that into an impassioned voice and use it."]){
 const routed=await chat(text,[aa.m,aa.a,audioRow])
 assert.equal(routed.threadId,coordinator)
 assert.equal(routed.status.route.reason,'voice-owner')
}
assert.equal((await chat('Astra, check the audio panel.',[audioRow])).threadId,astra)
const imageNote=await send('Luna Light, turn this into a voice note',{photo:{count:1},jev:true})
await call('accept_handoff',{id:imageNote.id},lunaLight)
assert((await call('read',{id:imageNote.id})).phone.photo)
const pinnedLuna=await send('Sol, keep this photo with Luna',{to:'agent',agentKey:'worker/gpt-6-luna/low/low',photo:{count:1},jev:true})
assert.equal(pinnedLuna.threadId,lunaLight)
assert.equal(pinnedLuna.status.route.reason,'selected')
assert((await call('read',{id:pinnedLuna.id})).phone.photo)
const lunaNote={id:id(),author:'luna',body:'Journey',reply:imageNote.m.id,ongoing:true,note:{engine:'THVN'}}
const lunaUpdate={id:id(),author:'luna',body:'The speech-only version is ready.',reply:imageNote.m.id,ongoing:true}
const revision='try a version woth webcast'
for(const jev of [true,false]){
 const routed=await send(revision,{prior:[imageNote.m,lunaNote,lunaUpdate],jev,to:'auto'})
 assert.equal(routed.threadId,lunaLight)
 assert.equal(routed.status.route.reason,'voice-reply')
 assert.equal(routed.status.route.prior,imageNote.id)
}
const explicitVoiceReply=await send('Can you change the mix?',{prior:[lunaNote],reply:lunaNote.id,to:'auto'})
assert.equal(explicitVoiceReply.threadId,lunaLight)
const laterUser={id:id(),author:'you',body:'A new request'}
for(const prior of [[lunaNote,laterUser],[{...lunaNote,author:'terra'}],[{...lunaNote,agentKey:'worker/gpt-6.3-astra/default/xhigh'}]]){
 assert.equal((await chat(revision,prior)).status.route.reason,'voice-owner')
}
assert.equal((await chat('Sol, '+revision,[lunaNote])).threadId,coordinator)
console.log('PASS 5 x 5000 plus current, oversized middle and tail exclusions, unique quotation, conflicting speakers, visible activity and Sol voice ownership')
const actual=testJudge
testJudge=async(...args)=>{
 const answer=await actual(...args)
 profiles.workers=profiles.workers.filter(w=>w.threadId!==astra)
 return answer
}
assert.equal((await chat('beside the timer, yes')).threadId,coordinator)
console.log('PASS five filtered turns, short references, explicit ownership, ambiguity, privacy and retired automatic Astra routes')

const horseThread=id()
const horseWorker={model:'gpt-6.2-sol',slot:'default',thinking:'medium',threadId:horseThread}
profiles.workers.push(horseWorker)
service.set(horseThread,{model:horseWorker.model,thinking:horseWorker.thinking})
const badTranscription="of course, figure out why Quinn has a turtle picture in the models list, but it is showing an icon in the thinking messages."
const harris="Yo Harris, what's up? Does this work?"
const praise="Oh shit Harris, you're fast as shit."
const judged=[]
testJudge=(text,choices,signal,turns,roster,transcribed)=>inspectMessage(text,choices,signal,async payload=>{
 judged.push(payload)
 const key=transcribed?(text===badTranscription?'worker/gpt-6.2-sol/default/medium':[harris,praise].includes(text)?'local/spark4':null):null
 if(!key)return {ok:true,answers:{}}
 const target=shortRef(key)
 assert(payload.state.transcribed)
 assert.match(payload.questions.recipient.instructions,/Spelling may be inaccurate/)
 return {ok:true,answers:{recipient:{type:'choice',choice:target,confidence:.93,probabilities:{[target]:.95}}}}
},turns,roster,transcribed)
const recovered=await send(badTranscription,{dictated:true,jev:true,to:'cloud'})
assert.equal(recovered.threadId,horseThread)
assert.equal(recovered.status.route.reason,'dictated-address')
assert.equal((await call('read',{id:recovered.id})).query,badTranscription)
const originalMisroute="of course, can you look at what Luna said and then correct it on anything that is wrong? I don't really know what it's talking about"
const priorJudgeCount=judged.length
for(const wording of [originalMisroute,'I read the report. Horse can you check it?','What do you think Horse?','Okay, course, could you check the result?']){
 const result=await send(wording,{dictated:true,jev:true,to:'cloud'})
 assert.equal(result.threadId,horseThread)
 assert.equal(result.status.route.reason,'dictated-address')
 assert.equal((await call('read',{id:result.id})).query,wording)
}
assert.equal(judged.length,priorJudgeCount)
const {dictatedAgent}=await import('../control/agent-directory.mjs')
const dialectRoster=await desk.handler.directory(paired)
for(const wording of ['Of course','Of course, I agree with Luna.','What did Horse say?','Please ask Horse to read the report.','The text says "Please look. Horse can you help?"']){
 assert.equal(dictatedAgent(wording,dialectRoster),undefined,wording)
}
assert.equal((await send(originalMisroute,{dictated:false,jev:true,to:'cloud'})).threadId,coordinator)

for(const text of [harris,praise]){
 const result=await realSend(text,'auto',{dictated:true})
 assert.equal(result.phone.agentKey,'local/spark4')
 assert.equal(result.handled.reason,'jev-agent')
 assert.equal(judged.at(-1).state.message,text)
}
const addressed='Yo, hairs, what’s up?'
testJudge=(text,choices,signal,turns,roster,transcribed)=>inspectMessage(text,choices,signal,async payload=>{
 const h=shortRef('local/spark4')
 const exchange=Object.keys(payload.state.threads||{})[0]
 assert(exchange)
 assert.match(payload.questions.directAddress.instructions,/wording of the new message itself/)
 return {ok:true,answers:{
   recipient:{type:'choice',choice:h,confidence:.9,probabilities:{[h]:.98}},
   continuation:{type:'noul',noul:.95},
   exchange:{type:'choice',choice:exchange,confidence:.9,probabilities:{[exchange]:.94}},
   directAddress:{type:'noul',noul:text===addressed?.96:.2}
 }}
},turns,roster,transcribed)
const addressedFollowup=await realSend(addressed,'auto',{prior:[ss.m,ss.a],dictated:true})
assert.equal(addressedFollowup.phone.agentKey,'local/spark4')
assert.equal(addressedFollowup.handled.reason,'jev-agent')
const actualConflict=await send('Did Hares finish that?',{prior:[ss.m,ss.a],dictated:true,jev:true,to:'cloud'})
assert.equal(actualConflict.status.route.fallback,'recipient-exchange-conflict')
testJudge=async()=>({ok:true})
assert.equal((await send(badTranscription,{jev:false,to:'cloud'})).threadId,coordinator)
const last=await send('Of course, I agree.',{dictated:true,jev:true,to:'cloud'})
assert.equal(last.status.route.reason,'default')
assert(!addressedAgent(harris,directory))
assert(!addressedAgent('Harris is reviewing the code.',directory))
assert.equal((await send('Luna, can you help?',{dictated:true,jev:true,to:'cloud'})).status.route.reason,'named')
console.log('PASS Jev gets original dictated words, name roster and spelling guidance without phrase substitutions')
const aliasRequest=await send('Horse, give Hares the names Rabbit and Rabbits.',{jev:false,to:'cloud'})
await call('accept_handoff',{id:aliasRequest.id},horseThread)
const options={id:aliasRequest.id,agent:'local/spark4',aliases:['Rabbit','Rabbits']}
await assert.rejects(call('agent_aliases',options,coordinator),/assigned worker/)
await assert.rejects(call('agent_aliases',{...options,aliases:['Sol']},horseThread),/already uses/)
assert.deepEqual((await call('agent_aliases',options,horseThread)).aliases,['Rabbit','Rabbits'])
for(const name of ['Hares','Rabbit','Rabbits']){
 const addressed=await realSend(name+', hello.')
 assert.equal(addressed.phone.agentKey,'local/spark4')
}
const aliasRoster=await desk.handler.directory(paired)
assert.deepEqual(aliasRoster.find(e=>e.key==='local/spark4').row.monikers,['Rabbit','Rabbits'])
const aliasQuestion=questionFor('Who is the addressed agent?',[],[],aliasRoster.map(e=>e.descriptor),true)
assert.deepEqual(aliasQuestion.body.state.agents[shortRef('local/spark4')].monikers,['Rabbit','Rabbits'])
console.log('PASS saved agent aliases, authority and collisions, same local identity, and Jev alias roster')
dbForProbe.close()
process.exit(0)
