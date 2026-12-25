import {deploymentProfile} from './deployment-profile.mjs'
import {showPanel,closePanels} from './panels.mjs'
import {createTablePane} from './table-pane.mjs'
import {readTableCatalog,tableView} from './table-wire.mjs'
import {lanes,clean,cleanPriority,applyEdit,unpackRows,packRow,issueInvite,connectionLabel,claimChange,taskIndex,taskNotes,libraryPlan,timelineKinds,requireGoalSupport,verifyGoalReceipt,trackRows,packTrack,packTrackNote,unpackTrackNotes,trackClaimedBy} from './board-data.mjs'
const $=id=>document.getElementById(id)
const el=(tag,cls='',label='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=label;return n}
const button=(label,cls,fn)=>{const n=el('button',cls,label);n.type='button';n.onclick=fn;return n}
const icon=name=>{
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 const use=document.createElementNS(svg.namespaceURI,'use')
 use.setAttribute('href','/icons.svg#'+name);svg.append(use);svg.setAttribute('aria-hidden','true')
 return svg
}
const priorityIndicator=value=>{
 const n=cleanPriority(value),label='Priority '+n+' of 100'
 const mark=el('span','taskPriority')
 mark.setAttribute('role','img');mark.setAttribute('aria-label',label);mark.title=label
 const number=el('span','priorityValue',String(n));number.setAttribute('aria-hidden','true')
 mark.append(icon('lightning'),number);return mark
}
const columns=Object.keys(lanes)
const libraryCard=c=>!!libraryPlan&&(c.plan===libraryPlan||c.linked&&c.plan==='reviews'&&c.title.startsWith('101GB · '))
const names=new Map(Object.entries({qwen4:'Turtle',spark4:'Hares',spark17:'Spark 1.7B',astra:'Astra',luna:'Luna',sol:'Sol',terra:'Terra'}))
const owner=o=>names.get(o)||o||'Unassigned'
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
const date=d=>new Date(d+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'})
function select(node,items,placeholder,value){
 node.replaceChildren(new Option(placeholder,''),...items.map(p=>new Option(p.title,p.id)))
 node.value=items.some(p=>p.id===value)?value:''
}
function summary(items){
 const counts=Object.fromEntries(columns.map(k=>[k,items.filter(c=>c.state===k).length]))
 const percent=items.length?Math.round(100*counts.done/items.length):0
 const meter=el('div','planMeter')
 meter.setAttribute('role','progressbar')
 meter.setAttribute('aria-label','Completed tasks')
 meter.setAttribute('aria-valuenow',percent)
 const fill=el('span','done')
 fill.style.width=(100*counts.done/(items.length||1))+'%'
 meter.append(fill)
 return {meter,counts,percent}
}
export function createWorkspace({api,channel,store,load,notice,chat,canOpen,kick,attachTable,resolveTableImage}){
 let page='',lane='doing',chosen='',editing=null,key,loading,request,timeout,refresh,connecting,loaded=false
 // View preference is local to this browser, independent of the encrypted workspace.
 const taskViews=new Set(['cards','plans','table','tables'])
 let lastTaskView='cards'
 try{const saved=localStorage.getItem('th.tasks.view');if(taskViews.has(saved))lastTaskView=saved}catch{}
 function rememberTaskView(which){
   const next=which==='libraryTasks'?'cards':which
   if(!taskViews.has(next))return
   lastTaskView=next
   try{localStorage.setItem('th.tasks.view',next)}catch{}
 }
 let board={cards:[],plans:[]},lastRender='',savedState,posting=false,cacheEpoch=0
 let agentFilter=null;
 let index=taskIndex(board),trail=[],waiting=[],viewing=false,goTo='',cursor
 const box=$('workspace'),content=$('workBody'),filters=$('workFilters'),editor=$('workEdit')
 const goalFields=el('div','goalFields')
 const objective=el('textarea'),acceptance=el('textarea')
 objective.maxLength=600;objective.rows=3;objective.placeholder='What outcome should this task deliver?'
 acceptance.maxLength=1927;acceptance.rows=4;acceptance.placeholder='One criterion per line'
 const field=(label,input)=>{const node=el('label');node.append(el('span','',label),input);return node}
 goalFields.append(field('Objective',objective),field('Acceptance criteria',acceptance))
 $('workNote').parentElement.after(goalFields)
 let touching=false,deferred=false,pane=null,tableRefresh=null,tableRef=null,activeTable='table',catalog=null,catalogLoad=null
 const isTablePage=()=>page==='table'||page==='tables'
 async function loadCatalog(){
   if(!catalogLoad)catalogLoad=readTableCatalog(key,(op,args)=>api(op,args,AbortSignal.timeout(12000))).then(v=>catalog=v).finally(()=>catalogLoad=null)
   return catalogLoad
 }
 function clearPane(){if(pane){pane.dispose();pane=null}tableRefresh=null}
 function showTable(id){
   if(!canOpen())return
   clearPane();activeTable=id;setView(id==='table'?'table':'tables');void sync()
 }
 async function renderDirectory(){
   try{
     const next=await loadCatalog()
     if(page!=='tables'||activeTable)return
     const tables=next.tables.filter(t=>t.id!=='table'&&!t.archived)
     const signature=JSON.stringify(tables)
     if(content.className==='tableDirectory'&&content.dataset.tables===signature)return
     if(touching){deferred=true;return}
     content.className='tableDirectory';content.dataset.tables=signature;content.replaceChildren()
     if(!tables.length)content.append(el('p','boardEmpty','No other tables yet.'))
     for(const t of tables){
       const row=button('','tableDirectoryRow',()=>showTable(t.id)),swatch=el('span','tableSwatch')
       swatch.style.background='hsl('+t.hue+' 37% 94%)'
       row.append(swatch,el('b','tableDirectoryName',t.name),el('span','tableDirectoryDescription',t.description))
       row.setAttribute('aria-label',t.name+' — '+t.description);content.append(row)
     }
   }catch{if(page==='tables'&&!activeTable)content.replaceChildren(el('p','boardEmpty','Could not read tables. Tap refresh.'))}
 }
 async function renderTable(){
   if(!isTablePage()||!key)return
   if(tableRef){
     const pending=tableRef
     try{const next=await loadCatalog();if(tableRef!==pending||!isTablePage())return;
       const id=pending.kind==='table-item'?next.items.find(n=>n.id===pending.item&&!n.archived)?.table:pending.table
       if(!id||!next.tables.some(t=>t.id===id)){tableRef=null;notice('This Table reference is no longer available.');return}
       if(activeTable!==id||page!==(id==='table'?'table':'tables')){clearPane();activeTable=id;setView(id==='table'?'table':'tables')}
     }catch{return}
   }
   if(!activeTable){void renderDirectory();return}
   if(!pane){content.replaceChildren();content.className='tableHost';pane=createTablePane({host:content,readSnapshot:async()=>tableView(await loadCatalog(),activeTable),loadCamera:id=>load('table-camera/'+id),saveCamera:(id,camera)=>store('table-camera/'+id,camera),onAttach:attachTable,resolveImage:resolveTableImage,notice,onOpenTable:showTable,onBackToDirectory:activeTable==='table'?null:()=>{clearPane();activeTable=null;setView('tables')}})}
   const current=pane
   if(!tableRefresh)tableRefresh=current.refresh().finally(()=>{if(pane===current)tableRefresh=null})
   await tableRefresh
   if(pane!==current||!isTablePage())return
   const ref=tableRef;tableRef=null
   if(ref){
      if(ref.kind==='table-region')current.openRegion(ref)
      else if(ref.kind==='table-item')current.openItem(ref.item)
   }
 }
 function openTableRef(ref){if(!canOpen())return;tableRef=ref;activeTable=ref.table;clearPane();setView(ref.table==='table'?'table':'tables');void sync();if(key)void renderTable()}
 // Let a tap finish against the element where it began. A sync arriving
 // between pointerdown and click must not replace the target underneath it.
 content.addEventListener('pointerdown',()=>{touching=true},{passive:true})
 const settle=()=>setTimeout(()=>{
   touching=false
   if(deferred){deferred=false;render()}
 },50)
 window.addEventListener('pointerup',()=>{if(touching)settle()},{passive:true})
 window.addEventListener('pointercancel',()=>{if(touching)settle()},{passive:true})
 window.addEventListener('blur',()=>{if(touching)settle()})
 const state=value=>{
   $('workState').textContent=value
   if(!savedState&&page&&!isTablePage()){$('workBody').replaceChildren(el('p','boardEmpty pendingBoard',value))}
 }
 const call=(op,args={})=>api('board-'+op,args,AbortSignal.timeout(12000))
 function setView(which){
   if(which!=='table'&&which!=='tables'){clearPane();tableRef=null}
   page=which;box.hidden=!page
   rememberTaskView(which)
   if(isTablePage()&&!pane){content.className='tableHost';content.replaceChildren(el('p','boardEmpty pendingBoard','Connecting to the table.'))}
   $('thread').toggleAttribute('data-board',!!page)
   $('tasksTab').setAttribute('aria-pressed',String(!!page))
   for(const id of ['cards','plans','table','tables'])$(id+'Tab').setAttribute('aria-pressed',String(page===id||id==='cards'&&page==='libraryTasks'))
   if(page){
     $('all').setAttribute('aria-pressed','false')
     $('attention').setAttribute('aria-pressed','false')
     $('workAddLabel').textContent=which==='plans'?'Plan':'Task'
     filters.hidden=which==='plans'||isTablePage()
     $('workAdd').hidden=isTablePage()
     $('scopeClear').hidden=isTablePage()
     $('workSummary').hidden=isTablePage()
     $('planFilter').hidden=which==='libraryTasks'
     $('workFind').value=''
     $('taskScope').value=agentFilter?'agent':''
     render(true)
   }else clearTimeout(refresh)
 }
 function schedule(){
   clearTimeout(refresh)
   if(page&&!document.hidden)refresh=setTimeout(()=>void sync(),15000)
 }
 async function restore(){
   if(loaded)return
   if(!connecting)connecting=(async()=>{
     const cache=await load('workspaceKey')
     if(cache)try{key=(await channel().open(cache)).boardKey}catch{}
     const saved=await load('workspaceRows')
     if(saved&&key)try{board=await unpackRows(key,saved.rows);savedState=saved.at;state('Saved view · '+clock(savedState));render(true)}catch{}
     loaded=true
   })().finally(()=>{connecting=null})
   return connecting
 }
 async function read(){
   if(!key)return
   if(loading)return loading
   const generation=cacheEpoch
   loading=(async()=>{
     const response=await call('read',{since:cursor})
     if(response.unchanged){
       if(generation!==cacheEpoch)return
       state('Synced '+clock(Date.now()))
       if(goTo)openLink()
       return
     }
     const {rows}=response
     const next=await unpackRows(key,rows)
     if(cacheEpoch!==generation)return
     const first=!savedState
     cursor=response.cursor
     board=next;savedState=Date.now()
     await store('workspaceRows',{rows,at:savedState}).catch(()=>{})
     state('Synced '+clock(savedState))
     render(first)
     if(goTo)openLink()
     else if(viewing&&editor.open&&!posting&&editing?.id){
       const current=index.byId.get(editing.id)
       if(current){
         const top=editor.scrollTop
         if(current.updated!==editing.updated||current.version!==editing.version||current.epoch!==editing.epoch)edit(current,false,true)
         else if(!current.linked&&!$('jobDetails [data-confirm]'))showTask(current)
         editor.scrollTop=top
       }
       if(!current){editor.close();notice('This task is no longer available.')}
     }
   })().finally(()=>{loading=null})
   return loading
 }
 async function sync(){
   if(!channel()||document.hidden)return
   await restore()
   if(!key)state('Connecting to your PC…')
   else if(!savedState)state('Loading tasks…')
   if(key&&editor.open)void refreshNotes()
   if(isTablePage()&&key)void renderTable()
   if(key)void read().catch(()=>state(savedState?'Saved view · '+clock(savedState):'Waiting for connection'))
   if(!request)try{
     const envelope=await channel().seal({kind:'workspaceRequest',body:'Workspace',link:!key})
     request=envelope.id
     clearTimeout(timeout)
     timeout=setTimeout(()=>{request=null;if(!key)state('Open turtle-hares on your PC')
       else if(board.revision)state('PC offline · saved status')},11500)
     await api('live',envelope,AbortSignal.timeout(6500));kick()
   }catch{request=null;if(!key)state('PC unavailable · tap refresh')}
   schedule()
 }
 async function receive(item){
   if(!request||request!==item.reply||!channel())return
   clearTimeout(timeout);request=null
   if(!key&&item.boardKey){
     key=item.boardKey
     await store('workspaceKey',await channel().seal({body:'Workspace access',boardKey:key})).catch(()=>{})
     if($('computers').open)void listComputers()
     if(isTablePage())void renderTable()
   }
   if(key){
     if(loading)await loading.catch(()=>{})
     if(item.revision!==board.revision||!savedState)await read().catch(()=>state('Refresh to reconnect'))
     if(!item.refreshed)state('PC status unavailable')
   }
 }
 function open(which){
   if(!canOpen())return
   if(which==='table'||which==='tables'){clearPane();tableRef=null;activeTable=which==='table'?'table':null;setView(which);void sync();return}
   if(page===which)return
   setView(which);void sync()
 }
 function switchLane(k,smooth=true){
   lane=k
   for(const b of $('workSummary').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.state===lane))
   const node=$('lane-'+k)
   if(node)content.scrollTo({left:node.offsetLeft-content.firstElementChild.offsetLeft,behavior:smooth?'smooth':'instant'})
 }
 function choosePlan(id,target){
   const library=!!libraryPlan&&id===libraryPlan
   if(!library)chosen=id
   setView(library?'libraryTasks':'cards')
   const rows=board.cards.filter(c=>library?libraryCard(c):c.plan===id)
   switchLane(target||['doing','todo','review','done'].find(k=>rows.some(c=>c.state===k))||'todo',false)
   void sync()
 }
 function card(c){
   const wrap=el('article','taskWrap')
   const node=button('','taskCard',()=>{const current=index.byId.get(c.id);if(current)edit(current)})
   wrap.dataset.id=c.id;wrap.dataset.phase=c.state
   const plan=board.plans.find(p=>p.id===c.plan),parent=index.byId.get(c.parent)
   const info=el('div','cardInfo')
   if(parent)info.append(icon('tree-structure'))
   info.append(el('span','cardContext',parent?.title||plan?.title||'No plan'))
   if(c.due)info.append(el('time',new Date(c.due+'T23:59:59')<new Date()&&c.state!=='done'?'late':'',date(c.due)))
   info.append(priorityIndicator(c.priority))
   node.append(info,el('strong','cardTitle',c.title))
   if(c.notes)node.append(el('span','cardNotes',c.notes))
   if(c.progress&&c.progress[1]>0&&c.progress[0]<c.progress[1]){
     const p=el('progress','jobMeter')
     p.max=c.progress[1];p.value=c.progress[0];p.setAttribute('aria-label','Input processed')
     node.append(el('span','inputPercent','Reading input · '+Math.floor(100*c.progress[0]/c.progress[1])+'%'),p)
   }
   const children=index.children.get(c.id)||[],blocked=index.unfinished(c)
   if(children.length)node.append(el('span','branchCount',children.filter(t=>t.state==='done').length+' of '+children.length+' subtasks done'))
   if(blocked.length)node.append(el('span','blockedTask','Waiting for '+(blocked.length===1?index.byId.get(blocked[0])?.title||'a task':blocked.length+' tasks')))
   const by=el('span','workBy')
   const name=c.linked?owner(c.owner):c.claimedBy||'Unclaimed'
   by.append(c.linked||c.claimedBy?el('span','ownerMark',name.slice(0,1).toUpperCase()):icon('user-circle'),el('span','claimName',c.linked?name:c.claimedBy?'Claimed by '+name:name))
   if(c.linked)by.append(el('span','workLive',({changes_requested:'Changes requested',awaiting_review:'Ready to review',running:'Running',queued:'Queued',paused:'Paused',needs_input:'Input needed',needs_controller:c.blocked?'Blocked':lanes[c.state],waiting_for_research:'Research',failed:'Failed'})[c.status]||lanes[c.state]))
   node.append(by)
   wrap.append(node)
   if(!c.linked&&(!c.claimedBy||c.mine)){
     const move=el('select','quickMove')
     move.setAttribute('aria-label','Move '+c.title)
     for(const k of columns){
       const opt=new Option(lanes[k],k);opt.disabled=blocked.length>0&&['doing','done'].includes(k);move.add(opt)
     }
     move.value=c.state
     move.onchange=()=>{const next=move.value;move.value=c.state;void moveTask(c,next)}
     wrap.append(move)
     if(matchMedia('(pointer:fine)').matches){
       node.draggable=true
       node.ondragstart=e=>{dragging=c;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',c.id);wrap.classList.add('dragging')}
       node.ondragend=()=>{dragging=null;wrap.classList.remove('dragging');clearHighlight()}
     }
   }
   return wrap
 }
 let dragging
 const clearHighlight=()=>content.querySelectorAll('.dropTarget').forEach(el=>el.classList.remove('dropTarget'))
 async function moveTask(item,next){
   if(posting||!key||item.linked||item.state===next||item.claimedBy&&!item.mine)return
   if(index.unfinished(item).length&&['doing','done'].includes(next)){notice('Finish the prerequisites first.');return}
   posting=true
   const control=content.querySelector('[data-id="'+item.id+'"] .quickMove')
   if(control)control.disabled=true
   try{
     const updated={...item,...clean({...item,state:next})}
     const packet=await packRow(key,updated)
     await call('write',packet)
     cacheEpoch++;board=applyEdit(board,updated)
     lane=next;render()
     state('Moved to '+lanes[next])
     void fresh().catch(()=>state('Saved · refresh to sync'))
   }catch(err){
     notice(err.status===409?'Changed elsewhere. Check the current status.':'Could not confirm the move. Refresh to check.')
     await read().catch(()=>{})
   }finally{posting=false;if(control)control.disabled=false}
 }
 function plan(p){
   const all=board.cards.filter(c=>c.plan===p.id)
   const items=index.leaves(all)
   const {meter,counts,percent}=summary(items)
   const row=el('section','planCard')
   const top=el('div','planTitle')
   top.append(el('h3','',p.title),priorityIndicator(p.priority))
   if(!p.linked){
     const pen=button('','planPen',()=>edit(p))
     pen.setAttribute('aria-label','Edit '+p.title);pen.append(icon('pencil-simple'));top.append(pen)
   }
   const go=button('','planOpen',()=>choosePlan(p.id))
   go.setAttribute('aria-label','View tasks in '+p.title)
   const tally=el('div','planTally')
   tally.append(el('span','',counts.done+' of '+items.length+' complete'),el('strong','',percent+'%'))
   if(p.notes)go.append(el('span','planGoal',p.notes))
   go.append(tally,meter)
   const detail=el('div','planDetail')
   for(const k of ['todo','doing','review']){
     const pick=button(counts[k]+' '+lanes[k].toLowerCase(),k,()=>choosePlan(p.id,k))
     pick.setAttribute('aria-label',lanes[k]+' in '+p.title)
     detail.append(pick)
   }
   const working=items.filter(c=>c.state==='doing')
   const person=c=>c.claimedBy||owner(c.owner)
   const people=[...new Set(working.map(person))]
   const live=el('div','planActive')
   if(people.length){
     for(const name of people.slice(0,3)){
       const tasks=working.filter(c=>person(c)===name)
       const line=button('','planNext',()=>edit(tasks[0]))
       line.append(el('strong','',name+(tasks.length>1?' +'+(tasks.length-1):'')),el('span','',tasks[0].title))
       live.append(line)
     }
     if(people.length>3)live.append(button('View '+(people.length-3)+' more workers','planNext',()=>choosePlan(p.id,'doing')))
   }
   if(p.owner||p.due)go.append(el('span','planNext',[p.owner,p.due?date(p.due):''].filter(Boolean).join(' · ')))
   const footer=el('div','planFooter')
   const add=button('Add task','planAdd',()=>edit({kind:'card',state:'todo',plan:p.id}))
   add.prepend(icon('plus'))
   const view=button('View tasks','planView',()=>choosePlan(p.id))
   view.append(icon('arrow-right'))
   footer.append(add,view)
   row.append(top,go,detail,live)
   if(all.length>items.length)row.append(el('span','groupCount',(all.length-items.length)+' grouping '+(all.length-items.length===1?'task':'tasks')+' excluded from totals'))
   row.append(footer)
   return row
 }
 function render(force=false){
   index=taskIndex(board)
   if(!page)return
   if(isTablePage()){$('workSummary').hidden=true;$('scopeClear').hidden=true;void renderTable();return}
   if(!force&&touching){deferred=true;return}
   if(!savedState){$('workSummary').hidden=true;state($('workState').textContent||'Loading tasks…');return}
   const query=$('workFind').value.trim().toLowerCase()
   const scope=$('taskScope').value
   $('scopeClear').hidden=(!scope&& !agentFilter)||page==='plans'&&!agentFilter
   $('scopeClear').firstElementChild.textContent=$('taskScope').selectedOptions[0]?.textContent||''
   const signature=JSON.stringify([page,chosen,scope,query,agentFilter?.row.key,board.plans,board.cards],(k,v)=>k==='updated'||k==='claimedAt'?undefined:v)
   if(!force&&lastRender===signature)return
   lastRender=signature
   const pos=Object.fromEntries([...content.querySelectorAll('.workLane')].map(e=>[e.id,e.scrollTop]))
   const y=content.scrollTop
   content.replaceChildren()
   const info=$('workSummary');info.replaceChildren()
   content.className=page==='plans'?'plans':'cards'
   if(page==='plans'){
     info.hidden=true
     if(!board.plans.length){
       content.append(el('h3','emptyTitle','What do you want to finish?'),el('p','boardEmpty','Group related tasks into a plan to see what’s moving and what’s left.'),button('Create a plan','boardNew',()=>edit({kind:'plan'})))
     }
     const visiblePlans=board.plans.filter(p=>!agentFilter||board.cards.some(c=>c.plan===p.id&&trackClaimedBy(agentFilter.row,agentFilter.roster,c)))
     for(const p of visiblePlans)content.append(plan(p))
     if(agentFilter&&!visiblePlans.length)content.append(el('p','boardEmpty','No plans with work claimed by '+agentFilter.row.name+'.'))
     content.scrollTop=force?0:y
     return
   }
   info.hidden=false
   const library=page==='libraryTasks',plans=board.plans.filter(p=>p.id!==libraryPlan&&(!agentFilter||board.cards.some(c=>c.plan===p.id&&trackClaimedBy(agentFilter.row,agentFilter.roster,c))))
   if(!plans.some(p=>p.id===chosen))chosen=''
   select($('planFilter'),plans,'All plans',chosen)
   const rows=board.cards.filter(c=>(library?libraryCard(c):!libraryCard(c)&&(!chosen||c.plan===chosen))&&(!agentFilter||trackClaimedBy(agentFilter.row,agentFilter.roster,c))&&(!query||[c.title,c.owner,c.claimedBy,c.notes].join(' ').toLowerCase().includes(query))&&
    (!scope||scope==='agent'||scope==='ready'&&index.available(c)&&c.state!=='review'&&!index.children.has(c.id)||scope==='claimed'&&c.claimedBy||scope==='mine'&&c.mine||scope==='waiting'&&(c.blocked||index.unfinished(c).length)))
   const {counts}=summary(rows)
   if((force||query)&&!counts[lane])lane=['doing','todo','review','done'].find(k=>counts[k])||'todo'
   for(const k of columns){
     const pick=button('','pickLane',()=>switchLane(k))
     pick.dataset.state=k
     pick.append(el('span','',lanes[k]),el('b','',String(counts[k])))
     info.append(pick)
     const panel=el('section','workLane')
     panel.id='lane-'+k;panel.setAttribute('aria-label',lanes[k])
     panel.ondragover=e=>{if(!dragging||dragging.state===k)return;e.preventDefault();clearHighlight();panel.classList.add('dropTarget')}
     panel.ondrop=e=>{e.preventDefault();clearHighlight();if(dragging)void moveTask(dragging,k)}
     const bucket=rows.filter(c=>c.state===k).sort((a,b)=>Number(b.status==='running')-Number(a.status==='running')||((a.position&&b.position)?a.position-b.position:b.updated-a.updated))
     if(!bucket.length)panel.append(el('p','boardEmpty',query||scope?'No matching tasks.':({todo:'Capture the next task.',doing:'Nothing in progress.',review:'Nothing waiting for review.',done:'Finished tasks appear here.'})[k]))
     for(const c of bucket)panel.append(card(c))
     if(!query&&!scope){
       const add=button('Add task','laneAdd',()=>edit({kind:'card',plan:library?libraryPlan:chosen,state:k}))
       add.prepend(icon('plus'));panel.append(add)
     }
     content.append(panel)
     panel.scrollTop=force?0:(pos[panel.id]||0)
   }
   switchLane(lane,false)
 }
 async function fresh(){
   if(loading)await loading.catch(()=>{})
   return read()
 }
 function taskUrl(id){
   const url=new URL('/',location.origin)
   url.hash='task/'+id
   return url.href
 }
 function openLink(){
   if(!goTo||!savedState||!key||editor.open||!canOpen())return
   const item=index.byId.get(goTo)
   goTo=''
   if(!item){notice('This task is no longer on the board.');return}
   const library=libraryCard(item)
   if(!library)chosen=item.plan||''
   lane=item.state;setView(library?'libraryTasks':'cards');edit(item)
 }
 function followLink(){
   const target=window.location.hash.match(/^#task\/([\da-f-]{36})$/i)?.[1]
   if(!target||!canOpen())return
   goTo=target;open('cards');void sync()
 }
 window.addEventListener('hashchange',followLink)
 async function hold(item,button){
   if(posting||!item||item.linked)return
   const take=!item.claimedBy
   if(!take&&!item.mine&&button.dataset.confirm!=='true'){
     button.dataset.confirm='true';button.textContent='Confirm release'
     $('workHint').textContent='This ends the claim. The other computer might still be working on its own copy.'
     return
   }
   posting=true;button.disabled=true
   const prompt=editing
   let result
   try{
     const packet=await claimChange(key,item,take?'claim':'release',deploymentProfile.ownerName)
     result=await call('hold',packet)
     if(result?.held!==take||result?.epoch!==item.epoch+1)throw Error('Unexpected claim result.')
   }catch(err){
     $('workHint').textContent=err.status===409?'Another worker changed this task. Checking its current claim…':'Could not verify the change. Check your connection.'
   }
   cacheEpoch++
   const verified=await fresh().then(()=>true,()=>false)
   posting=false;button.disabled=false
   if(prompt!==editing||!editor.open)return
   const latest=index.byId.get(item.id)
   if(!verified){$('workHint').textContent='Refresh before acting on this task. Its claim could not be confirmed.';return}
   if(!latest){editor.close();return}
   edit(latest,false,true)
   if(!result)$('workHint').textContent='The claim changed. The current task is shown.'
 }
 function navigate(to){
   if(posting)return
   if(editing?.id)trail.push({id:editing.id,scroll:editor.scrollTop})
   edit(to,false,true)
 }
 let activeNotes
 function showNotes(detail,item){
   if(activeNotes?.id===item.id){
     detail.append(activeNotes.section)
     return
   }
   const section=el('section','taskNotes'),heading=el('h4','','Timeline'),list=el('ol',''),status=el('span','noteStatus','Loading notes…')
   section.setAttribute('aria-label','Task timeline')
   status.setAttribute('role','status')
   const more=button('Show older notes','olderNotes',()=>void refreshNotes(true))
   more.hidden=true
   section.append(heading,list,status,more)
   detail.append(section)
   activeNotes={id:item.id,section,heading,list,status,more,notes:[]}
   void refreshNotes()
 }
 async function refreshNotes(older=false){
   const view=activeNotes
   if(!view||view.busy||!view.section.isConnected||!key||!viewing||editing?.id!==view.id)return
   const {id,heading,list,status,more}=view
   view.busy=true
   more.disabled=true
   try{
     const page=await taskNotes(key,(name,data)=>api(name,data,AbortSignal.timeout(12000)),
       {id,action:'list',before:older?view.before:undefined},board)
     if(activeNotes!==view)return
     const signature=JSON.stringify(page)
     if(!older&&signature===view.first){
       status.textContent=view.notes.length?'':'No notes yet.'
       return
     }
     if(!older)view.first=signature
     view.notes=older?view.notes.concat(page.notes):page.notes
     view.before=page.before
     heading.textContent='Timeline'+(view.notes.length?' · '+view.notes.length+(view.before?'+':''):'')
     list.replaceChildren(...view.notes.map(note=>{
       const line=el('li','taskNote'),meta=el('div','noteMeta'),stamp=new Date(note.created)
       const time=el('time','',stamp.toLocaleString([],{month:'short',day:'numeric',year:stamp.getFullYear()===new Date().getFullYear()?undefined:'numeric',hour:'numeric',minute:'2-digit'}))
       time.dateTime=stamp.toISOString()
       meta.append(el('strong','',note.author+(note.kind&&note.kind!=='note'?' · '+timelineKinds[note.kind]:'')),time)
       line.append(meta,el('p','',note.text))
       if(note.source){
         const source=note.source
         const openSource=button(source.kind==='chat'?'View source message':'View source task','timelineSource',()=>{
           if(source.kind==='chat'){closePanels(editor);setView('');chat({message:source.id},false)}
           else {const target=index.byId.get(source.id);if(target)navigate(target);else notice('Source task is unavailable.')}
         })
         openSource.prepend(icon('link'));line.append(openSource)
       }
       return line
     }))
     more.hidden=!view.before
     status.textContent=view.notes.length?'':'No notes yet.'
   }catch{
     if(activeNotes===view)status.textContent=view.notes.length?'Couldn’t refresh notes.':'Couldn’t load notes. Retrying when connected.'
   }finally{view.busy=false;more.disabled=false}
 }
 editor.addEventListener('close',()=>{activeNotes=null})
 function showTask(item){
   const detail=$('jobDetails'),plan=board.plans.find(p=>p.id===item.plan)
   const blocked=index.unfinished(item)
   const others=item.claimedBy&&!item.mine
   detail.replaceChildren(el('span','jobState',[plan?.title,lanes[item.state],item.due&&'Due '+date(item.due),'Priority '+cleanPriority(item.priority)].filter(Boolean).join(' · ')),el('h3','',item.title))
   if(item.notes)detail.append(el('p','',item.notes))
   if(item.goal){
     const section=el('section','goalSummary')
     section.append(el('h4','','Objective'),el('p','',item.goal.objective))
     if(item.goal.acceptance.length){const list=el('ul');list.append(...item.goal.acceptance.map(x=>el('li','',x)));section.append(el('h4','','Acceptance criteria'),list)}
     detail.append(section)
   }
   if(item.owner)detail.append(el('span','responsible','Responsible · '+owner(item.owner)))
   const claim=el('div','taskClaim'),claimInfo=el('div','')
   claimInfo.append(el('strong','',item.claimedBy?'Claimed by '+item.claimedBy:'Unclaimed'))
   if(item.claimedAt)claimInfo.append(el('small','',new Date(item.claimedAt).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})))
   if(blocked.length)claimInfo.append(el('small','blockedTask','Waiting for '+blocked.length+(blocked.length===1?' task':' tasks')))
   claim.append(claimInfo)
   if(item.claimedBy||index.available(item)){
     const change=button(item.claimedBy?'Release':'Claim','claimButton',()=>void hold(item,change))
     claim.append(change)
   }
   detail.append(claim)
   const actions=el('div','taskButtons')
   if(!others){
     const editButton=button('Edit','editTask',()=>{trail.push({id:item.id,scroll:editor.scrollTop});edit(item,true,true)})
     editButton.prepend(icon('pencil-simple'));actions.append(editButton)
   }
   const copy=button('Copy link','copyTask',async()=>{
     try{await navigator.clipboard.writeText(taskUrl(item.id));copy.textContent='Copied'}
     catch{$('workHint').textContent=taskUrl(item.id)}
   })
   copy.prepend(icon('link'));actions.append(copy);detail.append(actions)
   showNotes(detail,item)
   const group=(heading,linked,allowAdd=false)=>{
     if(!linked.length&&!allowAdd)return
     const section=el('section','taskGroup'),top=el('div','groupTop')
     top.append(el('h4','',heading))
     if(allowAdd){
       const add=button('Subtask','subtask',()=>navigate({kind:'card',plan:item.plan,parent:item.id,state:'todo'}))
       add.prepend(icon('plus'));top.append(add)
     }
     section.append(top)
     for(const linkedTask of linked){
       if(!linkedTask)continue
       const row=button('','relatedTask',()=>navigate(linkedTask)),name=el('span','')
       name.append(el('strong','',linkedTask.title),el('small','',lanes[linkedTask.state]+' · '+(linkedTask.claimedBy?'Claimed by '+linkedTask.claimedBy:'Unclaimed')))
       row.dataset.id=linkedTask.id;row.dataset.state=linkedTask.state
       row.append(name,icon('arrow-right'));section.append(row)
     }
     detail.append(section)
   }
   if(item.parent)group('Parent task',[index.byId.get(item.parent)])
   const children=index.children.get(item.id)||[]
   group('Subtasks'+(children.length?' · '+children.filter(c=>c.state==='done').length+'/'+children.length:''),children,true)
   group('Waiting for',(item.waiting||[]).map(id=>index.byId.get(id)))
   group('Unblocks',index.unlocks.get(item.id)||[])
   $('workHint').textContent=others?'Only the claimant can edit this task.':''
 }
 function links(item){
   const candidates=board.cards.filter(c=>!c.linked&&c.id!==item.id)
   const below=c=>{
     const seen=new Set()
     while(c?.parent&&!seen.has(c.id)){
       if(c.parent===item.id)return true
       seen.add(c.id);c=index.byId.get(c.parent)
     }
     return false
   }
   select($('parentTask'),candidates.filter(c=>!below(c)),'No parent',item.parent)
   const update=()=>{
     $('linkTitle').textContent=[$('parentTask').value?'1 parent':'',waiting.length?'Waiting for '+waiting.length:''].filter(Boolean).join(' · ')||'Parent and dependencies'
     select($('waitingOn'),candidates.filter(c=>!waiting.includes(c.id)),'Choose a task','')
     $('waitingOn').disabled=waiting.length>=16
     $('waitingList').replaceChildren()
     for(const id of waiting){
       const name=index.byId.get(id)?.title||'Unavailable task'
       const remove=button(name,'removeWaiting',()=>{waiting=waiting.filter(v=>v!==id);update()})
       remove.append(icon('x'));remove.setAttribute('aria-label','Remove prerequisite '+name);$('waitingList').append(remove)
     }
     const blocked=waiting.some(id=>index.byId.get(id)?.state!=='done')
     $('claimNew').disabled=blocked||$('workLane').value==='done'
     if($('claimNew').disabled)$('claimNew').checked=false
   }
   $('parentTask').onchange=()=>{
     const p=index.byId.get($('parentTask').value)
     if(p?.plan&&!$('workPlan').value)$('workPlan').value=p.plan
     update()
   }
   $('workLane').onchange=update
   $('waitingOn').onchange=e=>{if(e.target.value&&!waiting.includes(e.target.value))waiting.push(e.target.value);update()}
   update()
 }
 function showJob(item){
   const detail=$('jobDetails')
   const plan=board.plans.find(p=>p.id===item.plan)
   detail.replaceChildren(el('span','jobState',[plan?.title,item.status==='changes_requested'?'Changes requested':item.blocked?'Blocked':lanes[item.state],'Priority '+cleanPriority(item.priority)].filter(Boolean).join(' · ')),
     el('h3','',item.title),el('p','',item.notes),el('strong','',owner(item.owner)))
   showNotes(detail,item)
   $('workHint').textContent='Status follows the job on your PC. Last change '+new Date(item.updated).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+'.'
 }
 function edit(item,write=false,keepTrail=false,parent){
   if(posting)return
   if(activeNotes?.id!==item.id||write)activeNotes=null
   editing={version:0,...item}
   if(!keepTrail)trail=[]
   $('workBack').hidden=!trail.length
   const card=item.kind==='card'
   viewing=card&&!!item.id&&(!write||!!item.linked||!!(item.claimedBy&&!item.mine))
   const locked=viewing
   $('jobDetails').hidden=!locked
   $('workForm').classList.toggle('linked',locked)
   $('editHeading').textContent=(locked?'Task details':(item.id?'Edit ':'New ')+(card?'task':'plan'))
   $('workNoteLabel').textContent=card?'Details':'Goal'
   $('workName').value=item.title||''
   $('workNote').value=item.notes||''
   goalFields.hidden=!card||locked;objective.value=item.goal?.objective||'';acceptance.value=item.goal?.acceptance?.join('\n')||''
   $('workOwner').value=locked?owner(item.owner):item.owner||''
   $('workDue').value=item.due||''
   $('workPriority').value=String(cleanPriority(item.priority))
   $('workLane').value=item.state||'todo'
   select($('workPlan'),board.plans,'No plan',item.plan)
   $('cardFields').hidden=!card
   $('taskLinks').hidden=locked||!card
   $('taskLinks').open=!!(item.parent||item.waiting?.length)
   $('selfHold').hidden=!card||!!item.id
   $('claimNew').checked=false
   waiting=[...(item.waiting||[])]
   for(const n of $('workForm').querySelectorAll('input,textarea,select'))n.disabled=locked
   $('workDue').parentElement.hidden=locked
   $('workPriority').parentElement.hidden=locked
   if(card&&!locked)links(item)
   $('workSave').hidden=locked
   $('workArchive').hidden=locked||!item.id||!!item.claimedBy
   $('workSource').hidden=!item.message
   $('workDiscuss').hidden=!item.id
   $('workArchive').textContent='Archive'
   if(item.linked)showJob(item)
   else if(locked)showTask(item)
   else $('workHint').textContent=card?'Shared with linked agents. Saving a task won’t start a job.':''
   if(!editor.open)showPanel(editor,parent)
   editor.scrollTop=0
   if(!item.id&&!item.title)$('workName').focus()
 }
 async function save(archived=false){
   if(posting||!editing||editing.linked||viewing)return
   if(!key){$('workHint').textContent='Waiting for this PC to connect. Your draft is still here.';void sync();return}
   if(editing.kind==='plan'&&archived&&board.cards.some(c=>c.plan===editing.id)){$('workHint').textContent='Move or archive the tasks in this plan first.';return}
   if(archived&&(index.children.has(editing.id)||index.unlocks.has(editing.id))){$('workHint').textContent='Move the subtasks and clear waiting links first.';return}
   if(editing.kind==='card'&&!archived&&waiting.some(id=>index.byId.get(id)?.state!=='done')&&['doing','done'].includes($('workLane').value)){
     $('workHint').textContent='Finish the prerequisites first or keep this task in To do.';return
   }
   posting=true;$('workSave').disabled=true;$('workArchive').disabled=true
   const original=editing
   try{
     const goal=objective.value.trim()||acceptance.value.trim()?{objective:objective.value,acceptance:acceptance.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)}:original.goal?null:undefined
     const item=clean({...original,goal:original.kind==='card'?goal:undefined,id:original.id||crypto.randomUUID(),title:$('workName').value,notes:$('workNote').value,owner:$('workOwner').value,due:$('workDue').value,priority:$('workPriority').valueAsNumber,
       state:$('workLane').value,plan:$('workPlan').value,parent:$('parentTask').value,waiting,archived})
     const claimAs=!original.id&&item.kind==='card'&&$('claimNew').checked?deploymentProfile.ownerName:undefined
     const retry=JSON.stringify({...item,id:null,claimAs})
     if(original.retry===retry)item.id=original.retryId
     else{original.retry=retry;original.retryId=item.id;original.op=crypto.randomUUID()}
     const packet=await packRow(key,item,original.op,claimAs)
     if(packet.goal!==undefined)requireGoalSupport(await call('read',{since:cursor}),packet)
     const receipt=await call('write',packet)
     verifyGoalReceipt(receipt,packet)
     cacheEpoch++
     board=applyEdit(board,{...item,...(claimAs||original.claimedBy?{claimedBy:claimAs||original.claimedBy,mine:true,claimedAt:original.claimedAt||Date.now(),epoch:original.epoch||1}:{})})
     if(original===editing){editor.close();editing=null}
     if(item.kind==='card'){
       chosen=chosen===item.plan?chosen:'';lane=item.state;setView('cards')
     }else setView('plans')
     state(archived?'Archived':'Saved · '+clock(Date.now()))
     void fresh().catch(()=>state('Saved · refresh for updates'))
     schedule()
   }catch(error){
     if(error.status===409)await read().catch(()=>{})
     $('workHint').textContent=error.status===409?'Updated elsewhere. Reopen the item before editing.':error.message||'Save failed. Check the connection and retry.'
   }finally{posting=false;$('workSave').disabled=false;$('workArchive').disabled=false}
 }
 $('workBack').onclick=()=>{
   const parent=trail.pop(),prior=index.byId.get(parent?.id)
   if(prior){edit(prior,false,true);editor.scrollTop=parent.scroll}else editor.close()
 }
 $('taskScope').onchange=()=>{if($('taskScope').value!=='agent')clearAgentFilter();render(true)}
 $('scopeClear').onclick=()=>{clearAgentFilter();$('taskScope').value='';render(true)}
  $('workRefresh').onclick=()=>{state('Refreshing…');void sync()}
 $('workAdd').onclick=()=>edit(page==='plans'?{kind:'plan'}:{kind:'card',plan:page==='libraryTasks'?libraryPlan:chosen,state:'todo'})
 $('workForm').onsubmit=e=>{e.preventDefault();void save()}
 $('workArchive').onclick=()=>{if($('workArchive').textContent==='Archive')$('workArchive').textContent='Confirm archive';else void save(true)}
 $('planFilter').onchange=e=>{chosen=e.target.value;render(true)}
 $('workFind').oninput=()=>render(true)
 $('tasksTab').onclick=()=>open(lastTaskView)
 $('cardsTab').onclick=()=>{if(page==='libraryTasks')chosen='';open('cards')}
 $('plansTab').onclick=()=>open('plans')
 $('tableTab').onclick=()=>open('table')
 $('tablesTab').onclick=()=>open('tables')
 $('workSource').onclick=()=>{closePanels(editor);setView('');chat(editing,false)}
 $('workDiscuss').onclick=()=>{closePanels(editor);setView('');chat(editing,true)}
 content.addEventListener('scroll',()=>{
   if(page==='plans'||!content.querySelector('.workLane')||content.clientWidth>=1024)return
   const x=content.scrollLeft,panels=[...content.children],origin=panels[0].offsetLeft
   const near=panels.reduce((a,b)=>Math.abs(a.offsetLeft-origin-x)<Math.abs(b.offsetLeft-origin-x)?a:b)
   const chosen=near.id.slice(5)
   if(chosen!==lane){lane=chosen;for(const b of $('workSummary').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.state===lane))}
 },{passive:true})
 const computerBox=$('computers'),status=$('computerStatus')
 let invite,inviteTimer,listTimer
 function hideCode(){
   invite=null;clearTimeout(inviteTimer)
   $('computerCode').hidden=true;$('codeText').textContent='';$('inviteForm').hidden=false
 }
 async function listComputers(){
   clearTimeout(listTimer)
   if(!key||!computerBox.open)return
   $('inviteComputer').disabled=false
   try{
     const {agents,now}=await call('agents')
     if(!computerBox.open)return
     const rows=await Promise.all(agents.map(async a=>{
       const name=await connectionLabel(key,a).catch(()=>'Linked computer')
       const row=el('div','computerRow')
       const info=el('div','')
       info.append(el('strong','',name))
       const last=Math.max(a.used||0,a.seen||0)
       const used=last?new Date(last).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):''
       const online=a.seen>0&&now-a.seen<60000&&a.mode!=='check'
       const runtime=({'codex':'Codex','local':'Local model','codex-local':'Local Codex'})[a.mode]||'Worker'
       info.append(el('small',online?'stationReady':'',!a.linked?'Code expires '+clock(a.expires):online?runtime+' online':a.mode?'Worker offline':'Board linked'))
       if(online&&a.mode==='codex')info.append(el('small','',[(a.access==='full'?'Full access':a.access==='workspace-write'?'Workspace access':'Earlier receiver'),a.version?'v'+a.version.split('.').at(-1):'Manual updates'].join(' · ')))
       if(a.linked)info.append(el('small','',online?'Last signal '+clock(a.seen):'Last seen '+used))
       const label=a.linked?'Remove':'Cancel'
       const revoke=button(label,'removeAgent',async()=>{
         if(revoke.textContent===label){revoke.textContent='Confirm';return}
         revoke.disabled=true
         try{
           await call('revoke',{id:a.id})
           if(invite===a.id)hideCode()
           status.textContent=a.linked?'Access removed.':'Code cancelled.'
           await listComputers()
         }catch{revoke.disabled=false;status.textContent='Could not confirm removal. Try again.'}
       })
       row.append(info,revoke)
       return row
     }))
     $('computerList').replaceChildren(...rows)
     if(status.textContent.startsWith('Connecting'))status.textContent=''
     if(invite){
       const row=agents.find(a=>a.id===invite)
       if(row?.linked||!row){hideCode();status.textContent=row?'Connected to the board.':'Connection code expired.'}
     }
   }catch{status.textContent='Could not load linked computers.'}
   if(computerBox.open&&!document.hidden)listTimer=setTimeout(()=>void listComputers(),invite?4000:12000)
 }
 $('workComputers').onclick=$('manageComputers').onclick=async()=>{
   showPanel(computerBox,$('preferences'));$('computerList').replaceChildren()
   $('inviteComputer').disabled=true;status.textContent='Connecting to the board…'
   await restore()
   if(key)await listComputers()
   else{
     status.textContent='Connecting to your PC for first use. Keep turtle-hares open on the PC.'
     await sync()
   }
 }
 $('inviteForm').onsubmit=async e=>{
   e.preventDefault()
   if(!key||invite)return
   $('inviteComputer').disabled=true;status.textContent=''
   try{
     const {code,request}=await issueInvite(key,$('computerName').value)
     const {expires,id}=await call('invite',request)
     if(!computerBox.open){await call('revoke',{id});return}
     invite=id;$('computerName').value='';$('inviteForm').hidden=true
     $('codeText').textContent=code;$('codeUntil').textContent='Use once before '+clock(expires)+'. Keep this code private.'
     $('computerCode').hidden=false;$('computerGuide').open=true
     $('copyCode').textContent='Copy code'
     inviteTimer=setTimeout(()=>{hideCode();void listComputers()},Math.max(0,expires-Date.now()))
     await listComputers()
   }catch(err){status.textContent=err.message||'Could not create a code.'}
   finally{$('inviteComputer').disabled=false}
 }
 $('copyCode').onclick=async()=>{
   try{await navigator.clipboard.writeText($('codeText').textContent);$('copyCode').textContent='Copied'}
   catch{status.textContent='Select the code above and copy it.'}
 }
 $('copyConnector').onclick=async()=>{
   const url=new URL('/connect',location.origin).href
   try{await navigator.clipboard.writeText(url);$('copyConnector').textContent='Link copied'}
   catch{status.textContent=url}
 }
 computerBox.addEventListener('close',()=>{clearTimeout(listTimer);hideCode();$('computerName').value='';$('computerGuide').open=false})
 window.addEventListener('online',()=>{if(page)void sync();if(computerBox.open)void listComputers()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&computerBox.open)void listComputers()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&page)void sync()})
 function assigned(row){
   return board.cards.filter(t=>{
     if(t.state==='done'||t.archived)return false
     if(row.key.startsWith('local/'))return t.linked&&t.owner===row.key.slice(6)
     if(row.key.startsWith('mac/'))return !t.linked&&[row.name+' · '+row.host,row.host].includes(t.claimedBy||t.owner)
     return false
   }).map(t=>({id:t.id,title:t.title,status:t.status==='changes_requested'?'Changes requested':lanes[t.state],message:t.message}))
 }
 async function showById(id,parent){
   if(!index.byId.has(id))await sync()
   const task=index.byId.get(id)
   if(!task)return false
   edit(task,false,false,parent)
   return true
 }
 function clearAgentFilter(){agentFilter=null;$('taskScope').querySelector('option[value=agent]')?.remove()}
 function openAgentBoard(row,roster){
   if(!canOpen())return
   clearAgentFilter();agentFilter={row,roster};$('taskScope').add(new Option('Claimed by '+row.name,'agent'));chosen='';setView('cards');void sync()
 }
 async function trackKey(){const session=channel();if(!session)throw Error('Pair this device first.');await restore();if(!key&&session===channel()){void sync();const until=Date.now()+12000;while(!key&&session===channel()&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,150))}if(session!==channel()||!key)throw Error('Connect to the Tasks board first.');return {session,secret:key}}
 // Keep the identical encrypted request on a retry after an uncertain response.
 const pendingTrackPackets=new Map()
 async function trackPacket(session,kind,input,make){const fingerprint=JSON.stringify(input),key=kind+fingerprint;const existing=pendingTrackPackets.get(key);if(existing?.session===session)return {key,packet:existing.packet};const packet=await make();pendingTrackPackets.set(key,{session,packet});if(pendingTrackPackets.size>16)pendingTrackPackets.delete(pendingTrackPackets.keys().next().value);return {key,packet}}
 const trackCall=(name,data)=>api('board-track-'+name,data,AbortSignal.timeout(12000))
 async function tracks(row){const {session,secret}=await trackKey();const result=await trackCall('read',{});if(session!==channel())throw Error('Connection changed.');return (await trackRows(secret,result.rows)).filter(t=>t.agent===row.key).sort((a,b)=>(a.state==='completed')-(b.state==='completed')||b.updated-a.updated)}
 async function trackSave(item){const {session,secret}=await trackKey();const pending=await trackPacket(session,'write',item,()=>packTrack(secret,item)),packet=pending.packet;if(session!==channel())throw Error('Connection changed.');const result=await trackCall('write',packet);if(result.id!==packet.id||result.revision!==packet.base+1||result.op!==packet.op)throw Error('Track save not confirmed.');pendingTrackPackets.delete(pending.key);return {...item,revision:result.revision}}
 async function trackNotes(id,before){const {session,secret}=await trackKey();const result=await trackCall('notes',{id,before,action:'list'});if(session!==channel())throw Error('Connection changed.');return {items:await unpackTrackNotes(secret,id,result.notes),before:result.before}}
 async function trackNote(id,text){const {session,secret}=await trackKey();const pending=await trackPacket(session,'note',{id,text},()=>packTrackNote(secret,id,text)),packet=pending.packet;if(session!==channel())throw Error('Connection changed.');const result=await trackCall('notes',packet);if(result.op!==packet.op||result.id!==id)throw Error('Note save not confirmed.');pendingTrackPackets.delete(pending.key);return result}
 async function trackLinks(){const {session}=await trackKey();await read();if(session!==channel())throw Error('Connection changed.');return [...board.plans,...board.cards].filter(t=>!t.archived).map(t=>({kind:t.kind,id:t.id,title:t.title}))}
 async function showTrackLink(link,parent){if(link.kind==='card')return showById(link.id,parent);const p=board.plans.find(x=>x.id===link.id);if(!p)return false;edit(p,false,false,parent);return true}
 return {assigned,tracks,trackSave,trackNotes,trackNote,trackLinks,openAgentBoard,showTrackLink,showById,openTableRef,close:()=>setView(''),receive,open,visible:()=>!!page,preload:async()=>{await restore();followLink()},
   capture:async m=>{await restore();if(!key)void sync();edit({kind:'card',title:m.body.split('\n')[0].slice(0,95),notes:'',message:m.id,plan:chosen,state:'todo'})},
   key:()=>key,connect:sync}
}
