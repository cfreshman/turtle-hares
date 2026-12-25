// The public-only Station projection is the single observer source. Store only
// its already-sanitized event text, sealed with the current owner's channel.
import {randomUUID} from 'node:crypto';
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const kinds=new Set(['output','status','tool']);
const phases=new Set(['running','completed','failed','cancelled','interrupted']);
export function publicPiActivity({db,clock=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS pi_public_runs(device TEXT NOT NULL,agent TEXT NOT NULL,run TEXT NOT NULL,started INTEGER NOT NULL,updated INTEGER NOT NULL,state TEXT NOT NULL,PRIMARY KEY(device,agent,run));CREATE TABLE IF NOT EXISTS pi_public_events(device TEXT NOT NULL,agent TEXT NOT NULL,run TEXT NOT NULL,seq INTEGER NOT NULL,box TEXT NOT NULL,PRIMARY KEY(device,agent,run,seq));CREATE INDEX IF NOT EXISTS pi_public_runs_recent ON pi_public_runs(device,agent,started DESC);`);
 db.prepare("UPDATE pi_public_runs SET state='interrupted' WHERE state='running'").run();
 const active=new Map(),key=(owner,agent)=>owner.device+'\0'+agent;
 const eventInsert=db.prepare('INSERT INTO pi_public_events VALUES(?,?,?,?,?)');
 const runInsert=db.prepare('INSERT INTO pi_public_runs VALUES(?,?,?,?,?,?)');
 const runUpdate=db.prepare('UPDATE pi_public_runs SET updated=?,state=? WHERE device=? AND agent=? AND run=?');
 function begin(owner,agent,isCurrent){
  if(!uuid(agent)||!owner?.keys||!isCurrent())return null;
  const run=randomUUID(),at=clock(),k=key(owner,agent);runInsert.run(owner.device,agent,run,at,at,'running');
  let events=[],seq=0,queue=Promise.resolve(),timer,done=false,state='running';
  function flush(){clearTimeout(timer);timer=null;if(!events.length)return queue;const batch=events;events=[];
   queue=queue.then(async()=>{if(!isCurrent())return;const sealed=[];for(const event of batch){if(!isCurrent())return;const box=await owner.keys.seal({kind:'agentPublicEvent',body:'Agent public activity',run,eventSeq:event.seq,event});sealed.push({event,box});}if(!isCurrent())return;
    db.exec('BEGIN IMMEDIATE');try{for(const {event,box}of sealed)eventInsert.run(owner.device,agent,run,event.seq,JSON.stringify(box));runUpdate.run(clock(),state,owner.device,agent,run);db.exec('COMMIT')}catch(error){db.exec('ROLLBACK');throw error}
   }).catch(()=>{});return queue;
  }
  function append(e){if(done||!isCurrent()||!kinds.has(e?.kind)||typeof e.text!=='string'||!e.text||!Number.isSafeInteger(e.at))return;
   // Match the Station chunk geometry, but keep all chunks. The client pages
   // sealed packets by bytes rather than silently losing older run content.
   for(let i=0;i<e.text.length;i+=240){events.push({seq:++seq,at:e.at,kind:e.kind,text:e.text.slice(i,i+240)});}
   if(!timer){timer=setTimeout(flush,250);timer.unref?.()}
  }
  async function finish(s){if(done)return;done=true;state=phases.has(s)?s:'failed';await flush();if(isCurrent())runUpdate.run(clock(),state,owner.device,agent,run);if(active.get(k)?.run===run)active.delete(k)}
  const handle={run,append,flush,finish};active.set(k,handle);return handle;
 }
 async function read(owner,agent,{run,after=0,previous=false,latest:followLatest=true}={},isCurrent){
  if(!uuid(agent)||!owner?.keys||!isCurrent()||run!==undefined&&!uuid(run)||!Number.isSafeInteger(after)||after<0||typeof previous!=='boolean')throw Error('Invalid public activity request');
  await active.get(key(owner,agent))?.flush();if(!isCurrent())throw Error('Pairing changed');
  const exact=db.prepare('SELECT run,started,updated,state FROM pi_public_runs WHERE device=? AND agent=? AND run=?');
  const latest=()=>db.prepare('SELECT run,started,updated,state FROM pi_public_runs WHERE device=? AND agent=? ORDER BY started DESC,rowid DESC LIMIT 1').get(owner.device,agent);
  let chosen=run&&!followLatest?exact.get(owner.device,agent,run):latest();
  if(previous&&run){chosen=exact.get(owner.device,agent,run);}
  if(previous&&chosen){chosen=db.prepare('SELECT run,started,updated,state FROM pi_public_runs WHERE device=? AND agent=? AND rowid<(SELECT rowid FROM pi_public_runs WHERE device=? AND agent=? AND run=?) ORDER BY rowid DESC LIMIT 1').get(owner.device,agent,owner.device,agent,chosen.run);after=0}
  if(!chosen)return {run:null,events:[],next:0,more:false,previous:false};
  if(!run||chosen.run!==run)after=0;
  const rows=db.prepare('SELECT seq,box FROM pi_public_events WHERE device=? AND agent=? AND run=? AND seq>? ORDER BY seq LIMIT 160').all(owner.device,agent,chosen.run,after);
  const events=[];let next=after,bytes=0;for(const row of rows){if(!isCurrent())throw Error('Pairing changed');const e=await owner.keys.open(JSON.parse(row.box));if(e.kind!=='agentPublicEvent'||e.run!==chosen.run||e.eventSeq!==row.seq||e.event?.seq!==row.seq||!kinds.has(e.event.kind)||typeof e.event.text!=='string')throw Error('Invalid activity receipt');const n=Buffer.byteLength(JSON.stringify(e.event),'utf8')+1;if(events.length&&bytes+n>17000)break;bytes+=n;events.push(e.event);next=row.seq;}
  const more=!!db.prepare('SELECT 1 FROM pi_public_events WHERE device=? AND agent=? AND run=? AND seq>? LIMIT 1').get(owner.device,agent,chosen.run,next);
  const hasPrevious=!!db.prepare('SELECT 1 FROM pi_public_runs WHERE device=? AND agent=? AND rowid<(SELECT rowid FROM pi_public_runs WHERE device=? AND agent=? AND run=?) LIMIT 1').get(owner.device,agent,owner.device,agent,chosen.run);
  if(!isCurrent())throw Error('Pairing changed');return {run:chosen,events,next,more,previous:hasPrevious};
 }
 return {begin,read};
}
// Runtime may be shared by API agents. Bind its methods instead of modifying it;
// only explicitly public text deltas, status names and real tool events enter
// the projector. Thinking/reasoning data and tool argument/result contents stay
// in the native private conversation, never this view.
export function observePublicPiRuntime(runtime,profile,observe){
 if(!observe)return runtime;
 const expected=runtime.getModel?.(profile.provider,profile.model),modelId=expected?.id||profile.model;
 return new Proxy(runtime,{get(target,prop){if(prop==='streamSimple')return (model,context,options)=>{
   const stream=target.streamSimple(model,context,options);if(model.provider!==profile.provider||model.id!==modelId)return stream;
   return {[Symbol.asyncIterator]:async function*(){for await(const event of stream){try{if(event.type==='text_delta'&&typeof event.delta==='string')observe({text:event.delta,stage:'Writing.'});else if(event.type==='thinking_start')observe({stage:'Thinking.'});else if(event.type==='start')observe({stage:'Reading prompt.'})}catch{}yield event}},result:()=>stream.result()}
  };const x=Reflect.get(target,prop,target);return typeof x==='function'?x.bind(target):x;}})
}
