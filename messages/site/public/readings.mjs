import {pcaView} from './pca.mjs'
import {messageStack} from './score-history.mjs'
import {get,put} from './store.mjs'
import {axes,character,badges} from './character.mjs'
const $=id=>document.getElementById(id)
const el=(tag,cl='',s='')=>{const n=document.createElement(tag);n.className=cl;n.textContent=s;return n}
const button=(s,f,cl='')=>{const b=el('button',cl,s);b.type='button';b.onclick=f;return b}
const svg=(tag,props={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(props))n.setAttribute(k,String(v));return n}
const plot=(w,h,desc)=>svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':desc})
const pc=value=>Number.isFinite(value)?Math.round(value*100)+'%':'—'
const axis=i=>character[axes[i]][0]
const valid=r=>r?.ratings?.length===8&&r.ratings.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isInteger(x)&&x>=0&&x<=100))
const mean=rows=>axes.map((_,i)=>rows.length?Math.round(rows.reduce((a,x)=>a+x.rating.ratings[i][0],0)/rows.length):0)
function radar(values,prior,onPick,selected){
 const g=plot(350,282,'Message traits, from zero at the centre to 100 at the edge')
 g.classList.add('radar')
 const xy=(i,r)=>[175+r*Math.sin(i*Math.PI/4),141-r*Math.cos(i*Math.PI/4)]
 const polygon=(points,cls)=>svg('polygon',{points:points.map((v,i)=>xy(i,v*.94).join(',')).join(' '),class:cls})
 for(const r of [100,75,50,25])g.append(polygon(axes.map(()=>r),'gridLine ring'+r))
 axes.forEach((_,i)=>{const [x,y]=xy(i,94);g.append(svg('line',{x1:175,y1:141,x2:x,y2:y,class:i===selected?'spoke':'gridLine'}))})
 if(prior)g.append(polygon(prior,'reference'))
 g.append(polygon(values,'actual'))
 const labels=[[175,22],[269,50],[307,141],[269,232],[175,260],[81,232],[43,141],[81,50]]
 axes.forEach((_,i)=>{
   const [x,y]=xy(i,values[i]*.94),[a,b]=labels[i]
   g.append(svg('circle',{cx:x,cy:y,r:i===selected?4.6:2.9,class:'point'}))
   const group=svg('g',{role:'button',tabindex:'0','aria-label':axis(i)+' '+values[i]+'%','aria-pressed':i===selected,class:'axisLabel'})
   group.append(svg('rect',{x:a-36,y:b-21,width:72,height:42,rx:10}))
   for(const [label,dy,cl] of [[axis(i),-3,'name'],[values[i]+'%',12,'percent']]){
     const t=svg('text',{x:a,y:b+dy,'text-anchor':'middle',class:cl})
     t.textContent=label;group.append(t)
   }
   group.onclick=()=>onPick(i)
   group.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onPick(i)}}
   g.append(group)
 })
 return g
}
function trail(rows,dim,selected,choose){
 const g=plot(340,86,axis(dim)+' over time. Tap a point to open its message.')
 g.classList.add('scoreTrail')
 const focus=rows.findIndex(r=>r.m.id===selected)
 const start=Math.max(0,Math.min(rows.length-24,focus-12))
 const series=rows.slice(start,start+24)
 for(const y of [9,41,73]){
   g.append(svg('line',{x1:7,x2:303,y1:y,y2:y,class:'gridLine'}))
   const l=svg('text',{x:337,y:y+4,'text-anchor':'end'})
   l.textContent=String((73-y)*100/64);g.append(l)
 }
 const step=series.length>1?286/(series.length-1):0
 const dots=series.map((r,i)=>({y:73-.64*r.rating.ratings[dim][0],x:series.length===1?155:12+i*step,item:r}))
 const line=dots.map((d,i)=>(i?'L':'M')+d.x+','+d.y).join(' ')
 g.append(svg('path',{d:line,class:'line'}))
 dots.forEach(({x,y,item})=>{
   const focused=item.m.id===selected
   g.append(svg('circle',{cx:x,cy:y,r:focused?5:3.5,class:focused?'replyDot':'userDot'}))
   const width=Math.min(44,step||44)
   const hit=svg('rect',{x:x-width/2,y:0,width,height:85,fill:'transparent'})
   hit.onclick=()=>choose(item);g.append(hit)
 })
 return g
}
export function meterView({identity,keys,api,items,activity,onResize,renderMessage,clearPreview}){
 const readings=new Map(),latest=new Map(),sheet=$('scores'),content=$('scoreBody')
 let selected=null,metric=0,on=true,cursor=0,loading=false,again=false,epoch=0
 const eligibility=$('rateChat')
 let preferenceSync=Promise.resolve()
 function syncPreference(){
   const key=keys(),value=on
   if(!key||!identity())return
   preferenceSync=preferenceSync.catch(()=>{}).then(async()=>{
     if(key!==keys()||on!==value)return
     const packet=await key.seal({kind:'ratingSetting',body:'Assistant scores',enabled:value})
     if(key===keys()&&on===value)await api('meter-preference',{packet},AbortSignal.timeout(6500))
   })
   preferenceSync.catch(()=>{})
   return preferenceSync
 }
 window.addEventListener('online',()=>void syncPreference())
 const viewed=new Set(),indices=new Map()
 function markReadings(){
   if(document.hidden||!identity()||!on)return
   for(const [id,seq] of indices){
     if(viewed.has(seq))continue
     const b=$('m-'+id)?.querySelector('.scoreLine')
     if(!b?.isConnected||!b.offsetWidth)continue
     const rect=b.getBoundingClientRect(),area=$('conversation').getBoundingClientRect()
     if(rect.bottom<area.top||rect.top>area.bottom)continue
     viewed.add(seq)
     void api('meter-seen',{seq},AbortSignal.timeout(5500)).then(r=>{if(!r.seen)viewed.delete(seq)}).catch(()=>viewed.delete(seq))
   }
 }
 let frame
 function scheduleVisible(){
   if(frame)return
   frame=requestAnimationFrame(()=>{frame=0;markReadings()})
 }
 $('conversation').addEventListener('scroll',scheduleVisible,{passive:true})
 document.addEventListener('visibilitychange',scheduleVisible)
 const assistant=m=>['astra','sol','terra','codex','luna'].includes(m.author)
 let pca={agents:{},me:{}}
 let audience='agents',positions={agents:{angle:0},me:{angle:0}}
 const rows=()=>items().filter(m=>(audience==='me'?m.author==='you'&&!m.kind&&m.to!=='local':assistant(m))&&readings.has(m.id)).map(m=>({m,rating:readings.get(m.id)}))
 function authors(){
   const holder=el('div','scoreAuthors')
   holder.setAttribute('role','group');holder.setAttribute('aria-label','Whose scores')
   for(const [id,name] of [['agents','Agents'],['me','Me']]){
     const b=button(name,()=>{
       if(audience===id)return
       positions[audience]=stack
       audience=id;stack=positions[id];selected=dotId=trait=null;rankLimit=16;whichAxis='x'
       paint();content.scrollTop=0
     },'authorTab')
     b.dataset.author=id;b.setAttribute('aria-pressed',String(audience===id))
     holder.append(b)
   }
   return holder
 }
 let overview=true,horizontal=0,vertical=7,dotId=null,fromOverview=false,previousScroll=0,before=0,fetchingPast=false
 let stack={angle:0},view='history',trait=null,rankLimit=16,whichAxis='x',previewTrait=0
 let preview=false,returnToPreview=false,previewScroll=0
 sheet.addEventListener('close',()=>{clearPreview();preview=false;returnToPreview=false})
 let paintFrame=0
 function messagesChanged(){
   if(sheet.open&&!preview&&!paintFrame)paintFrame=requestAnimationFrame(()=>{paintFrame=0;if(sheet.open&&!preview)paint()})
 }
 function conversation(all){
   const n=all.length,avg=mean(all),xDim=horizontal,yDim=vertical
   const score=(row,d)=>row.rating.ratings[d][0]
   const peak=d=>all.reduce((a,b)=>score(b,d)>=score(a,d)?b:a)
   const a=peak(xDim),b=peak(yDim)
   const date=at=>new Date(at).toLocaleDateString([],{month:'short',day:'numeric'})
   const left=date(all[0].m.at),right=date(all.at(-1).m.at)
   const info=el('div','conversationScope')
   const count=el('div','scopeSummary')
   count.append(el('span','scopeCount',n+(audience==='me'?' scored ':' scored assistant ')+(n===1?'message':'messages')),el('span','scopeDates',left===right?left:left+' – '+right))
   info.append(authors(),count)
   const inspect=(row,d=xDim)=>{
     previousScroll=content.scrollTop
     dotId=row.m.id;previewTrait=d
     previewScroll=0
     show(row.m.id,d,true)
   }
   function change(which,i){
     if(which==='x'){
       if(i===vertical)vertical=horizontal
       horizontal=i
     }else{
       if(i===horizontal)horizontal=vertical
       vertical=i
     }
     dotId=null
     paint()
   }
   const excerpt=text=>text.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/^#{1,6}\s+/gm,'').replace(/\*\*|__|`/g,'').trim()
   const tabs=el('div','scoreViews')
   for(const [title,mode] of [['3D history','history'],['Averages','radar'],['1 vs 1','compare'],['PCA','pca']]){
     const tab=button(title,()=>{
       view=mode;whichAxis='x';dotId=null;paint();content.scrollTop=0
     },'viewMode')
     tab.dataset.mode=mode
     tab.setAttribute('aria-pressed',String(view===mode))
     tabs.append(tab)
   }
   if(view==='pca'){
     content.replaceChildren(tabs,info,pcaView(all,axes.map((_,i)=>axis(i)),pca[audience],{open:inspect,excerpt}))
     return
   }
   if(view==='history'){
     const history=messageStack(all,axes.map((_,i)=>axis(i)),stack,{open:inspect,excerpt,rank:i=>{
       trait=i;rankLimit=16;view='radar';paint();content.scrollTop=0
     }})
     content.replaceChildren(tabs,info,history)
     return
   }
   if(view==='radar'){
     const focusTrait=i=>{
       trait=trait===i?null:i;rankLimit=16
       paint();content.scrollTop=0
     }
     const graph=radar(avg,null,focusTrait,trait)
     graph.classList.add('conversationRadar')
     graph.setAttribute('role','group')
     graph.setAttribute('aria-label','Average scores across '+n+' messages')
     for(const [i,label] of [...graph.querySelectorAll('.axisLabel')].entries()){
       label.setAttribute('aria-label',axis(i)+' average '+avg[i]+'%. Rank messages by '+axis(i))
       label.querySelector('rect').setAttribute('rx','9')
     }
     for(const [i,circle] of [...graph.querySelectorAll('.point')].entries())circle.onclick=()=>focusTrait(i)
     const heading=el('div','averageHeading')
     heading.append(el('h3','','Average scores'))
     content.replaceChildren(tabs,info,heading,graph)
     if(trait!==null){
       const d=trait
       const section=el('section','ranking')
       const bar=el('div','rankHeader')
       bar.append(el('h3','',axis(d)+' · highest first'),button('All traits',()=>focusTrait(d),'allTraits'))
       section.append(bar)
       const sorted=[...all].sort((a,b)=>score(b,d)-score(a,d)||b.m.at-a.m.at)
       for(const row of sorted.slice(0,rankLimit)){
         const open=button('',()=>inspect(row,d),'rankMessage')
         const description=el('span','rankDetails')
         const name=row.m.agentLabel||row.m.author.charAt(0).toUpperCase()+row.m.author.slice(1)
         description.append(el('span','rankAuthor',name+' · '+date(row.m.at)+' · '+new Date(row.m.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})),el('span','pickQuote',excerpt(row.m.body)))
         const arrow=svg('svg',{'aria-hidden':true})
         arrow.append(svg('use',{href:'/icons.svg#caret-right'}))
         open.append(el('b','rankValue',score(row,d)+'%'),description,arrow)
         section.append(open)
       }
       if(rankLimit<n)section.append(button('More messages',()=>{const top=content.scrollTop;rankLimit+=24;paint();content.scrollTop=top},'moreRanks'))
       content.append(section)
       return
     }
     const trends=el('section','traitHistory')
     const captions=el('div','trendLabels')
     captions.append(el('span','','Trait'),el('span','',n>1?'Oldest → latest':'Latest'),el('span','','Best'))
     trends.append(captions)
     const span=n>24?Math.min(24,2*Math.ceil(n/48)):1
     for(const [i,key] of axes.entries()){
       const group=el('div','trendRow')
       const row=button('',()=>focusTrait(i),'rankTrait')
       row.setAttribute('aria-label','Rank messages by '+axis(i))
       const chart=plot(132,32,axis(i)+' from oldest to latest')
       chart.setAttribute('preserveAspectRatio','none')
       const series=all.map(r=>score(r,i)),best=peak(i)
       const path=series.map((v,j)=>{
         const window=series.slice(Math.max(0,j-span+1),j+1)
         const point=window.reduce((a,b)=>a+b,0)/window.length
         return (j?'L':'M')+(n===1?66:2+128*j/(n-1)).toFixed(2)+' '+(29-.26*point).toFixed(2)
       }).join(' ')
       if(n>1){
         chart.append(svg('path',{d:path+' L130 30 L2 30 Z',class:'trendArea'}))
         chart.append(svg('path',{d:path,class:'trendPath'}))
       }else chart.append(svg('circle',{cx:66,cy:29-.26*series[0],r:3,fill:'currentColor'}))
       row.append(el('b','',axis(i)),chart)
       const jump=button(score(best,i)+'%',()=>inspect(best,i),'peakScore')
       jump.setAttribute('aria-label','Read highest '+axis(i)+' message, '+score(best,i)+'%')
       const arrow=svg('svg',{'aria-hidden':true})
       arrow.append(svg('use',{href:'/icons.svg#caret-right'}))
       jump.append(arrow)
       group.append(row,jump);trends.append(group)
     }
     content.append(trends)
     if(span>1)content.append(el('p','meterFoot','Lines use a '+span+'-message rolling average.'))
     return
   }
   const controls=el('div','pairControls')
   for(const [which,d] of [['x',xDim],['y',yDim]]){
     if(which==='y')controls.append(el('span','against','vs'))
     const btn=button(axis(d),()=>{whichAxis=which;paint()},'pairChoice '+which)
     btn.setAttribute('aria-label',(which==='x'?'Horizontal':'Vertical')+' trait, '+axis(d))
     btn.setAttribute('aria-pressed',String(whichAxis===which))
     controls.append(btn)
   }
   const choices=el('div','compareTraits')
   for(const [i,key] of axes.entries()){
     const option=button(axis(i),()=>{
       const next=whichAxis
       whichAxis=next==='x'?'y':'x'
       change(next,i)
     },'compareTrait')
     option.setAttribute('aria-pressed',String(i===xDim||i===yDim))
     option.dataset.axis=i===xDim?'x':i===yDim?'y':'other'
     choices.append(option)
   }
   const g=plot(340,229,(audience==='me'?'Each point is one of my messages. ':'Each point is one assistant message. ')+axis(xDim)+' increases to the right. '+axis(yDim)+' increases upwards.')
   g.classList.add('scoreMap')
   const label=(x,y,s,anchor='middle',cls='tick')=>{
     const t=svg('text',{x,y,'text-anchor':anchor,class:cls})
     t.textContent=s;g.append(t)
   }
   const x=v=>33+2.90*v,y=v=>193-1.62*v
   for(const v of [0,25,50,75,100]){
     g.append(svg('line',{x1:x(v),x2:x(v),y1:y(100),y2:y(0),class:'graphRule'}))
     g.append(svg('line',{x1:x(0),x2:x(100),y1:y(v),y2:y(v),class:'graphRule'}))
     if(v!==0&&v%50===0)label(21,y(v)+4,v,'end')
     if(v!==50&&v%50===0)label(x(v),216,v)
   }
   label(40,11,axis(yDim),'start','graphLabel')
   label(178,216,axis(xDim),'middle','graphLabel')
   const points=all.map(row=>({row,x:x(score(row,xDim)),y:y(score(row,yDim))}))
   const active=points.find(p=>p.row.m.id===dotId)
   const badges=a===b?[[a,'A']]:[[a,'A'],[b,'B']]
   const kind=row=>row===a?'x':row===b?'y':'other'
   for(const p of points){
     const dot=svg('circle',{cx:p.x,cy:p.y,r:n>90?3.4:5,class:'mapDot'})
     g.append(dot)
   }
   const occupied=[]
   const highlight=(p,s)=>{
     const side=p.x>167?-1:1,extra=excerpt(p.row.m.body).split(/(?<=[.!?])\s/)[0]
     const words=extra.length<=20?extra:extra.slice(0,20).replace(/\s+\S*$/,'')+'…'
     const width=words.length*6.3+15
     const px=side>0?p.x+14:p.x-width-14
     const py=Math.min(180,Math.max(20,p.y-11))
     const cover=(xx,yy)=>xx>=px-5&&xx<px+width+6&&yy>=py-6&&yy<py+28
     if(px>2&&px+width<338&&n<60&&!points.some(q=>q!==p&&cover(q.x,q.y))&&!occupied.some(rect=>Math.abs(rect.py-py)<25&&rect.px+rect.width>px&&rect.px<px+width)){
       occupied.push({px,py,width})
       g.append(svg('rect',{x:px,y:py,width,height:22,rx:4,class:'tagBacking'}))
       label(px+7,py+14,words,'start','mapTag')
     }
     const node=svg('circle',{cx:p.x,cy:p.y,r:11,class:'pin '+kind(p.row)})
     g.append(node);label(p.x,p.y+4,s,'middle','pinLabel')
   }
   badges.forEach(([row,s])=>highlight(points.find(p=>p.row===row),s))
   if(active)g.append(svg('circle',{cx:active.x,cy:active.y,r:14,class:'chosenDot'}))
   const hits=svg('rect',{x:13,y:3,width:327,height:207,fill:'transparent',class:'dotTarget'})
   hits.onclick=e=>{
     const box=g.getBoundingClientRect()
     const px=(e.clientX-box.left)*340/box.width,py=(e.clientY-box.top)*229/box.height
     const distance=p=>Math.hypot(p.x-px,p.y-py)
     const nearest=points.slice().sort((a,b)=>distance(a)-distance(b))[0]
     if(distance(nearest)>25)return
     const tied=points.filter(p=>p.x===nearest.x&&p.y===nearest.y)
     const next=tied[(tied.findIndex(p=>p===active)+1)%tied.length]
     inspect(next.row)
   }
   g.append(hits)
   const canvas=el('div','conversationMap')
   canvas.append(g)
   const readout=el('div','pairMean')
   readout.append(el('span','','Average'),el('b','',avg[xDim]+'% '+axis(xDim).toLowerCase()),el('b','',avg[yDim]+'% '+axis(yDim).toLowerCase()))
   const picks=el('section','mapPicks')
   function quote(row,mark,title,d){
     const card=button('',()=>inspect(row,d),'mapPick '+kind(row))
     const heading=el('span','pickLine')
     const tag=el('b','pickTag',mark)
     const values=el('span','pickScores')
     values.append(el('b','',score(row,xDim)+'% '+axis(xDim).toLowerCase()),el('b','',score(row,yDim)+'% '+axis(yDim).toLowerCase()))
     heading.append(el('strong','',title),values)
     const body=el('span','pickBody')
     body.append(heading,el('span','pickQuote',excerpt(row.m.body)))
     const go=svg('svg',{'aria-hidden':'true'})
     go.append(svg('use',{href:'/icons.svg#caret-right'}))
     card.append(tag,body,go)
     return card
   }
   const leader=d=>'Highest '+axis(d).toLowerCase()+' score'
   {
     const note=el('p','pairStory')
     const xName=axis(xDim),yName=axis(yDim)
     const lowY=Math.min(...all.map(r=>score(r,yDim))),lowX=Math.min(...all.map(r=>score(r,xDim)))
     if(n===1)note.textContent='One scored message so far.'
     else if(score(a,xDim)===lowX&&score(b,yDim)===lowY)note.textContent='Same scores across all '+n+' messages.'
     else if(a===b)note.textContent='One message tops both traits.'
     else if(score(a,yDim)===lowY&&lowY<score(b,yDim))note.textContent='Highest in '+xName+'. Lowest in '+yName+'.'
     else if(score(b,xDim)===lowX&&lowX<score(a,xDim))note.textContent='Highest in '+yName+'. Lowest in '+xName+'.'
     else {
       const shared=all.filter(r=>score(r,xDim)>=avg[xDim]&&score(r,yDim)>=avg[yDim]).length
       note.textContent=shared+' of '+n+' at or above both averages.'
     }
     picks.append(note)
     for(const [row,s] of badges){
       const dim=row===a?xDim:yDim
       picks.append(quote(row,s,a===b?'Both traits':leader(dim),dim))
     }
   }
   content.replaceChildren(tabs,info,controls,choices,canvas,readout,picks)
 }
 $('scoreBack').onclick=()=>{
   if(returnToPreview&&!preview){
     selected=dotId;preview=true;returnToPreview=false
     paint();content.scrollTop=previewScroll
     return
   }
   preview=false;returnToPreview=false
   overview=true;fromOverview=false;selected=null;paint();content.scrollTop=previousScroll
 }
 async function loadEarlier(){
   if(fetchingPast||!before||!on||!identity()||document.hidden)return
   const rev=epoch,state=keys()
   fetchingPast=true
   try{
     while(before&&rev===epoch&&on&&!document.hidden){
       const page=await api('meter-read',{after:0,before},AbortSignal.timeout(12000))
       if(!page.records||rev!==epoch||keys()!==state)return
       const values=await Promise.all(page.records.map(r=>state.open(JSON.parse(r.packet)).catch(()=>null)))
       if(rev!==epoch||keys()!==state)return
       for(const [i,r] of page.records.entries()){
         if(values[i]?.group==='reading'&&values[i].ref===r.ref)await apply(values[i],r.seq)
       }
       before=page.olderBefore>0&&page.olderBefore<before?page.olderBefore:0
     }
   }catch{}finally{if(rev===epoch)fetchingPast=false}
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void loadEarlier()})
 function updateInline(m,row,fresh=false){
   if(!row)return
   const last=row.querySelector('.scoreLine')
   const data=readings.get(m.id)
   if(!assistant(m)||!data||!on){last?.remove();return}
   row.querySelector('.bubble')?.setAttribute('aria-description','Tap to view this message’s scores. Hold for actions.')
   if(last)return
   const picks=badges(data)
   if(!picks.length)return
   const b=el('div','scoreLine')
   if(fresh)b.classList.add('fresh')
   scheduleVisible()
   for(const i of picks){
     const badge=button('',()=>show(m.id,i),'scoreWord')
     badge.append(el('b','',data.ratings[i][0]+'%'),document.createTextNode(' '+axis(i).toLowerCase()))
     badge.setAttribute('aria-label',badge.textContent+' · Open scores')
     b.append(badge)
   }
   b.title='Jev ratings · tap for eight traits'
   const tail=row.querySelector('.delivery')
   if(tail)row.insertBefore(b,tail)
   else row.append(b)

 }
 function paint(){
   const all=rows()
   $('scoresTitle').textContent=overview?'Conversation scores':preview?'Message':'Message scores'
   $('scoreBack').setAttribute('aria-label',returnToPreview?'Back to message':'Back to conversation scores')
   if(!preview)clearPreview()
   $('scoreBack').hidden=!fromOverview||overview
   sheet.dataset.view=overview?'overview':preview?'preview':'message'
   if(!all.length){
     content.replaceChildren(...(overview&&on?[authors()]:[]),el('p','noScores',on?(audience==='me'?'Your scored messages will appear here. Local conversations stay private.':'New assistant scores will appear here. Hold an earlier reply and choose Rate with Jev.'):'Turn on Jev in Settings to see message scores.'))
     return
   }
   if(overview)return conversation(all)
   const current=all.find(x=>x.m.id===selected)
   if(!current){content.replaceChildren(el('p','noScores','This score is no longer available.'));return}
   const item=current.m,entry=current.rating
   selected=item.id
   if(preview){
     const row=el('div','scorePreview'+(view!=='compare'?' fromRadar':''))
     const values=el('div','previewValues')
     for(const [i,cls] of view!=='compare'?[[previewTrait,'x']]:[[horizontal,'x'],[vertical,'y']]){
       const badge=el('span',cls)
       badge.append(el('b','',entry.ratings[i][0]+'%'),document.createTextNode(' '+axis(i)))
       values.append(badge)
     }
     const more=button('All scores',()=>{
       previewScroll=content.scrollTop
       preview=false;returnToPreview=true
       paint();content.scrollTop=0
     },'allScores')
     const arrow=svg('svg',{'aria-hidden':'true'})
     arrow.append(svg('use',{href:'/icons.svg#caret-right'}))
     more.append(arrow);values.append(more)
     row.append(values,renderMessage(item))
     content.replaceChildren(row)
     return
   }
   const position=all.findIndex(x=>x.m.id===selected)
   const others=all.slice(Math.max(0,position-12),position)
   const previous=others.length?mean(others):null,vals=entry.ratings.map(x=>x[0])
   const pick=target=>{if(!target)return;selected=target.m.id;paint();content.scrollTop=0}
   const selectAxis=i=>{metric=i;paint()}
   const controls=el('div','scoreMessage')
   function arrow(side,step){
     const b=button('',()=>pick(all[position+step]),'stepMessage')
     b.disabled=!all[position+step]
     b.setAttribute('aria-label',step<0?'Earlier message':'Later message')
     b.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#caret-'+side+'"/></svg>'
     return b
   }
   const card=el('div','scoreCard')
   const header=el('div','scoreHeader')
   header.append(el('b','',item.author.slice(0,1).toUpperCase()+item.author.slice(1)),el('span','',new Date(item.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})))
   const quote=button(item.body.replace(/[*][*]|__/g,''),()=>{
     if(quote.classList.toggle('expanded')){
       const full=renderMessage(item)
       quote.hidden=true
       full.classList.add('expandedMessage')
       const fold=button('Collapse',()=>{clearPreview();full.remove();fold.remove();quote.hidden=false;quote.classList.remove('expanded')},'foldMessage')
       card.append(full,fold)
     }
   },'scoreExcerpt')
   quote.setAttribute('aria-label','Read full message')
   card.append(header,quote)
   controls.append(arrow('left',-1),card,arrow('right',1))
   const intro=el('div','scoreIntro')
   intro.append(el('span','',position+1+' of '+all.length),el('span','',String(entry.model||'').replace(/^jev-/i,'Jev ')))
   content.replaceChildren(controls,intro)
   content.append(radar(vals,previous,selectAxis,metric))
   if(previous){
     const expl=el('div','scoreKey')
     expl.append(el('span','blueKey','This message'),el('span','pinkKey',others.length===1?'Previous':'Prior '+others.length+' · avg'))
     content.append(expl)
   }
   const info=el('section','scoreExplain'),level=character[axes[metric]],label=level[0]
   const head=el('div','scoreDetailHead')
   head.append(el('strong','',label+' over time'))
   if(previous){
     const delta=vals[metric]-previous[metric]
     head.append(el('span','scoreDelta',(delta>0?'+':'')+delta+(Math.abs(delta)===1?' pt':' pts')))
   }
   info.append(head)
   if(all.length>1){
     const interactive=el('div','interactiveTrail')
     const first=Math.max(0,Math.min(all.length-24,position-12))
     const recent=all.slice(first,first+24)
     interactive.append(trail(recent,metric,item.id,pick))
     const scrub=el('input','scoreScrub')
     scrub.type='range';scrub.min=0;scrub.max=recent.length-1;scrub.step=1;scrub.value=position-first
     scrub.setAttribute('aria-label','Choose scored message')
     const caption=el('div','trailCaption')
     caption.append(el('span','','Drag across messages'),el('span','',first+recent.length===all.length?'Latest':'Later'))
     scrub.oninput=()=>{
       const target=recent[Number(scrub.value)]
       if(!target)return
       quote.textContent=target.m.body
       header.firstChild.textContent=target.m.author.slice(0,1).toUpperCase()+target.m.author.slice(1)
       header.lastChild.textContent=new Date(target.m.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
       intro.firstChild.textContent=first+Number(scrub.value)+1+' of '+all.length
       intro.lastChild.textContent=String(target.rating.model||'').replace(/^jev-/i,'Jev ')
       const earlier=all.slice(Math.max(0,first+Number(scrub.value)-12),first+Number(scrub.value))
       content.querySelector('.radar').replaceWith(radar(target.rating.ratings.map(x=>x[0]),earlier.length?mean(earlier):null,selectAxis,metric))
       info.querySelector('.scoreTrail').replaceWith(trail(recent,metric,target.m.id,pick))
       const diff=head.querySelector('.scoreDelta')
       if(diff)diff.textContent=target.rating.ratings[metric][0]+'%'
     }
     scrub.onchange=()=>{selected=recent[Number(scrub.value)].m.id;paint()}
     interactive.append(scrub);info.append(interactive,caption)
   }
   const more=el('details','scaleNotes')
   more.append(el('summary','','Scale · '+entry.ratings[metric][1]+'% confidence'),el('p','',level[1]))
   for(const i of [0,2,4]){
     const scale=el('div','scoreScale')
     scale.append(el('b','',String(i*25)),el('span','',level[i+2]));more.append(scale)
   }
   info.append(more)
   content.append(info)
   if(entry.coverage?.total>1){
     const review=el('section','scoreRows'),q=items().find(m=>m.id===item.reply)
     review.append(el('h3','',entry.coverage.covered+' of '+entry.coverage.total+' parts addressed'))
     const parts=q?.body.split(/\n+|(?<=[?!;])\s+|[.]\s+(?=[A-Z])|,?\s+(?:and then|and also|also please|as well as)\s+/i).map(s=>s.trim()).filter(s=>s.length>=5)
     entry.coverage.values.forEach((p,i)=>review.append(el('p','',pc(p)+' · '+(parts?.length===entry.coverage.total?parts[i]:'Part '+(i+1)))))
     review.append(el('small','','Jev’s estimate of coverage. It cannot verify whether the answer is true.'))
     content.append(review)
   }
   content.append(el('p','meterFoot',(audience==='me'?'Jev rates the wording of your messages.':'Jev rates the wording of assistant messages.')+' The dashed line averages up to 12 earlier messages.'))
 }
 function show(id,focus,drill=false){
   if(!drill){audience='agents';stack=positions.agents}
   overview=false;fromOverview=drill;preview=drill;returnToPreview=false
   selected=id
   const values=readings.get(id)?.ratings?.map(x=>x[0])
   metric=focus??(readings.has(id)?badges(readings.get(id))[0]:undefined)??(values?values.indexOf(Math.max(...values)):0)
   paint()
   if(!sheet.open)sheet.showModal()
   content.scrollTop=0
 }
 $('ratings').setAttribute('aria-label','Conversation scores')
 $('ratings').onclick=()=>{
   pca={agents:{},me:{}}
   audience='agents';positions={agents:{angle:0},me:{angle:0}}
   view='history';stack=positions.agents;trait=null;rankLimit=16;whichAxis='x'
   overview=true;fromOverview=false;selected=null;dotId=null;preview=false;returnToPreview=false
   paint();sheet.showModal();content.scrollTop=0;void loadEarlier()
 }
 const openedAt=Date.now()
 async function apply(value,seq){
   if(value?.kind!=='meter'||!value.ref||!identity())return
   const key=value.group+'/'+value.ref
   if(seq&&value.group==='reading'&&valid(value.content)){
     indices.set(value.ref,seq)
     if(indices.size>800)indices.delete(indices.keys().next().value)
     scheduleVisible()
   }
   const last=latest.get(key)
   if(last>=value.stamp)return
   latest.set(key,value.stamp)
   const x=value.content,id=value.ref
   if(value.group==='reading'&&valid(x)){
     readings.set(id,x)
     if(readings.size>800)readings.delete(readings.keys().next().value)
     const m=items().find(m=>m.id===id)
     if(m&&on){updateInline(m,$('m-'+id),value.stamp>=openedAt&&Date.now()-value.stamp<30000);onResize()}
     messagesChanged()
   }else if(value.group==='activity')activity(id,x)
 }
 async function refresh(target){
   if(!identity()||!keys()||!Number.isInteger(target)||target<=cursor)return
   if(loading){again=true;return}
   const rev=epoch
   loading=true
   try{
     do{
       again=false
       const page=await api('meter-read',{after:cursor},AbortSignal.timeout(12000))
       if(rev!==epoch||!page.records)break
       const state=keys()
       const values=await Promise.all(page.records.map(r=>state.open(JSON.parse(r.packet)).catch(()=>null)))
       if(rev!==epoch||state!==keys())return
       for(let i=0;i<page.records.length;i++){
         const packet=page.records[i]
         await apply(values[i],packet.seq)
         cursor=Math.max(cursor,packet.seq)
       }
       if(page.olderBefore>0){before=page.olderBefore;void loadEarlier()}
       if(page.more)again=true
     }while(again&&!document.hidden)
   }catch{}finally{loading=false}
 }
 eligibility.onchange=async()=>{
   on=eligibility.checked
   for(const m of items())updateInline(m,$('m-'+m.id))
   $('ratings').hidden=!on
   await Promise.all([put('rateChat',on),syncPreference()]).catch(()=>{ $('ratingNotice').hidden=false })
 }
 return {messagesChanged,enabled:()=>on,refresh,apply,updateInline,
   has:m=>on&&assistant(m)&&readings.has(m.id),open:m=>show(m.id),
   canRate:m=>on&&assistant(m)&&!m.kind&&m.device===identity()?.code&&!readings.has(m.id)&&!m.queued&&items().find(p=>p.id===m.reply)?.to!=='local',
   async request(id){
     if(!on||!keys())return
     const req=await keys().seal({kind:'rateReply',body:'Rate with Jev',ref:id})
     await api('live',req,AbortSignal.timeout(5500))
   },
   async boot(){on=(await get('rateChat').catch(()=>null))!==false;eligibility.checked=on;$('ratings').hidden=!on;void syncPreference()},
   reset(){epoch++;cursor=0;before=0;fetchingPast=false;indices.clear();viewed.clear();latest.clear();readings.clear();if(sheet.open)sheet.close()}
 }
}
