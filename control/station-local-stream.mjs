import {writeFile,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const projectionLocations=Object.freeze({glimmer:fileURLToPath(new URL('../work/glimmer-station-events.json',import.meta.url)),'neutrino-2':fileURLToPath(new URL('../work/neutrino-station-events.json',import.meta.url))});
export const stationProjectionPath=modelId=>typeof modelId==='string'&&Object.hasOwn(projectionLocations,modelId)?projectionLocations[modelId]:null;
export function selectStationProjection(roster,prior='glimmer',now=Date.now()){
 // Only fresh, verified local model states may claim an active display identity.
 if(!stationProjectionPath(prior))prior='glimmer';
 const verified=!!roster&&!roster.error&&Number.isFinite(roster.at)&&roster.at<=now+5000&&now-roster.at<35000&&Array.isArray(roster.value);
 const active=verified?roster.value.filter(r=>r?.state==='active'):[],row=active.find(r=>r.stationModel==='glimmer')||active.find(r=>r.stationModel==='neutrino-2');
 return {modelId:row?.stationModel||prior,active:!!row,verified,label:row?.name||null}
}
const phase=new Set(['Starting','Reading prompt.','Thinking.','Writing.','Reading tool output.','Wrap-up requested.','Finished','Failed','Paused','Cancelled','Waiting for GPU','Needs input','Ready for Codex to review']);
const toolName=/^[a-z][a-z0-9_]{0,63}$/;
const secret=/(?:\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,})\b|\bBearer\s+\S+|\b(?:bearer|password|authorization|api[_ -]?key|secret|token)\s*[:=]\s*\S+|-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?-----END [^-]+PRIVATE KEY-----)/gi;
const clean=s=>s.replace(secret,'[redacted]').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,'');
export function stationLocalStream({modelId='glimmer',path=stationProjectionPath(modelId),clock=Date.now,onPublicEvent}={}){
 let events=[],run=null,serial=0,pending=Promise.resolve(),timer,dirty=false,tail='',hidden=false,markup='',lastStage='',privateKey=false;
 function save(){
   clearTimeout(timer);timer=null;if(!dirty)return pending;dirty=false;
   const snapshot=JSON.stringify({modelId,run,events})+'\n';
   pending=pending.then(async()=>{const tmp=path+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,snapshot,{flag:'wx',mode:0o600});await rename(tmp,path)}finally{await unlink(tmp).catch(()=>{})}}).catch(()=>{});
   return pending;
 }
 function mark(){if(!path)return;dirty=true;if(!timer){timer=setTimeout(save,180);timer.unref?.()}}
 function emit(kind,text){
   if(!text)return;try{onPublicEvent?.({kind,text,at:clock()})}catch{};const prior=events.at(-1);
   if(kind==='output'&&prior?.kind===kind&&prior.text.length<240){const count=240-prior.text.length;prior.text+=text.slice(0,count);prior.at=clock();text=text.slice(count)}
   while(text){const slice=text.slice(0,240);events.push({id:String(++serial),at:clock(),kind,text:slice});text=text.slice(240)}
   events=events.slice(-40);mark();
 }
 // Only the public content channel is supplied. Hold the unfinished word across
 // token boundaries, so split credential-shaped strings can be redacted.
 function publicText(text,ending=false){
   markup+=text;
   let plain='';
   while(markup){
     const p=markup.indexOf('<');
     if(p<0){if(!hidden)plain+=markup;markup='';break}
     if(!hidden)plain+=markup.slice(0,p);
     markup=markup.slice(p);const end=markup.indexOf('>');
     if(end<0&&!ending&&markup.length<40)break;
     if(end<0){markup='';break}
     const tag=markup.slice(0,end+1);markup=markup.slice(end+1);
     if(/^<(?:think|analysis|reasoning)>$/i.test(tag))hidden=true;
     else if(/^<\/(?:think|analysis|reasoning)>$/i.test(tag))hidden=false;
     else if(!hidden)plain+=tag;
   }
   tail+=plain;
   // Never commit a partial PEM secret: the public stream is incremental and
   // the delimiters can cross token boundaries. Retain only the closing-tail
   // candidate while inside a key, never the body.
   while(true){
     if(privateKey){const stop=/-----END [A-Z ]*PRIVATE KEY-----/i.exec(tail);if(!stop){tail=ending?'':tail.slice(-80);return}tail=tail.slice(stop.index+stop[0].length);privateKey=false;}
     const start=/-----BEGIN [A-Z ]*PRIVATE KEY-----/i.exec(tail);if(!start)break;
     const before=tail.slice(0,start.index),after=tail.slice(start.index+start[0].length),stop=/-----END [A-Z ]*PRIVATE KEY-----/i.exec(after);
     if(stop){tail=before+'[redacted]'+after.slice(stop.index+stop[0].length);continue}
     if(before)emit('output',clean(before));emit('output','[redacted]');privateKey=true;tail=after.slice(-80);return;
   }
   const match=tail.match(/\s+\S*$/);
   const cut=ending?tail.length:match?match.index+match[0].length-(match[0].match(/\S*$/)?.[0].length||0):0;
   // Keep a credential label and its unfinished value together across deltas.
   let safeCut=cut;const pending=tail.match(/(?:\b(?:bearer|password|api[_ -]?key|secret|token)\s*(?:[:=]\s*|\s+)\S*)$/i);
   if(!ending&&pending)safeCut=Math.min(safeCut,pending.index);
   const marker=tail.match(/-{2,5}(?:B(?:E(?:G(?:I(?:N(?: [A-Z ]*)?)?)?)?)?)?$/i);if(!ending&&marker)safeCut=Math.min(safeCut,marker.index);
   if(safeCut){emit('output',clean(tail.slice(0,safeCut)));tail=tail.slice(safeCut)}
   if(tail.length>2048)tail='[long token omitted]';
 }
 function status(text){if(text!==lastStage){lastStage=text;emit('status',text)}}
 function noteRunMetadata(metadata){
   if(!metadata||typeof metadata.model!=='string')return;
   const model=clean(metadata.model).replace(/\s+/g,' ').trim(),effort=metadata.effort;
   const level=typeof effort==='string'&&/^(?:off|none|minimal|low|medium|high|xhigh|max)$/.test(effort)?effort:null;
   if(!model)return;
   const start=events.find(e=>e.kind==='status'&&(e.text==='Starting'||e.text.startsWith('Starting (')));
   if(start){start.text=('Starting ('+model+(level?' · '+level:'')+')').slice(0,240);mark()}
 }
 function publicProgress(text){
  if(typeof text!=='string')return;
  const value=clean(text).trim().slice(0,240);
  events=events.filter(e=>e.kind!=='progress');
  if(value)emit('progress',value);else mark();
 }
 return {
  begin(job){if(job.model!==modelId||!(job.type==='local'||job.type==='controller'&&job.desktop?.worker?.kind==='pi'&&job.desktop.worker.model===modelId||job.type==='pi-automation'&&typeof job.automation?.id==='string'&&typeof job.automation?.owner==='string'&&job.automation?.agent?.startsWith('pi/')))return false;run=randomUUID();events=[];tail='';hidden=false;markup='';lastStage='';privateKey=false;status('Starting');return true},
  observe(event){if(!run)return;
   if(event.runMetadata)noteRunMetadata(event.runMetadata);
   if(event.messageReceived===true){lastStage='';emit('status','Message received.')}
   if(typeof event.text==='string')publicText(event.text);
   if(phase.has(event.stage))status(event.stage);
   if(event.progress&&Number.isSafeInteger(event.progress.processed)&&Number.isSafeInteger(event.progress.total))status('Reading prompt.');
   const tool=event.stationTool||event.workerEvent;
   if(tool&&toolName.test(tool.name)){
     publicText('',true);
     if(tool.state==='running')emit('tool',tool.name+' · running');
     else if(typeof tool.ok==='boolean')emit('tool',tool.name+(tool.ok?' · complete':' · failed'));
   }
   // Only explicitly public progress is accepted. It follows its source tool
   // receipt, then the next output, status or tool event supersedes it in Station.
   if(Object.hasOwn(event,'publicProgress'))publicProgress(event.publicProgress);
  },
  final(text){if(!run||typeof text!=='string'||!text.trim())return;publicText('',true);if(!events.some(x=>x.kind==='output'))publicText(text,true);},
  end(state){if(!run)return;publicText('',true);status(({completed:'Finished',failed:'Failed',paused:'Paused',cancelled:'Cancelled',queued:'Waiting for GPU',needs_input:'Needs input',awaiting_review:'Ready for Codex to review'})[state]||'Finished');run=null;return save()},
  flush:save,
 };
}
