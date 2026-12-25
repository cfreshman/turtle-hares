const $=id=>document.getElementById(id),txt=(id,v)=>{$(id).textContent=v??'—'},fmt=n=>Number.isFinite(n)?Math.round(n):'—',clip=n=>Math.min(100,Math.max(0,n));
let latest=null,seenArt=null;
function ago(ms){if(!ms)return 'unavailable';let s=Math.max(0,(Date.now()-ms)/1000);if(s<5)return 'just now';if(s<60)return Math.round(s)+'s ago';if(s<3600)return Math.floor(s/60)+'m ago';if(s<86400)return Math.floor(s/3600)+'h ago';return new Date(ms).toLocaleDateString([], {month:'short',day:'numeric'})}
function ttime(ms){if(!ms)return '—';return new Date(ms).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}
function fresh(x,ms){return !!x?.value&&!x.error&&Date.now()-x.at<ms}
function rail(id,val){$(id).style.width=(Number.isFinite(val)?clip(val):0)+'%'}
function tick(){const d=new Date(),p=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(d),v=k=>p.find(x=>x.type===k)?.value;txt('clock',v('hour')+':'+v('minute'));txt('ampm',v('dayPeriod'));txt('date',d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}));mediaTime()}
function mediaTime(){const v=latest?.media?.value;if(!v||!Number.isFinite(v.position)||!Number.isFinite(v.duration)||v.duration<=0){txt('media-time','—');rail('media-fill',0);return}let p=v.position;if(v.state==='playing'&&fresh(latest.media,30000))p+=Date.now()-latest.media.at;p=Math.min(p,v.duration);let f=x=>Math.floor(x/60000)+':'+String(Math.floor(x/1000)%60).padStart(2,'0');txt('media-time',f(p)+' / '+f(v.duration));rail('media-fill',p/v.duration*100)}
function range(rows,key){return rows.filter(r=>Number.isFinite(r[key]))}
function highest(rows,key){let a=range(rows,key);return a.length?a.reduce((best,r)=>r[key]>best[key]?r:best,a[0]):null}
function currentMetrics(d){const m=d.machine?.value,g=d.gpu?.value;return {cpu:m?.cpu,ram:m?.ramTotal?100*m.ramUsed/m.ramTotal:null,gpu:g?.util,vram:g?.total?100*g.used/g.total:null}}
function displayOverviews(d){
 const w=d.work?.value,b=d.board?.value,online=fresh(d.work,30000),dot=$('bridge-dot');dot.classList.toggle('live',online);dot.classList.toggle('stale',!!w&&!online);
 txt('bridge-text',online?(w.counts.running?w.counts.running+' local job'+(w.counts.running===1?'':'s')+' running':'Local queue idle'):w?'Local queue · last known':'Local queue unavailable');
 txt('board-live',fresh(d.board,120000)&&b?'Board: '+b.counts.doing+' working · '+b.counts.review+' review':b?'Board read '+ago(d.board.at):'Board status unavailable');
 let s=$('work-source');s.textContent=online?'LOCAL / LIVE':w?'LAST READ '+ago(d.work.at).toUpperCase():'QUEUE UNAVAILABLE';s.classList.toggle('live',online);s.classList.toggle('stale',!online&&!!w);
 const vals=currentMetrics(d),rows=d.series?.value?.rows||[],ramPeak=highest(rows,'ram'),vramPeak=highest(rows,'vram'),cpuPeak=highest(rows,'cpu');
 const signals=[];
 const add=(value,title,detail,level='neutral',priority=1)=>signals.push({value,title,detail,level,priority});
 if(online){
  const c=w.counts;
  if(c.needs_input){const old=w.attention?.find(x=>x.state==='needs_input');add(c.needs_input.toString(),'Waiting for input',(c.failed?c.failed+' failed local job'+(c.failed===1?'':'s')+' · ':'')+(old?'oldest update '+ago(old.updated):'local queue'),c.failed?'fail':'warning',c.failed?4:3)}
  else if(c.failed)add(String(c.failed),'Failed local jobs','Check local work status','fail',4);
  if(c.running&&w.active?.length){const a=w.active[0];const age=a.updated&&Date.now()-a.updated>120000;add(String(c.running),age?'Update overdue':'Local job active',a.model+' · '+(age?'last heartbeat '+ago(a.updated):a.stage),age?'warning':'good',age?4:2)}
  else if(c.queued)add(String(c.queued),'Queued locally','No active local worker reported','warning',3);
 }
 if(fresh(d.machine,10000)&&Number.isFinite(vals.ram)){
   if(vals.ram>=90)add(fmt(vals.ram)+'%','RAM nearly full',(d.machine.value.ramUsed/2**30).toFixed(1)+' GiB in use · '+(ramPeak?'hour peak '+ramPeak.ram+'%':'now'),'fail',5);
   else if(ramPeak&&ramPeak.ram>=85&&ramPeak.ram-vals.ram>=15)add(fmt(vals.ram)+'%','RAM in use','Hour peak '+ramPeak.ram+'% at '+ttime(ramPeak.at),'good',3);
   else add(fmt(vals.ram)+'%','RAM in use',(d.machine.value.ramUsed/2**30).toFixed(1)+' / '+(d.machine.value.ramTotal/2**30).toFixed(1)+' GiB','neutral',1)
 }
 if(fresh(d.gpu,15000)&&Number.isFinite(vals.vram)&&vals.vram>=90)add(fmt(vals.vram)+'%','VRAM nearly full','Graphics memory close to capacity','fail',4);
 for(const drive of ['C','E']){const r=d.disk?.value?.[drive];if(fresh(d.disk,45000)&&r?.total&&r.free/r.total<.1)add(fmt(r.free/2**30)+'G',drive+': low disk space',fmt(r.free/r.total*100)+'% free','fail',4)}
 if(!online)add('—','Local queue unavailable',w?'Last known '+ago(d.work.at):'No live response','warning',3);
 if(!signals.some(x=>x.title.includes('input')||x.title.includes('job')||x.title.includes('local')||x.title.includes('queue'))&&online)add(String(w.counts.running),'Local work',''+w.counts.queued+' queued · '+w.counts.failed+' failed','neutral',1);
 if(signals.length<2&&fresh(d.preview,6000)&&d.preview.value)add('LIVE','Gallery frame','Mirrored '+ago(d.preview.value.observedAt),'good',1);
 signals.sort((a,b)=>b.priority-a.priority);
 const selected=signals.slice(0,2);const els=selected.map(x=>{const box=document.createElement('div');box.className='signal '+x.level;const value=document.createElement('b');value.textContent=x.value;const wrap=document.createElement('div');const title=document.createElement('strong');title.textContent=x.title;const detail=document.createElement('small');detail.textContent=x.detail;wrap.append(title,detail);box.append(value,wrap);return box});
 if(els.length)$('signals').replaceChildren(...els);
}
function displayCharts(d){
 const vals=currentMetrics(d),m=d.machine?.value,g=d.gpu?.value;txt('cpu',fmt(vals.cpu));txt('ram',fmt(vals.ram));txt('gpu',fmt(vals.gpu));txt('vram',fmt(vals.vram));
 const rows=d.series?.value?.rows||[],last=d.series?.value?.latest||0;
 let s=$('series-age');s.textContent=last?'60 MIN / '+(Date.now()-last<90000?'ACTUAL':('LAST '+ago(last).toUpperCase())):'HISTORY UNAVAILABLE';s.classList.toggle('live',!!last&&Date.now()-last<90000);s.classList.toggle('stale',!!last&&Date.now()-last>=90000);
 const now=Date.now(),from=now-3600000;
 function graph(key,klass){
  const raw=rows.filter(r=>Number.isFinite(r[key])&&r.at>=from&&r.at<=now+5000);
  if((key==='cpu'||key==='ram')&&fresh(d.machine,10000)&&Number.isFinite(vals[key]))raw.push({at:d.machine.at,[key]:vals[key]});
  if((key==='gpu'||key==='vram')&&fresh(d.gpu,15000)&&Number.isFinite(vals[key]))raw.push({at:d.gpu.at,[key]:vals[key]});
  const poly=document.querySelector('.'+klass);poly.setAttribute('points',raw.length>=2?raw.map(r=>(clip((r.at-from)/3600000*100)*4.2).toFixed(1)+','+(130-clip(r[key])*1.3).toFixed(1)).join(' '):'')
 }
 graph('cpu','cpu-line');graph('ram','ram-line');graph('gpu','gpu-line');graph('vram','vram-line');
 const rp=highest(rows,'ram'),vp=highest(rows,'vram');
 txt('ram-peak',rp?'RAM peak '+rp.ram+'%':'RAM peak —');txt('vram-peak',vp?'VRAM peak '+vp.vram+'%':'VRAM peak —');
 txt('cpu-detail',m?(fresh(d.machine,10000)?'LIVE · ':'LAST '+ago(d.machine.at)+' · ')+m.logical+' threads · '+(m.ramUsed/2**30).toFixed(1)+' / '+(m.ramTotal/2**30).toFixed(1)+' GiB':'CPU / RAM unavailable');
 txt('gpu-detail',g?(fresh(d.gpu,15000)?'LIVE · ':'LAST '+ago(d.gpu.at)+' · ')+g.name.replace('NVIDIA GeForce ','')+' · '+fmt(g.temp)+'°C · '+(g.used/1024).toFixed(1)+' GiB VRAM':'GPU unavailable');
 const historyEvents=[];if(rp&&rp.ram>=85)historyEvents.push({at:rp.at,title:'RAM reached '+rp.ram+'%',detail:'Measured resource history',level:'warning'});if(vp&&vp.vram>=90)historyEvents.push({at:vp.at,title:'VRAM reached '+vp.vram+'%',detail:'Measured resource history',level:'warning'});
 const source=[...(d.events||[]),...historyEvents].filter(e=>e.title!=='Local queue observed').sort((a,b)=>b.at-a.at).slice(0,6);
 const list=$('events');if(source.length){list.replaceChildren(...source.slice(0,5).map(e=>{let row=document.createElement('div');row.className='event '+(e.level||'neutral');let t=document.createElement('time');t.textContent=ttime(e.at);let title=document.createElement('strong');title.textContent=e.title;let detail=document.createElement('span');detail.textContent=e.detail;row.append(t,title,detail);return row}))}
 if(m){txt('host',m.host.toUpperCase());let hours=Math.floor(m.uptime/3600),days=Math.floor(hours/24);txt('uptime',(days?days+'d ':'')+(hours%24)+'h')}
 for(const l of ['C','E']){let x=d.disk?.value?.[l];if(x?.total){rail(l.toLowerCase()+'-fill',x.free/x.total*100);txt(l.toLowerCase()+'-free',(x.free>2**40?(x.free/2**40).toFixed(1)+' TiB':Math.round(x.free/2**30)+' GiB')+' free'+(fresh(d.disk,45000)?'':' · stale'))}}
 const a=d.archive?.value;if(a)txt('archive-detail',a.total+' indexed · '+ago(a.latest));
}
function displayAmbient(d){
 const live=d.preview?.value;const backup=d.archive?.value?.art;const frame=live||backup;
 if(frame?.id&&frame.id!==seenArt){const image=$('ambient-art');image.onload=()=>{image.hidden=false;$('art-empty').hidden=true;seenArt=frame.id};image.onerror=()=>{if(!seenArt){image.hidden=true;$('art-empty').hidden=false}};image.src='/ambient.png?id='+encodeURIComponent(frame.id)}
 const playing=document.documentElement.dataset.mode==='music';
 const mode=$('ambient-mode');
 if(playing){mode.textContent='Music';mode.classList.add('live');mode.classList.remove('stale');txt('art-label','');txt('art-time','')}
 else if(live){const valid=Date.now()-live.observedAt<35000&&!d.preview.error;mode.textContent=valid?'Live':'Last frame';mode.classList.toggle('live',valid);mode.classList.toggle('stale',!valid);
 txt('art-label',(live.generator==='loyal-puli-30b'?'Puli':'Kiosk')+' · '+(live.online?'displayed artwork':'retained frame'));txt('art-time',(valid?'Mirrored ':'Last update ')+ago(live.observedAt)+(live.online?'':' · generator unavailable'))}
 else if(backup){mode.textContent='ARCHIVE FALLBACK';mode.classList.add('stale');txt('art-label','Latest indexed artwork');txt('art-time',ago(backup.at))}
 const m=d.media?.value;const isPlaying=m?.state==='playing'&&fresh(d.media,35000);document.querySelector('.output').dataset.playing=String(isPlaying);txt('output-heading',isPlaying?'Now playing':'Gallery');
 const cover=$('album-art'),empty=$('cover-empty');if(m?.art&&/^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{20,100}$/i.test(m.art)){
 if(cover.dataset.source!==m.art){cover.hidden=true;empty.hidden=false;cover.dataset.source=m.art;cover.onload=()=>{cover.hidden=false;empty.hidden=true};cover.onerror=()=>{cover.hidden=true;empty.hidden=false};cover.src=m.art}
 }else{cover.hidden=true;empty.hidden=false;cover.removeAttribute('src');delete cover.dataset.source}
 if(m){txt('track-title',m.title||'No track playing');txt('track-artist',m.artist||'Rain · Spotify');txt('media-state',fresh(d.media,35000)?m.state.toUpperCase():'LAST KNOWN');mediaTime()}
}
function displayWeather(d){const w=d.weather?.value;if(!w){txt('temperature','—°');txt('weather-desc','NWS unavailable');return}
 const current=Number.isFinite(w.current)&&Number.isFinite(w.observedAt)&&Date.now()-w.observedAt<2*3600000;
 txt('temperature',(current?w.current:(w.periods[0]?.temp??'—'))+'°');txt('weather-desc',(current?(w.description||'Observed'):(w.periods[0]?.desc||'Hourly forecast')+' · forecast')+(fresh(d.weather,30*60000)?'':' · stale'));
 $('weather-hours').replaceChildren(...w.periods.slice(1,4).map(p=>{const s=document.createElement('span');s.append(document.createTextNode(new Date(p.at).toLocaleTimeString([], {hour:'numeric'})+' '));const b=document.createElement('b');b.textContent=p.temp+'°';s.append(b);return s}))
}
async function update(){try{const r=await fetch('/api/status',{cache:'no-store'});if(!r.ok)throw Error();latest=await r.json();displayOverviews(latest);displayCharts(latest);displayAmbient(latest);displayWeather(latest);txt('updated','REFRESH '+ttime(latest.at))}catch{txt('bridge-text','Display data disconnected');$('bridge-dot').classList.remove('live');txt('updated','REFRESH FAILED')}}
document.addEventListener('station-art-mode',()=>{if(latest)displayAmbient(latest)});
tick();setInterval(tick,1000);update();setInterval(update,2000);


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
   heading.textContent='Local diagnostics';const w=d.work?.value,b=d.board?.value;if(w){for(const [label,key] of [['Awaiting input','needs_input'],['Failed','failed'],['Running','running'],['Queued','queued'],['Awaiting review','awaiting_review'],['Interrupted','interrupted']])line(label,String(w.counts[key]||0));if(w.attention?.length)line('Oldest attention update',ago(w.attention[0].updated),'Timestamp of recorded status; not a claim that work is stuck.');line('Local source',ago(d.work.at))}else note('Local queue status unavailable.');if(b){line('Board working / review',b.counts.doing+' / '+b.counts.review,'Authorized board snapshot · '+ago(d.board.at))}note('No task bodies, chat, or dispatch controls are included.')
 }else if(kind==='events'){
   heading.textContent='Station signal history';note('Observed changes since this Station session started, not reconstructed chat.');for(const e of d.events||[])line(ttime(e.at)+' · '+e.title,e.detail)
 }else if(kind==='ambient'){
   heading.textContent='Visual output';const p=d.preview?.value;if(p){line('Current gallery model',p.generator,p.online?'Generator available':'Generator unavailable; displaying retained frame');line('Displayed at',ttime(p.displayedAt));line('Preview last observed',ago(p.observedAt),'Exact hash-verified frame from the current Mac gallery.');line('Frame',p.id.slice(0,8))}else note('Actual gallery preview unavailable; archived image may be shown as a labelled fallback.');
   if(d.media?.value){line('Playback',d.media.value.state,'Rain read-only metadata · '+ago(d.media.at));line('Visual response','Numeric features only','No audio recorded or transferred.')}
 }else if(kind==='weather'){
   heading.textContent='Providence · National Weather Service';const v=d.weather?.value;if(v){line('Observed temperature',Number.isFinite(v.current)?v.current+'°F':'Unavailable','Observation '+ago(v.observedAt)+' · '+(v.description||''));for(const p of v.periods)line(ttime(p.at),p.temp+'° '+p.unit,p.desc+(Number.isFinite(p.rain)?' · '+p.rain+'% precipitation':''));line('Source refresh',ago(d.weather.at),'Official NWS forecast / station observation')}else note('NWS data currently unavailable.')
 }else{
   heading.textContent='Storage and archive';for(const drive of ['C','E']){const v=d.disk?.value?.[drive];line(drive+': free space',v?(v.free/2**30).toFixed(1)+' GiB':'Unavailable',v?(v.total/2**30).toFixed(1)+' GiB total · '+fmt(100*v.free/v.total)+'% free':null)}
   if(d.archive?.value)line('Kiosk archive',d.archive.value.total+' indexed iterations','Last archive '+ago(d.archive.value.latest));line('Disk reading',ago(d.disk?.at))
 }
 dlg.showModal();wakeCursor();close.focus();
}
for(const [selector,kind,label] of [['#signals','signals','Open local diagnostic details'],['.chart-grid .chart:first-child','cpu','Open CPU and memory history details'],['.chart-grid .chart:last-child','gpu','Open GPU and VRAM history details'],['#events','events','Open observed signal history'],['#art-frame','ambient','Open visual output details'],['.weather','weather','Open Providence weather detail'],['.footer','storage','Open storage and archive detail']]){
 const el=document.querySelector(selector);if(!el)continue;el.classList.add('drillable');el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-label',label);el.addEventListener('click',()=>openDetail(kind,el));el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetail(kind,el)}})
}

const audioById=id=>document.getElementById(id);
let audioBusy=false;
async function audioUpdate(){
 if(audioBusy)return;audioBusy=true;
 try{
  const r=await fetch('/api/audio',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();
  const states={ready:'Listening for wake',listening:'Recording',transcribing:'Transcribing',starting:'Starting',error:'Mic error',off:'Off',unavailable:'Unavailable',busy:'Busy'};
  const j=audioById('jarvis-state');j.textContent=states[d.phase]||'Unavailable';j.className=['listening','transcribing','starting','busy'].includes(d.phase)?'alert':d.phase==='ready'?'':'unavailable';
  const wake=audioById('wake-time');wake.textContent=d.lastWake?new Date(d.lastWake).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):'Not observed';wake.className='neutral';
  const t=audioById('talk-state'),talk={idle:'Idle',queued:'Queued',in_progress:'In progress',delivered:'Delivered',failed:'Failed',uncertain:'Uncertain',unavailable:'Unavailable'};
  t.textContent=talk[d.talk?.state]||'Unavailable';t.className=['queued','in_progress','failed','uncertain'].includes(d.talk?.state)?'alert':d.talk?.state==='unavailable'?'unavailable':'';
  const source=audioById('audio-source');source.textContent=d.metricFresh?'LIVE':(d.points?.length?'STALE':'UNAVAILABLE');source.className='fresh '+(d.metricFresh?'live':'stale');
  const points=(Array.isArray(d.points)?d.points:[]).filter(x=>Number.isFinite(x.at)&&Number.isFinite(x.rms)&&x.rms>=0&&x.rms<=32768&&x.at>=d.at-45000);
  const x=ms=>Math.max(0,Math.min(800,800*(ms-(d.at-45000))/45000)),y=rms=>Math.max(3,Math.min(67,67-64*Math.max(0,Math.min(1,(20*Math.log10(Math.max(1,rms)/32768)+75)/75))));
  audioById('voice-path').setAttribute('points',points.map(p=>x(p.at).toFixed(1)+','+y(p.rms).toFixed(1)).join(' '));
  const spans=audioById('recording-spans');spans.replaceChildren();for(let i=0;i<points.length;i++)if(points[i].recording){let e=document.createElementNS('http://www.w3.org/2000/svg','rect');e.setAttribute('x',x(points[i].at));e.setAttribute('width',Math.max(2,x(points[i+1]?.at||points[i].at+250)-x(points[i].at)));e.setAttribute('height',70);spans.append(e)}
  const marker=audioById('wake-marker');marker.replaceChildren();if(d.lastWake>=d.at-45000&&d.lastWake<=d.at){let e=document.createElementNS('http://www.w3.org/2000/svg','line');e.setAttribute('x1',x(d.lastWake));e.setAttribute('x2',x(d.lastWake));e.setAttribute('y1',0);e.setAttribute('y2',70);marker.append(e)}
  audioById('voice-unavailable').hidden=Boolean(d.metricFresh||points.length);
  audioById('voice-detail').textContent=d.metricFresh?'Wake / Recording':d.talk?.state==='in_progress'?'Talk receipt: synthesis or playback, not yet delivered':d.talk?.finishedAt?'Last Talk receipt '+new Date(d.talk.finishedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):(d.points?.length?'Last numeric sample '+ago(d.points.at(-1).at):'Mic level unavailable');
 }catch{audioById('audio-source').textContent='UNAVAILABLE';audioById('jarvis-state').textContent='Unavailable';audioById('talk-state').textContent='Unavailable'}finally{audioBusy=false}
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
  if(!frame)return;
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
 function reset(){clearTimeout(schedule);build();draw()}
 addEventListener('resize',reset,{passive:true});reduced.addEventListener('change',reset);requestAnimationFrame(reset);
})();
