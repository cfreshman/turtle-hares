import {machine as thMachineConfig} from '../../config/machines.mjs'
import {proxyFeatureStream,wantsFeatureStream} from './feature-stream.mjs';
import http from 'node:http';
import {pipeline} from 'node:stream/promises';
import {createStationWebcastMarkers} from '../../control/station-webcast-markers.mjs';
import {rainNowPlaying} from '../../control/rain-now-playing.mjs';
import {createRainStream} from '../../control/rain-stream.mjs';
import {readFile,open} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadDesk} from '../../messages/credentials.mjs';
import {link} from '../../messages/link.mjs';
import {boardKey,unpackRows} from '../../messages/public/board-data.mjs';
import {boardAttention} from './board-attention.mjs';
import {readAgentRoster} from './agent-roster-read.mjs';
import {recordingArchiveSummary} from './recording-summary.mjs';
import {iiiRSS} from './iii-rss.mjs';
const iiiFeed=iiiRSS();
import {readStationMessage} from './station-message-read.mjs';
import {readStationReports,readStationSignals} from '../../control/station-report-store.mjs';
import {stationProjectionPath,selectStationProjection} from '../../control/station-local-stream.mjs';
import {readStationTalk} from '../../control/station-talk-projection.mjs';
import {rainTimers} from '../../control/rain-timers.mjs';
import {readProviderUsage} from '../../control/provider-usage.mjs';
import {readStationMain} from './station-main-read.mjs';
import {makeStationKiosk3d} from './station-kiosk3d-read.mjs';
import {makeStationObjects} from './station-object-read.mjs';
import {readRainStorage} from './rain-storage-read.mjs';
const kiosk3d=makeStationKiosk3d();
const objects=makeStationObjects();
const here=dirname(fileURLToPath(import.meta.url)),local=join(process.env.LOCALAPPDATA||'','OrbitLocal'),base='http://127.0.0.1:18772';
let attention={value:null,at:0,error:true};
async function poll(){
 try{const desk=await loadDesk(local);if(!desk)throw Error();const p=link(thMachineConfig.hubOrigin);const r=await p('board-read',{},desk.token,AbortSignal.timeout(8000));const b=await unpackRows(await boardKey(desk.token),r.rows);attention={value:boardAttention(b),at:Date.now(),error:false}}
 catch{attention={...attention,error:true}}finally{setTimeout(poll,60000).unref()}
}
poll();
let rainStorage={value:null,at:0,error:true};async function rainStoragePoll(){try{rainStorage={value:await readRainStorage(),at:Date.now(),error:false}}catch{rainStorage={...rainStorage,error:true}}finally{setTimeout(rainStoragePoll,60000).unref()}}void rainStoragePoll();
let agents={value:null,at:0,error:true};async function roster(){try{agents={value:await readAgentRoster(),at:Date.now(),error:false}}catch{agents={...agents,error:true}}finally{setTimeout(roster,10000).unref()}}roster();
let providerUsage=null;async function providerPoll(){try{providerUsage=await readProviderUsage()}catch{}finally{setTimeout(providerPoll,120000).unref()}}void providerPoll();
let recordings={value:null,at:0,error:true};function recordingPoll(){try{recordings={value:recordingArchiveSummary(local),at:Date.now(),error:false}}catch{recordings={...recordings,error:true}}}recordingPoll();setInterval(recordingPoll,60000).unref();
const sources=new Map([['/','index.html'],['/station.css','station.css'],['/station.js','station.js'],['/ambient-viz.js','ambient-viz.js'],['/station-main-view.mjs','station-main-view.mjs'],['/station-kiosk3d.mjs','station-kiosk3d.mjs']]);
const mimes={'index.html':'text/html; charset=utf-8','station.css':'text/css; charset=utf-8','station.js':'text/javascript; charset=utf-8','ambient-viz.js':'text/javascript; charset=utf-8','station-main-view.mjs':'text/javascript; charset=utf-8','station-kiosk3d.mjs':'text/javascript; charset=utf-8'};
const companionFiles=new Map([['table-pane.css','text/css; charset=utf-8'],['table-pane.mjs','text/javascript; charset=utf-8'],['table-data.mjs','text/javascript; charset=utf-8'],['deployment-profile.mjs','text/javascript; charset=utf-8']]);
let currentTalk=null,talkPollBusy=false,observedAcceptance=0;
async function pollCurrentTalk(){
 if(talkPollBusy)return;talkPollBusy=true;
 try{
  // Local accepted receipt projection only. No additional Rain request unless
  // a current projection actually exists; ordinary audio proxy is unchanged.
  const accepted=await readStationTalk(local,[],0);
  if(!accepted){currentTalk=null;return}
  if(accepted.at!==observedAcceptance){currentTalk=accepted;observedAcceptance=accepted.at;}
  const observedAt=Date.now(),result=await rainTimers({op:'list'});
  if(!Array.isArray(result.timers))throw Error('Receipt list unavailable');
  currentTalk=await readStationTalk(local,result.timers,observedAt);
 }catch{currentTalk=null}finally{talkPollBusy=false}
}
void pollCurrentTalk();setInterval(pollCurrentTalk,1500).unref();
// Existing browser audio-status polling sees a newly submitted exact local
// projection immediately; no additional Rain poll or waiting for slow SSH.
function mergeTalkProjection(observed,localProjection){
 const entries=x=>[x,...(Array.isArray(x?.queue)?x.queue:[])].filter(t=>t&&typeof t.id==='string'&&['pending','firing'].includes(t.state));
 const local=entries(localProjection),known=new Map(entries(observed).map(t=>[t.id,t]));
 const rows=local.map(t=>known.get(t.id)||t).sort((a,b)=>(a.state==='firing'?0:1)-(b.state==='firing'?0:1)||(a.startedAt??a.at)-(b.startedAt??b.at));
 const failedIds=Array.isArray(observed?.failedIds)?observed.failedIds:[],primary=rows[0];
 return primary?{...primary,queue:rows.slice(1),failedIds}:failedIds.length?{queue:[],failedIds}:null
}


// Dedicated local read-only projection. Never consume model logs or raw tool payloads.
let stationProjection='glimmer';
async function readStationEvents(){
 const selection=selectStationProjection(agents,stationProjection);const selectedModel=selection.modelId;stationProjection=selectedModel;
 const meta={source:selectedModel,active:selection.active,label:selection.label};
 if(!selection.verified)return {...meta,events:[]};
 let file;try{file=await open(stationProjectionPath(selectedModel),'r');const info=await file.stat();if(!info.isFile()||info.size>65536)return {...meta,events:[]};const buffer=Buffer.alloc(info.size);const {bytesRead}=await file.read(buffer,0,buffer.length,0);if(bytesRead!==info.size)return {...meta,events:[]};const value=JSON.parse(buffer.toString('utf8'));const now=Date.now();if(value.modelId!==selectedModel||!Array.isArray(value.events)||!selection.active&&value.run!==null)return {...meta,events:[]};
 return {...meta,run:typeof value.run==='string'&&/^[\w.:-]{1,160}$/.test(value.run)?value.run:null,events:value.events.slice(-40).filter(e=>e&&typeof e.id==='string'&&/^[\w.:-]{1,160}$/.test(e.id)&&Number.isFinite(e.at)&&e.at>now-1800000&&e.at<=now+5000&&['output','tool','status','progress'].includes(e.kind)&&typeof e.text==='string'&&e.text.trim()).map(e=>({id:e.id,at:e.at,kind:e.kind,text:e.text.replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ').slice(0,240)}))};
 }catch{return {...meta,events:[]}}finally{await file?.close().catch(()=>{})}
}

const shared=new Set(['/api/audio','/api/features','/particle.vert','/particle.frag','/font-sans.woff2','/font-mono.ttf','/logo.svg']);
const markerMediaStream=createRainStream();
const markerMedia=createStationWebcastMarkers({control:(action,value)=>rainNowPlaying(action,value,{stream:markerMediaStream}),awake:async()=>{try{const h=JSON.parse(await readFile(join(local,'hibernate-controller.json'),'utf8'));return h.enabled===false}catch(error){return error.code==='ENOENT'}}});
http.createServer(async(req,res)=>{
 if(await markerMedia.handler(req,res))return;
 if(req.method!=='GET'){res.writeHead(405);res.end();return}
 try{const u=new URL(req.url,'http://127.0.0.1');let data,type;
 if(u.pathname==='/solar-granulation.mp4'){
 const video=await readFile(join(here,'solar-granulation.mp4'));const range=req.headers.range;let start=0,end=video.length-1;
 if(range){const m=/^bytes=(\d+)-(\d*)$/.exec(range);if(!m){res.writeHead(416,{'Content-Range':'bytes */'+video.length});res.end();return}start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;if(start>end||start>=video.length){res.writeHead(416,{'Content-Range':'bytes */'+video.length});res.end();return}}
 const part=video.subarray(start,end+1),headers={'Content-Type':'video/mp4','Content-Length':part.length,'Accept-Ranges':'bytes','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'};if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+video.length;res.writeHead(range?206:200,headers);res.end(part);return
 }
 else if(u.pathname==='/api/hibernate'){
  let h;try{h=JSON.parse(await readFile(join(local,'hibernate-controller.json'),'utf8'))}catch(error){if(error.code==='ENOENT')h={enabled:false,version:0};else throw error}
  if(typeof h?.enabled!=='boolean'||!Number.isSafeInteger(h.version)||h.version<0)throw Error('Invalid display power state');
  // Expose only measured counts, not owner IDs, receipts, labels or messages.
  const current=Number.isSafeInteger(h.measuredAt)&&h.measuredAt<=Date.now()&&Date.now()-h.measuredAt<=60000;
  const workerCount=current&&Number.isSafeInteger(h.workerCount)&&h.workerCount>=0?h.workerCount:null;
  const hosts=current&&Array.isArray(h.hosts)?h.hosts:null;
  const computers=hosts?.filter(x=>['pc','macold','macbroke','rain'].includes(x?.id));
  const unknown=x=>!x||!['active','pending','draining','resuming','hibernated'].includes(x.state);
  const progress={workerCount,pendingComputers:computers?computers.filter(x=>!unknown(x)&&x.state!=='hibernated').length:null,unconfirmedComputers:computers?computers.filter(unknown).length:null,unconfirmed:!!hosts?.some(unknown),allHostsHibernated:!!hosts?.length&&hosts.every(x=>x?.state==='hibernated')};
  data=Buffer.from(JSON.stringify({hibernate:{enabled:h.enabled,version:h.version,...progress}}));type='application/json';
 }
 else if(u.pathname==='/api/reload-generation'){
  let generation='0';try{({generation}=JSON.parse(await readFile(join(here,'reload-generation.json'),'utf8')))}catch(error){if(error.code!=='ENOENT')throw error}
  if(typeof generation!=='string'||!(/^(?:0|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i.test(generation)))throw Error('Invalid Station reload generation');
  data=Buffer.from(JSON.stringify({generation}));type='application/json';
 }
 else if(u.pathname==='/api/glimmer'){data=Buffer.from(JSON.stringify(await readStationEvents()));type='application/json'}
 else if(u.pathname==='/api/iii'){const entry=iiiFeed();data=Buffer.from(JSON.stringify(entry));type='application/json'}
 else if(u.pathname==='/api/kiosk3d/current'){data=Buffer.from(JSON.stringify(await kiosk3d.current()));type='application/json'}
 else if(u.pathname==='/api/kiosk3d/model'){data=await kiosk3d.model(u.searchParams.get('id'),u.searchParams.get('sha'));if(!data){res.writeHead(404);res.end();return}type='model/gltf-binary'}
 else if(u.pathname==='/api/objects'){
  const query=(u.searchParams.get('q')||'').trim();if(query.length>600){res.writeHead(400);res.end();return}
  data=Buffer.from(JSON.stringify(await objects.catalogue(query)));type='application/json'
 }
 else if(u.pathname==='/api/objects/detail'){
  const record=await objects.detail(u.searchParams.get('id'));if(!record){res.writeHead(404);res.end();return}
  data=Buffer.from(JSON.stringify(record));type='application/json'
 }
 else if(u.pathname==='/api/objects/media'){
  const artifact=await objects.media(u.searchParams.get('id'),u.searchParams.get('name'))
  if(!artifact){res.writeHead(404);res.end();return}
  const etag='"'+artifact.sha256+'"'
  if(req.headers['if-none-match']===etag){res.writeHead(304,{ETag:etag});res.end();return}
  res.writeHead(200,{'Content-Type':artifact.mime,'Content-Length':artifact.bytes,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff',ETag:etag})
  await pipeline(artifact.stream(),res);return
 }
 else if(u.pathname==='/station-objects.mjs'||u.pathname==='/station-objects.css'){
  data=await readFile(join(here,u.pathname.slice(1)));type=u.pathname.endsWith('.css')?'text/css':'text/javascript'
 }
 else if(u.pathname==='/kiosk3d-viewer.mjs'){data=await readFile(join(here,'../../KioskArchive/kiosk3d-viewer.mjs'));type='text/javascript; charset=utf-8'}
 else if(u.pathname==='/api/main-table'){data=Buffer.from(JSON.stringify(await readStationMain(local)));type='application/json'}
 else if(u.pathname.startsWith('/companion/')&&companionFiles.has(u.pathname.slice(11))){const file=u.pathname.slice(11);data=await readFile(join(here,'../../messages/site/public',file));type=companionFiles.get(file)}
 else if(sources.has(u.pathname)){const f=sources.get(u.pathname);data=await readFile(join(here,f));type=mimes[f]}
 else if(u.pathname==='/api/status'){const r=await fetch(base+'/api/status',{redirect:'error',signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error();const j=await r.json();if(j.board?.value)j.board.value.oldest=attention.value;j.boardAttention={at:attention.at,error:attention.error};j.agents=agents;j.providerUsage=providerUsage;j.recordings=recordings;j.rainStorage=rainStorage;j.stationMessage={value:await readStationMessage(local),at:Date.now(),error:false};try{j.stationReports=await readStationReports(local)}catch{j.stationReports=[]}try{j.stationSignals=await readStationSignals(local)}catch{j.stationSignals=[]}data=Buffer.from(JSON.stringify(j));type='application/json'}
 else if(u.pathname==='/api/features'&&wantsFeatureStream(req)){proxyFeatureStream(res);return}
else if(u.pathname==='/api/audio'){
 const r=await fetch(base+'/api/audio',{redirect:'error',signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error();
 const j=await r.json();j.stationTalk=mergeTalkProjection(currentTalk,await readStationTalk(local,[],0));data=Buffer.from(JSON.stringify(j));type='application/json';
 }
 else if(shared.has(u.pathname)||/^\/three\/[A-Za-z0-9_./-]+\.js$/.test(u.pathname)&&!u.pathname.includes('..')){
 const r=await fetch(base+u.pathname,{redirect:'error',signal:AbortSignal.timeout(4000)});if(!r.ok){res.writeHead(r.status);res.end();return};data=Buffer.from(await r.arrayBuffer());type=r.headers.get('content-type')||'application/octet-stream'}
 else{res.writeHead(404);res.end();return}
 if(u.pathname==='/')console.log('[station-page] '+Date.now());
 res.writeHead(200,{'Content-Type':type,'Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self'; font-src 'self'; media-src 'self'; img-src 'self' data: blob: http: https:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"});res.end(data)
 }catch{if(res.headersSent)res.destroy();else{res.writeHead(503);res.end()}}
}).listen(Number(process.env.TH_STATION_PREVIEW_PORT||18773),'127.0.0.1',()=>console.log('Station experimental preview only'));
