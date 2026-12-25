// Encrypted PC final preview may replace a redundant dictation upload only
// when the entire contiguous stream is confirmed. Audio is saved independently.
export function fastFinal(packet,item,row){
 if(!packet||!packet.ended||packet.missing||row?.from!=='pc'||item?.kind!=='preview'||item.final!==true||item.complete!==true||item.session!==packet.id||item.part!==packet.sequence-1||!Number.isSafeInteger(item.bytes)||item.bytes<6400||typeof item.body!=='string'||!item.body.trim()||item.body.length>5200)return null
 return {row,body:item.body,bytes:item.bytes}
}
export function verifiedFinal(final,byteLength){
 return final&&final.bytes===byteLength?final:null
}

// A receiver-authenticated receipt proves the full contiguous frame stream is
// already at the PC, not that a transcript is yet complete. Old peers simply
// don't emit this receipt and retain the previous 2.2-second fallback.
export function finalizingBytes(packet,item,row){
 if(!packet||!packet.ended||packet.missing||row?.from!=='pc'||item?.kind!=='micFinalizing'||item.session!==packet.id||item.part!==packet.sequence-1||!Number.isSafeInteger(item.bytes)||item.bytes<6400)return null
 return item.bytes
}
const waitFinal=(promise,ms)=>new Promise(resolve=>{const timer=setTimeout(()=>resolve(null),ms);promise.then(value=>{clearTimeout(timer);resolve(value)},()=>{clearTimeout(timer);resolve(null)})})
export async function waitVerifiedFinal(packet,byteLength,{initialMs=2200,drainMs=8500,transportMs=5000,receiptMs=1000}={}){
 if(!packet||packet.missing)return null
 const first=await waitFinal(packet.finalPromise,initialMs)
 const verified=packet.missing?null:verifiedFinal(first,byteLength)
 if(verified)return verified
 if(packet.missing)return null
 // If the ordered transport buffer is still draining, wait briefly for it
 // rather than discarding its already-transmitted audio at the old deadline.
 if(packet.finalizingBytes!==byteLength&&packet.backlog>0){
   const candidate=await waitFinal(Promise.race([packet.finalPromise,packet.chain.then(()=>null)]),transportMs)
   const match=packet.missing?null:verifiedFinal(candidate,byteLength);if(match)return match
   if(!packet.missing&&!packet.backlog){const received=await waitFinal(packet.finalPromise,receiptMs);const final=packet.missing?null:verifiedFinal(received,byteLength);if(final)return final}
 }
 if(packet.missing||packet.finalizingBytes!==byteLength)return null
 // Only a confirmed byte-identical stream gets bounded additional drain time.
 const later=await waitFinal(packet.finalPromise,drainMs)
 return packet.missing?null:verifiedFinal(later,byteLength)
}

// Numeric-only browser stream state; bounded by the original 10-minute PCM cap.
export function phoneMicStats(packet,release){
 if(!packet)return undefined
 return {release,frames:packet.sequence-(packet.ended?1:0),sent:packet.sentFrames||0,bytes:packet.frameBytes||0,backlog:packet.maxBacklog||0,transportFailures:packet.transportFailures||0,failure:packet.failureCode||0,finalSent:packet.finalSent===true}
}
export function queueMicFrame(packet,audio,done,tail,{encode,seal,send,isCurrent,release}){
 if(!packet||packet.ended)return
 if(done)packet.ended=true
 const part=packet.sequence++
 if(!done){const n=audio?.byteLength||0;if(!n||n%2||n>15500||(packet.frameBytes||0)+n>19200000){packet.missing=true;packet.failureCode=2;return}packet.frameBytes=(packet.frameBytes||0)+n}
 packet.backlog++;packet.maxBacklog=Math.max(packet.maxBacklog||0,packet.backlog)
 const writes=packet.inFlightWrites??=new Set()
 const valid=()=>!packet.missing&&(done||tail||isCurrent())
 const fail=()=>{packet.missing=true;packet.failureCode=1}
 const pending=(packet.enqueueChain||Promise.resolve()).then(async()=>{
   if(!valid())return
   // Six concurrent durable live writes leave room for the existing eight-request
   // socket limit. Seal/dispatch strictly in part order, but don't idle between ACKs.
   if(done)await Promise.all([...writes])
   else while(writes.size>=6)await Promise.race([...writes])
   if(!valid())return
   const msg={body:'Speech',session:packet.id,kind:'mic',part,done,samples:audio?encode(audio):''}
   if(done)msg.stats=phoneMicStats(packet,release)
   const env=await seal(msg)
   if(!valid())return
   const write=(async()=>{
     try{await send(env)}catch(error){
       packet.transportFailures=(packet.transportFailures||0)+1
       // Same sealed envelope/id on uncertain ACK; never regenerate the frame.
       if(error?.status>=400&&error.status<500&&error.status!==429)throw error
       if(!valid())return
       await send(env)
     }
     if(done)packet.finalSent=true;else packet.sentFrames=(packet.sentFrames||0)+1
   })().catch(fail)
   writes.add(write)
   write.finally(()=>writes.delete(write))
   return {write}
 }).catch(fail)
 packet.enqueueChain=pending.then(()=>undefined)
 const completion=pending.then(result=>result?.write).finally(()=>packet.backlog--)
 // Existing waitVerifiedFinal and finalizing logic await full durable frame
 // completions, while dispatch uses its separate ordered enqueue chain.
 packet.chain=Promise.all([packet.chain||Promise.resolve(),completion]).then(()=>undefined)
}
