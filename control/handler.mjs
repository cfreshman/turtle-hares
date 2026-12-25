import {addressedAgent,addressedAgents,dictatedAgent,routingRoster} from './agent-directory.mjs'
import {profileKey} from './agent-panel.mjs'
import {inspectMessage,routingText,ROUTING_DEADLINE_MS} from './handler-intelligence.mjs'
import {possibleQuickMedia,quickForRouting,quickParts} from './quick-media.mjs'
const privateNote=/https?:|[\w.-]+@|[\r\n\x60]|\d{7}|[\w-]{32,}|secret|private key|bearer|password|api[_ -]?key/i
const short=s=>typeof s==='string'&&s.trim()&&s.length<=190&&!privateNote.test(s)?s.trim():null
export const localOnly=/\b(?:local[- ]only|no cloud|no external|offline only|without (?:the )?(?:cloud|codex)|(?<!\b(?:i|we)\s+)(?:do not|don’t|don't|never) (?:use|ask|wake|send (?:it )?to) (?:the )?(?:cloud|codex|desktop(?!\s+(?:app|editor|dashboard)\b)))\b/i
const soundtrackRevision=/(?:\b(?:a|another|second|new) version\b|^\s*(?:also\s+)?(?:add|remove|include|skip|with|without)\b)/i
function voiceReplyAnchor(history,message){
 // Keep the authenticated attachment marker local without copying its content.
 const pick=m=>{
   if(m?.ongoing&&m.note&&m.reply&&m.author!=='you')
     return {speaker:m.author,profile:m.agentKey,reply:m.reply}
 }
 if(message.reply)return pick(history.find(m=>m.id===message.reply))
 if(!routingText(message.body)||!/\b(?:webcast|soundtrack|background music)\b/i.test(message.body)||!soundtrackRevision.test(message.body))return
 let anchor
 for(let i=history.length-1;i>=0;i--){
   const row=history[i]
   if(row.id===message.id||message.seq&&row.seq&&row.seq>=message.seq)continue
   if(row.author==='you')break
   const note=pick(row)
   if(!note)continue
   if(anchor&&anchor.reply!==note.reply)return
   anchor??=note
 }
 return anchor
}
// A direct quotation can identify a reply without a manual reply tag.
// Require a whole distinctive clause from one verified exchange. Vague,
// shared and paraphrased phrases still go through the ordinary chooser.
const words=text=>text.normalize('NFKC').toLowerCase().replace(/['’]/g,'').match(/[\p{L}\p{N}]+/gu)||[]
function quotedReply(query,turns){
 const text=routingText(query)
 if(!text)return
 const cue=text.match(/^(?:(?:so|okay|ok|hey|wait)[,\s]+)*(?:(?:when\s+)?you\s+(?:say|said|wrote|mentioned)|what\s+(?:do|did)\s+you\s+mean\s+by)\s*[:,]?\s+["“‘']?([^,;:.!?"”\n]+)/i)
 if(!cue)return
 const phrase=words(cue[1])
 if(phrase.length<5||phrase.join(' ').length<22)return
 const needle=' '+phrase.join(' ')+' '
 const hits=turns.filter(t=>t.speaker!=='You'&&(' '+words(t.text).join(' ')+' ').includes(needle))
 if(hits.length===1)return hits[0].request
}
export function phoneHandler({db,mobile,read,write,pool,models=()=>[],inventory,allowed,check,visible,assess=inspectMessage}){
 const directory=(device,onDevice=false)=>routingRoster({db,device,models,pool,inventory:onDevice?undefined:inventory,aliases:mobile.agentAliases,piAgents:mobile.piRows})
 function destination(target,reason,judgment){
   if(target.ambiguous)return {reason:'coordinator',explicit:true,judgment}
   const common={reason,judgment,recipient:target.key}
   if(!target.enabled)return {...common,unavailable:true}
   if(target.kind==='coordinator')return {...common,reason:judgment?'jev-coordinator':'coordinator',explicit:true}
   if(target.kind==='worker')return {...common,worker:target.worker}
   if(target.kind==='local')return {...common,reason:reason==='jev-recent'||reason==='quoted-turn'||reason==='local-reply'?reason:judgment?'jev-agent':'named-local',local:true,target}
   return {...common,target}
 }
 const jobs=db.prepare("SELECT id FROM jobs WHERE json_extract(data,'$.phone.device')=? AND json_extract(data,'$.status')='needs_controller' AND json_extract(data,'$.desktop.worker.state')='acknowledged' ORDER BY modified DESC LIMIT 32")
 const receipt=db.prepare('SELECT job FROM phone_receipts WHERE device=? AND message=?')
 const children=db.prepare("SELECT id FROM jobs WHERE json_extract(data,'$.sourceRequest')=? AND json_extract(data,'$.status') IN ('queued','running','awaiting_review','needs_input') ORDER BY modified DESC LIMIT 2")
 const verified=(j,device)=>{
   const w=j?.desktop?.worker
   return j?.phone?.device===device&&mobile.owns(device)&&j.desktop?.state!=='withdrawn'&&!['cancelled','failed'].includes(j.status)&&w?.state==='acknowledged'&&pool?.registered?.(w.threadId,w.model)?w:null
 }
 const topic=j=>short(j.handlerTopic)||short(j.work?.title)
 const isOpen=j=>['queued','running','awaiting_review','needs_input'].includes(j.status)
 const candidates=(device,includeLocal=true)=>{
   const result=[]
   for(const row of jobs.all(device)){
     const j=read(row.id)
     if(!allowed(j)||j.work?.state==='blocked'||!verified(j,device))continue
     if(includeLocal&&j.work?.state==='checkpoint')for(const {id} of children.all(j.id)){
       const task=read(id)
       if(task.model==='qwen4'&&short(task.handlerTopic))result.push({id,topic:task.handlerTopic,local:true,source:j.id})
     }
     if(topic(j))result.push({id:j.id,topic:topic(j),worker:j.desktop.worker})
     if(result.length>=7)break
   }
   return result.slice(0,7)
 }
 function note({id,caller,topic:label}){
   const j=read(id)
   const source=j.sourceRequest?read(j.sourceRequest):j
   if(!allowed(source)||!verified(source,source.phone?.device))throw Error('Only an active owner can leave a routing note.')
   if(source!==j&&(!isOpen(j)||j.model!=='qwen4'||source.work?.state!=='checkpoint'))throw Error('This local task is no longer active.')
   check(source,caller)
   const value=short(label)
   if(!value)throw Error('Use a short subject with no private details.')
   j.handlerTopic=value;write(j,false)
   return {id,topic:value,owner:source===j?j.desktop.worker.actor:'Qwen4'}
 }
 // Bind both sides of each exchange to the original message on this
 // pairing. Neither a display name nor a model-produced reference is a route.
 function contextOwner(row,device){
   if(!row.plain||row.photo||!routingText(row.text)||localOnly.test(row.text))return
   const own=row.speaker==='you',source=own?row.id:row.reply
   const found=source&&receipt.get(device,source)
   if(!found||found.job==='status')return
   const prior=read(found.job),p=prior.phone
   const shared=p?.jevContext??(p?.jev||row.sharedSource===true)
   if(!shared||p?.device!==device||p.message!==source||p.photo||prior.reviewOwner||prior.desktopScope||prior.desktop?.state==='withdrawn'||
      !routingText(prior.query)||localOnly.test(prior.query)||prior.work?.state==='blocked'||!mobile.owns(device))return
   const local=p.localSession||p.agentKey
   if(local?.startsWith('local/')){
     if(!['completed','answered'].includes(prior.status)||!p.sent||local!=='local/'+prior.model||
        !own&&(p.sent!==row.id||row.speaker!==prior.model||row.profile!==local))return
     return {id:prior.id,key:local,local:true}
   }
   if(p.agentKey)return
   if(!(prior.status==='answered'&&p.sent||allowed(prior)))return
   if(!own&&p.sent!==row.id&&p.ack?.id!==row.id&&!row.voicePost)return
   const worker=verified(prior,device)
   if(worker){
     if(!own&&(worker.actor.toLowerCase()!==row.speaker||row.profile&&row.profile!==profileKey(worker)))return
     return {id:prior.id,worker,key:profileKey(worker),thread:worker.threadId}
   }
   const desktop=prior.desktop
   if(!desktop||desktop.worker||desktop.role!=='orchestrator'||desktop.state==='withdrawn')return
   const former=pool.formerCoordinator?.(desktop.threadId)
   if(former?.retired||desktop.threadId!==pool.primary()&&!former)return
   const actor=String(desktop.actor||(former?'Sol':pool.coordinatorActor?.()||'Sol')).toLowerCase()
   if(!own&&(row.speaker!==actor||row.profile&&row.profile!=='coordinator'&&(!former||row.profile!==profileKey(former))))return
   if(former)return {id:prior.id,worker:former,key:profileKey(former),thread:desktop.threadId}
   return {id:prior.id,key:'coordinator',thread:desktop.threadId}
 }
 // Use the original incoming envelopes, before the independent, 18k
 // character history budget used for desktop chat. Keep at most five.
 function capture(history,current,device){
   const result=[]
   const byId=new Map(history.map(m=>[m.id,m]))
   for(let i=history.length-1;i>=0&&result.length<5;i--){
     const m=history[i]
     if(!m.id||m.id===current.id||m.kind||m.to==='local'||m.jev===false||m.to==='agent'||m.photo||
        m.title||m.detail||m.cardType||current.seq&&m.seq&&m.seq>=current.seq)continue
     const coordinatorActor=(pool.coordinatorActor?.()||'Sol').toLowerCase()
     const voicePost=!!m.note&&(m.author===coordinatorActor||!!pool.formerCoordinator?.()&&m.author==='sol')&&m.ongoing===true&&(!m.agentKey||m.agentKey==='coordinator')
     if(m.note&&!voicePost)continue
     const text=voicePost?'[Voice note]':routingText(m.body)
     if(!text||localOnly.test(m.body))continue
     const source=m.author==='you'?m:byId.get(m.reply)
     const sharedSource=source?.author==='you'&&source.jev===true&&source.to!=='local'&&source.to!=='agent'
     const row={id:m.id,speaker:m.author,profile:m.agentKey,reply:m.reply,text,plain:true,sharedSource,...(voicePost?{voicePost:true}:{})}
     const owner=contextOwner(row,device)
     if(!owner){
       const found=sharedSource&&source?.id&&receipt.get(device,source.id)
       const job=found&&found.job!=='status'&&read(found.job)
       const p=job?.phone
       if(!p||p.device!==device||p.message!==source.id||p.jevContext===false||p.photo||job.reviewOwner||job.desktopScope||
         !routingText(job.query)||localOnly.test(job.query)||job.work?.state==='blocked'||
         job.desktop?.state==='withdrawn'||job.status==='cancelled'||voicePost||
         (m.author!=='you'&&p.sent!==m.id))continue
       row.unbound=true
     }
     if(voicePost&&owner?.key!=='coordinator'&&!pool.formerCoordinator?.(owner?.thread))continue
     if(owner&&m.author==='you'){
       const update=visible?.(read(owner.id))
       if(update&&!localOnly.test(update)&&routingText(update))row.update=update
     }
     result.unshift(row)
   }
   return result
 }
 function recentExchanges(j,directory){
   const picked=[],refs=new Map(),bindings=new Map()
   for(const row of [...(j.routeTurns??j.phone.recent??[])].reverse()){
     if(picked.length===5)break
     const source=contextOwner(row,j.phone.device)
     const entry=source&&directory.find(e=>e.key===source.key&&e.enabled)
     if(entry&&source.id!==j.id)picked.unshift({row,source,entry})
     else if(row.unbound&&row.sharedSource)picked.unshift({row})
   }
   const turns=picked.map(({row,source,entry},i)=>{
     if(!source)return {turn:'t'+(i+1),speaker:row.speaker==='you'?'You':'Assistant',text:row.text}
     if(!refs.has(source.id))refs.set(source.id,'r'+(refs.size+1))
     const request=refs.get(source.id)
     bindings.set(request,{...source,row})
     return {turn:'t'+(i+1),request,profile:entry.ref,owner:entry.row.name,speaker:row.speaker==='you'?'You':entry.row.name,text:row.text,update:row.update}
   })
   return {turns,bindings}
 }
 function explicitOwner(j){
   if(!j.phone.reply)return
   const anchor=(j.phone.recent||[]).find(v=>v.id===j.phone.reply)
   if(!anchor)return
   const source=anchor.speaker==='you'?anchor.id:anchor.reply
   if(!source)return
   const r=receipt.get(j.phone.device,source)
   if(!r||r.job==='status'||r.job===j.id)return
   const linked=read(r.job),worker=verified(linked,j.phone.device)
   if(!worker||linked.phone.message!==source||anchor.speaker!=='you'&&(worker.actor.toLowerCase()!==anchor.speaker||anchor.profile&&anchor.profile!==profileKey(worker)))return
   return {worker,id:linked.id,reason:anchor.ask?'card':'reply',topic:topic(linked)}
 }
 function voiceReplyOwner(anchor,device){
   if(!anchor)return
   const found=receipt.get(device,anchor.reply)
   if(!found||found.job==='status')return
   const prior=read(found.job),worker=verified(prior,device)
   if(!worker||prior.phone.message!==anchor.reply||prior.reviewOwner||prior.desktopScope||!(allowed(prior)||prior.status==='answered')||
      worker.actor.toLowerCase()!==anchor.speaker||anchor.profile&&anchor.profile!==profileKey(worker))return
   return {worker,id:prior.id,reason:'voice-reply',anchor,recipient:profileKey(worker)}
 }
 function localReply(j,entries){
   const anchor=(j.phone.recent||[]).find(m=>m.id===j.phone.reply&&m.reply&&m.speaker!=='you')
   return localAnswerOwner(j,entries,anchor)
 }
 function localAnswerOwner(j,entries,anchor){
   if(!anchor?.reply)return
   const source=receipt.get(j.phone.device,anchor.reply)
   if(!source||source.job==='status'||source.job===j.id)return
   const prior=read(source.job)
   if(prior.phone?.device!==j.phone.device||prior.phone.sent!==anchor.id||prior.model!==anchor.speaker||
      !['completed','answered'].includes(prior.status))return
   const key=prior.phone.agentKey||prior.phone.localSession
   return entries.find(e=>e.enabled&&e.kind==='local'&&e.key===key)
 }
 async function decide(j,target){
   const q=j.query,device=j.phone.device
   if(!mobile.owns(device)||j.persistence?.localRoute)return {reason:'local'}
   if(target==='local'||localOnly.test(q)){
     const local=(await directory(device,true)).filter(e=>e.kind==='local')
     const named=addressedAgent(q,local)||localReply(j,local)
     return named?.kind==='local'&&!j.phone.photo?destination(named,'named-local'):{reason:'local'}
   }
   const rosterStart=performance.now(),entries=await directory(device),rosterMs=Math.round(performance.now()-rosterStart)
   if(!mobile.owns(device))return {reason:'local'}
   const multiple=addressedAgents(q,entries)
   if(multiple)return {reason:'named-multiple',recipients:multiple,judgment:{recipientIntent:{kind:'multiple',chosen:multiple.map(x=>x.ref)}}}
   const literal=addressedAgent(q,entries)
   const spoken=!literal&&j.phone.dictated?dictatedAgent(q,entries):undefined
   const named=literal||spoken
   const prior=explicitOwner(j)
   if(prior&&(!named||named.key===profileKey(prior.worker)))return prior
   const namedFor=text=>addressedAgent(text,entries)||(j.phone.dictated?dictatedAgent(text,entries):undefined)
   const parts=quickParts(q)
   const deferredNamed=!!(named&&j.phone.jev&&!j.phone.photo&&!j.phone.reply&&!j.desktopScope&&!j.reviewOwner&&Object.values(parts).some(p=>!namedFor(p.command)&&!addressedAgents(p.command,entries)&&namedFor(p.remainder)?.key===named.key))
   if(named&&!deferredNamed){
     if(j.phone.photo&&['local','mac'].includes(named.kind))return {reason:'unavailable',unavailable:true,recipient:named.key}
     return destination(named,spoken?'dictated-address':'named')
   }
   const answeredLocal=localReply(j,entries)
   if(answeredLocal&&!j.phone.photo)return destination(answeredLocal,'local-reply')
   if(/^(?:please )?(?:ask|tell|send (?:it )?to) the (?:coordinator|orchestrator)\b/i.test(q))return {reason:'coordinator',explicit:true}
   const voiceOwner=!j.desktopScope&&!j.reviewOwner&&!j.phone.photo&&voiceReplyOwner(j.voiceReply,device)
   if(voiceOwner)return voiceOwner
   if(j.desktopScope||j.reviewOwner||j.phone.photo||j.phone.reply)return {reason:'default'}
   // Sol owns voice-note production. Media contributes only an authenticated
   // marker, never its audio, transcript, caption or underlying attachment.
   const voicePost=j.routeTurns?.findLast(x=>x.speaker!=='you')?.voicePost
   const voiceWork=/\b(?:webcast|(?:make|record|render|export|redo|change|create|generate|send|mix)\b[^.!?\n]{0,64}\bvoice[ -]?(?:notes?|tweets?)|(?:remove|change|stop|disable|turn off|lower|skip|reduce|restore)\s+(?:the\s+)?(?:audio\s+)?ducking)\b/i
   const wording=/\b(?:i (?:said|say|meant)|you (?:hear|heard|transcribed)|one word|two words|those captions|that take|the transcript)\b/i
   const enroll=/\b(?:save|create|add|make|turn|use|name)\b[^.!?\n]{0,110}\b(?:voice (?:called|named|profile)|(?:my|the|that|this) (?:original )?(?:recording|dictation)|into (?:an? )?[^.!?\n]{0,40}voice\b)/i
   const voiceRoute=voiceWork.test(q)||enroll.test(q)||voicePost&&wording.test(q)
   if(voiceRoute&&(!j.phone.jev||!possibleQuickMedia(q)))return {reason:'voice-owner',explicit:true,recipient:'coordinator'}
   if(!j.phone.jev)return {reason:'default'}
   const options=candidates(device,target==='auto'),signal=AbortSignal.timeout(ROUTING_DEADLINE_MS)
   const {turns,bindings}=recentExchanges(j,entries)
   const quoted=quotedReply(q,turns)
   if(quoted){
     const binding=bindings.get(quoted)
     const owner=binding&&contextOwner(binding.row,device)
     if(owner&&owner.id===binding.id&&owner.thread===binding.thread){
       if(owner.local)return destination(entries.find(e=>e.key===owner.key),'quoted-turn')
       return {id:owner.id,worker:owner.worker,explicit:!owner.worker,recipient:owner.key,reason:'quoted-turn',anchor:binding.row}
     }
   }
   let judgment;const assessmentStart=performance.now()
   try{judgment=await assess(q,options,signal,undefined,turns,entries.map(x=>x.descriptor),j.phone.dictated===true)}catch{judgment={ok:false,reason:signal.aborted&&signal.reason?.name==='TimeoutError'?'timed out':'unavailable'}}
   judgment={...judgment,routingTiming:{...judgment?.routingTiming,rosterMs,assessmentMs:Math.round(performance.now()-assessmentStart)}};
   if(!judgment?.ok&&deferredNamed)return destination(named,spoken?'dictated-address':'named')
   if(!judgment?.ok)return voiceRoute?{reason:'voice-owner',explicit:true,recipient:'coordinator'}:{reason:'default',error:judgment?.reason,judgment:judgment||{ok:false},...(turns.length?{explicit:true}:{})}
   const quickMedia=quickForRouting(judgment)
   if(quickMedia&&!quickMedia.forward&&!deferredNamed)return {reason:'quick-media',quickMedia,judgment}
   const forward=quickMedia?.forward
   const compound=forward&&Object.values(parts).some(p=>p.command===forward.command&&p.remainder===forward.remainder)&&!namedFor(forward.command)&&!addressedAgents(forward.command,entries)&&(!deferredNamed||namedFor(forward.remainder)?.key===named.key)?forward:null
   const normal=()=>{
   if(deferredNamed)return destination(named,spoken?'dictated-address':'named',judgment)
   if(voiceRoute)return {reason:'voice-owner',explicit:true,recipient:'coordinator'}
   const routing=judgment.recipientIntent
   if(routing?.kind==='none')return {reason:'jev-no-contact',noDispatch:true,judgment}
   if(routing&&['conflict','unclear'].includes(routing.kind))return {reason:'jev-'+routing.kind,noDispatch:true,clarify:true,judgment}
   if(routing?.kind==='multiple')return {reason:'jev-multiple',recipients:routing.chosen.map(ref=>entries.find(x=>x.ref===ref)).filter(x=>x?.enabled),judgment}
   const selected=options[judgment.index]
   const fallback=why=>({reason:'coordinator',explicit:true,judgment,fallback:why})
   const recipient=entries.find(x=>x.ref===judgment.address&&x.enabled)
   if(judgment.address&&!recipient)return fallback('unknown-recipient')
   if(judgment.recipient?.key==='ambiguous'&&routing?.kind!=='single')return fallback('ambiguous-recipient')
   if(j.phone.dictated&&recipient&&judgment.directAddress>=.9&&judgment.recipient?.p>=.9&&judgment.recipient.confidence>=.75){
     return destination(recipient,'jev-direct-address',judgment)
   }
   if(judgment.reference){
     const binding=bindings.get(judgment.reference)
     if(!binding)return fallback('unknown-exchange')
     const owner=contextOwner(binding.row,device)
     if(owner?.id!==binding.id||owner.thread!==binding.thread)return fallback('changed-owner')
     if(recipient&&recipient.key!==owner.key)return fallback('recipient-exchange-conflict')
     if(owner.local){
       if(selected&&selected.id!==owner.id)return fallback('task-exchange-conflict')
       const local=entries.find(e=>e.enabled&&e.key===owner.key)
       return local?destination(local,'jev-recent',judgment):fallback('changed-owner')
     }
     if(selected&&selected.id!==owner.id&&(selected.local||selected.worker?.threadId!==owner.thread))return fallback('task-exchange-conflict')
     if(!owner.worker)return {reason:'jev-coordinator',id:owner.id,explicit:true,judgment}
     return {worker:owner.worker,id:owner.id,reason:'jev-recent',anchor:binding.row,judgment}
   }
   if(recipient){
     if(selected&&!selected.local&&recipient.key!==profileKey(selected.worker))return fallback('task-recipient-conflict')
     if(selected?.local&&recipient.key!=='local/qwen4')return fallback('task-recipient-conflict')
     if(!selected)return destination(recipient,'jev-agent',judgment)
   }
   if(judgment.unclear&&turns.length&&!recipient)return fallback('unclear-exchange')
   if(selected){
     const live=read(selected.id)
     if(selected.local){
       const source=read(selected.source)
       if(selected.source===live.sourceRequest&&isOpen(live)&&live.model==='qwen4'&&
          live.handlerTopic===selected.topic&&source.work?.state==='checkpoint'&&allowed(source)&&verified(source,device)){
         return {id:live.id,reason:'jev-local',local:true,judgment,context:{id:live.id,subject:selected.topic,status:live.status,stage:live.stage}}
       }
       return {reason:'default',judgment}
     }
     const w=verified(live,device)
     if(w&&allowed(live)&&topic(live)===selected.topic&&selected.worker.threadId===w.threadId){
       return {id:selected.id,worker:w,reason:'jev',judgment,topic:selected.topic}
     }
   }
   // Named choices and verified continuations take precedence above.
   const intent=judgment.intent
   if(['build','research'].includes(intent?.key)&&intent.p>=.83&&judgment.scores?.specific>=.72&&
      (judgment.match==null||judgment.match<.28)){
     const horse=entries.find(entry=>entry.enabled&&entry.kind==='worker'&&entry.row.name==='Horse')?.worker
     if(horse)return {worker:horse,reason:'jev-work',judgment}
     if(intent.key==='build')return fallback('coding-worker-unavailable')
     const preferred=pool?.byName?.()
     if(preferred&&!preferred.model.endsWith('-astra'))return {worker:preferred,reason:'jev-work',judgment}
   }
   return {reason:'default',judgment}
   }
   const choice=normal()
   if(!compound||choice.noDispatch||choice.unavailable)return choice
   const {forward:_,...command}=quickMedia
   return {...choice,quickMedia:command,quickRemainder:compound.remainder}
 }
 const checkOwner=(choice,j)=>{
   if(!choice.worker||!mobile.owns(j.phone.device)||!pool.registered(choice.worker.threadId,choice.worker.model))return false
   if(!choice.id)return true
   if(choice.reason==='voice-reply'){
     const current=voiceReplyOwner(choice.anchor,j.phone.device)
     return current?.id===choice.id&&current.worker.threadId===choice.worker.threadId
   }
   if(choice.reason==='jev-recent'||choice.reason==='quoted-turn'){
     const current=contextOwner(choice.anchor,j.phone.device)
     return current?.id===choice.id&&current.worker?.threadId===choice.worker.threadId
   }
   const prior=read(choice.id),w=verified(prior,j.phone.device)
   return !!(w&&w.threadId===choice.worker.threadId&&(choice.reason!=='jev'||allowed(prior)&&topic(prior)===choice.topic))
 }
 return {decide,note,candidates,checkOwner,directory,capture,voiceReplyAnchor}
}
