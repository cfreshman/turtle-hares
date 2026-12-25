import {monitorEventLoopDelay} from 'node:perf_hooks'
import {nemotron} from './pc-nemotron.mjs'
const valid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
const maxBytes=19200000,decoderBurst=64000
// Numeric failure codes: 0 intact, 1 gap, 2 decoder, 3 expired, 4 replaced,
// 5 malformed/bound, 6 size mismatch, 7 no stream, 8 final rejected.
const number=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:undefined
export function micClientStats(stats){
 if(!stats||typeof stats!=='object')return undefined
 return {release:typeof stats.release==='string'&&/^\d{4}\.\d{2}\.\d{2}\.\d{1,5}$/.test(stats.release)?stats.release:undefined,frames:number(stats.frames,3002),sent:number(stats.sent,3002),bytes:number(stats.bytes,maxBytes),backlog:number(stats.backlog,3002),transportFailures:number(stats.transportFailures,6004),failure:number(stats.failure,9),finalSent:stats.finalSent===true}
}
// Remote decoder supplies numeric monotonic timings only. Missing/invalid timings
// do not affect result acceptance or the local fallback.
const validTiming=(n,max=15000)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max
function measureNative(result,elapsed,r){
 const {nativeWallMs:wall,nativeCpuMs:cpu,nativeAcceptMs:accept,nativeDecodeMs:decode,nativeResultMs:read}=result
 if(!validTiming(wall)||!validTiming(cpu,60000)||![accept,decode,read].every(x=>validTiming(x))||wall>elapsed+20||accept+decode+read>wall+5)return
 const t=r.native
 t.pushes++;t.wall+=wall;t.cpu+=cpu;t.accept+=accept;t.decode+=decode;t.result+=read;t.overhead+=Math.max(0,elapsed-wall)
 t.maxWall=Math.max(t.maxWall,wall);t.maxOverhead=Math.max(t.maxOverhead,Math.max(0,elapsed-wall))
 const {ipcQueueMs:q,ipcReadyMs:ready,ipcReplyMs:reply}=result
 if([q,ready,reply].every(x=>validTiming(x))){t.ipcPushes++;t.ipcQueue+=q;t.ipcReady+=ready;t.ipcReply+=reply;t.ipcReplyMax=Math.max(t.ipcReplyMax,reply)}
}
export function liveSpeech(post,{service=nemotron}={}){
 let active=null,expiry,queued=null,busy=false,last=null
 const diag=r=>({reason:r.reason||0,receivedBytes:r.bytes,frames:r.next,pendingFrames:r.pending,maxPendingFrames:r.maxPending,done:r.done,client:r.client,eventLoopMaxMs:Math.round(r.lag.max/1e6),eventLoopP95Ms:Math.round(r.lag.percentile(95)/1e6),firstFrameToLastFrameMs:r.lastFrameMs,...(r.native.ipcPushes?{ipcMeasuredPushes:r.native.ipcPushes,ipcQueueTotalMs:Math.round(r.native.ipcQueue),ipcReadyTotalMs:Math.round(r.native.ipcReady),ipcReplyTotalMs:Math.round(r.native.ipcReply),ipcReplyMaxMs:Math.round(r.native.ipcReplyMax)}:{}),decoderPushes:r.decoderPushes,decoderPushTotalMs:Math.round(r.decoderPushTotalMs),decoderPushMaxMs:Math.round(r.decoderPushMaxMs),firstPushMs:r.firstPushMs,firstPreviewMs:r.firstPreviewMs,firstPreviewPostMs:r.firstPreviewPostMs,previewPosts:r.previewPosts,previewPostFailures:r.previewPostFailures,...(r.native.pushes?{nativeMeasuredPushes:r.native.pushes,nativeWallTotalMs:Math.round(r.native.wall),nativeCpuTotalMs:Math.round(r.native.cpu),nativeAcceptTotalMs:Math.round(r.native.accept),nativeDecodeTotalMs:Math.round(r.native.decode),nativeResultTotalMs:Math.round(r.native.result),transportOverheadTotalMs:Math.round(r.native.overhead),nativeWallMaxMs:Math.round(r.native.maxWall),transportOverheadMaxMs:Math.round(r.native.maxOverhead)}:{})})
 function remember(r){r.lag.disable();last={id:r.id,diagnostics:diag(r)}}
 function clear(session,reason=4){
  if(session&&session!==active?.id)return
  clearTimeout(expiry);queued=null
  const old=active;active=null
  if(old){if(!old.completed){old.failed=true;old.reason=old.reason||reason;wipeQueue(old);void old.stream?.cancel().catch(()=>{})}remember(old)}
 }
 function close(){clear();service.close()}
 async function pump(){
  if(!queued||busy)return
  const update=queued;queued=null;busy=true
  const r=active?.id===update.session?active:null
  try{if(r){await post(update);if(update.kind==='preview'&&!update.final){r.previewPosts++;r.firstPreviewPostMs??=Math.round(performance.now()-r.started)}}}catch{if(r&&update.kind==='preview'&&!update.final)r.previewPostFailures++}
  finally{busy=false;if(queued)void pump()}
 }
 // Interim UI updates are expendable. Never place a full-stream receipt or
 // authoritative verified final behind an unfinished preview network post.
 function postCritical(r,update){
  if(active!==r||r.failed)return
  void Promise.resolve().then(()=>{if(active===r&&!r.failed)return post(update)}).catch(()=>{})
 }
 function wipeQueue(r){for(const chunk of r.queue){chunk.pcm.fill(0);r.pending--}r.queue=[]}
 function fail(r,reason){if(r.failed)return;r.failed=true;r.reason=reason;wipeQueue(r);remember(r);void r.stream?.cancel().catch(()=>{})}
 function drain(r){
  if(r.draining)return r.draining
  r.draining=(async()=>{
   while(r.queue.length&&!r.failed&&active===r){
    const members=[];let bytes=0
    while(r.queue.length&&bytes+r.queue[0].pcm.length<=decoderBurst){const item=r.queue.shift();members.push(item);bytes+=item.pcm.length}
    const pcm=Buffer.concat(members.map(x=>x.pcm),bytes),part=members.at(-1).part
    const pushStarted=performance.now()
    try{const result=await r.stream.push(pcm)
      const elapsed=performance.now()-pushStarted;r.decoderPushes++;r.decoderPushTotalMs+=elapsed;r.decoderPushMaxMs=Math.max(r.decoderPushMaxMs,elapsed);r.firstPushMs??=Math.round(elapsed);measureNative(result,elapsed,r)
      if(active===r&&!r.done&&result.text&&result.text!==r.previous){r.firstPreviewMs??=Math.round(performance.now()-r.started);r.previous=result.text;queued={kind:'preview',session:r.id,part,body:result.text.slice(0,5200)};void pump()}
    }finally{pcm.fill(0);for(const item of members){item.pcm.fill(0);r.pending--}}
   }
   if(r.failed||active!==r)wipeQueue(r)
  })().catch(()=>fail(r,2)).finally(()=>{r.draining=null;if(r.queue.length&&!r.failed&&active===r)void drain(r)})
  return r.draining
 }
 function complete(r){
  if(r.done)return
  r.done=true;clearTimeout(expiry)
  const started=Date.now(),pendingFrames=r.pending
  let timing,externalQueueMs=0
  queued=null
  if(!r.failed)postCritical(r,{kind:'micFinalizing',session:r.id,part:r.next,bytes:r.bytes,body:'Speech finalizing'})
  // Drain the bounded, ordered receiver buffer one frame at a time before finalizing.
  r.result=(async()=>{while(r.draining||r.queue.length){await drain(r)}externalQueueMs=Date.now()-started;if(r.failed)return null;return r.stream.finish(r.bytes,t=>{timing=t})})().then(body=>{
    if(!body){if(!r.failed)fail(r,8);return null}
    r.completed=true;r.metrics={finalMs:Date.now()-started,pendingFrames,queueMs:externalQueueMs+(timing?.queueMs||0),decoderMs:timing?.decoderMs,audioMs:Math.round(r.bytes/32)}
    remember(r)
    if(active===r){postCritical(r,{kind:'preview',session:r.id,part:r.next,body:body.slice(0,5200),final:true,complete:body.length<=5200,bytes:r.bytes,...r.metrics});expiry=setTimeout(()=>clear(r.id),60000);expiry.unref?.()}
    return body
  }).catch(()=>{fail(r,8);return null})
 }
 function receive(m){
  if(!m||m.kind!=='mic'||!valid(m.session)||!Number.isInteger(m.part)||m.part<0||m.part>3001)return
  if(m.done){if(active?.id===m.session){active.client=micClientStats(m.stats);if(m.part!==active.next)fail(active,1);complete(active)}return}
  if(typeof m.samples!=='string'||m.samples.length>22500){if(active?.id===m.session)fail(active,5);return}
  let pcm;try{pcm=Buffer.from(m.samples,'base64url')}catch{return}
  if(!pcm.length||pcm.length%2||pcm.length>15500){pcm.fill(0);if(active?.id===m.session)fail(active,5);return}
  if(active?.id!==m.session){clear();active={id:m.session,next:0,bytes:0,pending:0,maxPending:0,done:false,failed:false,completed:false,queue:[],draining:null,started:performance.now(),lag:monitorEventLoopDelay({resolution:20}),decoderPushes:0,decoderPushTotalMs:0,decoderPushMaxMs:0,previewPosts:0,previewPostFailures:0,native:{pushes:0,wall:0,cpu:0,accept:0,decode:0,result:0,overhead:0,maxWall:0,maxOverhead:0,ipcPushes:0,ipcQueue:0,ipcReady:0,ipcReply:0,ipcReplyMax:0},stream:service.open(m.session)};active.lag.enable()}
  const r=active
  if(r.done||r.failed||m.part<r.next){pcm.fill(0);return}
  if(m.part!==r.next){pcm.fill(0);fail(r,1);return}
  if(r.bytes+pcm.length>maxBytes){pcm.fill(0);fail(r,5);return}
  r.lastFrameMs=Math.round(performance.now()-r.started);r.next++;r.bytes+=pcm.length;r.pending++;r.maxPending=Math.max(r.maxPending,r.pending)
  clearTimeout(expiry);expiry=setTimeout(()=>clear(r.id,3),15000);expiry.unref?.()
  const part=m.part
  // PCM is already authenticated and contiguous. Buffer within the existing 10-minute
  // byte limit; never overwhelm the decoder's internal queue or drop accepted frames.
  r.queue.push({pcm,part});void drain(r)
 }
 async function final(session,bytes){
  const r=active
  if(!r||r.id!==session||r.failed)return null
  if(r.bytes!==bytes){fail(r,6);return null}
  complete(r)
  const result=await r.result
  return r.id===session&&r.bytes===bytes?result:null
 }
 function diagnostics(session,expected){
  const data=active?.id===session?diag(active):last?.id===session?last.diagnostics:null
  return {...(data||{reason:7}),expectedBytes:number(expected,maxBytes)}
 }
 return {receive,final,diagnostics,inFlight:()=>!!active&&!active.completed&&!active.failed,metrics:session=>active?.id===session?active.metrics:undefined,clear,close,warm:()=>{void service.warm().catch(()=>{})}}
}
