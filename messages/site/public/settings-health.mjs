const doc=()=>document
const el=(tag,text='',cls='')=>{const n=doc().createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
const number=v=>Number.isFinite(v)&&v>=0?v:null
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null
const time=v=>Number.isFinite(v)?new Date(v).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Unknown'
const unit=v=>number(v)===null?'Unknown':(v/1073741824).toFixed(1)+' GiB'
const fmt=v=>count(v)===null?'Unknown':v.toLocaleString()
const networkLabels={
 online:'Online','independent-probe-failed':'Online (one probe failed)','turtle-hares-probe-failed':'Internet online; TH probe failed',
 'internet-unreachable-router-unmeasured':'Internet unreachable','internet-unreachable':'Internet unreachable','router-and-internet-unreachable':'Router and internet unreachable'}
const categories={local:'Local',api:'API',codex:'Codex',other:'Other'}
const metricLabels={jobs:'Recorded jobs',output:'Reported output tokens',cost:'Reported API estimate'}
function resetCountdown(at,now=Date.now()){
 if(!Number.isFinite(at)||at<=0)return null
 const delta=at-now
 if(delta<=0)return 'reset due'
 const hours=Math.floor(delta/3600000)
 if(hours<1)return '<1h'
 return (hours>=24?Math.floor(hours/24)+'d ':'')+(hours%24)+'h'
}
function valid(s){return s&&Number.isFinite(s.at)&&s.at<=Date.now()+60000&&s.at>=0&&(!s.fleet||Array.isArray(s.fleet)&&s.fleet.length<=20)&&(!s.usage||
 [1,7,30].every(d=>Array.isArray(s.usage.ranges?.[d])&&s.usage.ranges[d].length<=20&&s.usage.ranges[d].every(r=>
  Object.hasOwn(categories,r.kind)&&typeof r.agent==='string'&&r.agent.length<=64&&['jobs','output','tokenJobs','costRuns'].every(k=>count(r[k])!==null)&&number(r.cost)!==null)))}
const amt=(v,m)=>m==='cost'?new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',minimumFractionDigits:v>0&&v<.01?4:2,maximumFractionDigits:4}).format(v):fmt(v)
export function settingsHealthPanel({seal,send,release}){
 const prefs=doc().getElementById('preferences'),pc=doc().getElementById('pcUsage')
 if(!prefs||!pc)return {open(){},receive(){}}
 const style=el('link');style.rel='stylesheet';style.href='/settings-health.css';doc().head.append(style)
 const section=el('details','','th-health'),summary=el('summary','System health'),stamp=el('small','Connecting…','th-health-stamp')
 summary.append(stamp);section.append(summary);section.open=true
 const host=el('div','','th-health-list'),refresh=el('button','Refresh','th-health-refresh');refresh.type='button'
 section.append(host,refresh)
 const usage=el('details','','th-health'),us=el('summary','Agent usage'),usStamp=el('small','Connecting…','th-health-stamp')
 us.append(usStamp);usage.append(us)
 const controls=el('div','','th-health-controls'),rangeButtons=el('div','','th-health-ranges')
 rangeButtons.setAttribute('role','group');rangeButtons.setAttribute('aria-label','Usage time range')
 const ranges=[1,7,30],buttons=ranges.map(d=>{const b=el('button',d===1?'1d':d===7?'1w':'30d');b.type='button';rangeButtons.append(b);return b})
 const metric=el('select');metric.setAttribute('aria-label','Usage metric')
 for(const [v,l] of Object.entries(metricLabels)){const o=el('option',l);o.value=v;metric.append(o)}
 controls.append(rangeButtons,metric)
 const total=el('div','Waiting for usage records','th-health-total'),graph=el('div','','th-health-graph'),note=el('small','','th-health-note')
 graph.setAttribute('role','list');graph.setAttribute('aria-label','Per-agent usage')
 usage.append(controls,total,graph,note)
 pc.after(section,usage)
 let snapshot=null,pending=null,timeout=null,sealing=false,range=7,metricKey='jobs',last=0,epoch=0,resetTimer=null
 const active=()=>prefs.open&&!doc().hidden
 function row(list,label,value){
  const entry=el('div','','th-health-row'),k=el('span',label),v=el('b',value)
  entry.append(k,v);list.append(entry);return v
 }
 function render(){
  host.replaceChildren()
  row(host,'App release',release||'Unknown')
  if(!snapshot){
   row(host,'PC connection','Waiting for report')
   row(host,'Fleet','Unknown')
   row(host,'Queue','Unknown')
   row(host,'Archive','Unknown')
   row(host,'Nightly tests','Unknown')
  }else{
   row(host,'PC connection',snapshot.realtime?'Connected · realtime':'Connected · relay')
   row(host,'PC model',snapshot.model||'Unknown')
   const net=snapshot.network
   row(host,'Home network',net?(net.stale?'Last seen: ':'')+(networkLabels[net.state]||'Unknown'):'Unknown')
   if(snapshot.queue){const q=snapshot.queue;row(host,'Queue',fmt(q.running)+' running · '+fmt(q.queued)+' queued')}
   else row(host,'Queue','Unknown')
   if(snapshot.fleet?.length){
    const online=snapshot.fleet.filter(h=>h.state==='online').length
    row(host,'Fleet',online+' of '+snapshot.fleet.length+' online')
    for(const h of snapshot.fleet)row(host,h.name||'Computer',[h.state,h.model,h.version].filter(Boolean).join(' · '))
   }else row(host,'Fleet',snapshot.fleet?'No other computers reported':'Unknown')
   const a=snapshot.archive
   if(a){
    row(host,'PC archive',fmt(a.dictations)+' indexed dictations · '+fmt(a.pending)+' pending')
    row(host,'Archive disk',number(a.free)!==null?unit(a.free)+' free of '+unit(a.capacity):'Unknown')
   }else row(host,'PC archive','Unknown')
   const media=snapshot.media;row(host,'Media on PC',media?fmt(media.retained)+' / '+fmt(media.objects)+' verified · '+unit(media.retainedBytes):'Unknown');row(host,'Cloud media',media&&number(media.cloudBytes)!==null?(media.cloudBytes===0?'0 bytes':unit(media.cloudBytes)):'Unknown')
   const n=snapshot.nightly
   row(host,'Nightly tests',n?[n.state,fmt(n.passed)+' passed',fmt(n.failed)+' failed',time(Date.parse(n.at))].join(' · '):'Not reported')
  }
  renderProviders()
  renderUsage()
 }
 function renderProviders(){
  const p=snapshot?.providers
  const usd=v=>number(v)===null?'Unavailable':amt(v,'cost')
  const stale=s=>s?.at&&Date.now()-s.at>300000?' (last '+time(s.at)+')':''
  const o=p?.openrouter?.value,b=p?.openai?.value,c=p?.codex?.value
  if(!p)return
  host.append(el('h3','AI budgets','th-health-total'))
  row(host,'OpenRouter left',o&&number(o.available)!==null?usd(o.available)+stale(p.openrouter):o&&number(o.purchased)!==null?usd(o.purchased)+' purchased; grants unknown':'Unavailable')
  if(o){row(host,'OpenRouter left: purchased / grants',usd(o.purchased)+' / '+usd(o.grants));row(host,'OpenRouter key cap left',number(o.keyRemaining)!==null?usd(o.keyRemaining)+' of '+usd(o.keyLimit)+' '+(o.keyReset||''):'Not capped / unavailable')}
  row(host,'OpenAI $100/mo left',b&&number(b.estimatedRemaining)!==null?'≈ '+usd(b.estimatedRemaining)+' partial'+stale(p.openai):'Unavailable')
  if(b)row(host,'OpenAI basis','All BYOK estimate; direct usage not included')
  for(const w of c?.windows||[])if(number(w.remaining)!==null&&number(w.minutes)!==null){
   const value=row(host,'Codex '+(w.minutes%1440===0?w.minutes/1440+'d':w.minutes%60===0?w.minutes/60+'h':w.minutes+'m')+' remaining',Math.round(w.remaining)+'%'+stale(p.codex))
   if(Number.isFinite(w.resetsAt)&&w.resetsAt>0){value.dataset.codexReset=String(w.resetsAt);value.dataset.codexRemaining=String(w.remaining);value.dataset.codexObserved=String(p.codex.at)}
  }
  updateResetCountdowns()
  if(!c?.windows?.length)row(host,'Codex remaining','Unavailable')
  if(number(c?.credits)!==null)row(host,'Codex extra credits',fmt(Math.floor(c.credits))+' credits')
 }
 function updateResetCountdowns(){
  for(const value of host.querySelectorAll('[data-codex-reset]')){
   const reset=Number(value.dataset.codexReset),remaining=Number(value.dataset.codexRemaining),observed=Number(value.dataset.codexObserved)
   const countdown=resetCountdown(reset),expired=countdown==='reset due'
   value.textContent=(expired?'Last '+Math.round(remaining)+'%':Math.round(remaining)+'%')+' · '+(expired?'reset due':countdown+' to reset')+' · '+time(reset)+(Date.now()-observed>300000?' (last '+time(observed)+')':'')
  }
 }
 function renderUsage(){
  for(let i=0;i<ranges.length;i++)buttons[i].setAttribute('aria-pressed',String(range===ranges[i]))
  graph.replaceChildren()
  const u=snapshot?.usage,rows=u?.ranges?.[range]
  if(!rows){total.textContent='No usage history available';note.textContent='Connect to the PC to load recorded usage.';return}
  const sorted=rows.slice().sort((a,b)=>b[metricKey]-a[metricKey]||a.agent.localeCompare(b.agent))
  const sum=rows.reduce((v,r)=>v+r[metricKey],0),covered=rows.reduce((v,r)=>v+(metricKey==='output'?r.tokenJobs:metricKey==='cost'?r.costRuns:r.jobs),0)
  const known=r=>metricKey==='jobs'?u.jobHistory:metricKey==='output'?r.tokenJobs>0:r.kind==='api'&&r.costRuns>0
  const knownTotal=metricKey==='jobs'?u.jobHistory:covered>0
  total.textContent=knownTotal?amt(sum,metricKey)+' total · '+({1:'24 hours',7:'7 days',30:'30 days'})[range]:'No reported '+(metricKey==='cost'?'cost':'usage')+' for this range'
  const max=Math.max(1e-9,...sorted.filter(known).map(r=>r[metricKey]))
  for(const r of sorted){
   const li=el('div','','th-health-bar-row');li.setAttribute('role','listitem')
   const header=el('div','','th-health-bar-head'),label=el('span',r.agent+' · '+categories[r.kind]),v=el('b',known(r)?amt(r[metricKey],metricKey):(metricKey==='cost'&&r.kind==='local'?'Local':'Not reported'))
   header.append(label,v)
   const track=el('div','','th-health-track'),bar=el('div','','th-health-bar');bar.dataset.kind=r.kind
   bar.style.width=known(r)?Math.min(100,r[metricKey]/max*100)+'%':'0%'
   track.append(bar);li.append(header,track);graph.append(li)
  }
  note.textContent=metricKey==='jobs'?'Terminal job records by last update, not inference billing. Some routed jobs may not represent an inference.':
   metricKey==='output'?'Only recorded output tokens; missing counts are not zero. Historical API and Codex token usage may be missing.':
   'API model SDK estimates only, not billed amounts or subscription consumption. Codex cost is unavailable; local electricity is excluded. Positive reported estimates from new Pi runs are recorded.'
  if(!u.jobHistory)note.textContent+=' Job history unavailable.'
 }
 function offline(){
  clearTimeout(timeout);pending=null
  const tag=snapshot?'Last seen '+time(snapshot.at):'PC unavailable'
  stamp.textContent=tag;usStamp.textContent=tag
 }
 async function request(){
  if(!active()||pending||sealing)return
  sealing=true;const mine=epoch;let box
  try{
   box=await seal()
   if(!active()||mine!==epoch)return
   pending=box.id;stamp.textContent='Checking…';usStamp.textContent='Checking…'
   timeout=setTimeout(offline,16000)
   await send(box)
  }catch{if(mine===epoch&&(!box||pending===box.id))offline()}
  finally{sealing=false}
 }
 function receive(item){
  if(!pending||item.reply!==pending||!valid(item.snapshot))return
  clearTimeout(timeout);pending=null;snapshot=item.snapshot;last=Date.now()
  stamp.textContent='Updated '+time(snapshot.at);usStamp.textContent='Updated '+time(snapshot.at)
  render()
 }
 function open(){if(!active()){clearInterval(resetTimer);resetTimer=null;return}if(Date.now()-last>30000)void request();if(resetTimer===null)resetTimer=setInterval(()=>{if(!active())return;updateResetCountdowns();if((snapshot?.providers?.codex?.value?.windows||[]).some(w=>Number.isFinite(w.resetsAt)&&w.resetsAt<=Date.now())&&Date.now()-last>120000)void request()},60000)}
 function close(){epoch++;clearInterval(resetTimer);resetTimer=null;clearTimeout(timeout);pending=null;snapshot=null;last=0;render();stamp.textContent='Connecting…';usStamp.textContent='Connecting…'}
 ranges.forEach((d,i)=>buttons[i].onclick=()=>{range=d;renderUsage()})
 metric.onchange=()=>{metricKey=Object.hasOwn(metricLabels,metric.value)?metric.value:'jobs';renderUsage()}
 refresh.onclick=()=>void request()
 section.addEventListener('toggle',open);usage.addEventListener('toggle',open)
 prefs.addEventListener('close',close)
 doc().addEventListener('visibilitychange',open)
 render()
 return {open,receive}
}


