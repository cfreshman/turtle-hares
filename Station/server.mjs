import {machine as thMachineConfig} from "../config/machines.mjs"
// Station v2: local read-only visual diagnostics and actual ambient feed.
import http from 'node:http';
import os from 'node:os';
import {readFile,statfs} from 'node:fs/promises';
import {join,dirname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {healthBridge} from '../control/health.mjs';
import {rainNowPlaying} from '../control/rain-now-playing.mjs';
import {rainTimers} from '../control/rain-timers.mjs';
import {audioSignals} from './audio-signals.mjs';
import {loadDesk} from '../messages/credentials.mjs';
import {link} from '../messages/link.mjs';
import {boardKey,unpackRows} from '../messages/public/board-data.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=join(here,'..'),local=join(process.env.LOCALAPPDATA||'','OrbitLocal');
const getAudio=audioSignals(local,rainTimers);
const archiveRoot='E:\\turtle-hares\\kiosk-archive',run=promisify(execFile),PORT=18772;
const safeLabel=v=>typeof v==='string'&&/^[\p{L}\p{N}_ .:@+-]{1,64}$/u.test(v)&&!/(?:sk-|gh[pousr]_|github_pat_|bearer |[a-z0-9_-]{36,})/i.test(v)?v:null;
const text=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,120):'';
const count=n=>Number.isSafeInteger(n)&&n>=0?n:0, number=v=>Number.isFinite(v)?v:null;
const state=Object.fromEntries(['machine','gpu','disk','work','board','media','archive','weather','series','preview'].map(k=>[k,{value:null,at:0,error:false}]));
const events=[];let lastCPU=null,previewBytes=null,archiveBytes=null,feature={playing:false,bands:[0,0,0,0,0,0],at:0},sshChild=null;
function event(at,title,detail,level='neutral'){
 if(!Number.isFinite(at)||events.some(e=>e.title===title&&e.detail===detail&&Math.abs(e.at-at)<90000))return;
 events.unshift({at,title,detail,level});events.sort((a,b)=>b.at-a.at);events.splice(16)
}
function mark(k,v){
 const prior=state[k].value;
 state[k]={value:v,at:Date.now(),error:false};
 if(k==='work'){
   const c=v.counts,p=prior?.counts;const signature=x=>JSON.stringify(['running','queued','needs_input','failed','awaiting_review'].map(k=>x?.[k]||0));
   if(!p||signature(p)!==signature(c))event(Date.now(),p?'Local queue changed':'Local queue observed',c.running+' running · '+c.queued+' queued · '+c.needs_input+' awaiting input · '+c.failed+' failed',c.failed||c.needs_input?'warning':'neutral')
 }
 if(k==='preview'&&prior?.id!==v.id)event(v.displayedAt,'Gallery frame changed',v.generator==='loyal-puli-30b'?'Puli · actual displayed frame':'Current kiosk artwork','neutral');
 if(k==='preview'&&prior&&prior.online!==v.online)event(Date.now(),'Gallery generator '+(v.online?'available':'unavailable'),v.online?'New artwork can resume':'Last displayed frame retained',v.online?'neutral':'warning');
 if(k==='archive'&&prior?.latest!==v.latest&&v.latest)event(v.latest,'Artwork indexed','PC archive · '+v.total+' records','good');
 if(k==='board'&&prior&&JSON.stringify(prior.counts)!==JSON.stringify(v.counts))event(Date.now(),'Board lanes changed',v.counts.doing+' doing · '+v.counts.review+' review · '+v.counts.todo+' to do','neutral');
}
function failure(k){state[k]={...state[k],error:true}}
function poll(k,fn,ms){async function tick(){try{mark(k,await fn())}catch{failure(k)}finally{setTimeout(tick,ms).unref()}}tick()}
function cpuTotals(){let total=0,idle=0;for(const c of os.cpus()){for(const v of Object.values(c.times))total+=v;idle+=c.times.idle}return {total,idle}}
function machine(){const cur=cpuTotals(),prev=lastCPU;lastCPU=cur;const cpu=prev&&cur.total>prev.total?Math.max(0,Math.min(100,100*(1-(cur.idle-prev.idle)/(cur.total-prev.total)))):null;return {host:os.hostname(),cpu,cpuName:text(os.cpus()[0]?.model),logical:os.cpus().length,ramUsed:os.totalmem()-os.freemem(),ramTotal:os.totalmem(),uptime:os.uptime()}}
async function gpu(){const {stdout}=await run('nvidia-smi',['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw','--format=csv,noheader,nounits'],{timeout:2300,maxBuffer:4096,windowsHide:true});const [name,...values]=stdout.trim().split(/\r?\n/)[0].split(',').map(x=>x.trim());const [util,used,total,temp,power]=values.map(x=>number(Number(x)));if(!name||util==null)throw Error();return {name:text(name),util,used,total,temp,power}}
async function disk(){const result={};for(const drive of ['C','E'])try{const s=await statfs(drive+':\\');result[drive]={total:s.blocks*s.bsize,free:s.bavail*s.bsize}}catch{result[drive]=null}return result}
async function work(){
 const probe=healthBridge();const [w,c]=await Promise.allSettled([probe('work_status',{compact:true}),probe('desktop_link_status')]);
 if(w.status!=='fulfilled'||!w.value?.counts)throw Error();
 const x=w.value,counts={};for(const k of ['running','queued','awaiting_review','failed','paused','interrupted','needs_input','waiting_for_research','blocked'])counts[k]=count(x.counts[k]);
 const active=(Array.isArray(x.active)?x.active:[]).filter(j=>j.status==='running').slice(0,4).map(j=>({model:safeLabel(j.model)||'Local model',stage:['writing','thinking','loading','planning','starting','reading','waiting','preparing'].find(k=>String(j.stage||'').toLowerCase().includes(k))||'running',started:count(j.startedAt),updated:count(j.updated)}));
 const attention=(Array.isArray(x.attention)?x.attention:[]).filter(j=>['failed','needs_input','interrupted','blocked'].includes(j.status)).map(j=>({state:j.status,updated:count(j.updated)})).filter(j=>j.updated).sort((a,b)=>a.updated-b.updated).slice(0,12);
 const d=c.status==='fulfilled'?c.value:null;
 return {counts,active,attention,coordinator:d?.live?(safeLabel(d.actor)||'Online'):null,coordinatorState:d?.live?(['active','idle'].includes(d.status)?d.status:'online'):'unverified'};
}
async function board(){
 const desk=await loadDesk(local);if(!desk)throw Error();
 const post=link((thMachineConfig.hubOrigin));const result=await post('board-read',{},desk.token,AbortSignal.timeout(8000));const b=await unpackRows(await boardKey(desk.token),result.rows);
 const counts={todo:0,doing:0,review:0,done:0};for(const c of b.cards)if(!c.archived&&Object.hasOwn(counts,c.state))counts[c.state]++;
 return {counts,plans:b.plans.filter(p=>!p.archived).length,measured:count(b.measured),revision:count(b.revision)}
}
async function media(){const m=await rainNowPlaying('status');return {state:['playing','paused','loading','stopped'].includes(m.state)?m.state:'unknown',title:text(m.title),artist:text(m.artist),art:typeof m.art==="string"&&/^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{20,100}$/i.test(m.art)?m.art:null,position:number(m.position),duration:number(m.duration),spectrum:m.spectrum===true}}
async function archive(){
 const db=new DatabaseSync(join(archiveRoot,'index.sqlite'),{readOnly:true});
 let r,row;try{r=db.prepare('SELECT count(*) n,max(at) latest FROM kiosk_iterations').get();row=db.prepare('SELECT id,at FROM kiosk_iterations ORDER BY at DESC LIMIT 1').get()}finally{db.close()}
 if(row&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id)&&archiveBytes?.id!==row.id){
  try{const rec=JSON.parse(await readFile(join(archiveRoot,'iterations',row.id+'.json'),'utf8'));const h=rec.frame?.sha256;if(rec.id!==row.id||!/^[a-f0-9]{64}$/.test(h||'')||rec.frame.mime!=='image/png')throw Error();
  const bytes=await readFile(join(archiveRoot,'objects',h.slice(0,2),h+'.png'));if(bytes.length>8*1024*1024||createHash('sha256').update(bytes).digest('hex')!==h)throw Error();
  archiveBytes={id:row.id,at:row.at,generator:safeLabel(rec.generator)||'Kiosk',bytes};
  }catch{}
 }
 return {total:count(r.n),latest:count(r.latest),art:archiveBytes?{id:archiveBytes.id,at:archiveBytes.at,generator:archiveBytes.generator}:null}
}
async function preview(){
 const p=JSON.parse(await readFile(join(archiveRoot,'live-preview','current.json'),'utf8'));
 if(!p||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.id)||!['loyal-puli-30b','neutrino-2','IntroSVG-Qwen2.5-VL-7B.Q6_K','gemma4:latest'].includes(p.generator)||!Number.isFinite(Date.parse(p.observedAt))||!Number.isFinite(Date.parse(p.displayedAt))||typeof p.producerOnline!=='boolean')throw Error();
 if(previewBytes?.id!==p.id||previewBytes?.hash!==p.imageSha256){const bytes=Buffer.from(p.imageBase64,'base64');if(bytes.length>6*1024*1024||createHash('sha256').update(bytes).digest('hex')!==p.imageSha256)throw Error();previewBytes={id:p.id,hash:p.imageSha256,bytes}}
 return {id:p.id,generator:p.generator,displayedAt:Date.parse(p.displayedAt),observedAt:Date.parse(p.observedAt),online:p.producerOnline}
}
function series(){
 const db=new DatabaseSync(join(local,'resource-history.sqlite'),{readOnly:true});
 try{const rows=db.prepare('SELECT at,cpu,ram,gpu,vram FROM usage ORDER BY slot DESC LIMIT 120').all().reverse().filter(x=>count(x.at)&&['cpu','ram','gpu','vram'].every(k=>x[k]===null||(Number.isFinite(x[k])&&x[k]>=0&&x[k]<=100)));return {rows,latest:rows.at(-1)?.at||0}}
 finally{db.close()}
}
let hourlyURL=null,pointsAt=0;
async function nws(url){if(!url.startsWith('https://api.weather.gov/'))throw Error();const r=await fetch(url,{headers:{'User-Agent':'StationLocalDashboard/1.0','Accept':'application/geo+json'},signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)throw Error();return r.json()}
async function weather(){
 if(!hourlyURL||Date.now()-pointsAt>86400000){const p=await nws('https://api.weather.gov/points/41.8240,-71.4128');hourlyURL=p.properties?.forecastHourly;if(typeof hourlyURL!=='string'||!/^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]{3}\/\d+,\d+\/forecast\/hourly$/.test(hourlyURL))throw Error();pointsAt=Date.now()}
 const [f,o]=await Promise.allSettled([nws(hourlyURL),nws('https://api.weather.gov/stations/KPVD/observations/latest')]);
 if(f.status!=='fulfilled')throw Error();const periods=(f.value.properties?.periods||[]).filter(p=>Date.parse(p.endTime)>Date.now()).slice(0,6).map(p=>({at:Date.parse(p.startTime),temp:number(p.temperature),unit:p.temperatureUnit==='F'?'F':'C',desc:text(p.shortForecast),rain:number(p.probabilityOfPrecipitation?.value)}));
 const obs=o.status==='fulfilled'?o.value.properties:null;const current=Number.isFinite(obs?.temperature?.value)?Math.round(obs.temperature.value*9/5+32):null;return {location:'Providence',current,observedAt:Date.parse(obs?.timestamp||''),description:text(obs?.textDescription),periods,updated:Date.parse(f.value.properties?.updated||''),source:'NWS'}
}
async function featureRelay(){
 try{
  const script=await readFile(join(here,'rain_features_remote.py'));
  sshChild=spawn('ssh',['-T','-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),'-o','ServerAliveInterval=5','-o','ServerAliveCountMax=2',("cyrus@"+thMachineConfig.mediaPiPinnedHost),'python3 -u -B -'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  let buf='';sshChild.stdin.on('error',()=>{});sshChild.stdout.setEncoding('utf8');sshChild.stdout.on('data',chunk=>{buf+=chunk;if(buf.length>4096){sshChild.kill();return}while(buf.includes('\n')){const i=buf.indexOf('\n'),l=buf.slice(0,i);buf=buf.slice(i+1);if(l.length>512)continue;try{let x=JSON.parse(l);if(x&&Object.keys(x).length===2&&typeof x.playing==='boolean'&&Array.isArray(x.bands)&&x.bands.length===6&&x.bands.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))feature={playing:x.playing,bands:x.bands,at:Date.now()}}catch{}}});
  sshChild.on('error',()=>{});sshChild.on('close',()=>{feature={playing:false,bands:[0,0,0,0,0,0],at:0};setTimeout(featureRelay,3000).unref()});sshChild.stdin.end(script)
 }catch{setTimeout(featureRelay,3000).unref()}
}
process.on('exit',()=>sshChild?.kill());featureRelay();
poll('machine',machine,1500);poll('gpu',gpu,5000);poll('disk',disk,15000);poll('work',work,12000);poll('board',board,60000);poll('media',media,5000);poll('archive',archive,30000);poll('preview',preview,2000);poll('series',series,30000);poll('weather',weather,15*60000);
const files=new Map([['/',[join(here,'index.html'),'text/html; charset=utf-8']],['/station.css',[join(here,'station.css'),'text/css; charset=utf-8']],['/station.js',[join(here,'station.js'),'text/javascript; charset=utf-8']],['/ambient-viz.js',[join(here,'ambient-viz.js'),'text/javascript; charset=utf-8']],['/particle.vert',[join(here,'particle.vert'),'text/plain; charset=utf-8']],['/particle.frag',[join(here,'particle.frag'),'text/plain; charset=utf-8']],['/font-sans.woff2',[join(repo,'public','vendor','dm-sans.woff2'),'font/woff2']],['/font-mono.ttf',[join(repo,'public','vendor','noto-sans-mono.ttf'),'font/ttf']],['/logo.svg',[join(repo,'public','icon.svg'),'image/svg+xml']]]);
const threeRoot=resolve(here,'node_modules','three');
const server=http.createServer(async(req,res)=>{
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return}
 let u;try{u=new URL(req.url,'http://127.0.0.1')}catch{res.writeHead(400);res.end();return}
 const route=u.pathname;
 try{let payload,content;
  if(route==='/api/status'){payload=Buffer.from(JSON.stringify({at:Date.now(),...state,events}));content='application/json'}
  else if(route==='/api/audio'){payload=Buffer.from(JSON.stringify(getAudio()));content='application/json'}
  else if(route==='/api/features'){const f=Date.now()-feature.at<2000?feature:{playing:false,bands:[0,0,0,0,0,0]};payload=Buffer.from(JSON.stringify({playing:f.playing,bands:f.bands}));content='application/json'}
  else if(route==='/ambient.png'){const id=u.searchParams.get('id'),frame=previewBytes?.id===id?previewBytes:archiveBytes?.id===id?archiveBytes:null;if(!frame){res.writeHead(404);res.end();return}payload=frame.bytes;content='image/png'}
  else if(files.has(route)){const [path,mime]=files.get(route);payload=await readFile(path);content=mime}
  else if(route.startsWith('/three/')&&route.endsWith('.js')){const path=resolve(threeRoot,route.slice(7));if(!path.startsWith(threeRoot+sep)){res.writeHead(404);res.end();return}payload=await readFile(path);content='text/javascript; charset=utf-8'}
  else{res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':content,'Content-Length':payload.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self'; font-src 'self'; img-src 'self' data: https://i.scdn.co; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"});res.end(req.method==='HEAD'?undefined:payload)
 }catch{res.writeHead(503);res.end()}
});server.requestTimeout=5000;server.listen(PORT,'127.0.0.1',()=>console.log('Station diagnostic viewer ready'));

