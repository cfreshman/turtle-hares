import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
export function audioSignals(local,timers){
 const points=[],limit=180,windowMs=45000;
 let phase='unavailable',phaseAt=0,lastWake=0,endedAt=0,lastMetric=0,talk={state:'unavailable',at:0},lastRead=0,running=false;
 const num=x=>Number.isFinite(x)&&x>=0;
 async function sample(){
   if(running)return;running=true;
   try{
    const now=Date.now();
    let p=null;try{p=JSON.parse(await readFile(join(local,'jarvis-status.json'),'utf8'))}catch{}
    const next=p&&num(p.at)&&Math.abs(now-p.at)<15000&&['ready','listening','transcribing','starting','error','off','busy'].includes(p.phase)?p.phase:'unavailable';
    if(next!==phase){phaseAt=now;if(next==='listening')lastWake=now;if(phase==='listening'&&next!=='listening')endedAt=now;phase=next}
    let q=null;try{q=JSON.parse(await readFile(join(local,'jarvis-mic-level.json'),'utf8'))}catch{}
    if(q&&num(q.at)&&Math.abs(q.at-now)<1800&&num(q.rms)&&q.rms<=32768&&typeof q.recording==='boolean'&&num(q.wakeAt)&&num(q.endedAt)&&phase!=='unavailable'&&phase!=='off'&&phase!=='error'){
       if(q.at!==lastMetric){lastMetric=q.at;points.push({at:q.at,rms:q.rms,recording:q.recording});if(q.wakeAt)lastWake=q.wakeAt;if(q.endedAt)endedAt=q.endedAt}
    }
    while(points.length&&(points.length>limit||now-points[0].at>windowMs))points.shift();
   }finally{running=false}
 }
 async function receipt(){
   try{const d=await timers({op:'list'}),now=Date.now();const l=(Array.isArray(d.timers)?d.timers:[]).filter(x=>x.kind==='speak'&&['pending','firing','fired','failed','uncertain'].includes(x.status));const active=l.find(x=>x.status==='firing'||x.status==='pending'),latest=l.filter(x=>num(x.finishedAt)&&x.finishedAt>0).sort((a,b)=>b.finishedAt-a.finishedAt)[0];talk={state:active?(active.status==='firing'?'in_progress':'queued'):latest?(latest.status==='fired'?'delivered':latest.status):'idle',at:now,startedAt:num(active?.startedAt)?active.startedAt:0,finishedAt:num(latest?.finishedAt)?latest.finishedAt:0}}catch{talk={state:'unavailable',at:0}}
 }
 sample();setInterval(sample,250).unref();receipt();setInterval(receipt,5000).unref();
 return ()=>({at:Date.now(),phase,phaseAt,lastWake,endedAt,metricFresh:Date.now()-lastMetric<1800,points:[...points],talk:{...talk}});
}
