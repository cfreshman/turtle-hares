import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID as id} from 'node:crypto'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'
import {desktopQueue} from '../control/desktop.mjs'
const root=mkdtempSync(resolve('work/handoff-check-'))
const coordinator=id(),astra=id(),transportId=id()
const first={model:'gpt-6.3-astra',slot:'default',thinking:'xhigh'}
let profiles={primary:coordinator,default:first,workers:[{...first,threadId:astra}]}
const service=new Map([[coordinator,{model:'gpt-6-luna',thinking:'low'}],[astra,{model:first.model,thinking:'persistent'}]])
const sent=[],signals=[],messages=[]
let verifiedCreation=true
let paired='phone',receive,desk,lose=false,voiceReady
const mobile={owns:dev=>dev===paired,currentDevice:()=>paired,connected:()=>true,setReceiver:(f,_,chosen)=>{receive=f;voiceReady=chosen},recent:async()=>[],
  activity:async(text,reply,phase,actor,at)=>signals.push({text,reply,phase,actor,at}),
  run:async(op,args)=>{
    if(op==='phone_send_animated'||op==='phone_send_voice'){
      assert(args.active())
      return {model:args.model,withoutMusic:args.ownerWithoutMusic,reply:args.reply,body:args.body}
    }
    if(op==='phone_send_layered'){
      assert(args.active())
      return {model:args.model,reply:args.reply,sourceJob:args.sourceJob}
    }
    if(op==='phone_layer_owner_part'){
      assert(args.active())
      return {reply:args.reply,text:args.part.text}
    }
    if(op==='phone_recaption_animated'){
      assert(args.active())
      return {archivedNote:args.archivedNote,model:args.model}
    }
    assert.equal(op,'phone_activity');return {sent:true,reply:args.reply,actor:args.model,summary:args.summary}
  },
  send:async(msg,key,device)=>{assert.equal(device,paired);messages.push({msg,key});return {id:id()}}}
const config=()=>({threadId:coordinator,transportId,autoThreadIds:[astra]})
const enqueue=desktopQueue({config,loadWorkers:()=>structuredClone(profiles),saveWorkers:next=>{profiles=next},locate:async()=>true,
  connect:async(_,setup,use)=>{
    const threadId=setup.threadId
    const existing=service.get(threadId)
    assert(existing&&threadId!==transportId)
    return use({threadId,...existing,status:'active',
      models:async()=>[{model:'gpt-6.2-sol',efforts:['xhigh'],defaultThinking:'xhigh'},{model:'gpt-6-luna',efforts:['low','medium'],defaultThinking:'low'},{model:'gpt-6.1-terra',efforts:['low','medium'],defaultThinking:'low'}],
      send:async(prompt,options)=>{
        sent.push({threadId,prompt,options})
        if(lose&&threadId!==coordinator)throw Error('Receipt lost')
        return {threadId,turnId:id()}
      },
      createAuthorizedWorker:!verifiedCreation?undefined:async({model,thinking,title,prompt})=>{
        assert(setup.allowNew)
        const threadId=id()
        service.set(threadId,{model,thinking});sent.push({threadId,prompt,title})
        return {threadId,turnId:id()}
      }})
  }})
const execute=()=>{};execute.ready=()=>false
const bridge=createBridge({root,mobile,models:()=>[],execute,notify:async()=>{},makeDesk:o=>desk=createDesk({...o,enqueue})})
const call=(op,args={},caller=coordinator)=>bridge({op,...args,caller},new AbortController().signal)
const send=async(body='Private phone request',prior=[],to='cloud',reply)=>{
  const m={id:id(),body,to,author:'you',reply}
  await receive({message:m,device:paired,prior})
  await desk.wake()
  const jobs=(await call('status')).jobs
  for(const {id} of jobs){
    const job=await call('read',{id})
    if(job.phone?.message===m.id)return job
  }
  throw Error('Missing ticket.')
}
const job=await send()
assert.equal(job.desktop.threadId,coordinator)
assert.match(sent[0].prompt,/orchestrator\.md/)
const work={title:'Test handoff',next:'Test the next step.'}
await call('work_checkpoint',{id:job.id,work})
const handoff={id:job.id,note:'Keep the existing task.'}
await assert.rejects(call('handoff_to_worker',handoff,astra),/coordinator/)
const both=await Promise.all([call('handoff_to_worker',handoff),call('handoff_to_worker',handoff)])
assert(both.every(r=>r.status==='sent'&&r.actor==='Astra'))
assert.equal(sent.length,2);assert.equal(sent[1].threadId,astra)
assert.deepEqual(sent[1].options,{})
assert(!sent.some(s=>s.prompt.includes(job.query)))
assert(sent[1].prompt.includes(job.id)&&sent[1].prompt.includes('worker.md'))
assert.equal(messages.length,0)
const firstEvents=async()=>call('handoff_receipts',{device:paired})
assert.deepEqual((await firstEvents()).map(e=>e.phase),['assigned'])
await assert.rejects(call('accept_handoff',{id:job.id}),/assigned worker/)
await assert.rejects(call('controller_reply',{id:job.id,answer:'Unauthorized'},astra),/acknowledge/)
const worker=await call('read',{id:job.id},astra)
assert.equal(worker.id,job.id);assert.equal(worker.work.next,work.next)
assert.equal(worker.desktop.worker.state,'acknowledged')
assert.equal(worker.desktop.worker.note,handoff.note)
await call('accept_handoff',{id:job.id},astra)
await call('handoff_to_worker',handoff)
assert.equal(sent.length,2)
assert.deepEqual((await firstEvents()).map(e=>e.phase),['assigned','accepted'])
assert.equal(signals.filter(s=>s.phase==='accepted').length,1)
assert(!signals.some(s=>s.text==='Working on your request'))
const statusArgs={id:job.id,summary:'Checking Markdown links on the iPhone layout',phase:'checking'}
await assert.rejects(call('phone_activity',statusArgs),/assigned worker/)
await assert.rejects(call('phone_activity',{...statusArgs,summary:'Working on your request'},astra),/current action/)
await assert.rejects(call('phone_activity',{...statusArgs,reply:id()},astra),/own message/)
assert.deepEqual(await call('phone_activity',statusArgs,astra),{sent:true,reply:job.phone.message,actor:'astra',summary:statusArgs.summary})
await assert.rejects(call('controller_reply',{id:job.id,answer:'Wrong chat'}),/assigned worker/)
const question={id:id(),author:'astra',ask:true,reply:job.phone.message,body:'Confirm the Mac is online.'}
const missed=await send('Pick a different coordinator.')
const history=[{id:missed.phone.message,author:'you',body:missed.query},question]
const continuation=await send('Done.',history,'cloud',question.id)
assert.equal(continuation.desktop.threadId,coordinator)
assert.equal(continuation.cardReply.sourceJob,job.id)
assert.equal(continuation.cardReply.worker.model,first.model)
assert.equal(continuation.cardReply.checkpoint.next,work.next)
assert.equal(continuation.unassignedEarlier[0].id,missed.id)
assert.equal((await send('Ordinary reply',history,'cloud')).cardReply,undefined)
await call('dismiss_phone',{id:missed.id})
assert.equal((await call('read',{id:continuation.id})).unassignedEarlier,undefined)
console.log('PASS explicitly quoted card retains job and profile, missed related messages visible, no last-speaker routing or automatic replay')
const answer=await call('controller_reply',{id:job.id,answer:'Verified',model:'luna'},astra)
assert.equal(messages.length,1)
assert.equal(messages[0].msg.author,'astra')
assert.equal(messages[0].msg.reply,job.phone.message)
assert.deepEqual((await firstEvents()).map(e=>e.phase),['assigned','accepted','idle'])
await assert.rejects(call('handoff_to_worker',handoff),/current request/)
const ordinary=await send('Follow-up?',[{id:answer.delivery.id,reply:job.phone.message,body:'Verified',author:'astra'}],'auto')
assert.equal(ordinary.desktop.threadId,coordinator)
console.log('PASS distinct native roles, original job, preserved checkpoint, one dispatch, verified acknowledgement, no acknowledgement bubble and coordinator follow-ups')
const voiceJob=await send('Speak in my voice.')
await call('handoff_to_worker',{id:voiceJob.id})
await call('accept_handoff',{id:voiceJob.id},astra)
const chosen=(device=paired,actor='astra',active=true)=>voiceReady(device,voiceJob.phone.message,actor,()=>active)
const layer={id:id(),job:voiceJob.id,reply:voiceJob.phone.message,sourceJob:voiceJob.id,sourceReply:voiceJob.phone.message}
await assert.rejects(call('phone_send_layered',layer,coordinator),/assigned worker/)
await assert.rejects(call('phone_send_layered',{...layer,sourceReply:id()},astra),/does not match/)
assert.deepEqual(await call('phone_send_layered',layer,astra),{model:'astra',reply:voiceJob.phone.message,sourceJob:voiceJob.id})
const ownerPart={id:id(),job:voiceJob.id,reply:voiceJob.phone.message,part:{text:'One timing reference.'}}
await assert.rejects(call('phone_layer_owner_part',ownerPart,coordinator),/assigned worker/)
await assert.rejects(call('phone_layer_owner_part',{...ownerPart,reply:id()},astra),/assigned responder/)
assert.deepEqual(await call('phone_layer_owner_part',ownerPart,astra),{reply:ownerPart.reply,text:ownerPart.part.text})
const sentBeforeVoice=sent.length
await chosen()
await call('work_checkpoint',{id:voiceJob.id,work:{...work,state:'blocked'}},astra)
await chosen('different')
await chosen(paired,'sol')
await chosen(paired,'astra',false)
assert.equal(sent.length,sentBeforeVoice)
await chosen()
await chosen()
assert.equal(sent.length,sentBeforeVoice+1)
assert.equal(sent.at(-1).threadId,astra)
assert(sent.at(-1).prompt.includes(voiceJob.id))
assert.match((await call('read',{id:voiceJob.id},astra)).work.next,/Voice sample selected/)
const voiceArgs={id:id(),job:voiceJob.id,reply:voiceJob.phone.message,body:'Caption says without music.',music:false,ownerWithoutMusic:true,voiceRequest:'Without music'}
await assert.rejects(call('phone_send_animated',{...voiceArgs,reply:id()},astra),/assigned responder/)
await assert.rejects(call('phone_send_animated',voiceArgs,coordinator),/assigned worker/)
assert.deepEqual(await call('phone_send_animated',{...voiceArgs,music:undefined},astra),{model:'astra',withoutMusic:false,reply:voiceArgs.reply,body:voiceArgs.body})
assert.deepEqual(await call('phone_send_animated',voiceArgs,astra),{model:'astra',withoutMusic:true,reply:voiceArgs.reply,body:voiceArgs.body})
await call('dismiss_phone',{id:voiceJob.id},astra)
await chosen()
assert.equal(sent.length,sentBeforeVoice+1)
console.log('PASS voice selection resumes only the matching blocked assignment once')
const desktop=service.get(coordinator),previousModel=desktop.model
desktop.model='gpt-6.2-sol'
const dryJob=await send('Make a voice tweet with no background music.')
desktop.model=previousModel
assert.equal(dryJob.desktop.actor,'Sol')
const dryArgs={id:id(),job:dryJob.id,reply:dryJob.phone.message,ownerWithoutMusic:false}
const dryResult=await call('phone_send_animated',dryArgs)
assert.equal(dryResult.withoutMusic,true)
assert.equal(dryResult.model,'sol')
assert.equal((await call('phone_send_voice',{...dryArgs,model:'astra'})).model,'sol')
await assert.rejects(call('phone_recaption_animated',dryArgs),/must quote/)
await call('dismiss_phone',{id:dryJob.id})
console.log('PASS voice notes use the authenticated music decision and sender for coordinator and worker requests')
const quotedNote=id()
const correction=await send('Fix these captions.',[],'cloud',quotedNote)
const recaption={job:correction.id,reply:correction.phone.message,notePath:'verified.thvn',archivedNote:id()}
await assert.rejects(call('phone_recaption_animated',recaption,astra),/assigned responder/)
assert.equal((await call('phone_recaption_animated',recaption)).archivedNote,quotedNote)
await call('dismiss_phone',{id:correction.id})
console.log('PASS recaption is bound to the quoted archive on the authenticated desktop request')
const terra={model:'gpt-6.1-terra',thinking:'low'}
await assert.rejects(call('set_default_worker',terra,astra),/coordinator/)
await assert.rejects(call('set_default_worker',{model:'nonexistent',thinking:'low'}),/unavailable/)
await call('set_default_worker',terra)
const other=await call('handoff_to_worker',{id:ordinary.id})
assert.equal(other.actor,'Terra');assert.equal(other.status,'sent')
const terraChat=sent.at(-1).threadId
assert.notEqual(terraChat,coordinator)
await call('accept_handoff',{id:ordinary.id},terraChat)
const second=await send()
await call('handoff_to_worker',{id:second.id})
assert.equal(sent.at(-1).threadId,terraChat)
const third=await send()
await call('handoff_to_worker',{id:third.id,slot:'second'})
assert.notEqual(sent.at(-1).threadId,terraChat)
const sameModel=await send()
await call('handoff_to_worker',{id:sameModel.id,model:'gpt-6-luna',thinking:'low'})
assert.notEqual(sent.at(-1).threadId,coordinator)
assert.equal((await call('worker_chats')).workers.length,4)
console.log('PASS changing default, profile creation and reuse, multiple workers and a distinct worker with the coordinator model')
// Replay the phone-only Sol handoff on an adapter without project permission attestation.
verifiedCreation=false
const fromPhone=await send('Sol, continue the earlier work.')
const sol={model:'gpt-6.2-sol',thinking:'xhigh'}
const priorCount=sent.length
await assert.rejects(call('handoff_to_worker',{id:fromPhone.id,...sol}),/verify access and register/)
assert.equal(sent.length,priorCount)
assert(!profiles.workers.some(p=>p.model===sol.model))
assert(signals.some(s=>s.reply===fromPhone.phone.message&&s.phase==='blocked'&&/Sol/.test(s.text)))
assert.equal((await call('handoff_status',{id:fromPhone.id})).status,'unassigned')
const solId=id()
profiles.workers.push({...sol,slot:'phone',threadId:solId})
service.set(solId,sol)
await call('handoff_to_worker',{id:fromPhone.id,model:sol.model})
assert.equal(sent.at(-1).threadId,solId)
assert.equal((await call('accept_handoff',{id:fromPhone.id},solId)).status,'acknowledged')
assert.equal((await call('handoff_to_worker',{id:fromPhone.id})).status,'acknowledged')
assert.equal(sent.length,priorCount+1)
assert.equal((await call('handoff_status',{id:fromPhone.id})).slot,'phone')
const fresh=await send('Separate request')
await assert.rejects(call('handoff_to_worker',{id:fresh.id,...sol,slot:'new'}),/verify access and register/)
assert.equal(sent.length,priorCount+2)
assert.equal((await call('handoff_status',{id:fromPhone.id})).status,'acknowledged')
console.log('PASS phone-only Sol routing, unverified start blocked on phone, authorized worker reused and acknowledged without a duplicate')
const uncertain=await send()
lose=true
await assert.rejects(call('handoff_to_worker',{id:uncertain.id}),/did not confirm/)
const before=sent.length
assert.equal((await call('handoff_to_worker',{id:uncertain.id})).status,'uncertain')
assert.equal(sent.length,before)
await desk.restore();assert.equal(sent.length,before)
assert.equal((await call('accept_handoff',{id:uncertain.id},terraChat)).status,'acknowledged')
await call('dismiss_phone',{id:second.id})
await assert.rejects(call('accept_handoff',{id:second.id},terraChat))
paired='another'
assert.deepEqual(await firstEvents(),[])
await assert.rejects(call('accept_handoff',{id:ordinary.id},terraChat))
await assert.rejects(call('handoff_to_worker',{id:ordinary.id}))
console.log('PASS uncertain delivery reconciliation, no duplicate wake, withdrawn and replaced-phone requests stay closed')
