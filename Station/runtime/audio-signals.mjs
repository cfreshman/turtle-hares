import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
// Reconcile both independent numeric telemetry clocks without letting a stale
// microphone end overwrite the newest wake. A normal phase completion provides
// a fallback when a 250ms microphone sample misses the exact transition.
export function wakeTimeline(previous,next,now,mic){
 let {phase,phaseAt,lastWake,endedAt}=previous
 const time=v=>Number.isFinite(v)&&v>0&&v<=now+1000?v:0
 const wake=time(mic?.wakeAt),end=time(mic?.endedAt)
 if(next!==phase){
  phaseAt=now
  if(next==='listening'){
   const observed=mic?.recording&&wake>endedAt&&now-wake<2000?wake:now
   lastWake=Math.max(lastWake,observed);endedAt=0
  }else if(phase==='listening'&&['ready','transcribing'].includes(next)&&lastWake>0){
   endedAt=Math.max(lastWake,now)
  }
  phase=next
 }
 // The microphone may observe both edges between two phase samples. Keep the
 // actual timestamps when available, but do not resurrect a previous session.
 if(wake>lastWake){lastWake=wake;endedAt=0}
 if(mic&&!mic.recording&&end>=lastWake&&end>=wake&&end>0&&end<=mic.at+1000)endedAt=end
 if(endedAt<lastWake)endedAt=0
 return {phase,phaseAt,lastWake,endedAt}
}
export function audioSignals(local,timers){
 const points=[],limit=180,windowMs=45000;
 let timeline={phase:'unavailable',phaseAt:0,lastWake:0,endedAt:0},lastMetric=0,talk={state:'unavailable',at:0},running=false;
 const num=x=>Number.isFinite(x)&&x>=0;
 async function sample(){
   if(running)return;running=true;
   try{
    const now=Date.now();
    let p=null;try{p=JSON.parse(await readFile(join(local,'jarvis-status.json'),'utf8'))}catch{}
    const next=p&&num(p.at)&&Math.abs(now-p.at)<15000&&['ready','listening','transcribing','starting','error','off','busy'].includes(p.phase)?p.phase:'unavailable';
    let q=null;try{q=JSON.parse(await readFile(join(local,'jarvis-mic-level.json'),'utf8'))}catch{}
    const valid=q&&num(q.at)&&Math.abs(q.at-now)<1800&&num(q.rms)&&q.rms<=32768&&typeof q.recording==='boolean'&&num(q.wakeAt)&&num(q.endedAt)&&!['unavailable','off','error'].includes(next)
    timeline=wakeTimeline(timeline,next,now,valid?q:null)
    if(valid&&q.at!==lastMetric){lastMetric=q.at;points.push({at:q.at,rms:q.rms,recording:q.recording})}
    while(points.length&&(points.length>limit||now-points[0].at>windowMs))points.shift();
   }finally{running=false}
 }
 async function receipt(){
   try{const d=await timers({op:'list'}),now=Date.now();const l=(Array.isArray(d.timers)?d.timers:[]).filter(x=>x.kind==='speak'&&['pending','firing','fired','failed','uncertain'].includes(x.status));const active=l.find(x=>x.status==='firing'||x.status==='pending'),latest=l.filter(x=>num(x.finishedAt)&&x.finishedAt>0).sort((a,b)=>b.finishedAt-a.finishedAt)[0];talk={state:active?(active.status==='firing'?'in_progress':'queued'):latest?(latest.status==='fired'?'delivered':latest.status):'idle',at:now,startedAt:num(active?.startedAt)?active.startedAt:0,finishedAt:num(latest?.finishedAt)?latest.finishedAt:0}}catch{talk={state:'unavailable',at:0}}
 }
 sample();setInterval(sample,250).unref();receipt();setInterval(receipt,5000).unref();
 return ()=>({at:Date.now(),...timeline,metricFresh:Date.now()-lastMetric<1800,points:[...points],talk:{...talk}});
}
