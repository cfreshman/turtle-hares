import {historyRequest} from './local-session.mjs'
import {turnActivity} from './turn-activity.mjs'
import {selectLocal,localAgentName,desktopLabel,workerName} from './models.mjs'
import {randomUUID} from 'node:crypto'
import {desktopQueue,reviewSupport} from './desktop.mjs'
import {formatStatus,statusIntent} from './continuity.mjs'
import {createHandoffs} from './handoffs.mjs'
import {profileKey} from './agent-panel.mjs'
import {phoneHandler,localOnly} from './handler.mjs'
import {jarvisRouteSpeaker} from './jarvis-route-speaker.mjs'
import {executeQuickMedia,validQuick} from './quick-media.mjs'
import {rainNowPlaying} from './rain-now-playing.mjs'
import {createRainStream} from './rain-stream.mjs'

export function directTarget(m){
  if(m.kind||m.author!=='you'||!m.id||!m.body?.trim())return null
  if(m.photo)return ['auto','cloud'].includes(m.to)?m.to:null
  if(m.to==='cloud')return 'cloud'
  if(!['auto','local'].includes(m.to))return null
  if(/^(?:\/?(?:status|queue|pc status|what.s running\??)$|[\/@]codex\b)/i.test(m.body.trim()))return null
  return m.to
}

// Guard review ownership even when the classifier mistakes a file reference for a tool request.
const review=/\b(?:review|audit|analy[sz](?:e|is|ing)|inspect|examine|(?:go|going|work|working|read|reading|walk|walking)\s+through)\b/i
const material=/\b(?:code(?:base)?|sources?|projects?|repos?(?:itory|itories)?|checkouts?|local files?)\b/i

export function localReview(query,roster=[]){
  if(/\bkeep (?:it|this|the review) local\b/i.test(query))return true
  const localName=name=>roster.some(m=>m.id.toLowerCase()===name.toLowerCase()||m.name?.split(' ')[0].toLowerCase()===name.toLowerCase())
  if(/\b(?:the )?local model\b[^.!?;]{0,80}\b(?:work|go|read|walk)(?:ing)? through\b/i.test(query))return true
  // Match an explicit reviewer assignment, never a model named only for acquisition.
  const assigned=query.match(/(?:\b(?:use|ask|have|let)\s+(?:the\s+)?|^@)([\w.-]+)\b[,:]?(?:\s+(?:to|please|should|will|can|must|do|the|local|code|systematic|systematically))*\s+(?:review|audit|analy[sz]e|inspect|examine|go through|work through)\b/i)
  if(assigned)return /^(?:local|heavy)$/i.test(assigned[1])||localName(assigned[1])
  return review.test(query)&&material.test(query)||
    /\b(?:local|downloaded|cloned) (?:code(?:base)?|repo(?:s|sitory|sitories)?)\b/i.test(query)
}

export function createDesk({db,read,write,mobile,models,core=()=>[],continuity,onReconnect,route,enqueue=desktopQueue(),handlerEnabled=false,assess,localContext,inventory,queueRecipient,localHistory=()=>[],runRecipient,connectWindowMs=180000,routeSpeaker=jarvisRouteSpeaker(),quickMedia,hibernateBlocked=()=>false}){
  const speakRoute=routeSpeaker
  const quickRain=createRainStream()
  const mediaCommand=quickMedia||((action,value)=>rainNowPlaying(action,value,{stream:quickRain}))
  db.exec('CREATE TABLE IF NOT EXISTS cloud_tickets(job TEXT PRIMARY KEY, source TEXT UNIQUE, device TEXT, target TEXT, created INTEGER, phase TEXT, log TEXT)')
  const get=(q,...a)=>db.prepare(q).get(...a)
  const change=(q,...a)=>db.prepare(q).run(...a)
  const ticket=id=>get('SELECT * FROM cloud_tickets WHERE job=?',id)
  function atomic(fn){
    if(db.isTransaction)return fn()
    db.exec('BEGIN IMMEDIATE')
    try{const result=fn();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function save(j,log){
    atomic(()=>{
      change('UPDATE cloud_tickets SET phase=?,log=? WHERE job=?',j.status,JSON.stringify(log),j.id)
      write(j)
    })
  }
  function authorize(m,phone,prior){
    const target=directTarget(m)
    if(!target||m.id!==phone.message||!mobile.owns(phone.device))throw Error('Expected a paired, user-initiated request.')
    const id=randomUUID()
    change('INSERT INTO cloud_tickets VALUES(?,?,?,?,?,?,?)',id,m.id,phone.device,target,Date.now(),'ready','[]')
    const routeTurns=handler&&prior&&target!=='local'&&phone.jev&&!phone.reply&&!phone.photo&&!phone.agentKey&&!localOnly.test(m.body)?handler.capture(prior,m,phone.device):undefined
    const voiceReply=handler&&prior&&target!=='local'&&!phone.photo&&!phone.agentKey&&!localOnly.test(m.body)?handler.voiceReplyAnchor(prior,m):undefined
    write({id,phone,routeTurns,voiceReply,type:'cloud',directCloud:target==='cloud',title:'Phone · '+m.body.trim().slice(0,72),
      query:m.body,status:'waiting_for_wake',stage:target==='cloud'?'Waiting for the desktop chat':'Waiting for the local lead',quiet:true})
    return id
  }
  // Fallback only. Direct assignments have already passed the ownership check.
  function replyTarget(j,t,roster){
    const recent=j.phone.recent||[]
    const anchor=j.phone.reply?recent.find(m=>m.id===j.phone.reply):recent.at(-1)
    if(!anchor||['you','system'].includes(anchor.speaker))return
    if(roster.some(m=>m.id===anchor.speaker))return {local:true}
    const prior=anchor.reply&&get('SELECT job FROM phone_receipts WHERE device=? AND message=?',t.device,anchor.reply)
    if(prior&&prior.job!=='status'){
      const job=read(prior.job)
      if(job.phone?.device===t.device&&job.phone.message===anchor.reply&&job.desktop&&job.desktop.state!=='withdrawn')return {coordinator:true}
    }
    if(['luna','astra','sol','terra','codex'].includes(anchor.speaker))return {coordinator:true}
  }
  // Scope comes only from a verified earlier receipt on the same device.
  function carryScope(j,t,roster,lead){
    const recent=j.phone.recent||[]
    const anchor=j.phone.reply?recent.find(m=>m.id===j.phone.reply):recent.at(-1)
    const source=anchor?.speaker==='you'?anchor.id:anchor?.reply
    const follow=j.phone.reply||/^(?:yes|no|ok(?:ay)?|why|how|what about|go ahead|continue|keep going|do that|try again|same|those|that|these|it|use those)\b|\b(?:those (?:repos|projects)|the same (?:task|review|repos)|that (?:review|audit|batch))\b/i.test(j.query.trim())
    const receipt=source&&follow&&get('SELECT job FROM phone_receipts WHERE device=? AND message=?',t.device,source)
    const previous=receipt&&receipt.job!=='status'?read(receipt.job):null
    if(previous?.phone?.device===t.device&&previous.phone.message===source&&previous.reviewOwner){
      j.reviewOwner=previous.reviewOwner
      j.desktopScope=reviewSupport
      j.reviewRoot=previous.reviewRoot||source
      j.reviewParent=source
    }else if(localReview(j.query,roster)){
      j.reviewOwner=lead?.id||'local-heavy'
      j.desktopScope=reviewSupport
      j.reviewRoot=t.source
    }
  }
  async function quickReply(j,t,command,log){
    if(hibernateBlocked())return hibernateCancel(j,log)
    if(!matches(j,t)||!validQuick(command))return cancel(j,log)
    // Commit the exact owner request before a physical control; an uncertain
    // Next/Previous must never run a second time after a restart.
    j.quickMedia={...command,state:'applying',startedAt:Date.now()};j.status='running';j.stage='Applying media control';save(j,log)
    const result=await executeQuickMedia(command,mediaCommand)
    j.quickMedia.state=result.ok?'confirmed':'failed';j.status='answered';j.stage=result.ok?'Media control answered':'Media control unconfirmed';j.model='system';j.result=j.answer=result.body
    log.push({via:'quick-media',action:command.action,ok:result.ok});save(j,log)
    if(!matches(j,t))return {id:j.id,decision:'cancelled',launched:false}
    const sent=await mobile.send({author:'system',body:j.answer,reply:t.source},'session.'+j.id,t.device)
    j.phone.sent=sent.id;write(j,false);return {id:j.id,decision:'quick-media'}
  }
  async function quickThenAgent(j,t,choice,log){
    const command=choice.quickMedia,remainder=choice.quickRemainder
    if(hibernateBlocked()||!matches(j,t)||!validQuick(command)||typeof remainder!=='string'||!remainder.trim())return false
    j.quickMedia={...command,state:'applying',startedAt:Date.now(),remainder};j.status='running';j.stage='Applying media control';save(j,log)
    const result=await executeQuickMedia(command,mediaCommand)
    j.quickMedia.state='forwarding';j.quickMedia.result=result.body
    // The agent gets the exact remaining request, not the original control
    // instruction. Result is factual context, not an executable instruction.
    j.query=remainder+'\n\n[The interface already handled the separate media control: '+result.body+' Do not repeat that control; answer only the remaining request above.]'
    j.stage='Forwarding remaining request';log.push({via:'quick-media',action:command.action,ok:result.ok,forwarding:true});save(j,log)
    if(!matches(j,t))return false
    try{const sent=await mobile.send({author:'system',body:result.body,reply:t.source},'quick-media.'+j.id,t.device);j.quickMedia.receipt=sent.id;write(j,false)}catch{}
    return matches(j,t)
  }
  function matches(j,t){
    if(!t||!mobile.owns(t.device)||j.phone?.device!==t.device)return false
    const parent=j.routeParent&&get('SELECT source FROM cloud_tickets WHERE job=?',j.routeParent)
    return j.phone.message===(parent?.source||t.source)&&
      !!get('SELECT 1 FROM phone_receipts WHERE device=? AND message=? AND job=?',t.device,parent?.source||t.source,j.routeParent||j.id)
  }
  function reconcileMultiple(j){
    if(!j.recipients?.length)return
    const failed=j.recipients.filter(item=>item.status==='failed').length
    if(failed===j.recipients.length){j.status='failed';j.stage='All recipients failed'}
    else if(failed){j.stage='Partial delivery';j.status='needs_controller'}
    write(j)
  }
  function multiplePulse(j,recipient,status){
    if(!mobile.owns(j.phone.device))return
    const count=j.recipients?.length||0
    void mobile.activity(String(count),j.phone.message,'multiple','Multiple',Date.now(),true,undefined,count).catch(()=>{})
    if(recipient)void mobile.activity(recipient.name,j.phone.message,'recipient',recipient.name,Date.now(),true,recipient.key,undefined,status).catch(()=>{})
  }
  async function routeMultiple(j,t,targets,log){
    if(hibernateBlocked())return hibernateCancel(j,log)
    j.type='controller';j.status='needs_controller';j.stage='Multiple ×'+targets.length
    j.desktop={state:'delivered',actor:'Multiple'}
    j.recipients=targets.map(target=>({key:target.key,name:target.row.name,status:'pending',stage:'queue'}))
    save(j,log)
    for(const recipient of j.recipients)multiplePulse(j,recipient,recipient.status)
    const committed=[]
    for(const target of targets){
      j=read(j.id)
      const recipient=j.recipients.find(r=>r.key===target.key)
      if(hibernateBlocked()){recipient.status='failed';recipient.error='System hibernating before delivery';write(j);multiplePulse(j,recipient,recipient.status);continue}
      try{
        let child
        if(target.kind==='coordinator'){
          const id=randomUUID()
          child={...j,id,routeParent:j.id,recipients:undefined,type:'controller',status:'needs_controller',stage:'Routing to '+target.row.name,
            desktop:{state:'sending',role:'orchestrator',actor:target.row.name}}
          change('INSERT INTO cloud_tickets VALUES(?,?,?,?,?,?,?)',id,id,t.device,'coordinator',Date.now(),'needs_controller','[]')
          write(child)
          recipient.job=id
          recipient.stage='delivery';write(j)
          const result=await sendToDesktop(child,t,[])
          if(['direct','delivered','steered'].includes(result.decision)){recipient.status=result.decision==='steered'?'steered':'delivered';recipient.actor=target.row.name;committed.push(target.row.name)}
          else throw Error('Coordinator delivery was not confirmed.')
        }else if(target.worker){
          const id=randomUUID()
          child={...j,id,routeParent:j.id,recipients:undefined,type:'controller',status:'needs_controller',stage:'Routing to '+target.row.name,
            desktop:{state:'sending',role:'worker',actor:target.worker.actor}}
          child.desktop.worker=undefined
          change('INSERT INTO cloud_tickets VALUES(?,?,?,?,?,?,?)',id,id,t.device,'worker',Date.now(),'needs_controller','[]')
          write(child)
          recipient.job=id;write(j)
          recipient.stage='handoff'
          const result=await handoffs.resume(id,target.worker,()=>!hibernateBlocked()&&matches(read(id),t),'Multiple recipients on '+j.id)
          recipient.status='delivered';recipient.actor=result.actor;committed.push(result.actor)
        }else{
          if(!queueRecipient)throw Error('Recipient unavailable.')
          child=queueRecipient(j,target)
          child.routeParent=j.id
          child.id=randomUUID()
          change('INSERT INTO cloud_tickets VALUES(?,?,?,?,?,?,?)',child.id,child.id,t.device,target.kind,Date.now(),'needs_controller','[]')
          write(child)
          recipient.job=child.id;recipient.status='queued';write(j)
          committed.push(target.row.name)
          recipient.stage='start'
          if(child.type==='agent')setImmediate(()=>{void runRecipient(child.id).catch(()=>{})})
          else if(child.desktop?.apiAgent)setImmediate(()=>{void mobile.runPi(child.id).catch(()=>{})})
        }
      }catch(error){
        recipient.status='failed';recipient.error=String(error?.message||error).slice(0,240);recipient.stage=recipient.stage||'delivery'
        console.error('[multi-recipient]',JSON.stringify({parent:j.id,recipient:target.key,error:recipient.error}))
      }
      // A fast acknowledgement from any child may arrive before the next
      // target finishes delivery. Merge only this target into the fresh parent.
      const latest=read(j.id),stored=latest.recipients.find(r=>r.key===recipient.key)
      if(['acknowledged','opened','steered'].includes(stored.status)&&['pending','queued','delivered','assigned'].includes(recipient.status))recipient.status=stored.status
      Object.assign(stored,recipient)
      j=latest;write(j)
      multiplePulse(j,stored,stored.status)
    }
    if(committed.length)announceRoute(j,t,committed.join(' and '))
    else{j.status='failed';j.stage='All recipients failed';save(j,log)}
    return {id:j.id,decision:committed.length?'multiple':'failed',actor:committed.join(' and '),recipients:j.recipients}
  }
  function routeEligible(j,t){
    const latest=read(j.id)
    return matches(latest,t)&&!['failed','cancelled'].includes(latest.status)&&latest.desktop?.state!=='withdrawn'
  }
  function announceRoute(j,t,actor){if(j.routeParent)return;try{speakRoute(read(j.id),actor,()=>routeEligible(j,t))}catch{}}
  // Use the same confirmed configured coordinator identity that the agent panel
  // uses. Never invent a display name if this paired primary has no receipt yet.
  function knownCoordinator(t){
    try{const primary=enqueue.primary?.();if(!primary)return
      if(enqueue.pool?.coordinatorName?.())return enqueue.pool.coordinatorName()
      return get("SELECT json_extract(data,'$.desktop.actor') AS actor FROM jobs WHERE json_extract(data,'$.phone.device')=? AND json_extract(data,'$.desktop.threadId')=? AND json_extract(data,'$.desktop.role')='orchestrator' AND json_extract(data,'$.desktop.actor') IS NOT NULL ORDER BY modified DESC LIMIT 1",t.device,primary)?.actor
    }catch{}
  }
  function pending(j){
    if(j.type!=='controller'||j.status!=='needs_controller'||!['sending','queued','steered','delivered','unconfirmed'].includes(j.desktop?.state))return false
    const t=ticket(j.id)
    return t?.phase==='needs_controller'&&matches(j,t)
  }
  function acknowledge(j){
    if(j.recipients?.length||j.desktop?.openedAt||!pending(j))return
    j.desktop.openedAt=Date.now()
    j.stage='Opened by the desktop controller'
    write(j,false)
    turns.record(j)
    const parent=j.routeParent?read(j.routeParent):null,recipient=parent?.recipients?.find(r=>r.job===j.id)
    if(recipient){recipient.status='opened';write(parent);multiplePulse(parent,recipient,'opened')}
    void mobile.activity('Opened',j.phone.message,'opened',j.desktop.actor||'Desktop',j.desktop.openedAt,!!recipient,recipient?.key).catch(()=>{})
  }
  function finish(id,phase){
    turns.finish(id)
    change("UPDATE cloud_tickets SET phase=? WHERE job=? AND phase='needs_controller'",phase,id)
  }
  function dismiss(j){
    if(j.status==='completed'&&j.desktop?.state==='withdrawn')return
    if(!pending(j)&&!(j.desktop?.state==='connecting'&&isConnecting(j,ticket(j.id))))throw Error('No current paired phone request to close.')
    clearTimeout(timers.get(j.id));timers.delete(j.id)
    j.desktop.state='withdrawn';j.status='completed';j.stage='No reply requested';delete j.work
    save(j,JSON.parse(ticket(j.id).log))
    if(j.desktop.worker)void mobile.activity('Withdrawn',j.phone.message,'withdrawn',j.desktop.worker.actor).catch(()=>{})
    void mobile.activity('',j.phone.message,'idle').catch(()=>{})
  }
  function hibernateCancel(j,log){
    const latest=read(j.id);if(latest.phone?.sent||latest.answer||['delivered','steered','unconfirmed'].includes(latest.desktop?.state))return {id:j.id,decision:'hibernating',launched:false}
    j.status='cancelled';j.stage=j.quickMedia?.result?'Media result saved; remaining request held for hibernation.':'System hibernating before dispatch.'
    if(j.desktop)j.desktop.state='cancelled';save(j,log)
    return {id:j.id,decision:'hibernating',launched:false}
  }
  function cancel(j,log){
    j.status='cancelled';j.stage='Request no longer matches the paired phone.'
    if(j.desktop)j.desktop.state='cancelled'
    save(j,log)
    return {id:j.id,decision:'cancelled',launched:false}
  }
  // Only the native transport exposes the boundary just before the first
  // send. A lost response or restart beyond that boundary is never retried.
  const connecting=new Set(),timers=new Map()
  const isConnecting=(j,t)=>j.status==='needs_controller'&&j.desktop?.state==='connecting'&&!j.desktop.openedAt&&
    !j.phone?.sent&&!j.answer&&!j.desktop.worker&&ticket(j.id)?.phase==='needs_controller'&&matches(j,t)
  function connectAgain(id){
    if(connecting.has(id))return
    clearTimeout(timers.get(id));timers.delete(id)
    const t=ticket(id),j=read(id)
    if(!t)return
    if(j.desktop?.state==='connecting'&&j.status==='needs_controller'&&!matches(j,t))return cancel(j,JSON.parse(t.log))
    if(!isConnecting(j,t))return
    return sendToDesktop(j,t,JSON.parse(t.log))
  }
  function reconnectUnsent(){
    const rows=db.prepare("SELECT c.job FROM cloud_tickets c JOIN jobs j ON j.id=c.job WHERE c.phase='needs_controller' AND json_extract(j.data,'$.desktop.state')='connecting' ORDER BY c.created").all()
    for(const row of rows)void Promise.resolve(connectAgain(row.job)).catch(()=>{})
  }
  async function sendToDesktop(j,t,log,submit=enqueue){
    if(hibernateBlocked())return {id:j.id,decision:"hibernating",launched:false};
    if(!matches(j,t))return cancel(j,log)
    const retryable=handlerEnabled&&submit===enqueue&&enqueue.hasPreflight
    const deadline=j.desktop?.connectUntil??Date.now()+connectWindowMs
    const tries=(j.desktop?.connections||0)+1
    j.type='controller';j.status='needs_controller';j.stage='Connecting to the desktop chat'
    j.desktop=retryable?{state:'connecting',connectUntil:deadline,connections:tries}:{state:'sending'}
    delete j.model
    save(j,log)
    // The final coordinator choice is already committed in this branch. Say
    // routing, never delivered; connector preflight can lag or fail later.
    if(tries===1&&!j.routeParent&&Number.isSafeInteger(j.phone?.jarvisAt))announceRoute(j,t,knownCoordinator(t))
    let receipt,attempted=false,failure='connection'
    const eligible=()=>!hibernateBlocked()&&(retryable?isConnecting(read(j.id),t)&&Date.now()<deadline:pending(read(j.id)))
    const begin=()=>{
      if(attempted||!eligible())throw Error('Request no longer eligible.')
      attempted=true
      const current=read(j.id)
      current.desktop={state:'sending',connections:tries}
      current.stage='Sending to the desktop chat'
      save(current,log)
    }
    connecting.add(j.id)
    try{
      if(!retryable||Date.now()<deadline)receipt=await submit(j.id,eligible,j.desktopScope,undefined,retryable?begin:undefined,actor=>announceRoute(j,t,actor))
    }catch(error){
      attempted=attempted||error?.attempted===true
      if(['chat-not-ready','initialize','resume','connector','read-thread','application'].includes(error?.stage))failure=error.stage
    }finally{connecting.delete(j.id)}
    // A fast desktop reply may have already closed this request.
    const current=read(j.id)
    if(current.status!=='needs_controller')return {id:j.id,decision:current.status}
    if(!matches(current,t))return cancel(current,log)
    if(retryable&&!receipt&&!attempted&&isConnecting(current,t)&&Date.now()<deadline){
      const delay=Math.min([1200,3500,8000,15000,25000][Math.min(tries-1,4)],deadline-Date.now())
      current.stage='Reconnecting to the desktop chat. Your message is saved.'
      current.desktop.lastFailure=failure
      current.desktop.retryAt=Date.now()+delay
      save(current,log)
      void mobile.activity(current.stage,t.source,'working','PC').catch(()=>{})
      const timer=setTimeout(()=>{void Promise.resolve(connectAgain(j.id)).catch(()=>{})},delay)
      timer.unref?.();timers.set(j.id,timer)
      return {id:j.id,decision:'connecting'}
    }
    const state=receipt?.mode||(attempted||current.desktop.openedAt?'unconfirmed':'offline')
    current.desktop={...current.desktop,state,...receipt,...(receipt?{sentAt:Date.now()}:{})}
    if(state==='offline')current.status='failed'
    current.stage=current.desktop.openedAt?'Opened by the desktop controller':({
      steered:'Sent into the active turn',delivered:'Delivered to the desktop chat',
      offline:'Cloud could not reach the desktop chat. Nothing was sent or queued. Reopen ChatGPT on the PC and resend when ready.',
      unconfirmed:'The desktop did not confirm delivery. Check the chat before sending again. No automatic retry.'
    })[state]
    log.push({via:'desktop',decision:state,...receipt,...(retryable?{connections:tries,...(!receipt?{failure}:{})}:{})})
    save(current,log)
    if(!current.desktop.openedAt){
      const target=current.routeParent?read(current.routeParent).recipients?.find(r=>r.job===current.id):null
      void mobile.activity(current.stage,t.source,receipt?.mode||'blocked',receipt?.actor||'PC',Date.now(),!!target,target?.key).catch(()=>{})
      if(!receipt&&mobile.owns(t.device)){
        await mobile.send({author:'system',body:current.stage,reply:t.source},'delivery.'+j.id,t.device).catch(()=>{})
      }
    }
    return {id:j.id,decision:state}
  }
  // A genuine classifier timeout holds only the original paired request.
  // Persist the retry marker before scheduling, never resend a dispatched job.
  const jevTimers=new Map()
  const retryDelayMs=1500
  const retryCurrent=(j,t,phase)=>{try{const latest=read(j.id);return latest.status==='waiting_for_wake'&&!latest.desktop&&!latest.phone?.sent&&latest.query===j.query&&matches(latest,t)&&ticket(j.id)?.phase===phase}catch{return false}}
  function armJevRetry(j,t){
    if(jevTimers.has(j.id)||!retryCurrent(j,t,'ready'))return
    const due=j.jevRetry?.retryAt
    if(!Number.isSafeInteger(due))return
    const timer=setTimeout(()=>{
      jevTimers.delete(j.id)
      try{const latest=read(j.id)
        if(retryCurrent(latest,t,'ready')&&latest.jevRetry?.state==='held'&&latest.jevRetry.retryAt===due)
          void check(j.id).catch(()=>{})
      }catch{}
    },Math.max(0,due-Date.now()))
    timer.unref?.();jevTimers.set(j.id,timer)
  }
  function holdJevRetry(j,t,choice){
    if(!retryCurrent(j,t,'working'))return {id:j.id,decision:'cancelled',launched:false}
    j.jevRetry={state:'held',retryAt:Date.now()+retryDelayMs,firstTiming:choice.judgment?.routingTiming}
    j.stage='Jev timed out; retrying shortly'
    atomic(()=>{change("UPDATE cloud_tickets SET phase='ready' WHERE job=? AND phase='working'",j.id);write(j)})
    armJevRetry(j,t)
    void mobile.activity(j.stage,t.source,'working','PC').catch(()=>{})
    return {id:j.id,decision:'jev-retry-held',launched:false}
  }
  async function check(id){
    if(hibernateBlocked())return {id,decision:"hibernating",launched:false};
    const t=id?get("SELECT * FROM cloud_tickets WHERE phase='ready' AND job=?",id):get("SELECT c.* FROM cloud_tickets c JOIN jobs j ON j.id=c.job WHERE c.phase='ready' AND COALESCE(json_extract(j.data,'$.jevRetry.retryAt'),0)<=? ORDER BY c.created,c.rowid LIMIT 1",Date.now())
    if(!t)return {idle:true,launched:false}
    const j=read(t.job),log=[]
    if(j.status!=='waiting_for_wake'||j.desktop||j.phone?.sent)return {idle:true,launched:false}
    if(!matches(j,t))return cancel(j,log)
    if(j.jevRetry?.state==='held'&&j.jevRetry.retryAt>Date.now()){armJevRetry(j,t);return {id:j.id,decision:'jev-retry-held',launched:false}}
    if(!change("UPDATE cloud_tickets SET phase='working' WHERE job=? AND phase='ready'",j.id).changes)return {idle:true,launched:false}
    clearTimeout(jevTimers.get(j.id));jevTimers.delete(j.id)
    const retryInterrupted=j.jevRetry?.state==='attempting'
    const retrying=j.jevRetry?.state==='held'
    if(retrying){j.jevRetry={...j.jevRetry,state:'attempting'};j.stage='Retrying Jev decision';write(j)}
    const roster=models(),lead=selectLocal(roster)
    carryScope(j,t,roster,lead)
    const onlyLocal=localOnly.test(j.query)||roster.some(m=>j.query.toLowerCase().includes(m.id.toLowerCase()+' only'))
    const recovering=!!j.persistence?.localRoute
    let preferLocal=false,linkedWork
    async function unavailable(){
      j.status='failed';j.stage='Selected chat unavailable. No other agent was contacted.'
      save(j,log)
      if(mobile.owns(t.device))await mobile.send({author:'system',reply:t.source,body:j.stage},'unavailable.'+j.id,t.device)
      return {id:j.id,decision:'unavailable'}
    }
    if(j.phone.agentKey&&(!handler||onlyLocal||recovering))return unavailable()
    if(handler&&!recovering){
      const started=Date.now()
      let choice
      if(j.phone.agentKey==='coordinator')choice={reason:'selected',explicit:true}
      else if(j.phone.agentKey){
        const pinned=enqueue.pool.profiles?.().find(p=>profileKey(p)===j.phone.agentKey)
        if(!pinned||pinned.retired)return unavailable()
        choice=pinned.threadId===enqueue.pool.primary()?{reason:'selected',explicit:true}:{reason:'selected',worker:{...pinned,actor:desktopLabel(pinned.model)}}
      }else if(retryInterrupted&&!onlyLocal&&t.target!=='local'){choice={reason:'coordinator',explicit:true,error:'retry interrupted',fallback:'jev-retry-interrupted'}}
      else choice=await handler.decide(j,onlyLocal?'local':t.target).catch(()=>({reason:'default',error:'handler unavailable'}))
      if(hibernateBlocked())return hibernateCancel(j,log)
      if((retrying||retryInterrupted||choice.error==='timed out')&&!retryCurrent(j,t,'working'))return {id:j.id,decision:'cancelled',launched:false}
      if(!retrying&&!retryInterrupted&&j.phone.jev===true&&!onlyLocal&&t.target!=='local'&&!j.phone.agentKey&&choice.reason==='default'&&choice.error==='timed out')return holdJevRetry(j,t,choice)
      if(retrying){
        // Preserve private/out-of-bounds and all existing explicit recipient decisions.
        // A failed retry uses the existing coordinator route, not a new agent or tool.
        if(!onlyLocal&&t.target!=='local'&&!j.phone.agentKey&&choice.reason==='default'&&['timed out','unavailable','service error','invalid result','not configured','handler unavailable'].includes(choice.error))
          choice={...choice,reason:'coordinator',explicit:true,fallback:'jev-retry-failed'}
        j.jevRetry={...j.jevRetry,state:'finished',finishedAt:Date.now()}
      }
      if(retryInterrupted)j.jevRetry={...j.jevRetry,state:'finished',finishedAt:Date.now()}
      if(choice.worker?.model.endsWith('-astra')&&!['selected','named','dictated-address','jev-direct-address','reply','card','voice-reply'].includes(choice.reason)){
        const horse=enqueue.pool.byName('horse')
        choice=horse?{reason:'horse-automatic',worker:horse,judgment:choice.judgment}:
          {reason:'coordinator',explicit:true,judgment:choice.judgment,fallback:'horse-unavailable'}
      }
      delete j.routeTurns
      delete j.voiceReply
      if(!matches(j,t))return cancel(j,log)
      preferLocal=!!(choice.local&&lead?.id&&t.target==='auto'&&!onlyLocal&&!historyRequest(j.query)&&(!choice.target||choice.target.key==='local/'+lead.id))
      if(preferLocal&&choice.target?.key==='local/'+lead.id)j.phone.localSession=choice.target.key
      linkedWork=preferLocal?choice.context:undefined
      j.handled={reason:choice.reason,prior:choice.id,ms:Date.now()-started,actor:choice.target?.row.name||(preferLocal?localAgentName(lead.id,lead.name):choice.worker?.actor),recipient:choice.recipient,agentCount:choice.judgment?.agentCount,
        contextTurns:choice.judgment?.contextTurns,fallback:choice.fallback,routingTiming:choice.judgment?.routingTiming,
        recipientVote:choice.judgment?.recipient,recipientIntent:choice.judgment?.recipientIntent,exchangeVote:choice.judgment?.exchange,continuation:choice.judgment?.continuation,
        match:choice.judgment?.reference?choice.judgment.continuation:choice.judgment?.match,
        score:choice.judgment?.reference?choice.judgment.exchange?.p:choice.judgment?.subject?.p,error:choice.error}
      log.push({via:'handler',...j.handled})
      if(j.phone.jev&&t.target!=='local'&&!onlyLocal&&!j.phone.photo&&!choice.local&&!choice.target?.row.localOnly&&mobile.measure)void mobile.measure(j.phone.message,j.query,choice.judgment,j.handled,t.device).catch(()=>{})
      if(choice.quickMedia){
        if(!choice.quickRemainder)return quickReply(j,t,choice.quickMedia,log)
        if(!await quickThenAgent(j,t,choice,log))return hibernateBlocked()?hibernateCancel(j,log):cancel(j,log)
        if(hibernateBlocked())return hibernateCancel(j,log)
      }
      if(choice.recipients?.length)return routeMultiple(j,t,choice.recipients,log)
      if(choice.noDispatch){
        j.status='completed';j.stage=choice.clarify?'Clarification needed before selecting a chat agent':'No agent contacted';save(j,log)
        if(choice.clarify&&matches(j,t))await mobile.send({author:'system',reply:t.source,body:'I could not safely identify whether you want an agent to receive this. No agent was contacted. Please clarify.'},'route-clarify.'+j.id,t.device)
        return {id:j.id,decision:choice.clarify?'clarify':'no-contact'}
      }
      if(choice.unavailable)return unavailable()
      if(choice.target&&!preferLocal){
        const target=choice.target
        const {name,host,role}=target.row
        if(['image','speech'].includes(target.kind)){
          // Tools have no conversation. Keep the selected profile on the
          // coordinator's assignment, without triggering a render on a mention.
          j.phone.requestedAgent={key:target.key,name,host,role}
          return sendToDesktop(j,t,log)
        }
        if(!queueRecipient||j.phone.photo&&target.kind!=='pi'||j.desktopScope||j.reviewOwner)return unavailable()
        let job
        try{
          atomic(()=>{
            job=queueRecipient(j,target)
            save(job,log)
          })
        }catch{return unavailable()}
        announceRoute(job,t,name) // committed recipient, not a delivery receipt
        if(job.type==='agent')setImmediate(()=>{void runRecipient(job.id).catch(()=>{})})
        else if(job.desktop?.apiAgent)setImmediate(()=>{void mobile.runPi(job.id).catch(()=>{})})
        return {id:job.id,decision:'direct',actor:name}
      }
      if(choice.explicit)return sendToDesktop(j,t,log)
      if(choice.worker&&!handler.checkOwner(choice,j))return choice.recipient?unavailable():sendToDesktop(j,t,log)
      if(choice.worker){
        j.type='controller';j.status='needs_controller';j.stage='Routing directly to '+choice.worker.actor
        j.desktop={state:'sending',role:'worker',actor:choice.worker.actor}
        save(j,log)
        // Named/explicit selected recipients cannot silently fall back. Once
        // this exact routing choice is saved, announce before native preflight.
        // A topical candidate without a fixed recipient may still fall back.
        if(j.phone.agentKey||choice.recipient)announceRoute(j,t,workerName(choice.worker))
        const note=['jev-recent','quoted-turn','voice-reply'].includes(choice.reason)?'Follow-up to '+choice.id+'. Keep both message IDs and answer the current request. Do not reopen finished work.':choice.id?'Continue the existing request '+choice.id+'. This is a separate follow-up. Preserve both IDs.':'Direct assignment from the paired handler.'
        try{
          const result=await handoffs.resume(j.id,choice.worker,()=>!hibernateBlocked()&&handler.checkOwner(choice,j),note,actor=>announceRoute(j,t,actor))
          const latest=read(j.id)
          if(pending(latest)){
            latest.desktop.state='delivered'
            latest.desktop.threadId=latest.desktop.worker?.threadId
            latest.desktop.sentAt=Date.now()
            save(latest,[...log,{via:'worker',decision:'direct',actor:choice.worker.actor}])
          }
          return {id:j.id,decision:'direct',actor:result.actor}
        }catch(e){
          const latest=read(j.id)
          if(!pending(latest))return {id:j.id,decision:latest.status}
          if(e.attempted||latest.desktop.worker?.state==='uncertain'){
            latest.desktop.state='unconfirmed';save(latest,log)
            return {id:j.id,decision:'unconfirmed'}
          }
          if(j.phone.agentKey||choice.recipient){j.desktop=latest.desktop;return unavailable()}
          log.push({via:'handler',decision:'unavailable'})
          return sendToDesktop(latest,t,log)
        }
      }
    }
    if(j.phone.agentKey)return unavailable()
    if(t.target==='cloud'&&!onlyLocal)return sendToDesktop(j,t,log)
    if(t.target==='auto'&&!onlyLocal&&!preferLocal&&!recovering){
      const reply=replyTarget(j,t,roster)
      if(reply?.coordinator)return sendToDesktop(j,t,log)
      const delivered=!reply?.local&&await enqueue.active?.(submit=>sendToDesktop(j,t,log,submit))
      if(delivered)return delivered
      if(!matches(j,t))return cancel(j,log)
    }
    if(j.phone.photo&&!onlyLocal)return sendToDesktop(j,t,log)
    const label=lead?localAgentName(lead.id,lead.name):'Local'
    const agentKey=lead?'local/'+lead.id:undefined
    j.persistence={version:1,...j.persistence,localRoute:true}
    j.stage=recovering?'Resuming interrupted local work':label+' · Choosing how to respond';j.status='running';j.model=lead?.id;write(j)
    // A tentative local route can still request a desktop handoff; do not announce yet.
    void mobile.activity(recovering?j.stage:'Checking the request',t.source,'working',label,Date.now(),false,agentKey).catch(()=>{})
    const started=Date.now()
    let chosen
    try{
      if(j.phone.photo)throw Error('Local models cannot read photos.')
      const nearby=j.phone.recent||[]
      const saved=agentKey&&j.phone.localSession===agentKey?localHistory({device:t.device,model:lead.id,exclude:j.id}):[]
      const recent=[...saved.filter(turn=>!nearby.some(m=>m.id===turn.id)),...nearby]
      const currentWork=continuity?.snapshot({device:t.device,exclude:j.id})
      const intent=!j.phone.reply&&statusIntent(j.query)
      if(intent&&currentWork)chosen={wake:false,answer:formatStatus(currentWork,intent),system:true}
      else {
        if(!lead)throw Error('No local lead available.')
        const checkpoint=board=>{
          if(!matches(j,t)||ticket(t.job)?.phase!=='working')throw Error('Phone request is no longer active.')
          if(board.step>(j.persistence.board?.step||0))j.persistence.attempts=0
          j.persistence.board=structuredClone(board)
          j.stage=label+' · Local team step '+board.step
          write(j,false)
        }
        const capabilities={...await localContext?.(j.query),linkedWork}
        chosen=await route({coreMemory:core(),query:j.query,dictated:j.phone.dictated,quote:j.phone.quote,reply:j.phone.reply,recent,historySummary:j.phone.conversationSummary,capabilities,reviewOwner:j.reviewOwner,desktopScope:j.desktopScope,currentWork,resume:j.persistence.board,checkpoint,
          progress:(summary,phase='working')=>{if(matches(j,t))void mobile.activity(summary,t.source,phase,label,Date.now(),false,agentKey).catch(()=>{})}})
      }
      if(chosen?.delegate||(chosen?.team&&chosen.wake))throw Error('Unfinished local delegation.')
      if(chosen?.assist&&!onlyLocal&&j.reviewOwner){
        // Preserve the phone text verbatim. Scope the handoff independently of model output.
        j.reviewOwner??=lead?.id||'local-heavy'
        j.reviewRoot??=t.source
        j.desktopScope=reviewSupport
      }else if(chosen?.wake===true&&(onlyLocal||j.reviewOwner)){
        chosen=!j.reviewOwner?{wake:false,answer:'This request needs a desktop tool. No change was made by local chat.'}:{wake:false,answer:'This review stays with '+label+'. Phone chat cannot open the checkout. I need source excerpts here or a local workspace task with the files.'}
      }
      if(chosen?.wake!==true&&!(chosen?.wake===false&&chosen.answer?.trim()))throw Error('No local decision.')
    }catch{
      if(!matches(j,t))return cancel(j,log)
      j.type='local';j.status='failed';j.stage='Local routing or delegation failed. No desktop wake.'
      save(j,log)
      void mobile.activity(j.stage,t.source,'blocked','PC').catch(()=>{})
      return {id:j.id,decision:'failed'}
    }
    if(hibernateBlocked())return hibernateCancel(j,log)
    if(!matches(j,t))return cancel(j,log)
    const responder=chosen.system?'system':lead.id
    if(recovering&&chosen.wake){
      chosen={wake:false,answer:'The interrupted request needs desktop help. Send it to Cloud to continue.'}
    }
    log.push({model:responder,ms:Date.now()-started,decision:chosen.team?'delegate':chosen.assist?'assist':chosen.wake?'wake':'reply',recovered:recovering||undefined})
    delete j.persistence.board
    if(chosen.wake)return sendToDesktop(j,t,log)
    j.status='answered';j.stage='Answered';j.model=responder;j.result=j.answer=chosen.answer;j.stats={turns:log}
    save(j,log)
    if(preferLocal&&lead&&!recovering&&!chosen.system)announceRoute(j,t,label)
    const sent=await mobile.send({author:responder,body:j.answer,reply:j.phone.message,...(chosen.system?{}:{agentKey,agentLabel:label})},'session.'+j.id,t.device)
    void mobile.activity('',t.source,'idle',label,Date.now(),false,agentKey).catch(()=>{})
    j.phone.sent=sent.id;write(j,false)
    return {id:j.id,decision:'reply'}
  }
  let work=Promise.resolve()
  function wake(...args){
    if(args.length)throw Error('Wake signals never take arguments.')
    const next=work.then(()=>check());work=next.catch(()=>{});return next
  }
  function resumeLocal(j){
    const t=ticket(j.id)
    if(!t||t.phase!=='paused'||j.status!=='paused'||!j.persistence?.localRoute||j.type!=='cloud'||
       j.desktop||j.phone?.sent||j.answer||!matches(j,t))throw Error('No interrupted paired local turn to resume.')
    atomic(()=>{
      if(!change("UPDATE cloud_tickets SET phase='ready' WHERE job=? AND phase='paused'",j.id).changes)
        throw Error('This request already changed.')
      delete j.persistence.hold
      j.persistence.attempts=0
      j.status='waiting_for_wake';j.stage='Resuming the local phone turn';write(j)
    })
    const next=work.then(()=>check(j.id));work=next.catch(()=>{})
  }
  // Reclaim only pre-dispatch or local inference. The durable 'sending'
  // transition precedes every desktop call, including an uncertain delivery.
  async function restore(){
    if(hibernateBlocked())return;
    onReconnect?.(mobile.currentDevice?.())
    if(enqueue.turnStatus&&mobile.currentDevice?.()){
      const jobs=db.prepare("SELECT data FROM jobs WHERE json_extract(data,'$.status')='needs_controller' AND json_extract(data,'$.phone.device')=? ORDER BY modified DESC").all(mobile.currentDevice()).map(row=>JSON.parse(row.data))
      void turns.restore(jobs).catch(()=>{})
    }
    reconnectUnsent()
    // A crash after starting an explicit media command may have applied it.
    // Report the uncertain result; never replay the physical operation.
    const interrupted=db.prepare("SELECT * FROM cloud_tickets WHERE phase='running'").all()
    for(const t of interrupted){const j=read(t.job);if(!['applying','forwarding'].includes(j.quickMedia?.state)||!matches(j,t))continue
      const wasForwarding=j.quickMedia.state==='forwarding',hasRemainder=!!j.quickMedia.remainder;
      j.quickMedia.state='uncertain';j.status='answered';j.stage='Media control unconfirmed';j.model='system';j.result=j.answer=(wasForwarding?j.quickMedia.result:'Rain could not confirm that control. I did not retry.')+(hasRemainder?' The remaining agent request was interrupted before handoff. Please resend only that part.':'');save(j,[{via:'quick-media',ok:false}]);
      try{const sent=await mobile.send({author:'system',body:j.answer,reply:t.source},'session.'+j.id,t.device);j.phone.sent=sent.id;write(j,false)}catch{}
    }
    const unsent=db.prepare("SELECT * FROM cloud_tickets WHERE phase IN ('ready','working') AND log='[]' ORDER BY created,rowid").all()
    for(const t of unsent){
      const j=read(t.job)
      if(j.type!=='cloud'||!matches(j,t)||j.phone.sent||j.desktop||j.issue||j.answer)continue
      if(t.phase==='working'){
        const local=j.status==='running'&&j.persistence?.localRoute&&t.target!=='cloud'&&!j.phone.photo
        if(!local&&j.status!=='waiting_for_wake')continue
        if(local&&(!continuity?.enabled()||(j.persistence.attempts||0)>=2)){
          j.status='paused';j.persistence.hold='Local phone work interrupted. Check before resuming.';j.stage=j.persistence.hold
          save(j,[])
          void mobile.activity(j.stage,t.source,'blocked','PC').catch(()=>{})
          continue
        }
        const restored=atomic(()=>{
          if(!change("UPDATE cloud_tickets SET phase='ready' WHERE job=? AND phase='working'",j.id).changes)return false
          if(local)j.persistence.attempts=(j.persistence.attempts||0)+1
          j.status='waiting_for_wake';write(j);return true
        })
        if(!restored)continue
      }
      if(j.status==='waiting_for_wake')await check(j.id)
    }
  }
  function reconnect(){
    const next=work.then(restore,restore);work=next.catch(()=>{});return next
  }
  const turns=turnActivity({mobile,pending,read,probe:enqueue.turnStatus})
  if(enqueue.turnStatus)setInterval(()=>void turns.refresh().catch(()=>{}),22000).unref()
  const handoffs=createHandoffs({db,mobile,read,write,pending,pool:enqueue.pool,turns,apiAgents:mobile,multiPulse:(job,phase)=>{
    if(!job.routeParent)return
    const parent=read(job.routeParent),recipient=parent.recipients?.find(item=>item.job===job.id)
    if(recipient){
      recipient.status=phase==='accepted'?'acknowledged':phase==='handoffFailed'?'failed':phase
      write(parent)
      reconcileMultiple(parent)
      multiplePulse(parent,recipient,recipient.status)
    }
  }})
  const handler=handlerEnabled?phoneHandler({db,mobile,read,write,pool:enqueue.pool,models,inventory,allowed:pending,check:handoffs.workerWrite,visible:turns.visible,assess}):null
  // Only the local intake supplies the stored ID. A long local turn must
  // not hold up an independent desktop delivery.
  const intake=id=>handler&&ticket(id)?.target!=='local'?check(id):wake()
  return {authorize,wake,intake,wrapUp:enqueue.wrapUp,nativeAnswer:enqueue.nativeAnswer,turnStatus:enqueue.turnStatus,appTool:enqueue.appTool,pending,acknowledge,dismiss,finish,resumeLocal,restore:reconnect,reconnectUnsent,diagnose:enqueue.diagnose,handoffs,turns,handler,pool:enqueue.pool}
}
