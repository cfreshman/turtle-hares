import {get,put} from './store.mjs'
const $=id=>document.getElementById(id)
const labels=['CPU','RAM','GPU','VRAM']
const valid=n=>Number.isFinite(n)&&n>=0&&n<=100
const pct=n=>valid(n)?Math.round(n)+'%':'—'
const fraction=m=>m?.total>0&&Number.isFinite(m.used)?m.used/m.total*100:null
const gib=n=>(n/1024).toFixed(1)
const clock=(at,long=false)=>new Date(at).toLocaleString([],{...(long?{weekday:'short'}:{}),hour:'numeric',minute:'2-digit'})
const validMetrics=m=>m&&Number.isFinite(m.at)&&Number.isFinite(m.measured)&&typeof m.local==='string'&&
 [1,24,168].every(r=>Array.isArray(m.ranges?.[r])&&m.ranges[r].length===120&&
  m.ranges[r].every(row=>row==null||Array.isArray(row)&&row.length===4&&row.every(v=>v===null||valid(v))))

export function usagePanel({seal,send,load=async()=>null,save=async()=>{}}){
 const panel=$('pcUsage'),prefs=$('preferences'),stamp=$('usageStamp'),cursor=$('usageCursor')
 const network=networkPanel($('networkUsage'))
 const metrics=[...panel.querySelectorAll('[data-metric]')],ranges=[...panel.querySelectorAll('[data-hours]')]
 let data,metric=0,hours=1,request,interval,timeout,sealing=false,restoring,index=119
 let rangeChosen=false
 const restoredRange=get('usageHours').then(value=>{if(!rangeChosen&&[1,24,168].includes(value)){hours=value;plot()}}).catch(()=>{})
 function shown(){return prefs.open&&panel.open&&!document.hidden}
 function plot(){
   const svg=$('usageChart')
   svg.replaceChildren()
   const series=data?.ranges?.[hours]||[]
   $('usageTitle').textContent=labels[metric]+' history'
   $('usageFrom').textContent=({1:'1h',24:'1d',168:'1w'})[hours]+' ago'
   metrics.forEach((b,i)=>b.setAttribute('aria-pressed',String(metric===i)))
   ranges.forEach(b=>b.setAttribute('aria-pressed',String(hours===Number(b.dataset.hours))))
   const add=(tag,values)=>{
     const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
     for(const [k,v] of Object.entries(values))n.setAttribute(k,v)
     svg.append(n)
   }
   const x=i=>3+i*274/119,y=v=>91-.88*v
   for(const level of [0,50,100])add('path',{d:'M3 '+y(level)+'H277',class:'grid'})
   const rows=Array.from({length:120},(_,i)=>series[i]?.[metric])
   const have=rows.filter(valid)
   let run=[]
   function finish(){
     if(!run.length)return
     const a=run[0],b=run.at(-1)
     const path='M'+run.map(i=>x(i)+' '+y(rows[i])).join(' L')
     if(a===b)add('circle',{cx:x(a),cy:y(rows[a]),r:2.4})
     else{
       add('path',{d:path+' V91 H'+x(a)+' Z',class:'area'})
       add('path',{d:path,class:'line'})
     }
     run=[]
   }
   rows.forEach((v,i)=>{if(valid(v))run.push(i);else finish()})
   finish()
   cursor.disabled=!data||!have.length
   let info='Waiting for samples…'
   if(data){
     const time=data.at-(119-index)*hours*30000
     const width=({1:'30s',24:'12m',168:'84m'})[hours]
     if(have.length){
       const v=rows[index]
       if(index!==119||valid(v)){
         add('path',{d:'M'+x(index)+' 3V91',class:'marker'})
         if(valid(v))add('circle',{cx:x(index),cy:y(v),r:3.3,class:'point'})
       }
       info=clock(time,hours>1)+' · '+(valid(v)?pct(v)+' · '+width+' avg':'No sample')
       if(have.length===1&&valid(v))info=clock(time,hours>1)+' · '+pct(v)+' · First reading'
     }else info='No '+labels[metric]+' samples for this range'
   }
   cursor.value=String(index)
   cursor.setAttribute('aria-valuetext',labels[metric]+' '+info)
   $('usagePoint').textContent=info
 }
 function update(){
   const current=[data.cpu,fraction(data.ram),data.gpu,fraction(data.vram)]
   metrics.forEach((b,i)=>{
     const m=i===1?data.ram:i===3?data.vram:null
     b.querySelector('b').textContent=pct(current[i])
     b.querySelector('small').textContent=!valid(current[i])?'Unavailable':m?gib(m.used)+' / '+gib(m.total)+' GiB':i===0?'Processor':'Graphics'
   })
   stamp.textContent='Updated '+clock(data.measured)
   $('usageModel').textContent=data.local
   network.receive(data.network)
   plot()
 }
 function restore(){
   if(restoring)return restoring
   restoring=Promise.resolve().then(load).then(cached=>{
     if(validMetrics(cached)&&(!data||cached.measured>data.measured)){
       data=cached;update();stamp.textContent='Last seen '+clock(data.measured)
     }
   }).catch(()=>{}).finally(()=>{restoring=null})
   return restoring
 }
 function receive(item){
   if(!request||item.reply!==request||!validMetrics(item.metrics))return
   clearTimeout(timeout);timeout=null;request=null
   data=item.metrics;update()
   void Promise.resolve().then(()=>save(data)).catch(()=>{})
 }
 function pause(){
   clearInterval(interval);interval=null;index=119;plot()
 }
 async function refresh(force=false){
   if(!force&&!shown()||request||sealing)return
   sealing=true
   let box
   const unavailable=()=>{
     clearTimeout(timeout);timeout=null
     request=null
     stamp.textContent=data?'Last seen '+clock(data.measured):'PC unavailable'
     network.render()
     if(!data){$('usageModel').textContent='Check that your PC is awake.';$('usagePoint').textContent='Retrying automatically…'}
   }
   try{
     box=await seal()
     if(!force&&!shown())return
     request=box.id
     timeout=setTimeout(unavailable,14000)
     await send(box)
   }catch{
     if(!box||request===box.id)unavailable()
   }finally{sealing=false}
 }
 async function preload(){
   await Promise.all([restore(),restoredRange])
   if(!document.hidden)await refresh(true)
 }
 async function open(){
   await restore()
   if(!shown()){pause();return}
   if(interval)return
   plot()
   if(!data||Date.now()-data.measured>20000)void refresh()
   interval=setInterval(()=>void refresh(),20000)
 }
 metrics.forEach((b,i)=>b.onclick=()=>{metric=i;plot()})
 ranges.forEach(b=>b.onclick=()=>{rangeChosen=true;hours=Number(b.dataset.hours);index=119;plot();void put('usageHours',hours).catch(()=>{})})
 cursor.oninput=()=>{index=Number(cursor.value);plot()}
 panel.addEventListener('toggle',()=>{void open()})
 prefs.addEventListener('close',pause)
 document.addEventListener('visibilitychange',()=>{void open()})
 return {open,preload,receive}
}

const networkState={
 'online':'Online',
 'independent-probe-failed':'Online (one probe failed)',
 'turtle-hares-probe-failed':'Internet reachable; Turtle Hares probe failed',
 'internet-unreachable-router-unmeasured':'Internet unreachable',
 'internet-unreachable':'Internet unreachable',
 'router-and-internet-unreachable':'Router and internet unreachable'
}
export function networkPanel(panel){
 if(!panel)return {receive(){},render(){}}
 const stamp=panel.querySelector('[data-net-stamp]'),value=panel.querySelector('[data-net-value]'),
 coverage=panel.querySelector('[data-net-coverage]'),chart=panel.querySelector('[data-net-chart]'),
 note=panel.querySelector('[data-net-note]'),buttons=[...panel.querySelectorAll('[data-net-hours]')]
 let data,hours=24
 function valid(d){
   return d&&d.intervalSeconds===15&&Number.isFinite(d.latest?.at)&&Object.hasOwn(networkState,d.latest.state)&&[24,168].every(h=>{
     const r=d.ranges?.[h],n=h===24?96:168
     return r&&Number.isFinite(r.from)&&Number.isFinite(r.end)&&r.binMs===(h===24?900000:3600000)&&r.end-r.from===h*3600000&&
       Number.isInteger(r.outages)&&r.outages>=0&&Array.isArray(r.bins)&&r.bins.length===n&&r.bins.every(b=>Array.isArray(b)&&b.length===3&&b.every(x=>Number.isInteger(x)&&x>=0)&&b[0]<=r.binMs/15000&&b[1]+b[2]<=b[0])
   })
 }
 function render(){
   buttons.forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.netHours===hours)))
   chart.replaceChildren()
   if(!valid(data)){
     stamp.textContent='No monitor data'
     value.textContent='—';coverage.textContent='Waiting for samples';note.textContent='This is the home PC connection, not this device.'
     return
   }
   const r=data.ranges[hours],sum=r.bins.reduce((a,b)=>a.map((v,i)=>v+b[i]),[0,0,0]),expected=hours*240
   const [observed,offline,site]=sum,latest=data.latest,stale=Date.now()-latest.at>60000
   stamp.textContent=(stale?'Last seen: ':'')+networkState[latest.state]+' · '+new Date(latest.at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
   value.textContent=observed?((observed-offline)/observed*100).toFixed(2)+'%':'—'
   coverage.textContent=Math.round(observed/expected*100)+'% of time sampled · '+r.outages+' observed outage'+(r.outages===1?'':'s')
   const elapsed=n=>n<60?n+'s':n<3600?Math.round(n/60)+' min':(n/3600).toFixed(1)+'h'
   note.textContent=elapsed(offline*15)+' unreachable · '+elapsed(site*15)+' Turtle Hares probe failures. Unmeasured time excluded from uptime.'
   for(const [i,b] of r.bins.entries()){
     const block=document.createElement('span')
     const missing=1-b[0]/(r.binMs/15000),red=b[1]/(r.binMs/15000),amber=b[2]/(r.binMs/15000),green=Math.max(0,1-missing-red-amber)
     const g=green*100,a=g+amber*100,d=a+red*100
     block.style.background='linear-gradient(to top,#3d8765 0% '+g+'%,#d6a343 '+g+'% '+a+'%,#c34b4b '+a+'% '+d+'%,#d9d9d9 '+d+'% 100%)'
     block.title=new Date(r.from+i*r.binMs).toLocaleString()+' · '+b[0]+' samples, '+b[1]+' unreachable, '+b[2]+' site probe failures'
     chart.append(block)
   }
 }
 buttons.forEach(b=>b.onclick=()=>{hours=+b.dataset.netHours;render()})
 return {receive:d=>{data=valid(d)?d:null;render()},render}
}
