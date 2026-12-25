import {randomUUID} from 'node:crypto'
import {freemem} from 'node:os'
import {similarity} from './novelty.mjs'
import {inspire} from './dream-runner.mjs'
import {dreamExpiry} from '../messages/public/dream-time.mjs'
import {collectFocus,validIdea} from './dream-context.mjs'
import {repetitive} from './dream-quality.mjs'
import {draftDream} from './dream-lead.mjs'
import {renderBackdrop} from './dream-channel.mjs'
export {repetitive,relatedScene} from './dream-quality.mjs'

// One job belongs to one pairing. User work preempts idle language work.
// The Mac independently yields its image slot to a foreground job.
export function dreamLoop({session,owner=session,free,runtime,recent,signals=()=>[],publish,
  save=async()=>{},load=async()=>null,current=async()=>null,now=Date.now,memory=freemem,
  text=inspire,compare=similarity,paint=renderBackdrop}){
 let device,record,timer,quiet=now()+3500,next=0,stopped=false,ready=false
 const work=new Map(),stats={attempts:0,painted:0,generated:0,discarded:0,interrupted:0,gate:'starting'}
 const gate=value=>{stats.gate=value}
 const valid=who=>!!who&&!stopped&&who===device&&owner()===who
 const running=()=>[...work.keys()]
 const state=()=>({last:record?.fingerprint,previous:record?.previous||[],current:record?.current,retryAt:record?.retryAt||0})
 function interrupt(all=false){
   quiet=now()+3500
   const waits=[]
   for(const [kind,job] of work)if(all||kind==='text'){
     job.ctrl.abort()
     waits.push(job.end)
   }
   return Promise.allSettled(waits)
 }
 function run(kind,ms,fn){
   const who=device,ctrl=new AbortController(),signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(ms)])
   const end=Promise.resolve().then(()=>fn(signal)).catch(e=>{
     if(who!==device||stopped)return
     if(ctrl.signal.aborted)stats.interrupted++
     else{
       const reason=signal.aborted?'timeout':e.phase==='cancelled'?'foreground work took priority':kind+' failed'
       stats.lastFailure={kind,at:now(),reason};gate(reason)
       next=now()+(kind==='art'?30000:90000)
       if(kind==='art'&&record?.current&&['cancelled','failed','expired','declined'].includes(e.phase)){
         record.current.order=undefined
         record.current.offered=false
         record.current.retries=(record.current.retries||0)+1
         void save(who,state()).catch(()=>{})
       }
     }
   }).finally(()=>work.delete(kind))
   work.set(kind,{ctrl,end})
   return end
 }
 async function sync(who){
   const [local,remote]=await Promise.all([load(who),current(who)])
   if(!valid(who))return
   record={previous:local?.previous||[],fingerprint:local?.last,retryAt:local?.retryAt||0,current:null}
   if(remote?.expires>now()){
     const saved=local?.current?.root===remote.root?local.current:null
     record.current={...saved,root:remote.root,at:remote.observed,expiresAt:remote.expires,painted:!!remote.image}
     stats.expiresAt=remote.expires
     if(remote.visible)stats[remote.image?'imageVisible':'textVisible']={at:remote.visible,release:remote.release}
   }else if(local?.current?.expiresAt>now()&&!local.current.published){
     record.current=local.current
   }
   ready=true
 }
 async function announce(who,entry,signal,image){
   if(!valid(who)||signal.aborted||entry.expiresAt<=now()||entry!==record.current)return false
   const ack=await publish(who,entry.idea,image,signal,entry.expiresInMinutes,entry)
   if(!valid(who)||signal.aborted||ack===false)return false
   entry.published=true
   if(image){entry.painted=true;stats.painted++;stats.paintedAt=now();delete entry.scene}
   await save(who,state())
   return true
 }
 function picture(who,entry){
   if(!entry.scene||entry.painted||entry.retries>=2)return gate('current')
   if(entry.expiresAt-now()<30000)return gate('expiring')
   const id=entry.order||randomUUID()
   entry.order=id
   stats.artStarted=now();stats.imageModel='Ming-Image 0.2 Design'
   return run('art',Math.min(entry.expiresAt-now(),900000),async signal=>{
     await save(who,state())
     if(!valid(who)||signal.aborted)return
     const image=await paint({device:who,scene:entry.scene,id,signal,existing:entry.offered===true,report:event=>{
       if(!valid(who))return
       stats.artPhase=event.phase
       if(['offered','running'].includes(event.phase)&&!entry.offered){
         entry.offered=true
         void save(who,state()).catch(()=>{})
       }
       if(event.phase==='verified')stats.renderMs=event.elapsedMs
     }})
     if(!image)throw Error('No picture')
     await announce(who,entry,signal,image)
   })
 }
 async function tick(){
   if(stopped)return
   const who=owner()
   if(device!==who){
     device=who;ready=false;record=null;next=0
     for(const key of ['imageVisible','textVisible','expiresAt','lastFailure','artPhase','renderMs'])delete stats[key]
     await interrupt(true)
     if(!who)return gate('no phone')
     quiet=now()
   }
   if(!who)return gate('no phone')
   if(work.size)return gate(work.has('art')?'painting':work.has('text')?'generating':'restoring')
   if(now()<next)return gate('retry pending')
   if(!ready){
     await run('restore',20000,()=>sync(who))
     if(!valid(who)||!ready)return
   }
   const currentEntry=record.current
   if(currentEntry?.expiresAt>now()){
     if(currentEntry.idea&&!currentEntry.published){
       await run('publish',20000,signal=>announce(who,currentEntry,signal))
       if(!currentEntry.published||!valid(who))return
     }
     return picture(who,currentEntry)
   }
   if(now()<quiet||now()<record.retryAt)return gate('quiet interval')
   if(!free()||session()!==who)return gate('local work first')
   const lead=runtime()
   if(!lead)return gate('no local lead')
   if(memory()<(lead.resident?160:1950)*1024**2)return gate('low memory')
   return run('text',720000,async signal=>{
     const focus=collectFocus(await recent(),signals())
     if(!valid(who)||signal.aborted||!free()||session()!==who)return
     if(!focus.turns.length){next=now()+45000;return gate('no work context')}
     if(record.fingerprint===focus.fingerprint&&record.current?.at&&now()-record.current.at<3600000){next=now()+60000;return gate('already considered')}
     stats.attempts++;stats.lastAttempt=now();stats.lead=lead.name;stats.recentTurns=focus.turns.length;gate('generating')
     const result=await draftDream({runtime:lead,focus,previous:record.previous,invoke:text,compare,signal,record:outcome=>{
       if(outcome.paraphrase)stats.paraphrases=(stats.paraphrases||0)+1
       else if(!outcome.grounded)stats.unrelatedScenes=(stats.unrelatedScenes||0)+1
     }})
     if(!valid(who)||signal.aborted||!free()||session()!==who)return
     if(!result||!validIdea(result.idea,result.scene)||repetitive(result.idea,record.previous)){
       stats.discarded++;record.retryAt=now()+300000
       await save(who,state());return gate('no original grounded idea')
     }
     const at=now(),expiresInMinutes=result.expiresInMinutes??60
     record.current={...result,root:randomUUID(),at,expiresAt:dreamExpiry(at,expiresInMinutes),expiresInMinutes,painted:false,published:false}
     record.fingerprint=focus.fingerprint
     record.previous=[...record.previous,result.idea].slice(-10)
     record.retryAt=0
     stats.generated++;stats.generationMs=at-stats.lastAttempt;stats.expiresAt=record.current.expiresAt
     await save(who,state())
     if(await announce(who,record.current,signal))gate('idea delivered')
   })
 }
 return {tick,interrupt:()=>interrupt(false),status:()=>({...stats,running:running()}),
   start(){if(!timer){timer=setInterval(()=>void tick().catch(()=>gate('checking again')),3500);timer.unref()}},
   stop(){stopped=true;clearInterval(timer);timer=null;return interrupt(true)}}
}
