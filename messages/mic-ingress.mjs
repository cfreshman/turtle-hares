// Direct and legacy authenticated live packets use the same ordered frame path.
// Never start a newer recording from an out-of-order noninitial frame, replay
// an older session, or advance the decoder across a missing frame.
const valid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
const maxEncoded=25607000
export function orderedMicIngress(deliver){
 let active=null,newestStart=0
 const pending=new Map(),retired=new Set()
 function record(id){return {id,next:0,started:false,complete:false,frames:new Map(),encoded:0,first:performance.now(),direct:0,pull:0,duplicates:0,maxBuffered:0}}
 function prune(){
  const now=performance.now()
  for(const [id,r] of pending)if(r!==active&&now-r.first>30000)pending.delete(id)
 }
 function receive(msg,seq,direct=false){
  if(msg?.kind!=='mic'||!valid(msg.session)||!Number.isInteger(msg.part)||msg.part<0||msg.part>3001||!Number.isSafeInteger(seq)||seq<=0)return false
  const done=msg.done===true
  if(!done&&(typeof msg.samples!=='string'||!msg.samples.length||msg.samples.length>22500))return false
  prune()
  let r=pending.get(msg.session)
  if(!r){
    if(seq<=newestStart||retired.has(msg.session))return false
    if(pending.size>=3){
      if(msg.part!==0)return false
      for(const [id,prior] of pending)if(prior!==active){pending.delete(id);break}
    }
    r=record(msg.session);pending.set(msg.session,r)
  }
  if(r.complete||r.started&&r!==active||msg.part<r.next||r.frames.has(msg.part)){r.duplicates++;return false}
  if(r!==active&&seq<=newestStart){pending.delete(r.id);return false}
  const size=done?0:msg.samples.length
  if(r.encoded+size>maxEncoded)return false
  r.frames.set(msg.part,{msg,seq,size});r.encoded+=size
  if(direct)r.direct++;else r.pull++
  r.maxBuffered=Math.max(r.maxBuffered,r.frames.size)
  if(!r.started&&msg.part===0){
    if(done||seq<=newestStart){pending.delete(r.id);return false}
    newestStart=seq
    if(active&&active!==r){active.complete=true;active.frames.clear();pending.delete(active.id);retired.add(active.id);if(retired.size>32)retired.delete(retired.values().next().value)}
    active=r;r.started=true
  }
  if(r!==active)return true
  while(r.frames.has(r.next)&&!r.complete){
    const item=r.frames.get(r.next);r.frames.delete(r.next);r.encoded-=item.size
    deliver(item.msg)
    if(item.msg.done===true){r.complete=true;r.frames.clear();r.encoded=0;break}
    r.next++
  }
  return true
 }
 function stats(id){const r=pending.get(id);return r?{directIngressFrames:r.direct,pullIngressFrames:r.pull,duplicateIngressFrames:r.duplicates,maxBufferedIngressFrames:r.maxBuffered}:{}}
 function clear(){pending.clear();retired.clear();active=null;newestStart=0}
 return {receive,stats,clear}
}
