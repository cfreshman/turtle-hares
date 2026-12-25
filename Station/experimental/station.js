// A local version signal reloads this page only, even while display rendering is suspended.
let stationReloadGeneration=null;
async function pollStationReload(){
 try{
  const r=await fetch('/api/reload-generation',{cache:'no-store',signal:AbortSignal.timeout(1500)});
  if(!r.ok)return;
  const {generation}=await r.json();
  if(typeof generation!=='string'||!(/^(?:0|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i.test(generation)))return;
  if(stationReloadGeneration===null)stationReloadGeneration=generation;
  else if(stationReloadGeneration!==generation){location.reload();return}
 }catch{}finally{setTimeout(pollStationReload,1000)}
}
void pollStationReload();


// Independent display power projection. No control calls or model/audio actions.
const crtRoot=document.documentElement;
const stationSuspended=()=>crtRoot.dataset.crtSuspended==='true';
const crtReduced=matchMedia('(prefers-reduced-motion: reduce)');
let crtCurrent=null,crtDesired=null,crtVersion=-1,crtTimer=0,crtBusy=false;
// The text is a read-only progress projection; absence never means completed.
function stationPowerProgress(h){
 if(!h.enabled)return '';
 const n=h.workerCount,p=h.pendingComputers,u=h.unconfirmedComputers;
 if(Number.isSafeInteger(n)&&n>0)return 'Waiting for '+n+' '+(n===1?'worker':'workers')+'.';
 if(Number.isSafeInteger(p)&&p>0)return 'Waiting for '+p+' '+(p===1?'computer':'computers')+'.';
 if(Number.isSafeInteger(u)&&u>0)return u+' '+(u===1?'computer':'computers')+' not confirmed.';
 if(h.unconfirmed===true)return 'Status not confirmed.';
 return n===0&&h.allHostsHibernated===true?'':'Winding down.';
}
function setPowerProgress(text){if(text)crtRoot.dataset.crtProgress=text;else delete crtRoot.dataset.crtProgress;}
function setStationSuspended(suspended){
 const value=String(suspended);if(crtRoot.dataset.crtSuspended===value)return;
 crtRoot.dataset.crtSuspended=value;
 const solar=document.getElementById('sun-video');
 if(suspended)solar?.pause();else if(document.body.dataset.stationSunVideo==='true')void solar?.play().catch(()=>{});
 document.dispatchEvent(new Event('station-display-power'));
}
function animateStationPower(){
 if(crtDesired===null||crtTimer||crtCurrent===crtDesired)return;
 if(crtCurrent===null||crtReduced.matches){
  crtCurrent=crtDesired;crtRoot.dataset.crt=crtCurrent?'off':'on';setStationSuspended(crtCurrent);return;
 }
 const target=crtDesired;setStationSuspended(target);crtRoot.dataset.crt=target?'powering-off':'powering-on';
 crtTimer=setTimeout(()=>{crtTimer=0;crtCurrent=target;crtRoot.dataset.crt=target?'off':'on';animateStationPower()},1020);
}
async function pollStationPower(){
 if(crtBusy)return;crtBusy=true;
 try{
  const res=await fetch('/api/hibernate',{cache:'no-store',signal:AbortSignal.timeout(1500)});
  if(res.status===404&&crtCurrent===null){crtDesired=false;setPowerProgress('');animateStationPower();return}
  if(!res.ok){if(crtDesired===true)setPowerProgress('Status not confirmed.');return}const {hibernate:h}=await res.json();
  if(typeof h?.enabled!=='boolean'||!Number.isSafeInteger(h.version)||h.version<crtVersion)return;
  crtVersion=h.version;crtDesired=h.enabled;setPowerProgress(stationPowerProgress(h));animateStationPower();
 }catch{if(crtDesired===true)setPowerProgress('Status not confirmed.')}finally{crtBusy=false;setTimeout(pollStationPower,750)}
}
void pollStationPower();

/* Independent right-column stacks: no shared row-bottom constraint. */
const outputRoot=document.querySelector('.output');
if(outputRoot){const left=document.createElement('div'),right=document.createElement('div');left.className='output-column output-left';right.className='output-column output-right';left.append(outputRoot.querySelector('.music-card'),outputRoot.querySelector('.storage-panel'));right.append(outputRoot.querySelector('#art-frame'),outputRoot.querySelector('.event-panel'));outputRoot.append(left,right)}
const $=id=>document.getElementById(id),txt=(id,v)=>{$(id).textContent=v??'—'},fmt=n=>Number.isFinite(n)?Math.round(n):'—',clip=n=>Math.min(100,Math.max(0,n));

const glimmerConsole=document.createElement('section');glimmerConsole.className='glimmer-console';glimmerConsole.hidden=true;glimmerConsole.setAttribute('aria-label','Glimmer live output');
const glimmerLines=document.createElement('div');glimmerLines.className='glimmer-lines';glimmerLines.setAttribute('role','log');glimmerConsole.style.display='flex';glimmerConsole.style.flexDirection='column';glimmerLines.style.height='auto';glimmerLines.style.flex='1 1 0';const glimmerAgent=document.createElement('div');glimmerAgent.className='glimmer-line';glimmerAgent.dataset.agentFooter='true';glimmerAgent.style.textAlign='right';glimmerAgent.style.opacity='.78';glimmerConsole.append(glimmerLines,glimmerAgent);$('art-frame').append(glimmerConsole);
const glimmerEvents=new Map(),glimmerSeen=new Map(),glimmerSourceText=new Map();let glimmerBusy=false,glimmerRun=null,glimmerProgress=null,glimmerSource='glimmer';
function glimmerWrap(text){
 // Measure the actual monospace face and visible pane, not an arbitrary character limit.
 glimmerConsole.hidden=false;const probe=document.createElement('div');probe.className='glimmer-line';probe.style.visibility='hidden';glimmerLines.append(probe);
 const style=getComputedStyle(probe),ctx=document.createElement('canvas').getContext('2d');ctx.font=style.font;
 const width=Math.max(80,glimmerLines.clientWidth-2),rows=[];let row='';
 for(const c of Array.from(text)){if(c==='\n'){rows.push(row);row='';continue}if(row&&ctx.measureText(row+c).width>width){rows.push(row);row=''}row+=c}if(row)rows.push(row);probe.remove();return rows;
}
function renderGlimmer(){
 const now=Date.now();for(const [id,at] of glimmerSeen)if(now-at>=1860000)glimmerSeen.delete(id);for(const [id,e] of glimmerEvents)if(now-e.at>=1800000){e.el.remove();glimmerEvents.delete(id)}
 const rows=[...glimmerEvents.values()];for(const e of rows)e.el.hidden=false;
 if(rows.length||glimmerProgress){glimmerConsole.hidden=false;const sample=rows[0]?.el||glimmerProgress;const rowHeight=sample.getBoundingClientRect().height||parseFloat(getComputedStyle(sample).lineHeight)||20;const capacity=Math.max(1,Math.floor(glimmerLines.clientHeight/rowHeight));for(const e of rows.slice(0,Math.max(0,rows.length-capacity))){e.el.remove();glimmerEvents.delete(e.id)}if(glimmerProgress&&glimmerEvents.size>=capacity)glimmerEvents.values().next().value.el.hidden=true}
 while(glimmerSourceText.size>160)glimmerSourceText.delete(glimmerSourceText.keys().next().value);while(glimmerSeen.size>1000)glimmerSeen.delete(glimmerSeen.keys().next().value);glimmerConsole.hidden=glimmerEvents.size===0&&!glimmerProgress;
}
// Join consecutive public-output chunks; producer chunk boundaries are not line breaks.
const glimmerInitialPhases=new Map();
function glimmerLogicalEvents(value,now){const groups=[],run=glimmerRun||'initial';let init=glimmerInitialPhases.get(run),initGroup=null,progress=null,separated=false;for(const e of (Array.isArray(value.events)?value.events:[]).slice(-40)){
 if(!e||typeof e.id!=='string'||!['output','tool','status','progress'].includes(e.kind)||typeof e.text!=='string'||!Number.isFinite(e.at)||e.at>now+5000||now-e.at>=1800000)continue;
 const text=e.text.slice(0,240),phase=e.kind==='status'?text.trim().replace(/\.$/,''):'';
 // Public progress is one ephemeral line; substantive activity supersedes it.
 if(e.kind==='progress'){progress=text.trim();separated=true;continue}
 // Ignore legacy placeholders without manufacturing a replacement.
 if(phase==='Thinking'){separated=true;continue}
 if(phase==='Writing')continue;
 progress=null;
 if(['Starting','Reading prompt'].includes(phase)){
   if(!init){init={parts:[],at:e.at};glimmerInitialPhases.set(run,init)}
   if(!init.parts.includes(phase)){init.parts.push(phase);init.at=Math.max(init.at,e.at)}
   if(!initGroup){initGroup={id:'initial-status',kind:'status',at:init.at,text:''};groups.push(initGroup)}
   initGroup.text=init.parts.map(p=>p+'.').join(' ');initGroup.at=init.at;continue;
 }
 const last=groups.at(-1);if(e.kind==='output'&&!separated&&last?.kind==='output'){last.text+=text;last.at=Math.max(last.at,e.at)}else groups.push({...e,text:phase==='Finished'?'Finished.':['Canceled','Cancelled'].includes(phase)?'Canceled.':text});separated=false;
 }while(glimmerInitialPhases.size>40)glimmerInitialPhases.delete(glimmerInitialPhases.keys().next().value);return {groups,progress}}
function showGlimmerProgress(text){
 if(!text){glimmerProgress?.remove();glimmerProgress=null;return}
 if(!glimmerProgress){glimmerProgress=document.createElement('div');glimmerProgress.className='glimmer-line';glimmerProgress.dataset.kind='progress';glimmerProgress.dataset.transient='progress';glimmerProgress.style.opacity='.68';glimmerProgress.style.fontStyle='italic';glimmerProgress.style.whiteSpace='pre-wrap';glimmerProgress.style.overflowWrap='anywhere'}
 if(glimmerProgress.textContent!==text)glimmerProgress.textContent=text;
 glimmerLines.append(glimmerProgress)
}
async function pollGlimmer(){
 if(stationSuspended()||glimmerBusy)return;glimmerBusy=true;try{const response=await fetch('/api/glimmer',{cache:'no-store',signal:AbortSignal.timeout(1500)});if(!response.ok)return;const value=await response.json();const now=Date.now();const source=value.source==='neutrino-2'?'neutrino-2':'glimmer';if(source!==glimmerSource){for(const e of glimmerEvents.values())e.el.remove();glimmerEvents.clear();glimmerSeen.clear();glimmerSourceText.clear();glimmerInitialPhases.clear();showGlimmerProgress(null);glimmerRun=null;glimmerSource=source}const label=value.active===true&&typeof value.label==='string'?value.label:'';glimmerAgent.textContent=label;glimmerConsole.setAttribute('aria-label',label?label+' live output':'Local public activity');if(typeof value.run==='string')glimmerRun=value.run;const projection=glimmerLogicalEvents(value,now);for(const e of projection.groups){const sourceId=(glimmerRun||'initial')+':'+e.id,text=e.text;if(glimmerSourceText.get(sourceId)===text)continue;glimmerSourceText.set(sourceId,text);const parts=glimmerWrap(text);for(const [i,part] of parts.entries()){const id=sourceId+':'+i,existing=glimmerEvents.get(id);if(existing){if(existing.el.textContent!==part){existing.el.textContent=part;existing.at=e.at;glimmerSeen.set(id,e.at)}continue}if(glimmerSeen.has(id))continue;
 const el=document.createElement('div');el.className='glimmer-line';el.dataset.kind=e.kind;el.textContent=part;glimmerLines.append(el);glimmerSeen.set(id,e.at);glimmerEvents.set(id,{id,at:e.at,el});}
 }showGlimmerProgress(projection.progress)}catch{}finally{glimmerBusy=false;renderGlimmer()}}
void pollGlimmer();setInterval(pollGlimmer,750);

let latest=null,seenArt=null,streamedMedia=null;
let nowPlayingView=false;
const albumTile=document.querySelector('.cover-frame');
function fitFocusTitle(){
 if(!nowPlayingView)return;const t=$('track-title');if(!t||!t.clientWidth)return;
 t.style.fontSize='42px';for(let n=42;n>=28;n--){t.style.fontSize=n+'px';if(t.scrollWidth<=t.clientWidth+1)break}
}
function setNowPlayingView(open){
 nowPlayingView=Boolean(open);document.documentElement.dataset.nowPlaying=String(nowPlayingView);
 albumTile?.setAttribute('aria-label',nowPlayingView?'Return to Station':'Open Now Playing');
 albumTile?.setAttribute('aria-pressed',String(nowPlayingView));
 if(albumTile)albumTile.title=nowPlayingView?'Return to Station (Esc)':'Open Now Playing';
 if(nowPlayingView)requestAnimationFrame(fitFocusTitle);else $('track-title').style.removeProperty('font-size');

}
albumTile?.addEventListener('click',()=>setNowPlayingView(!nowPlayingView));
albumTile?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setNowPlayingView(!nowPlayingView)}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nowPlayingView&&!document.querySelector('.station-dialog[open]')){e.preventDefault();setNowPlayingView(false);albumTile?.focus()}});

function ago(ms){if(!ms)return 'unavailable';let s=Math.max(0,(Date.now()-ms)/1000);if(s<5)return 'just now';if(s<60)return Math.round(s)+'s ago';if(s<3600)return Math.floor(s/60)+'m ago';if(s<86400)return Math.floor(s/3600)+'h ago';return new Date(ms).toLocaleDateString([], {month:'short',day:'numeric'})}
function ttime(ms){if(!ms)return '—';return new Date(ms).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}
function fresh(x,ms){return !!x?.value&&!x.error&&Date.now()-x.at<ms}
function rail(id,val){$(id).style.width=(Number.isFinite(val)?clip(val):0)+'%'}
function tick(){const d=new Date(),p=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(d),v=k=>p.find(x=>x.type===k)?.value;txt('clock',v('hour')+':'+v('minute'));txt('ampm',v('dayPeriod'));txt('date',d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}));mediaTime()}
function mediaTime(){const v=latest?.media?.value;if(v?.live===true){txt('media-time',v.source==='webcast'?'WEBCAST.SOCIAL':'LIVE');rail('media-fill',0);return}if(!v||!Number.isFinite(v.position)||!Number.isFinite(v.duration)||v.duration<=0){txt('media-time','—');rail('media-fill',0);return}let p=v.position;if(v.state==='playing'&&fresh(latest.media,30000))p+=Date.now()-latest.media.at;p=Math.min(p,v.duration);let f=x=>Math.floor(x/60000)+':'+String(Math.floor(x/1000)%60).padStart(2,'0');txt('media-time',f(p)+' / '+f(v.duration));rail('media-fill',p/v.duration*100)}
function range(rows,key){return rows.filter(r=>Number.isFinite(r[key]))}
function highest(rows,key){let a=range(rows,key);return a.length?a.reduce((best,r)=>r[key]>best[key]?r:best,a[0]):null}
function currentMetrics(d){const m=d.machine?.value,g=d.gpu?.value;return {cpu:m?.cpu,ram:m?.ramTotal?100*m.ramUsed/m.ramTotal:null,gpu:g?.util,vram:g?.total?100*g.used/g.total:null}}
function displayOverviews(d){
 const w=d.work?.value,b=d.board?.value,online=fresh(d.work,30000),dot=$('bridge-dot');dot.classList.toggle('live',online);dot.classList.toggle('stale',!!w&&!online);
 txt('bridge-text',online?(w.counts.running?w.counts.running+' local job'+(w.counts.running===1?'':'s')+' running':'Local queue idle'):w?'Local queue / last known':'Local queue unavailable');
 txt('board-live',fresh(d.board,120000)&&b?'Board: '+b.counts.doing+' working / '+b.counts.review+' review':b?'Board read '+ago(d.board.at):'Board status unavailable');
 renderStationMessage(d.stationMessage?.value??null);
}
function resetCountdown(at,now=Date.now()){
 if(!Number.isFinite(at)||at<=0)return null
 const delta=at-now
 if(delta<=0)return 'reset due'
 const hours=Math.floor(delta/3600000)
 if(hours<1)return '<1h'
 return (hours>=24?Math.floor(hours/24)+'d ':'')+(hours%24)+'h'
}
function displayProviderUsage(p){
 const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0
 const money=v=>finite(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v):'—'
 const o=p?.openrouter?.value,b=p?.openai?.value,c=p?.codex?.value
 function set(id,v,low,title){const n=$(id);n.textContent=v;n.classList.toggle('ai-low',!!low);n.title=title||''}
 const available=o?.available,purchased=o?.purchased
 set('ai-or',finite(available)?money(available):finite(purchased)?money(purchased)+'*':'—',finite(available)&&available<10,finite(available)?'Purchased '+money(purchased)+' + grants '+money(o.grants):'Purchased funds only; grants unavailable')
 set('ai-budget',finite(b?.estimatedRemaining)?'≈'+money(b.estimatedRemaining):'—',finite(b?.estimatedRemaining)&&b.estimatedRemaining<15,'Partial $100/month estimate: all BYOK at list price; direct OpenAI usage not included')
 const host=$('ai-codex-windows');host.replaceChildren()
 const windows=c?.windows||[]
 for(const w of windows.length?windows:[{}]){
  const row=document.createElement('div');row.className='ai-usage-row';const label=document.createElement('span'),value=document.createElement('b')
  const duration=finite(w.minutes)?w.minutes%1440===0?w.minutes/1440+'d':w.minutes%60===0?w.minutes/60+'h':w.minutes+'m':''
  const countdown=resetCountdown(w.resetsAt),expired=countdown==='reset due'
  label.textContent='Codex'+(duration?' '+duration:'')
  if(countdown)label.textContent+=expired?' · reset due':' · reset in '+countdown
  value.textContent=finite(w.remaining)&&!expired?Math.round(w.remaining)+'%':'—';value.classList.toggle('ai-low',finite(w.remaining)&&w.remaining<15&&!expired)
  if(w.resetsAt)row.title='Resets '+new Date(w.resetsAt).toLocaleString();row.append(label,value);host.append(row)
 }
 set('ai-credits',finite(c?.credits)?Math.floor(c.credits).toLocaleString():'—',finite(c?.credits)&&c.credits<25,'Extra Codex credits, not USD')
 const stamps=[p?.openrouter?.at,p?.codex?.at].filter(finite),last=stamps.length?Math.min(...stamps):0
 $('ai-usage-status').textContent=last?(Date.now()-last>300000?'Stale · '+ago(last):'*Partial · '+ago(last)):'Balances unavailable'
 $('ai-usage-status').title='Provider status only. No hard cutoff. Missing provider data shown as —.'
}
function projectedSignals(d){
 const rows=d.series?.value?.rows||[],rp=highest(rows,'ram'),vp=highest(rows,'vram'),signals=[],seen=new Set();
 if(rp&&rp.ram>=85)signals.push({at:rp.at,title:'RAM reached '+rp.ram+'%',detail:'Measured resource history',level:'warning'});
 if(vp&&vp.vram>=90)signals.push({at:vp.at,title:'VRAM reached '+vp.vram+'%',detail:'Measured resource history',level:'warning'});
 const authored=(Array.isArray(d.stationSignals)?d.stationSignals:[]).filter(e=>e&&Number.isSafeInteger(e.id)&&e.id>0&&Number.isSafeInteger(e.at)&&e.at>0&&typeof e.actor==='string'&&e.actor.trim()&&typeof e.text==='string'&&e.text.trim()).sort((a,b)=>b.at-a.at||b.id-a.id);
 for(const e of authored){if(seen.has(e.id))continue;seen.add(e.id);signals.push({id:e.id,at:e.at,title:e.actor+' signals:',detail:e.text,level:'neutral'});if(seen.size>=100)break}
 return signals.sort((a,b)=>b.at-a.at||(b.id||0)-(a.id||0));
}
function displayCharts(d){
 const vals=currentMetrics(d),m=d.machine?.value,g=d.gpu?.value;txt('cpu',fmt(vals.cpu));txt('ram',fmt(vals.ram));txt('gpu',fmt(vals.gpu));txt('vram',fmt(vals.vram));ram.classList.toggle('metric-alert',fresh(d.machine,10000)&&Number.isFinite(vals.ram)&&vals.ram>=90);vram.classList.toggle('metric-alert',fresh(d.gpu,15000)&&Number.isFinite(vals.vram)&&vals.vram>=90);
 const rows=d.series?.value?.rows||[],last=d.series?.value?.latest||0;
 let s=$('series-age');s.textContent=last?'60 MIN / '+(Date.now()-last<90000?'ACTUAL':('LAST '+ago(last).toUpperCase())):'HISTORY UNAVAILABLE';s.classList.toggle('live',!!last&&Date.now()-last<90000);s.classList.toggle('stale',!!last&&Date.now()-last>=90000);
 const now=Date.now(),from=now-3600000;
 function graph(key,klass){
  const raw=rows.filter(r=>Number.isFinite(r[key])&&r.at>=from&&r.at<=now+5000);
  if((key==='cpu'||key==='ram')&&fresh(d.machine,10000)&&Number.isFinite(vals[key]))raw.push({at:d.machine.at,[key]:vals[key]});
  if((key==='gpu'||key==='vram')&&fresh(d.gpu,15000)&&Number.isFinite(vals[key]))raw.push({at:d.gpu.at,[key]:vals[key]});
  const poly=document.querySelector('.'+klass);const coords=raw.map(r=>[clip((r.at-from)/3600000*100)*4.2,130-clip(r[key])*1.3]);poly.setAttribute('points',coords.length>=2?coords.map(p=>p.map(x=>x.toFixed(1)).join(',')).join(' '):'');let dot=poly.parentNode.querySelector('.'+klass+'-marker');if(!dot){dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('class',klass+'-marker plot-marker');dot.setAttribute('r','2.8');poly.parentNode.append(dot)}const last=coords.at(-1);dot.style.visibility=last?'visible':'hidden';if(last)dot.style.transform='translate('+last[0]+'px,'+last[1]+'px)'
 }
 graph('cpu','cpu-line');graph('ram','ram-line');graph('gpu','gpu-line');graph('vram','vram-line');
 const rp=highest(rows,'ram'),vp=highest(rows,'vram');
 txt('ram-peak',rp?'RAM hist. peak '+rp.ram+'%':'RAM peak —');txt('vram-peak',vp?'VRAM hist. peak '+vp.vram+'%':'VRAM peak —');
 txt('cpu-detail',m?(fresh(d.machine,10000)?'LIVE · ':'LAST '+ago(d.machine.at)+' · ')+m.logical+' threads · '+(m.ramUsed/2**30).toFixed(1)+' / '+(m.ramTotal/2**30).toFixed(1)+' GiB':'CPU / RAM unavailable');
 txt('gpu-detail',g?(fresh(d.gpu,15000)?'LIVE · ':'LAST '+ago(d.gpu.at)+' · ')+g.name.replace('NVIDIA GeForce ','')+' · '+fmt(g.temp)+'°C · '+(g.used/1024).toFixed(1)+' GiB VRAM':'GPU unavailable');
 const source=projectedSignals(d);
 const list=$('events');list.replaceChildren(...source.slice(0,5).map(e=>{let row=document.createElement('div');row.className='event '+(e.level||'neutral');let t=document.createElement('time');t.textContent=ttime(e.at);let title=document.createElement('strong');title.textContent=e.title;let detail=document.createElement('span');detail.textContent=e.detail;row.append(t,title,detail);return row}))
 if(m){txt('host',m.host.toUpperCase());let hours=Math.floor(m.uptime/3600),days=Math.floor(hours/24);txt('uptime',(days?days+'d ':'')+(hours%24)+'h')}
 for(const l of ['C','D','E']){
  const x=d.disk?.value?.[l],id=l.toLowerCase(),known=Number.isFinite(x?.free)&&Number.isFinite(x?.total)&&x.total>0&&x.free>=0&&x.free<=x.total;
  rail(id+'-fill',known?(1-x.free/x.total)*100:0);
  txt(id+'-free',known?(x.free>2**40?(x.free/2**40).toFixed(1)+' TiB':Math.round(x.free/2**30)+' GiB')+' free'+(fresh(d.disk,45000)?'':' · stale'):'Unavailable');
  $(id+'-free').title=known?Math.round(x.free/2**30)+' GiB free of '+Math.round(x.total/2**30)+' GiB · '+Math.round((1-x.free/x.total)*100)+'% used':'Disk telemetry unavailable';
 }

 const rec=d.recordings?.value;if(rec&&Number.isFinite(rec.count)){txt('recording-hours',Number.isFinite(rec.seconds)?(rec.durationKnown?(rec.seconds/3600).toFixed(1):'≥ '+(rec.seconds<3600?(Math.floor(rec.seconds/36)/100).toFixed(2):(Math.floor(rec.seconds/360)/10).toFixed(1)))+' h':'— h');txt('recording-count','')}else{txt('recording-hours','— h');txt('recording-count','')}
}
// Only actual aligned Webcast marker references from the owner's existing art host; Spotify's original validation is unchanged.
function mediaArtReference(source,metadataState,art,state){
 if(typeof art!=='string'||art.length>1200||/[\x00-\x20\x7f\\]/.test(art)||!/^https?:\/\//i.test(art))return null
 if(source==='webcast'&&metadataState!=='aligned'&&!(metadataState==='broadcast-current'&&['paused','stopped'].includes(state)))return null
 try{const u=new URL(art);return ['http:','https:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?art:null}catch{return null}
}
// Keep a previously loaded cover only for one bounded transition window.
function createAlbumArtGrace({getCover,getEmpty,makeImage,delay=setTimeout,cancelDelay=clearTimeout}){
 let source=null,wanted=undefined,shown=null,pending=null,timer=null;
 const stopTimer=()=>{if(timer!==null){cancelDelay(timer);timer=null}};
 function drop(){const cover=getCover();cover.hidden=true;getEmpty().hidden=false;cover.removeAttribute('src');shown=null}
 function cancelPending(){if(pending){pending.onload=null;pending.onerror=null;pending.removeAttribute('src');pending=null}}
 function update(key,url){
  // A known source/station change never carries over someone else's artwork.
  if(key!==null&&source!==key){stopTimer();cancelPending();drop();source=key;wanted=undefined}
  if(url===wanted)return;
  wanted=url;cancelPending();
  if(url&&url===shown){stopTimer();return}
  if(shown&&timer===null){timer=delay(()=>{timer=null;drop()},3000)}
  if(!url)return;
  const next=makeImage();pending=next;
  next.onload=()=>{
   if(pending!==next||wanted!==url||!(next.naturalWidth>0))return;
   pending=null;next.onload=null;next.onerror=null;stopTimer();
   const cover=getCover();next.id=cover.id;next.alt=cover.alt;next.hidden=false;
   // The actual loaded element becomes visible; no second image request/flicker.
   cover.replaceWith(next);getEmpty().hidden=true;shown=url;
  };
  next.onerror=()=>{if(pending===next){pending=null;next.onload=null;next.onerror=null}}
  next.src=url;
 }
 return {update};
}
const albumArt=createAlbumArtGrace({getCover:()=>$('album-art'),getEmpty:()=>$('cover-empty'),makeImage:()=>new Image()});
function displayAmbient(d){
 const live=d.preview?.value;const backup=d.archive?.value?.art;const frame=live||backup;
 if(frame?.id&&frame.id!==seenArt){const image=$('ambient-art');image.onload=()=>{if(image.naturalWidth>0&&image.naturalHeight>0)document.documentElement.style.setProperty('--gallery-height-ratio',String(image.naturalHeight/image.naturalWidth));image.hidden=false;$('art-empty').hidden=true;seenArt=frame.id};image.onerror=()=>{if(!seenArt){image.hidden=true;$('art-empty').hidden=false}};image.src='/ambient.png?id='+encodeURIComponent(frame.id)}
 const playing=document.documentElement.dataset.mode==='music';
 const mode=$('ambient-mode');
 if(playing){mode.textContent='Music';mode.classList.add('live');mode.classList.remove('stale');txt('art-label','');txt('art-time','')}
 else if(live){const valid=Date.now()-live.observedAt<35000&&!d.preview.error;mode.textContent=valid?'Live':'Last frame';mode.classList.toggle('live',valid);mode.classList.toggle('stale',!valid);
 txt('art-label',(live.generator==='loyal-puli-30b'?'Puli':'Kiosk')+' · '+(live.online?'displayed artwork':'retained frame'));txt('art-time',(valid?'Mirrored ':'Last update ')+ago(live.observedAt)+(live.online?'':' · generator unavailable'))}
 else if(backup){mode.textContent='ARCHIVE FALLBACK';mode.classList.add('stale');txt('art-label','Latest indexed artwork');txt('art-time',ago(backup.at))}
 const m=d.media?.value;const isPlaying=m?.state==='playing'&&fresh(d.media,35000);document.querySelector('.output').dataset.playing=String(isPlaying);document.querySelector('.output').dataset.source=m?.source==='webcast'?'webcast':m?.source==='spotify'?'spotify':'';txt('output-heading',isPlaying?'Now playing':'Gallery');
 const sourceKey=m?.source==='webcast'?'webcast:'+String(m.stationId||''):m?.source==='spotify'?'spotify':null;
 albumArt.update(sourceKey,mediaArtReference(m?.source,m?.metadataState,m?.art,m?.state));
 if(m){txt('track-title',m.title||'No track playing');txt('track-artist',m.artist||(m.source==='webcast'?(m.stationTitle||'Webcast live'):'Rain · Spotify'));txt('media-state',fresh(d.media,35000)?m.state.toUpperCase():'LAST KNOWN');mediaTime();if(nowPlayingView)requestAnimationFrame(fitFocusTitle)}
}
function displayWeather(d){const w=d.weather?.value;if(!w){txt('temperature','—°');txt('weather-desc','NWS unavailable');return}
 const current=Number.isFinite(w.current)&&Number.isFinite(w.observedAt)&&Date.now()-w.observedAt<2*3600000;
 txt('temperature',(current?w.current:(w.periods[0]?.temp??'—'))+'°');txt('weather-desc',(current?(w.description||'Observed'):(w.periods[0]?.desc||'Hourly forecast')+' · forecast')+(fresh(d.weather,30*60000)?'':' · stale'));
 $('weather-hours').replaceChildren(...w.periods.slice(1,4).map(p=>{const s=document.createElement('span');s.append(document.createTextNode(new Date(p.at).toLocaleTimeString([], {hour:'numeric'})+' '));const b=document.createElement('b');b.textContent=p.temp+'°';s.append(b);return s}))
}
async function update(){if(stationSuspended())return;try{const r=await fetch('/api/status',{cache:'no-store'});if(!r.ok)throw Error();latest=await r.json();if(streamedMedia?.at>latest.media?.at)latest.media=streamedMedia;displayOverviews(latest);displayProviderUsage(latest.providerUsage);renderAgents(latest);renderIII();displayCharts(latest);renderTicker(latest);displayAmbient(latest);displayWeather(latest);txt('updated','REFRESH '+ttime(latest.at))}catch{txt('bridge-text','Display data disconnected');$('bridge-dot').classList.remove('live');txt('updated','REFRESH FAILED')}}
document.addEventListener('station-media-state',e=>{
 const m=e.detail;if(!m?.value||!Number.isSafeInteger(m.at)||m.at<=(streamedMedia?.at||0))return;
 streamedMedia=m;if(latest&&m.at>=(latest.media?.at||0)){latest.media=m;displayAmbient(latest)}
});
document.addEventListener('station-art-mode',()=>{if(latest)displayAmbient(latest)});
tick();setInterval(()=>{if(!stationSuspended())tick()},1000);update();setInterval(update,2000);
document.addEventListener("station-display-power",()=>{if(!stationSuspended()){tick();void update();void pollGlimmer();void audioUpdate();void pollIII()}});


// Deliberate, read-only drill-ins. No agent actions or playback controls.
const dlg=document.createElement('dialog');dlg.className='station-dialog';dlg.setAttribute('aria-labelledby','detail-title');
const shell=document.createElement('div');shell.className='detail-shell';
const header=document.createElement('div');header.className='detail-header';const heading=document.createElement('h2');heading.id='detail-title';const close=document.createElement('button');close.className='detail-close';close.type='button';close.textContent='Close ×';close.setAttribute('aria-label','Close detail');header.append(heading,close);
const detailBody=document.createElement('div');detailBody.className='detail-body';shell.append(header,detailBody);dlg.append(shell);document.body.append(dlg);
let idleTimer,lastTrigger;
function wakeCursor(){document.documentElement.classList.remove('cursor-idle');clearTimeout(idleTimer);if(!dlg.open)idleTimer=setTimeout(()=>{if(!dlg.open)document.documentElement.classList.add('cursor-idle')},5000)}
addEventListener('pointermove',wakeCursor,{passive:true});addEventListener('pointerdown',wakeCursor,{passive:true});addEventListener('keydown',wakeCursor);wakeCursor();
close.onclick=()=>dlg.close();dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});dlg.addEventListener('close',()=>{lastTrigger?.focus();wakeCursor()});
function line(label,value,detail){const el=document.createElement('div');el.className='detail-line';const l=document.createElement('span');l.textContent=label;const r=document.createElement('strong');r.textContent=value??'Unavailable';el.append(l,r);if(detail){const p=document.createElement('small');p.textContent=detail;el.append(p)}detailBody.append(el)}
function note(value){const p=document.createElement('p');p.className='detail-note';p.textContent=value;detailBody.append(p)}
function stats(rows,key){const m=rows.filter(r=>Number.isFinite(r[key]));if(!m.length)return null;const a=m.map(r=>r[key]);return {low:Math.min(...a),high:Math.max(...a),avg:a.reduce((x,y)=>x+y,0)/a.length,n:a.length}}
function openDetail(kind,trigger){
 if(!latest)return;lastTrigger=trigger;detailBody.replaceChildren();const d=latest;
 if(kind==='cpu'||kind==='gpu'){
   const cpu=kind==='cpu';heading.textContent=cpu?'Processor & system memory':'Graphics & video memory';const k=cpu?['cpu','ram']:['gpu','vram'],rows=d.series?.value?.rows||[];
   note('Actual 30-second resource history. The chart shows the most recent hour; missing data is not invented.');
   const chart=document.querySelector(cpu?'#chart-1':'#chart-2').cloneNode(true);chart.removeAttribute('id');chart.classList.add('detail-chart');detailBody.append(chart);
   for(const key of k){const m=stats(rows,key);line(key.toUpperCase(),m?fmt(m.avg)+'% average':null,m?'Range '+m.low+'–'+m.high+'% · '+m.n+' measured samples':null)}
   if(cpu&&d.machine?.value){let m=d.machine.value;line('CPU',m.cpuName,m.logical+' threads');line('RAM',(m.ramUsed/2**30).toFixed(1)+' / '+(m.ramTotal/2**30).toFixed(1)+' GiB','Last read '+ago(d.machine.at))}
   else if(d.gpu?.value){let g=d.gpu.value;line('GPU',g.name,fmt(g.temp)+'°C · '+(g.used/1024).toFixed(1)+' / '+(g.total/1024).toFixed(1)+' GiB VRAM');line('Telemetry sample',ago(d.gpu.at))}
 }else if(kind==='signals'){
   heading.textContent='Local diagnostics';const w=d.work?.value,b=d.board?.value;if(w){for(const [label,key] of [['Awaiting input','needs_input'],['Failed','failed'],['Running','running'],['Queued','queued'],['Awaiting review','awaiting_review'],['Interrupted','interrupted']])line(label,String(w.counts[key]||0));if(w.attention?.length)line('Oldest attention update',ago(w.attention[0].updated),'Timestamp of recorded status; not a claim that work is stuck.');line('Local source',ago(d.work.at))}else note('Local queue status unavailable.');if(b){if(b.oldest)line('Oldest open board item',b.oldest.title,({todo:'To do',doing:'In progress',review:'Review'}[b.oldest.state]||'Open')+' / Updated '+ago(b.oldest.updated));line('Board working / review',b.counts.doing+' / '+b.counts.review,'Authorized board snapshot · '+ago(d.board.at))}note('No task bodies, chat, or dispatch controls are included.')
 }else if(kind==='events'){
   heading.textContent='Station signal history';note('Important agent-authored signals and measured resource warnings.');for(const e of projectedSignals(d))line(ttime(e.at)+' · '+e.title,e.detail)
 }else if(kind==='ambient'){
   heading.textContent='Visual output';const p=d.preview?.value;if(p){line('Current gallery model',p.generator,p.online?'Generator available':'Generator unavailable; displaying retained frame');line('Displayed at',ttime(p.displayedAt));line('Preview last observed',ago(p.observedAt),'Exact hash-verified frame from the current Mac gallery.');line('Frame',p.id.slice(0,8))}else note('Actual gallery preview unavailable; archived image may be shown as a labelled fallback.');
   if(d.media?.value){line('Playback',d.media.value.state,'Rain read-only metadata · '+ago(d.media.at));line('Visual response','Numeric features only','No audio recorded or transferred.')}
 }else if(kind==='weather'){
   heading.textContent='Providence · National Weather Service';const v=d.weather?.value;if(v){line('Observed temperature',Number.isFinite(v.current)?v.current+'°F':'Unavailable','Observation '+ago(v.observedAt)+' · '+(v.description||''));for(const p of v.periods)line(ttime(p.at),p.temp+'° '+p.unit,p.desc+(Number.isFinite(p.rain)?' · '+p.rain+'% precipitation':''));line('Source refresh',ago(d.weather.at),'Official NWS forecast / station observation')}else note('NWS data currently unavailable.')
 }else{
   heading.textContent='Storage';for(const drive of ['C','D','E']){const v=d.disk?.value?.[drive];line(drive+': free space',v?(v.free/2**30).toFixed(1)+' GiB':'Unavailable',v?(v.total/2**30).toFixed(1)+' GiB total · '+fmt(100*v.free/v.total)+'% free':null)}
   if(d.recordings?.value)line('Archived recordings',Number.isFinite(d.recordings.value.seconds)?(d.recordings.value.durationKnown?(d.recordings.value.seconds/3600).toFixed(2):'≥ '+(Math.floor(d.recordings.value.seconds/36)/100).toFixed(2))+' h':'Duration unavailable',String(d.recordings.value.known??0)+' / '+d.recordings.value.count+' records with verified indexed duration; unindexed records are not estimated.');line('Disk reading',ago(d.disk?.at))
 }
 dlg.showModal();wakeCursor();close.focus();
}
for(const [selector,kind,label] of [['#signals','signals','Open local diagnostic details'],['.chart-grid .chart:first-child','cpu','Open CPU and memory history details'],['.chart-grid .chart:last-child','gpu','Open GPU and VRAM history details'],['#events','events','Open observed signal history'],['#art-frame','ambient','Open visual output details'],['.weather','weather','Open Providence weather detail'],['.footer','storage','Open storage and archive detail']]){
 const el=document.querySelector(selector);if(!el)continue;el.classList.add('drillable');el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-label',label);el.addEventListener('click',()=>openDetail(kind,el));el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetail(kind,el)}})
}

const audioById=id=>document.getElementById(id);
let audioBusy=false;
async function audioUpdate(){
 if(stationSuspended())return;
 if(audioBusy)return;audioBusy=true;
 try{
  const r=await fetch('/api/audio',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();
  const states={ready:'Listening for wake',listening:'Recording',transcribing:'Transcribing',starting:'Starting',error:'Mic error',off:'Off',unavailable:'Unavailable',busy:'Busy'};
  const j=audioById('jarvis-state');j.textContent=states[d.phase]||'Unavailable';j.className=['listening','transcribing','starting','busy'].includes(d.phase)?'alert':d.phase==='ready'?'':'unavailable';
  const wake=audioById('wake-time');wake.textContent=d.lastWake?new Date(d.lastWake).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):'Not observed';wake.className='neutral';
  const t=audioById('talk-state'),talk={idle:'Idle',queued:'Queued',in_progress:'In progress',delivered:'Delivered',failed:'Failed',uncertain:'Uncertain',unavailable:'Unavailable'};
  t.textContent=talk[d.talk?.state]||'Unavailable';t.className=['queued','in_progress','failed','uncertain'].includes(d.talk?.state)?'alert':d.talk?.state==='unavailable'?'unavailable':'';
  const observed=(Array.isArray(d.points)?d.points:[]).filter(x=>Number.isFinite(x.at)&&Number.isFinite(x.rms)&&x.rms>=0&&x.rms<=32768&&x.at>=d.at-45000&&x.at<=d.at+1000);
  const running=['ready','listening','transcribing','busy'].includes(d.phase);
  const live=running&&d.metricFresh===true&&observed.length>0;
  const source=audioById('audio-source');
  source.textContent=d.phase==='error'?'ERROR':d.phase==='off'?'OFF':live?'LIVE':running&&observed.length?'STALE':'UNAVAILABLE';
  source.className='fresh '+(live?'live':'stale');
  // Historical recording points are not a live waveform. On microphone
  // failure, stop, or stale telemetry, clear every live graph layer promptly;
  // the separate historical timeline and last wake remain truthful.
  const points=live?observed:[];
  const x=ms=>Math.max(0,Math.min(800,800*(ms-(d.at-45000))/45000)),y=rms=>Math.max(3,Math.min(67,67-64*Math.max(0,Math.min(1,(20*Math.log10(Math.max(1,rms)/32768)+75)/75))));
  audioById('voice-path').setAttribute('points',points.map(p=>x(p.at).toFixed(1)+','+y(p.rms).toFixed(1)).join(' '));
  const spans=audioById('recording-spans');spans.replaceChildren();for(let i=0;i<points.length;i++)if(points[i].recording){let e=document.createElementNS('http://www.w3.org/2000/svg','rect');e.setAttribute('x',x(points[i].at));e.setAttribute('width',Math.max(2,x(points[i+1]?.at||points[i].at+250)-x(points[i].at)));e.setAttribute('height',70);spans.append(e)}
  const marker=audioById('wake-marker');marker.replaceChildren();if(live&&d.lastWake>=d.at-45000&&d.lastWake<=d.at){let e=document.createElementNS('http://www.w3.org/2000/svg','line');e.setAttribute('x1',x(d.lastWake));e.setAttribute('x2',x(d.lastWake));e.setAttribute('y1',0);e.setAttribute('y2',70);marker.append(e)}
  const missing=audioById('voice-unavailable');
  missing.textContent=d.phase==='error'?'Microphone stopped · waiting for recovery':d.phase==='off'?'Microphone is off':d.phase==='starting'?'Microphone starting · waiting for samples':running&&observed.length?'Mic signal stale · waiting for fresh samples':'Mic RMS unavailable · no live waveform';
  missing.hidden=live;renderAudioTimeline(d);renderTalk(d.stationTalk??null);
  audioById('voice-detail').textContent=d.phase==='error'?'Mic error · live signal stopped':d.phase==='off'?'Mic off':live?'Wake / Recording':d.talk?.state==='in_progress'?'Talk receipt: synthesis or playback, not yet delivered':d.talk?.finishedAt?'Last Talk receipt '+new Date(d.talk.finishedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):(d.points?.length?'Last numeric sample '+ago(d.points.at(-1).at):'Mic level unavailable');
 }catch{
  const source=audioById('audio-source');source.textContent='UNAVAILABLE';source.className='fresh stale';
  for(const id of ['jarvis-state','talk-state']){const n=audioById(id);n.textContent='Unavailable';n.className='unavailable'}
  // Do not leave the previous recording's live indicator or shaded waveform
  // on screen when a status fetch fails. Keep historical timeline receipts.
  audioById('voice-path').setAttribute('points','');audioById('recording-spans').replaceChildren();audioById('wake-marker').replaceChildren();
  const missing=audioById('voice-unavailable');missing.textContent='Audio status unavailable';missing.hidden=false;
  audioById('voice-detail').textContent='Last status unavailable';
 }finally{audioBusy=false}
}
audioUpdate();setInterval(audioUpdate,500);

/* Local opt-in layout measurement, no network or user content. */
if(new URLSearchParams(location.search).has('geometry')){
 const geometry=()=>{
  const rect=s=>{const e=document.querySelector(s),b=e?.getBoundingClientRect();return b?{x:b.x,y:b.y,w:b.width,h:b.height,right:b.right,bottom:b.bottom,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth}:null};
  const h=rect('.header'),groups=['.brand','.head-summary','.weather','.clock'].map(selector=>({selector,...rect(selector)}));
  const contained=groups.every(g=>g.x>=h.x&&g.y>=h.y&&g.right<=h.right&&g.bottom<=h.bottom&&g.scrollWidth<=g.clientWidth);
  document.documentElement.dataset.stationGeometry=JSON.stringify({viewport:[innerWidth,innerHeight],scale:devicePixelRatio,header:h,groups,contained,sphere:rect('#art-frame'),cover:rect('.cover-frame'),music:rect('.music-card'),storage:rect('.storage-panel'),events:rect('.event-panel')})
 };
 requestAnimationFrame(()=>{geometry();setTimeout(geometry,750)});
}

/* Original ordered-dither backing. Stable screen-space thresholds prevent
   flicker; only tiny exposed gutter regions are recomputed. No dependencies,
   audio, assets, shader context, or mutable content. */
(function installDitherBacking(){
 if(!matchMedia('(min-width:1800px) and (min-height:1040px)').matches)return;
 const cell=2,frameMs=125,canvas=document.createElement('canvas');
 canvas.id='station-backing';canvas.setAttribute('aria-hidden','true');document.body.prepend(canvas);
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx){canvas.remove();return}
 // Build ordered Bayer thresholds from the elementary 2x2 matrix.
 let bayer=[[0,2],[3,1]];
 while(bayer.length<8){const n=bayer.length;const next=Array.from({length:n*2},()=>Array(n*2));for(let y=0;y<n;y++)for(let x=0;x<n;x++){const v=bayer[y][x]*4;next[y][x]=v;next[y][x+n]=v+2;next[y+n][x]=v+3;next[y+n][x+n]=v+1}bayer=next}
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let frame,active=[],w=0,h=0,schedule=0;
 function build(){
  w=Math.ceil(innerWidth/cell);h=Math.ceil(innerHeight/cell);canvas.width=w;canvas.height=h;frame=ctx.createImageData(w,h);
  const bytes=frame.data;for(let i=0;i<bytes.length;i+=4){bytes[i]=bytes[i+1]=bytes[i+2]=23;bytes[i+3]=255}
  const rects=[...document.querySelectorAll('.header,.signal-panel,.system-panel,.audio-panel,.music-card,#art-frame,.storage-panel,.event-panel')].map(el=>el.getBoundingClientRect());
  active=[];
  for(let y=0;y<h;y++){const yy=y*cell+cell/2,covered=rects.filter(r=>yy>r.top+5&&yy<r.bottom-5);
   for(let x=0;x<w;x++){const xx=x*cell+cell/2;if(covered.some(r=>xx>r.left+5&&xx<r.right-5))continue;
    active.push({i:4*(y*w+x),x:x/w,y:y/h,threshold:(bayer[y&7][x&7]+.5)/64})}}
 }
 function q(value,threshold){return Math.max(0,Math.min(255,Math.floor(value/7+threshold)*7))}
 const start=performance.now();
 function draw(){
  if(!frame||stationSuspended())return;
  if(!document.hidden){const t=reduced.matches?0:(performance.now()-start)/1000;
   for(const p of active){
    // Slowly domain-warp two wave axes. Hue varies coherently across space,
    // while the screen-fixed threshold determines each tiny visible cell.
    const u=p.x+.15*Math.sin(p.y*2.85+t*.06),v=p.y+.12*Math.cos(p.x*3.25-t*.045);
    const hue=2.85*u+2.1*v+1.0*Math.sin(3.5*v-1.5*u+t*.07)+t*.12;
    const wave=.5+.5*Math.sin(4.1*u-2.75*v+Math.sin(3*v+t*.08)+t*.13);
    const h=((hue/(Math.PI*2)%1)+1)%1,sector=h*6,base=Math.floor(sector),f=sector-base;
    const val=31+13*wave,sat=.58+.10*wave,low=val*(1-sat),up=val*(1-sat*(1-f)),down=val*(1-sat*f);
    let r,g,b;switch(base){case 0:r=val;g=up;b=low;break;case 1:r=down;g=val;b=low;break;case 2:r=low;g=val;b=up;break;case 3:r=low;g=down;b=val;break;case 4:r=up;g=low;b=val;break;default:r=val;g=low;b=down;}
    frame.data[p.i]=q(r,p.threshold);frame.data[p.i+1]=q(g,p.threshold);frame.data[p.i+2]=q(b,p.threshold);
   }
   ctx.putImageData(frame,0,0);
  }
  if(!reduced.matches)schedule=setTimeout(draw,document.hidden?1000:frameMs)
 }
 function reset(){clearTimeout(schedule);if(stationSuspended())return;build();draw()}
 document.addEventListener('station-display-power',reset);
 addEventListener('resize',reset,{passive:true});reduced.addEventListener('change',reset);requestAnimationFrame(reset);
})();

/* Deterministic primary-roster layout; no control or dispatch actions. */
let agentExpanded=false,agentSignature='',agentActive=0,agentRows=0,agentDataKnown=false;
const stationStart=Date.now(),seenSignals=new Set(),audioHistory=new Map();
let signalInitialized=false,audioInitialized=false;
function pulseTile(selector,level='good'){
 const tile=document.querySelector(selector);if(!tile||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 tile.classList.remove('edge-pulse-good','edge-pulse-warning');void tile.offsetWidth;
 tile.classList.add(level==='warning'?'edge-pulse-warning':'edge-pulse-good');
}
function observeSignals(rows){
 for(const e of rows){const k=e.at+'|'+e.title+'|'+e.detail;if(seenSignals.has(k))continue;seenSignals.add(k);if(signalInitialized&&e.at>=stationStart)pulseTile('.event-panel',e.level==='warning'?'warning':'good')}
 signalInitialized=true;if(seenSignals.size>1000)seenSignals.clear();
}
let currentMessage=null,messageSignature='',messageHeight=0;
const fixtureMode=location.port==='18774'?new URLSearchParams(location.search).get('messageFixture'):null;
const fixtures={short:{actor:'Preview fixture',importance:74,updatedAt:Date.now(),text:'The new build is ready for your review. I verified the local connection and the changes are visible in the app.'},long:{actor:'Preview fixture',importance:86,updatedAt:Date.now(),text:'The new agent workflow is working end to end. I verified that an active request produces a visible working state, that the profile portrait matches the companion app, and that status clears when the task completes.\n\nThe remaining decision is how much detail you want in the Station message. I would keep the main screen concise and use the available space for important updates rather than background statistics. The display can reclaim that space as soon as the message is cleared.'}};
function stationFixture(value){return fixtureMode==='empty'?null:fixtures[fixtureMode]??value}
function renderStationMessage(value){
 const v=stationFixture(value);const key=JSON.stringify(v);if(key===messageSignature)return;
 messageSignature=key;currentMessage=v&&typeof v.text==='string'&&v.text.trim()&&Number.isInteger(v.importance)?v:null;
 const panel=$('station-message');panel.hidden=!currentMessage;
 if(currentMessage){txt('message-author',currentMessage.actor);txt('message-importance',currentMessage.importance+'%');txt('message-text',currentMessage.text)}
 fitAgentsLayout();
}
function measureMessage(width,font){
 if(!currentMessage)return 0;
 const el=document.createElement('div');el.className='message-measure';
 Object.assign(el.style,{position:'fixed',left:'-200vw',top:'0',visibility:'hidden',width:Math.max(80,width)+'px',fontSize:font+'px'});
 el.textContent=currentMessage.text;document.body.append(el);const h=el.getBoundingClientRect().height;el.remove();return h;
}
function fitMessageText(){
 if(!currentMessage)return;const copy=document.querySelector('.message-copy'),p=$('message-text');if(!copy||copy.clientHeight<=0)return;
 let low=12,high=34,best=12;while(low<=high){const n=Math.floor((low+high)/2);if(measureMessage(copy.clientWidth,n)<=copy.clientHeight+.5){best=n;low=n+1}else high=n-1}
 p.style.fontSize=best+'px';
}
function fitAgentsLayout(){
 const panel=document.querySelector('.diagnostics');if(!panel||!matchMedia('(min-width:1800px) and (min-height:1040px)').matches)return;
 const gap=parseFloat(getComputedStyle(panel).rowGap)||16,h=panel.clientHeight,hasMessage=!!currentMessage,hasAgents=agentDataKnown&&agentActive>0,budget=h-gap*((hasMessage?1:0)+(hasAgents?1:0)+1);
 const minSystem=195,minAudio=230;
 const desiredAgent=hasAgents?64+Math.ceil(agentActive/3)*94:0,minAgent=hasAgents?Math.min(220,desiredAgent):0;
 if(budget<minSystem+minAudio+minAgent)return;
 let msg=0;
 if(hasMessage){
  const width=panel.clientWidth-40,intrinsic=measureMessage(width,34)+77,minimum=measureMessage(width,18)+77;
  const maxMessage=Math.max(92,budget-minSystem-minAudio-minAgent);
  msg=Math.round(Math.min(maxMessage,Math.max(92,Math.min(intrinsic,Math.max(minimum,maxMessage)))));
 }
 const restAfterMessage=budget-msg,agents=Math.round(Math.min(desiredAgent,Math.max(minAgent,restAfterMessage-minSystem-minAudio)));
 const rest=restAfterMessage-agents,sys=Math.round(Math.max(minSystem,Math.min(rest-minAudio,rest*.54))),audio=Math.round(rest-sys);
 panel.style.gridTemplateRows=(hasMessage?msg+'px ':'')+(hasAgents?agents+'px ':'')+sys+'px '+audio+'px';
 messageHeight=msg;requestAnimationFrame(fitMessageText);
}
function renderAgents(d){
 const a=d.agents,known=fresh(a,30000)&&Array.isArray(a.value),rows=known?a.value:[];
 agentActive=rows.filter(r=>r.state==='active').length;agentRows=rows.length;agentDataKnown=known;document.querySelector('.agents-panel').hidden=!known||agentActive===0;
 const open=rows.filter(r=>r.state==='open'||r.state==='attention').length;
 const summary=$('agent-summary');summary.replaceChildren();if(known){const n=document.createElement('b');n.textContent=agentActive?agentActive+' working':(open?'No verified agents working':'No agents working');n.className=agentActive?'active-count':'';const rest=document.createElement('span');rest.textContent='';summary.append(n,rest)}else summary.textContent='Roster unavailable';
 const sign=JSON.stringify([known,rows,agentExpanded]);if(sign===agentSignature)return;agentSignature=sign;
 const list=$('agent-roster');list.replaceChildren();list.dataset.activeCount=String(agentActive);
 if(!known){const p=document.createElement('p');p.className='agent-empty';p.textContent='Cannot verify roster'+(fresh(d.work,30000)?' / '+d.work.value.counts.running+' local running jobs':'');list.append(p)}
 else if(!agentActive){list.hidden=true}
 else{
  list.hidden=false;const shown=rows.filter(r=>r.state==='active');
  for(const r of shown){const item=document.createElement('div');item.className='agent-row '+r.state;item.setAttribute('role','listitem');const dot=document.createElement('i');dot.className='agent-dot';const text=document.createElement('div');const name=document.createElement('strong');name.textContent=r.name;const status=document.createElement('small');status.textContent=r.status+(r.host&&r.host!=='PC'?' / '+r.host:'');text.append(name,status);if(typeof r.portrait==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.portrait)&&r.portrait.length<17100){const image=document.createElement('img');image.className='agent-portrait';image.alt='';image.src=r.portrait;item.append(image)}else{const placeholder=document.createElement('div');placeholder.className='agent-portrait missing';placeholder.setAttribute('aria-label','Portrait unavailable');placeholder.textContent='—';item.append(placeholder)}item.append(text);list.append(item)}
 }
 fitAgentsLayout();
}
addEventListener('resize',fitAgentsLayout,{passive:true});
function renderAudioTimeline(d){
 const now=d.at,from=now-3600000;
 const add=(at,lane,label,state)=>{
  if(!Number.isFinite(at)||at<=0||at>now+1000)return;
  const k=lane+'|'+at+'|'+label;if(audioHistory.has(k))return;audioHistory.set(k,{at,lane,label,state});
  if(audioInitialized&&at>=stationStart)pulseTile('.audio-panel',state==='warning'?'warning':'good')
 };
 add(d.lastWake,'mic','Wake','good');if(d.endedAt&&d.endedAt>=d.lastWake)add(d.endedAt,'mic','Recording ended','neutral');
 if(d.phase==='transcribing')add(d.phaseAt,'mic','Transcribing','neutral');
 if(d.talk?.startedAt)add(d.talk.startedAt,'talk','Talk work began','neutral');
 if(d.talk?.finishedAt)add(d.talk.finishedAt,'talk',d.talk.state==='delivered'?'Talk delivered':d.talk.state==='failed'?'Talk failed':'Talk receipt',d.talk.state==='failed'?'warning':'good');
 audioInitialized=true;
 for(const [k,e] of audioHistory)if(e.at<from)audioHistory.delete(k);
 const rows=[...audioHistory.values()].sort((a,b)=>a.at-b.at);
 for(const lane of ['mic','talk']){
  const track=$('timeline-'+lane);track.replaceChildren();
  for(const e of rows.filter(x=>x.lane===lane)){const mark=document.createElement('i');mark.className='timeline-marker '+e.state;mark.style.left=clip((e.at-from)/3600000*100)+'%';mark.title=e.label+' / '+ttime(e.at);mark.setAttribute('aria-label',mark.title);track.append(mark)}
 }
 const last=rows.at(-1);txt('timeline-last',last?last.label+' / '+ttime(last.at):'No event observed in last hour');
}

/* Refit during allocated-size transitions; no content shrink race. */
if(document.querySelector('.message-copy'))new ResizeObserver(()=>fitMessageText()).observe(document.querySelector('.message-copy'));
/* Fixture-local measurement; no contents or metadata leave the page. */
if(location.port==='18774'&&new URLSearchParams(location.search).has('geometry')){
 function messageGeometry(){
  const p=document.querySelector('.message-copy'),text=$('message-text'),audio=document.querySelector('.audio-panel'),tl=document.querySelector('.audio-timeline');
  const a=audio.getBoundingClientRect(),t=tl.getBoundingClientRect(),visible=!$('station-message').hidden;
  document.documentElement.dataset.messageGeometry=JSON.stringify({visible,copyHeight:p.clientHeight,textHeight:p.scrollHeight,font:getComputedStyle(text).fontSize,fits:!visible||p.scrollHeight<=p.clientHeight+1,audioContained:t.bottom<=a.bottom+.5,audioHeight:a.height,timelineBottom:t.bottom,audioBottom:a.bottom});
 }
 setTimeout(messageGeometry,1200);new ResizeObserver(messageGeometry).observe(document.querySelector('.audio-panel'));
}
/* Native display-only procedural solar illustration.
   Domain-warped multi-octave turbulence; no assets, network, or audio inputs.
   Orthographic central patch of a large imagined disk, continuously evolving. */
// Continuous untethered random angular velocity over the whole hue circle,
// with independent exponential-time relocations to a substantially distant hue.
const SOLAR_HUE_TIME_SCALE=1; // Temporary visual review can use 100; texture clock is separate.
function createSolarHueWander(seed=(Math.random()*4294967296)>>>0,{meanWait=240,transitionScale=1,onJump=null}={}){
 let rng=seed>>>0;
 const random=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return (rng+.5)/4294967296};
 const wait=()=>-Math.log1p(-random())*meanWait;
 const speed=()=>(random()*2-1)*.045,duration=()=>26+18*random();
 const quickEase=x=>x*x*x*(x*(x*6-15)+10);
 const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
 let azimuth=0,driftStart=0,v0=0,v1=speed(),span=duration(),nextEvent=wait(),jump=null;
 function driftAt(t){
  while(t>=driftStart+span){azimuth=wrap(azimuth+span*(v0+v1)*.5);driftStart+=span;v0=v1;v1=speed();span=duration()}
  const x=Math.max(0,Math.min(1,(t-driftStart)/span));
  // Exact integral of smoothstep-interpolated signed velocity, no tether.
  return azimuth+span*(v0*x+(v1-v0)*(x*x*x-.5*x*x*x*x));
 }
 return seconds=>{
  const t=Math.max(0,seconds);
  for(;;){
   if(jump){
    if(t<jump.end)return jump.from+(jump.to-jump.from)*quickEase(Math.max(0,(t-jump.start)/(jump.end-jump.start)));
    azimuth=wrap(jump.to);driftStart=jump.end;v0=0;v1=speed();span=duration();
    nextEvent=jump.end+wait();jump=null;
   }else if(t<nextEvent)return driftAt(t);
   else{
    const from=driftAt(nextEvent),direction=random()<.5?-1:1;
    const delta=direction*(Math.PI/2+random()*Math.PI/2);
    jump={start:nextEvent,end:nextEvent+(2+random())*transitionScale,from,to:from+delta};
    if(onJump)onJump({...jump});
   }
  }
 };
}
const solarBasePalette=[[.12,.011,.002],[.85,.095,.008],[1.,.43,.026],[1.,.88,.42]];
function solarRgbToLab(rgb){
 const [r,g,b]=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
 const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),
       m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),
       n=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 return [.2104542553*l+.793617785*m-.0040720468*n,1.9779984951*l-2.428592205*m+.4505937099*n,.0259040371*l+.7827717662*m-.808675766*n];
}
function solarLabToLinear(L,a,b){
 const l=(L+.3963377774*a+.2158037573*b)**3,
       m=(L-.1055613458*a-.0638541728*b)**3,
       n=(L-.0894841775*a-1.291485548*b)**3;
 return [4.0767416621*l-3.3077115913*m+.2309699292*n,-1.2684380046*l+2.6097574011*m-.3413193965*n,-.0041960863*l-.7034186147*m+1.707614701*n];
}
function solarMaxChroma(L,x,y){
 let low=0,high=.5;
 for(let i=0;i<15;i++){
  const c=(low+high)*.5;
  if(solarLabToLinear(L,x*c,y*c).every(v=>v>=0&&v<=1))low=c;else high=c;
 }
 return low;
}
function createSolarPalette(){
 const info=solarBasePalette.map(rgb=>{
  const [L,a,b]=solarRgbToLab(rgb),C=Math.hypot(a,b),x=a/C,y=b/C;
  return {L,x,y,relative:Math.min(1,C/solarMaxChroma(L,x,y))};
 });
 const result=new Float32Array(12);
 const encode=v=>{const x=Math.min(1,Math.max(0,v));return x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055};
 return angle=>{
  if(Math.abs(angle)<1e-10){result.set(solarBasePalette.flat());return result}
  const cs=Math.cos(angle),sn=Math.sin(angle);
  for(let i=0;i<4;i++){
   const p=info[i],x=p.x*cs-p.y*sn,y=p.x*sn+p.y*cs;
   // Fixed perceptual lightness and same proportion of available sRGB chroma
   // preserve punch without clipping hues that have a narrower gamut.
   const C=p.relative*solarMaxChroma(p.L,x,y),rgb=solarLabToLinear(p.L,x*C,y*C).map(encode);
   result.set(rgb,i*3);
  }
  return result;
 };
}
(function installSolarSim(){
 if(document.body.dataset.stationSolarSim!=='true')return;
 const c=document.createElement('canvas');c.id='solar-sim';c.setAttribute('aria-hidden','true');document.body.prepend(c);
 const gl=c.getContext('webgl',{alpha:false,depth:false,antialias:false,powerPreference:'low-power'});if(!gl){document.body.dataset.stationSolarSim='false';document.body.dataset.stationSun='true';return}
 const compile=(kind,src)=>{const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('Solar shader failed');return s};
 const vs='attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}';
 const fs=`precision highp float;
 uniform vec2 res;uniform float time;uniform vec3 palette[4];
 float hash(vec2 q){vec3 p=fract(vec3(q.xyx)*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
 float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);}
 float fbm(vec2 p){float v=0.,a=.52;mat2 rot=mat2(.86,.51,-.51,.86);for(int k=0;k<5;k++){v+=a*noise(p);p=rot*p*2.03+vec2(11.7,9.2);a*=.51;}return v;}
 void main(){
 vec2 xy=(gl_FragCoord.xy-.5*res)/res.x;vec2 disk=xy*.66;
 float t=time*.0168;vec2 p=xy*13.0+vec2(t*.14,-t*.08);
 vec2 flow=vec2(fbm(p*.72+vec2(t*.12,4.)),fbm(p*.77+vec2(7.,-t*.14)));
 vec2 q=p+3.2*(flow-.5);
 vec2 whorl=vec2(fbm(q*1.47+vec2(t*.08,8.)),fbm(q*1.55+vec2(16.,-t*.10)));
 vec2 f=q+3.2*(whorl-.5);
 float broad=fbm(f*.62+vec2(t*.035,0.));
 float fil=1.-abs(2.*noise(f*3.2+t*.03)-1.);
 float fine=fbm(f*6.0+vec2(t*.06,t*.04));
 float strands=pow(clamp(fil,0.,1.),5.)*.15;
 float density=clamp(.21+broad*.62+strands+(fine-.5)*.27,0.,1.);
 vec3 dark=palette[0],red=palette[1],orange=palette[2],hot=palette[3];
 vec3 color=mix(dark,red,smoothstep(.18,.55,density));color=mix(color,orange,smoothstep(.47,.74,density));color=mix(color,hot,smoothstep(.76,.92,density));
 color*=1.-.10*dot(disk,disk);gl_FragColor=vec4(color,1.);
 }`;
 try{
 const pr=gl.createProgram();gl.attachShader(pr,compile(gl.VERTEX_SHADER,vs));gl.attachShader(pr,compile(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw Error();
 gl.useProgram(pr);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const a=gl.getAttribLocation(pr,'position');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
 const ur=gl.getUniformLocation(pr,'res'),ut=gl.getUniformLocation(pr,'time'),up=gl.getUniformLocation(pr,'palette[0]');let last=-1000,solarStart=null;
 const wander=createSolarHueWander(undefined,{transitionScale:Math.max(1,SOLAR_HUE_TIME_SCALE*.15)}),palette=createSolarPalette();
 function resize(){const w=Math.min(960,innerWidth);c.width=w;c.height=Math.round(w*innerHeight/innerWidth);gl.viewport(0,0,c.width,c.height);gl.uniform2f(ur,c.width,c.height)}
 resize();addEventListener('resize',resize,{passive:true});
 let solarFrame=0;
 function frame(ms){solarFrame=0;if(stationSuspended())return;solarFrame=requestAnimationFrame(frame);if(document.hidden||ms-last<100)return;last=ms;if(solarStart===null)solarStart=ms;gl.uniform1f(ut,ms/1000);gl.uniform3fv(up,palette(wander((ms-solarStart)/1000*SOLAR_HUE_TIME_SCALE)));gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}
 if(!stationSuspended())solarFrame=requestAnimationFrame(frame);
 document.addEventListener("station-display-power",()=>{if(stationSuspended()){cancelAnimationFrame(solarFrame);solarFrame=0}else if(!solarFrame)solarFrame=requestAnimationFrame(frame)});
 }catch{document.body.dataset.stationSolarSim='false';document.body.dataset.stationSun='true'}
})();

/* A routine event ticker shares the existing non-content-bearing Signals feed. */
const tickerStation=document.querySelector('.station');
let tickerRows=[],tickerIndex=0,tickerKey='',currentTalkKey='';
function tickerCycle(){
 const row=document.querySelector('.ticker-routine');row.replaceChildren();
 if(!tickerRows.length)return;
 const track=document.createElement('div');track.className='ticker-track';
 const group=document.createElement('div');group.className='ticker-group';
 for(const e of tickerRows){const item=document.createElement('span');item.className='ticker-item';const t=document.createElement('time');t.textContent=ttime(e.at);const label=document.createElement('strong');label.textContent=e.title;const detail=document.createElement('span');detail.textContent=e.detail;item.append(t,label,detail);group.append(item)}
 track.append(group);row.append(track);
 requestAnimationFrame(()=>{
  if(!track.isConnected)return;
  // A short newsfeed fits once. A longer feed retains the existing continuous crawl.
  const width=group.getBoundingClientRect().width;
  if(!row.clientWidth||width<=row.clientWidth+1){track.style.animation='none';return}
  const copy=group.cloneNode(true);copy.setAttribute('aria-hidden','true');track.append(copy);
  track.style.setProperty('--ticker-distance',width+'px');track.style.setProperty('--ticker-duration',Math.max(12,width/54)+'s');
 });
}
function tickerReports(reports,now=Date.now()){
 const seen=new Set();
 // Only explicitly published, server-attributed reports enter the newsfeed.
 // Server time determines age; latest thirty remain even when older than one day.
 return (Array.isArray(reports)?reports:[]).filter(e=>e&&Number.isSafeInteger(e.id)&&e.id>0&&Number.isSafeInteger(e.at)&&e.at>0&&typeof e.actor==='string'&&e.actor.trim()&&typeof e.text==='string'&&e.text.trim())
  .sort((a,b)=>a.at-b.at||a.id-b.id).filter(e=>{if(seen.has(e.id))return false;seen.add(e.id);return true}).slice(-100).filter((e,i,rows)=>i>=rows.length-30||e.at>=now-86400000)
  .map(e=>({id:e.id,at:e.at,title:e.actor+' reports:',detail:e.text}))
}
function renderTicker(d){
 const rows=tickerReports(d.stationReports,Number.isSafeInteger(d.at)?d.at:Date.now());
 const key=JSON.stringify(rows);if(key!==tickerKey){tickerKey=key;tickerRows=rows;tickerIndex=0;tickerCycle()}
}
let talkMotion=null,talkCurrent=null,talkQueue=[],talkSeen=new Set(),talkLive=new Map();
function talkId(t){return typeof t.id==='string'?t.id:String(t.at)+'|'+t.text}
function talkLabel(t){const live=talkLive.get(talkId(t));return live?.state==='pending'?'Talk / Queued':live?.state==='firing'?'Talk / In progress':'Talk'}
function nextTalk(){
 if(talkCurrent)return;
 const panel=document.querySelector('.ticker-talk'),p=$('ticker-talk-text');
 if(!talkQueue.length){
  if(tickerStation.dataset.talkPresent!=='false'||!panel.hidden){panel.hidden=true;tickerStation.dataset.talkPresent='false';p.textContent='';tickerCycle();requestAnimationFrame(fitAgentsLayout)}return
 }
 const item=talkCurrent=talkQueue.shift();panel.hidden=false;tickerStation.dataset.talkPresent='true';
 txt('ticker-talk-state',talkLabel(item));txt('ticker-talk-time',ttime(item.at));txt('ticker-talk-text',item.text);
 requestAnimationFrame(()=>{
  if(talkCurrent!==item)return;
  const width=panel.clientWidth,distance=width+p.scrollWidth,speed=180;
  if(width<=0||distance<=0){talkCurrent=null;nextTalk();return}
  // Always move all text from outside right to completely outside left.
  // The accepted text is complete; no word/audio timing or early truncation.
  const motion=p.animate([{transform:'translateX('+width+'px)'},{transform:'translateX(-'+p.scrollWidth+'px)'}],{duration:distance/speed*1000,easing:'linear',fill:'both'});
  talkMotion=motion;
  motion.onfinish=()=>{if(talkMotion!==motion||talkCurrent!==item)return;motion.onfinish=null;motion.cancel();talkMotion=null;talkCurrent=null;nextTalk()};
  requestAnimationFrame(fitAgentsLayout)
 });
}
function renderTalk(value){
 const failed=new Set(Array.isArray(value?.failedIds)?value.failedIds:[]);
 if(failed.size){
  talkQueue=talkQueue.filter(t=>!failed.has(talkId(t)));
  if(talkCurrent&&failed.has(talkId(talkCurrent))){if(talkMotion){talkMotion.onfinish=null;talkMotion.cancel()}talkMotion=null;talkCurrent=null}
 }
 const entries=(value?[value,...(Array.isArray(value.queue)?value.queue:[])]:[]).filter(t=>t&&['pending','firing'].includes(t.state)&&typeof t.text==='string'&&t.text.trim()&&t.text.length<=2200&&Number.isFinite(t.at));
 talkLive=new Map(entries.map(t=>[talkId(t),t]));
 for(const t of entries){const id=talkId(t);if(talkSeen.has(id))continue;talkSeen.add(id);talkQueue.push(t)}
 if(talkCurrent)txt('ticker-talk-state',talkLabel(talkCurrent));else nextTalk();
}

new ResizeObserver(()=>fitAgentsLayout()).observe(document.querySelector('.diagnostics'));
/* Resting card: unfiltered public III RSS, only latest observed item. No browsing
   its links, moderation or external images. Parse XML inertly; textContent only. */
let iiiCurrent=null;
function setIIIImage(element,source){
 if(!source){element.hidden=true;element.removeAttribute('src');return}
 if(element.getAttribute('src')===source)return;
 element.hidden=true;
 element.onload=()=>{element.hidden=false;requestAnimationFrame(fitIIIText)};
 element.onerror=()=>{element.hidden=true;requestAnimationFrame(fitIIIText)};
 element.src=source;
}
function renderIII(){
 const card=document.querySelector('.system-panel');if(!card)return;
 const show=true;
 card.dataset.iii=String(show);document.querySelector('.iii-rest').hidden=!show;
 if(!iiiCurrent){txt("iii-title","Latest III submission unavailable");txt("iii-fresh","Waiting for feed");return;}
 // The exact matched official metadata provides both independent references.
 setIIIImage(document.getElementById('iii-icon'),iiiCurrent.iconUrl);
 setIIIImage(document.getElementById('iii-image'),iiiCurrent.imageId);
 txt('iii-title',iiiCurrent.title);txt('iii-domain',iiiCurrent.domain);document.getElementById('iii-domain').dataset.unspam=Date.now()-iiiCurrent.at>900000?'unknown':iiiCurrent.unspam===true?'pass':iiiCurrent.unspam===false?'filtered':'unknown';txt('iii-description',iiiCurrent.description||'No description supplied.');
 txt('iii-date',iiiCurrent.date?new Date(iiiCurrent.date).toLocaleDateString('en-US',{month:'short',day:'numeric'})+' · '+ttime(iiiCurrent.date):'');
 txt('iii-fresh',Date.now()-iiiCurrent.at>900000?'Feed last read '+ago(iiiCurrent.at):'Latest submission');requestAnimationFrame(fitIIIText);
}
async function pollIII(){
 if(stationSuspended())return;
 try{
  const response=await fetch('/api/iii',{cache:'no-store'});if(!response.ok)return;
  const j=await response.json();if(!j?.xml||typeof j.xml!=='string'||j.xml.length>262144||/<!DOCTYPE|<!ENTITY/i.test(j.xml))return;
  const xml=new DOMParser().parseFromString(j.xml,'application/xml');if(xml.querySelector('parsererror'))return;
  const e=xml.querySelector('rss > channel > item');if(!e)return;
  const val=k=>e.querySelector(k)?.textContent?.trim()||'';
  const title=val('title'),link=val('link');if(!title||!link)return;
  const u=new URL(link);if(!['http:','https:'].includes(u.protocol))return;
  let description=val('description').replace(/<p\b[^>]*>\s*<a\b[^>]*>Visit website[\s\S]*$/i,'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  // The feed includes a small HTML suffix; never insert HTML or click links.
  let imageId=null,iconUrl=null,unspam=null;
  try{const guid=new URL(val('guid')),m=j.metadata;
   if(m&&guid.origin==='https://iii.social'&&guid.pathname==='/p/'+m.pageId&&guid.search==='?='+m.id&&new URL(m.url).href===u.href&&/^[a-zA-Z0-9_-]{1,60}$/.test(m.id)){imageId=m.image;iconUrl=m.icon;unspam=typeof m.unspam==='boolean'?m.unspam:null;}
  }catch{}
  iiiCurrent={title:title.slice(0,240),domain:u.hostname,description:description.slice(0,1000),date:Date.parse(val('pubDate'))||0,at:Number(j.at)||0,imageId,iconUrl,unspam};
  renderIII();
 }catch{}
}


void pollIII();setInterval(pollIII,15000);

function fitIIIText(){
 const body=document.querySelector('.iii-body'),img=document.getElementById('iii-image');
 if(body&&img&&!img.hidden&&img.naturalWidth&&img.naturalHeight){
  const h=img.clientHeight,ratio=img.naturalWidth/img.naturalHeight;
  if(h>0){const width=Math.max(100,Math.min(body.clientWidth*.47,h*ratio));body.style.setProperty('--iii-image-width',Math.round(width)+'px')}
 }
 const p=document.getElementById('iii-description');if(!p||!p.clientHeight)return;
 const max=img&&!img.hidden?21:27;p.style.fontSize=max+'px';
 for(let n=max;n>=16;n--){p.style.fontSize=n+'px';if(p.scrollHeight<=p.clientHeight+1)break}
}
new ResizeObserver(()=>requestAnimationFrame(fitIIIText)).observe(document.querySelector('.iii-body'));