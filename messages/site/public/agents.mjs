import {deploymentProfile} from './deployment-profile.mjs'
import {publicToolPanel} from './public-tool-panel.mjs'
import {get,put} from './store.mjs'
const $=id=>document.getElementById(id)
const el=(name,cls='',text='')=>{const n=document.createElement(name);n.className=cls;n.textContent=text;return n}
const time=at=>new Date(at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
const isLocalModel=row=>row.localModel===true||row.key?.startsWith('local/')
export const agentSubtitle=row=>isLocalModel(row)&&typeof row.detail==='string'&&row.detail.trim()?row.detail.replace(/^Muse (Glimmer \d+(?:\.\d+)?) \d+(?:\.\d+)?B$/i,'$1'):row.host==='PC'?row.role:row.host
const art=r=>r.role==='Coordinator'?'sun':r.role==='Local lead'?'planet':r.role==='Local worker'?'lightning':
 r.role==='Image'?'butterfly':r.role==='Speech'?'waveform':r.role==='Worker'?'shooting-star':'sparkle'
function portrait(row,photo){
 const frame=el('span','agentArt')
 frame.style.setProperty('--agent-color',/^#[a-f0-9]{6}$/i.test(row.color)?row.color:'#dfdfdf')
 if(photo?.hash&&photo.hash===row.hash){
   const img=el('img')
   img.alt='';img.src=photo.url
   frame.append(img)
 }else{
   frame.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#'+art(row)+'"/></svg>'
 }
 return frame
}
// Presentation only: the existing roster controls availability, identity and routing.
export function agentSections(members){
 const groups=[['Desktop',r=>r.key==='coordinator'||r.key.startsWith('worker/')],
   ['Local models',r=>r.key==='dreamer'||isLocalModel(r)],
   ['API agents',r=>r.key.startsWith('pi/')&&!isLocalModel(r)],
   ['Other computers',r=>r.key.startsWith('mac/')],
   ['Tools',r=>/^(speech|image)\//.test(r.key)]]
 return groups.map(([name,match])=>[name,members.filter(match)]).filter(([,rows])=>rows.length)
}
export const toolLabel=row=>row.key.startsWith('image/')?'Local image generation':
 row.key.startsWith('speech/')?'Local text-to-speech':null
// The paired PC sends only sanitized public events, never model reasoning,
// tool arguments or private results. Pages are replay-safe and append by sequence.
export function publicActivityInspector({keys,api,panel}){
 let view=null,timer,pending;const kinds=new Set(['output','status','tool','progress']);
 const stop=()=>{clearTimeout(timer);clearTimeout(pending?.timer);pending=null;view=null};
 const visible=v=>view===v&&panel.open&&!document.hidden&&v.section.isConnected&&!v.section.hidden&&!!keys();
 const later=(v,ms=1000)=>{clearTimeout(timer);if(visible(v))timer=setTimeout(()=>void request(v),ms)};
 async function request(v,previous=false){
  if(!visible(v)||pending)return;const owner=keys();let id;
  try{const box=await owner.seal({kind:'agentPublicRequest',body:'Agent public activity',agentKey:v.key,run:v.run||undefined,after:v.after,previous,latest:v.followLatest});
   if(!visible(v)||owner!==keys())return;id=box.id;const expiry=setTimeout(()=>{if(pending?.id===id){pending=null;if(visible(v)){v.status.textContent='Waiting for PC…';later(v,1000)}}},6000);pending={id,owner,v,timer:expiry};
   await api('live',{...box,mediaLane:true},AbortSignal.timeout(7000));
  }catch{if(pending?.id===id){clearTimeout(pending.timer);pending=null}if(visible(v)){v.status.textContent='Connection unavailable';later(v,1500)}}
 }
 function create(row){
  stop();const button=el('button','agentPublicRow'),section=el('section','agentPublicSection agentPublicPage'),head=el('div','agentPublicHeader'),title=el('b','','Public activity'),status=el('small','agentPublicStatus','Connecting…'),controls=el('div','agentPublicControls'),previous=el('button','','Previous run'),latest=el('button','','Latest'),log=el('div','agentPublicLog');
  button.type='button';button.setAttribute('aria-label','View '+row.name+' public activity');button.title='Activity';button.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#brain"/></svg><span>Activity</span><svg class="agentPublicChevron" aria-hidden="true"><use href="/icons.svg#caret-right"/></svg>';
  section.hidden=true;log.setAttribute('role','log');log.setAttribute('aria-label','Public run activity');log.tabIndex=0;status.setAttribute('role','status');previous.type=latest.type='button';previous.disabled=true;latest.disabled=true;controls.append(previous,latest);head.append(title,controls);section.append(head,status,log);
  const v={key:row.key,section,button,status,log,previous,latest,run:null,after:0,followLatest:true,lastKind:'',lastNode:null};view=v;
  function reset(){v.after=0;v.lastKind='';v.lastNode=null;log.replaceChildren();status.textContent='Loading public activity…';previous.disabled=true}
  function open(){stop();view=v;section.hidden=false;v.followLatest=true;v.run=null;reset();latest.disabled=true;void request(v)}
  function close(){stop();section.hidden=true;}
  previous.onclick=()=>{if(!v.run||pending)return;v.followLatest=false;reset();latest.disabled=false;void request(v,true)};
  latest.onclick=()=>{if(pending)return;v.followLatest=true;v.run=null;reset();latest.disabled=true;void request(v)};
  return {button,section,open,close};
 }
 function receive(entry,packet){
  const p=pending,v=view;if(!p||!v||p.v!==v||p.owner!==keys()||packet?.from!=='pc'||entry.reply!==p.id||entry.agentKey!==v.key)return;clearTimeout(p.timer);pending=null;if(!visible(v))return;
  const run=entry.run;if(!run){v.status.textContent='No recorded public activity yet.';v.previous.disabled=true;later(v);return}
  if(typeof run.run!=='string'||!Number.isSafeInteger(run.started)||!Array.isArray(entry.events)||!Number.isSafeInteger(entry.next))return later(v);
  if(v.run!==run.run){v.run=run.run;v.after=0;v.log.replaceChildren();v.lastKind='';v.lastNode=null}
  const stick=v.log.scrollHeight-v.log.scrollTop-v.log.clientHeight<36;
  for(const event of entry.events){if(!Number.isSafeInteger(event.seq)||event.seq<=v.after||!kinds.has(event.kind)||typeof event.text!=='string')continue;if(event.seq!==v.after+1){v.status.textContent='Refreshing missing events…';later(v,0);return}
   if(event.kind==='output'&&v.lastKind==='output'&&v.lastNode)v.lastNode.append(document.createTextNode(event.text));else{const node=el('div','agentPublicEvent '+event.kind,event.text);v.log.append(node);v.lastNode=node}v.lastKind=event.kind;v.after=event.seq;
  }
  if(stick)v.log.scrollTop=v.log.scrollHeight;
  const stateNames={running:'Live',completed:'Finished',failed:'Failed',cancelled:'Canceled',interrupted:'Interrupted'};const state=stateNames[run.state]||'Recent run';v.status.textContent=state+' · '+new Date(run.started).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  v.previous.disabled=!entry.previous;v.latest.disabled=v.followLatest;if(entry.more)later(v,0);else if(v.followLatest||run.state==='running')later(v);
 }
 return {create,receive,stop,resume(){if(view&&visible(view)&&!pending)void request(view)}};
}

export function agentsPanel({keys,api,send,openImage,openVoice,work=()=>[],tracks,trackSave,trackNotes,trackNote,trackLinks,openAgentBoard,openTrackLink,locate,requestTitle,rosterChanged=()=>{},canChooseVoice=()=>true,history=()=>[]}){
 const panel=$('agents'),list=$('agentList'),label=$('agentsTime')
 const stopStyle=el('style');stopStyle.textContent='#agents .agentStopLine{display:flex;flex-direction:column;min-width:0;gap:0}#agents .agentStopLine>.agentEntry{min-width:0;width:100%}#agents .agentStopLine .agentSummary{flex:1}#agents .agentStopLine+.agentEntry,#agents .agentEntry+.agentStopLine,#agents .agentStopLine+.agentStopLine{border-top:1px solid #e0e2e6}#agents .agentStopControl{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:0 11px 8px;min-width:0}#agents .agentStopControl[hidden]{display:none!important}#agents .agentStopButton{font:inherit;border:1px solid currentColor;border-radius:5px;padding:7px 10px;min-height:36px;background:transparent;color:inherit}#agents .agentStopButton:disabled{opacity:.5}#agents .agentStopNotice{font-size:11px;min-width:0;overflow-wrap:anywhere}#agents .agentStopNotice:empty{display:none}';panel.append(stopStyle)
 const drafts=new Map(),photos=new Map(),requests=new Set(),stopPending=new Map(),stopFeedback=new Map(),stopAccepted=new Map()
 const directTools=publicToolPanel({keys,api,history,list})
 const publicActivity=publicActivityInspector({keys,api,panel})
 let members=[],at=0,receivedAt=0,rosterSeq=0,focus='',timer,expiry,last=0,fetching,faces=''
 const fresh=()=>receivedAt&&Date.now()-receivedAt<35000
 const findMember=(author,key)=>key?members.find(r=>r.key===key.replace(/^runtime\//,'mac/')):
    members.find(r=>r.key==='local/'+author)||members.find(r=>r.name.toLowerCase()===author&&r.host==='PC')||
    members.find(r=>r.host==='PC'&&r.name.toLowerCase().startsWith(author+' '))
 let pendingFocus=null
 function face(author,key,activity=false){
   const label=author.toLowerCase()
   const candidates=activity&&!key?members.filter(row=>(row.name+' · '+row.host).toLowerCase()===label||row.name.toLowerCase()===label):[]
   const row=activity&&!key
     ? candidates.find(row=>row.key==='coordinator')||candidates.find(row=>row.host==='PC')||candidates[0]
     : findMember(author,key)
   const known=row||{name:author,role:({sol:'Coordinator',qwen4:'Local lead',spark4:'Local worker'})[author]||'Worker',color:({sol:'#ffb02e',qwen4:'#52c8a8',astra:'#b5c8ff'})[author]||'#efc5fe'}
   const icon=portrait(known,photos.get(known.key))
   if(key)icon.dataset.agent=key
   if(activity)icon.dataset.activityFace=''
   icon.dataset.face=author;icon.setAttribute('aria-hidden','true')
   return icon
 }
 const token=row=>row.key+'|'+(row.model||'')+'|'+(row.link||'')+'|'+JSON.stringify(row.local||[])
 function compose(detail,hero){
   const image=hero.key.startsWith('image/'),speech=hero.key.startsWith('speech/')
   const form=el('form','agentCompose'),draft=drafts.get(token(hero))
   const text=el('textarea'),submit=el('button','agentSend',image?'Create image':speech?'Make voice note':'Send message')
   const picker=el('select'),targets=hero.local||[]
   const voice=el('select'),error=el('div','agentError')
   error.setAttribute('role','alert')
   let sending=false
   if(!image){
     text.rows=4;text.maxLength=speech?1000:hero.key.startsWith('mac/')?3000:5000
     text.placeholder=speech?'Text to speak':'Message '+hero.name
     text.setAttribute('aria-label',text.placeholder)
     text.value=draft?.text||''
     if(targets.length){
       const label=el('label','voiceChoice','Model')
       picker.setAttribute('aria-label','Model on '+hero.host)
       picker.add(new Option(hero.name+' · '+hero.host,''))
       for(const row of targets)picker.add(new Option(row.label||row.model,String(picker.length)))
       if(hero.localOnly)picker.remove(0)
       if(draft?.selected)picker.value=draft.selected
       label.append(picker);form.append(label)
     }
     form.append(text)
     if(speech){
       const choice=el('label','voiceChoice','Voice')
       voice.add(new Option('Choose voice',''))
       for(const label of ['F1','F2','F3','F4','F5','M1','M2','M3','M4','M5'])voice.add(new Option(label,label))
       voice.value=draft?.voice||''
       choice.append(voice);form.append(choice)
     }
   }
   const available=()=>fresh()&&members.some(m=>token(m)===token(hero)&&!m.disabled&&!m.offline)
   const update=()=>{
     if(targets.length){
       const local=targets[Number(picker.value)-1]
       text.placeholder='Message '+(local?.label||local?.model||hero.name)
       text.setAttribute('aria-label',text.placeholder)
     }
     submit.disabled=sending||!available()||!image&&(!text.value.trim()||speech&&!voice.value)
   }
   form.oninput=()=>{drafts.set(token(hero),{text:text.value,voice:voice.value,selected:picker.value});error.textContent='';update()}
   form.onchange=form.oninput
   form.onsubmit=async e=>{
     e.preventDefault()
     update()
     if(submit.disabled)return
     if(image){
       if(!openImage(hero.key.slice(6)))error.textContent='An earlier image is still sending.'
       return
     }
     sending=true;text.readOnly=true;voice.disabled=true;update()
     try{
       const selected=targets[Number(picker.value)-1]
       const destination=selected?{...hero,key:'runtime/'+hero.key.slice(4),provider:selected.provider,model:selected.model,name:selected.label||selected.model}:hero
       await send(destination,text.value,voice.value)
       drafts.delete(token(hero))
       if(form.isConnected)panel.close()
     }catch{error.textContent='Couldn’t save your message. Try again.'}
     finally{sending=false;text.readOnly=false;voice.disabled=false;update()}
   }
   form.append(submit,error);detail.append(form);update()
   return {update,token:token(hero),key:hero.key}
 }
  const stopAvailable=row=>!!fresh()&&!!row?.busy&&!row.disabled&&!row.offline&&typeof row.stopToken==='string'&&row.key.startsWith('pi/')
  function stopControl(row){
    const wrap=el('div','agentStopControl'),button=el('button','agentStopButton','Stop'),notice=el('small','agentStopNotice')
    button.type='button';button.setAttribute('aria-label','Stop '+row.name);notice.setAttribute('role','status');wrap.append(button,notice)
    const update=()=>{const actual=members.find(r=>r.key===row.key),pending=stopPending.get(row.key);wrap.hidden=!stopAvailable(actual)&&!pending;button.disabled=!!pending||!stopAvailable(actual)||stopAccepted.get(row.key)===actual?.stopToken;button.textContent=pending?'Stopping…':'Stop';const feedback=stopFeedback.get(row.key);notice.textContent=feedback?.token===actual?.stopToken?feedback?.text||'':''}
    button.onclick=async()=>{const actual=members.find(r=>r.key===row.key),owner=keys();if(!owner||!stopAvailable(actual)||stopPending.has(row.key)||stopAccepted.get(row.key)===actual.stopToken)return;const pending={token:actual.stopToken,owner};stopFeedback.delete(row.key);stopPending.set(row.key,pending);update();
      const settle=(text)=>{if(stopPending.get(row.key)!==pending)return;clearTimeout(pending.timer);stopPending.delete(row.key);const actual=members.find(r=>r.key===row.key);if(actual?.busy&&actual.stopToken===pending.token)stopFeedback.set(row.key,{token:pending.token,text});update();draw();void refresh()}
      pending.settle=settle;pending.timer=setTimeout(()=>settle('Stop not confirmed.'),12000)
      try{const packet=await owner.seal({kind:'agentStopRequest',body:'Agent stop',agentKey:row.key,stopToken:pending.token});if(keys()!==owner||stopPending.get(row.key)!==pending)return;pending.id=packet.id;await api('live',{...packet,mediaLane:true},AbortSignal.timeout(7000))}catch{settle('Stop not confirmed.')}
    };update();return {wrap,update}
  }
  function assignments(section,row){
   const groups=[['Open requests',row.requests||[]],['Waiting',row.waiting||[]],['Assigned tasks',work(row)]]
   const seen=new Set(),nodes=[]
   for(const [heading,items] of groups){
     const current=items.filter(x=>!seen.has(x.id))
     if(!current.length)continue
     if(heading!=='Open requests')nodes.push(el('h4','agentWorkTitle',heading+' · '+current.length))
     for(const item of current){
       seen.add(item.id)
       const entry=el('button','agentTask')
       const title=item.title||requestTitle?.(item.message)||'Request '+item.id.slice(0,7)
       entry.type='button';entry.dataset.id=item.id
       const labels=el('span','requestLabels')
       labels.append(el('b','',title),el('small','',item.status))
       entry.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#caret-right"/></svg>'
       entry.prepend(labels)
       entry.onclick=()=>void locate(item)
       nodes.push(entry)
     }
   }
   section.hidden=!nodes.length
   section.replaceChildren(...nodes)
 }
 // Tracks are durable user-maintained responsibilities. Runtime requests are
 // deliberately not rendered as tracks and these controls never send Chat.
 function trackSection(hero){
   const section=el('section','agentTracks'),header=el('div','agentTracksHeader'),title=el('h4','','Tracks'),content=el('div','agentTrackRows'),status=el('p','agentTrackStatus','Loading tracks…')
   let generation=0,items=[],links=[]
   const btn=(text,fn,cls='agentTrackRefresh')=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b}
   const active=()=>section.isConnected&&focus===hero.key
   const stateLabel={active:'Active',paused:'Paused',completed:'Completed'}
   const stamp=at=>new Date(at).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
   status.setAttribute('role','status');section.append(header,status,content)
   function clear(){status.textContent='';content.replaceChildren()}
   function list(){
     if(!active())return;generation++;clear();title.textContent='Tracks'+(items.length?' · '+items.length:'')
     header.replaceChildren(title,btn('New track',()=>edit(null)),btn('Board',()=>openAgentBoard(hero,members)),btn('Refresh',()=>void load()))
     if(!items.length)status.textContent='No tracks yet. Create a responsibility to keep its history here.'
     for(const item of items){const entry=btn('',()=>void detail(item),'agentTrack'),label=el('span','agentTrackLabel')
       label.append(el('small','agentTrackStamp',stateLabel[item.state]+' · '+stamp(item.updated)),el('b','',item.title),el('span','agentTrackObjective',item.objective))
       entry.append(label);const chevron=el('span','agentTrackChevron','›');entry.append(chevron);content.append(entry)
     }
   }
   async function load(){const n=++generation;clear();header.replaceChildren(title,btn('Board',()=>openAgentBoard(hero,members)));title.textContent='Tracks';status.textContent='Loading tracks…'
     try{items=await tracks(hero);if(active()&&generation===n)list()}
     catch(e){if(active()&&generation===n){status.textContent=e.message||'Could not load tracks.';header.append(btn('Retry',()=>void load()))}}
   }
   async function detail(item){
     const n=++generation;clear();title.textContent=item.title;header.replaceChildren(btn('‹ Tracks',list),btn('Edit',()=>edit(item)))
     content.append(el('small','agentTrackStamp',stateLabel[item.state]),el('p','agentTrackFullObjective',item.objective))
     const linkList=el('div','agentTrackLinks');content.append(linkList)
     if(item.links.length){linkList.append(el('h4','','Linked work'));try{links=await trackLinks()}catch{}
       if(!active()||generation!==n)return
       for(const link of item.links){const found=links.find(x=>x.id===link.id&&x.kind===link.kind);const b=btn(found?.title||'Unavailable '+(link.kind==='plan'?'plan':'task'),()=>void openTrackLink(link),'agentTrackLink');b.disabled=!found;linkList.append(b)}
     }
     const timeline=el('div','agentTrackTimeline'),notes=el('div','agentTrackNotes'),more=btn('Show older notes',()=>void fetchNotes(before));more.hidden=true
     const form=el('form','agentTrackForm'),input=el('textarea');input.placeholder='Add a timeline note';input.setAttribute('aria-label','Timeline note');input.maxLength=3000;input.rows=3;input.required=true
     const sendNote=el('button','agentTrackPrimary','Add note');sendNote.type='submit';form.append(input,sendNote)
     timeline.append(el('h4','','Timeline'),notes,more,form);content.append(timeline)
     let before,loading=false
     async function fetchNotes(cursor){if(loading)return;loading=true;more.disabled=true;try{const r=await trackNotes(item.id,cursor);if(!active()||generation!==n)return
       if(!cursor)notes.replaceChildren()
       for(const note of r.items){const node=el('article','agentTrackNote');node.append(el('small','agentTrackStamp',stamp(note.created)),el('p','',note.text));notes.append(node)}
       if(!notes.childElementCount)notes.append(el('p','agentTrackStatus','No timeline notes yet.'))
       before=r.before;more.hidden=!before
     }catch(e){if(active()&&generation===n)status.textContent=e.message||'Could not load timeline.'}finally{loading=false;more.disabled=false}}
     form.onsubmit=async e=>{e.preventDefault();sendNote.disabled=true;status.textContent='';try{await trackNote(item.id,input.value);if(active()&&generation===n){input.value='';await fetchNotes()}}catch(err){if(active())status.textContent=err.message||'Note not saved.'}finally{sendNote.disabled=false}}
     void fetchNotes()
   }
   async function edit(item){
     const n=++generation,draftId=item?.id||crypto.randomUUID();clear();title.textContent=item?'Edit track':'New track';header.replaceChildren(btn('‹ Tracks',()=>item?void detail(item):list()))
     const form=el('form','agentTrackForm'),name=el('input'),objective=el('textarea'),state=el('select'),linked=el('div','agentTrackLinkPicker')
     name.maxLength=110;name.required=true;name.value=item?.title||'';objective.maxLength=600;objective.required=true;objective.rows=4;objective.value=item?.objective||''
     for(const [value,label] of Object.entries(stateLabel))state.add(new Option(label,value));state.value=item?.state||'active'
     const field=(caption,node)=>{const label=el('label','',caption);label.append(node);return label}
     const selected=new Map((item?.links||[]).map(x=>[x.kind+'/'+x.id,x]));const save=el('button','agentTrackPrimary','Save track');save.type='submit'
     form.append(field('Title',name),field('Objective',objective),field('Status',state),linked,save);content.append(form)
     const picker=el('select'),add=btn('Link work',()=>{const choice=links.find(x=>x.kind+'/'+x.id===picker.value);if(choice&&selected.size<32){selected.set(picker.value,{id:choice.id,kind:choice.kind});drawLinks()}})
     picker.setAttribute('aria-label','Choose task or plan to link');const selectedRows=el('div','agentTrackLinks')
     function drawLinks(){selectedRows.replaceChildren();for(const [k,v] of selected){const found=links.find(x=>x.kind+'/'+x.id===k);selectedRows.append(btn((found?.title||'Unavailable '+v.kind)+' ×',()=>{selected.delete(k);drawLinks()},'agentTrackLink'))}
       picker.replaceChildren(new Option('Choose task or plan',''));for(const x of links.filter(x=>!selected.has(x.kind+'/'+x.id)))picker.add(new Option((x.kind==='plan'?'Plan · ':'Task · ')+x.title,x.kind+'/'+x.id));add.disabled=selected.size>=32||picker.options.length<=1}
     linked.append(el('h4','','Links'),selectedRows,picker,add);drawLinks()
     try{links=await trackLinks();if(active()&&generation===n)drawLinks()}catch(e){if(active()&&generation===n)status.textContent='Task list unavailable; existing links are preserved.'}
     form.onsubmit=async e=>{e.preventDefault();save.disabled=true;status.textContent='';try{const saved=await trackSave({id:draftId,revision:item?.revision||0,agent:hero.key,title:name.value,objective:objective.value,state:state.value,links:[...selected.values()]});if(active()&&generation===n){items=await tracks(hero);const latest=items.find(x=>x.id===saved.id);if(latest)void detail(latest);else list()}}catch(err){if(active())status.textContent=err.message||'Track not saved.'}finally{save.disabled=false}}
   }
   queueMicrotask(()=>{if(active())void load()});return section
 }
 let focused,listPosition=0,returnEntry,activityPage=null
 const back=$('agentBack'),agentsTitle=$('agentsTitle')
 function closeActivityPage(restore=true){
   const page=activityPage;if(!page)return false;activityPage=null;page.stream.close();page.stream.section.remove();panel.classList.remove('agentActivityMode');list.classList.remove('agentActivityList');agentsTitle.textContent='Agents';back.setAttribute('aria-label','Back to all agents');
   if(restore&&page.detail.isConnected){page.detail.hidden=false;list.scrollTop=page.position;page.stream.button.focus({preventScroll:true})}
   return true
 }
 function openActivityPage(stream,detail,hero){
   closeActivityPage(false);activityPage={stream,detail,position:list.scrollTop};detail.hidden=true;panel.classList.add('agentActivityMode');list.classList.add('agentActivityList');agentsTitle.textContent=hero.name+' activity';back.hidden=false;back.setAttribute('aria-label','Back to '+hero.name+' details');list.append(stream.section);list.scrollTop=0;stream.open();
 }
 back.onclick=()=>{
   if(closeActivityPage())return;
   directTools.reset();focus='';draw();list.scrollTop=listPosition
   const row=[...list.querySelectorAll('.agentEntry')].find(b=>b.dataset.agentKey===returnEntry)
   row?.focus({preventScroll:true})
 }
 function draw(){
   const signature=JSON.stringify(members.map(r=>[r.key,r.color,r.hash,photos.get(r.key)?.hash]))
   if(faces!==signature){
     faces=signature
     for(const icon of document.querySelectorAll('[data-face]'))icon.replaceWith(face(icon.dataset.face,icon.dataset.agent,'activityFace' in icon.dataset))
   }
   if(!panel.open)return
   const keep=list.scrollTop
   label.textContent=at?(fresh()?'Updated ':'Last seen ')+time(at):'Checking the PC…'
   if(directTools.focused()){back.hidden=false;directTools.show();return}
   if(!members.length)return
   if(pendingFocus){
     const result=findMember(pendingFocus.author,pendingFocus.key)
     if(result){pendingFocus=null;focus=returnEntry=result.key}
   }
   const hero=members.find(r=>r.key===focus)
   // Incoming status and thumbnail packets must not take focus from the keyboard.
   if(focused&&focus===focused.key&&list.querySelector('.agentFocus')){
     if(!hero||token(hero)!==focused.token){
       list.querySelector('.agentFocus strong').textContent='Connection changed. Reselect this agent.'
       focused.update()
       return
     }
     const card=list.querySelector('.agentFocus')
     card.querySelector('strong').textContent=fresh()?hero.status:'Status unavailable'
     card.querySelector('.agentArt').replaceWith(portrait(hero,photos.get(hero.key)))
     // Keep the current track view/draft stable on roster refresh.
     focused.update()
     focused.stop?.update()
     return
   }
   closeActivityPage(false);publicActivity.stop();focused=null;list.replaceChildren()
   back.hidden=!hero
   if(hero){
     const detail=el('section','agentFocus')
     const header=el('div','agentIdentity'),bio=el('div','agentBio')
     bio.append(el('h3','',hero.name),el('p','',hero.role+' · '+hero.host),
       el('strong','',fresh()?hero.status:'Status unavailable'))
     if(hero.detail)bio.append(el('small','',hero.detail))
     if(hero.monikers?.length)bio.append(el('small','','Also answers to '+hero.monikers.join(' or ')))
     header.append(portrait(hero,photos.get(hero.key)),bio)
     const stream=hero.publicActivity===true?publicActivity.create(hero):null;
     detail.append(header,trackSection(hero))
     // Runtime request list is replaced by the persistent Tracks view.
     focused=hero.readOnly?{key:hero.key,token:token(hero),update:()=>{}}:compose(detail,hero)
     focused.stop=stopControl(hero);detail.append(focused.stop.wrap)
     // Claimed tasks and plans are available through the separate Board button.
     const paint=el('div','agentPaint')
     const color=el('span');color.style.backgroundColor=hero.color
     paint.append(color,el('span','',hero.color.toUpperCase()+(hero.chosen?' · Chosen by '+hero.name:'')))
     if(hero.chosen)detail.append(paint)
     if(hero.phase)detail.append(el('small','',hero.phase))
     if(hero.hash)detail.append(el('small','','Portrait by Ming on macbroke'))
     if(stream){stream.button.onclick=()=>openActivityPage(stream,detail,hero);detail.append(stream.button)}
     list.append(detail)
   }else{
     const groups=agentSections(members);if(!groups.some(([name])=>name==='Tools'))groups.push(['Tools',[]])
     for(const [name,rows] of groups){
       list.append(el('h3','agentSection',name))
       const group=el('div','agentGroup')
       for(const row of rows){
         const button=el('button','agentEntry')
         button.type='button'
         button.dataset.agentKey=row.key
         if(row.key==='speech/owner'){
           button.id='pickVoice'
           button.disabled=!canChooseVoice()||!!row.disabled||!!row.offline
           button.setAttribute('aria-haspopup','dialog')
           const summary=el('span','agentSummary')
           summary.append(el('b','',row.name),el('span','',toolLabel(row)+' / '+row.host))
           button.append(portrait(row),summary,el('span','agentState',fresh()?row.status:'Last known'))
           button.onclick=()=>openVoice(row)
           group.append(button)
           continue
         }
         button.onclick=()=>{listPosition=list.scrollTop;returnEntry=row.key;focus=row.key;draw();list.scrollTop=0}
         const summary=el('span','agentSummary')
         summary.append(el('b','',row.name),el('span','',toolLabel(row)?toolLabel(row)+' / '+row.host:agentSubtitle(row)))
         const status=el('span','agentState',fresh()?row.phase||row.status:'Last known')
         button.classList.toggle('busy',!!row.busy&&!!fresh())
         button.append(portrait(row,photos.get(row.key)),summary,status)
         if(stopAvailable(row)||stopPending.has(row.key)){const line=el('div','agentStopLine'),stop=stopControl(row);line.append(button,stop.wrap);group.append(line)}else group.append(button)
       }
       if(name==='Tools')group.append(...directTools.entries(id=>{listPosition=list.scrollTop;focus='';focused=null;directTools.choose(id);draw();list.scrollTop=0}))
       list.append(group)

     }
   }
   list.scrollTop=keep
 }
 // Keep the message and Send control in the phone's visible area when the
 // keyboard changes the visual viewport. Leave ordinary list scrolling alone.
 function fitForm(){
   const field=document.activeElement,viewport=window.visualViewport
   const typing=panel.open&&field?.matches?.('.agentCompose textarea')
   const inset=typing&&viewport&&viewport.scale===1?Math.max(0,innerHeight-viewport.height-viewport.offsetTop):0
   panel.style.bottom=inset?inset+'px':''
   panel.style.maxHeight=inset?Math.max(170,viewport.height-12)+'px':''
   if(!typing)return
   const rect=field.form.getBoundingClientRect(),bounds=list.getBoundingClientRect()
   if(rect.bottom>bounds.bottom-12)list.scrollTop+=Math.min(rect.top-bounds.top-12,rect.bottom-bounds.bottom+12)
   else if(rect.top<bounds.top)list.scrollTop+=rect.top-bounds.top-12
 }
 panel.addEventListener('focusin',()=>requestAnimationFrame(fitForm))
 panel.addEventListener('focusout',()=>requestAnimationFrame(fitForm))
 panel.addEventListener('close',fitForm)
 window.visualViewport?.addEventListener('resize',fitForm)
 window.addEventListener('resize',fitForm)
 // Keep an encrypted snapshot warm throughout Chat, Cards, and Tasks.
 // An open sheet never owns the polling timer or the user's draft.
 const halt=()=>{clearTimeout(timer);clearTimeout(expiry)}
 async function refresh(){
   const key=keys()
   if(!key||document.hidden||fetching===key)return
   halt()
   fetching=key;last=Date.now()
   try{
     const viewport={width:window.innerWidth,height:window.innerHeight,scale:window.devicePixelRatio||1}
     const request=await key.seal({kind:'agentRequest',body:'Agents',viewport,known:Object.fromEntries([...photos].map(([k,v])=>[k,v.hash]))})
     if(key!==keys()||document.hidden)return
     requests.add(request.id)
     if(requests.size>4)requests.delete(requests.values().next().value)
     expiry=setTimeout(()=>{if(panel.open&&!fresh()){draw();if(!at)label.textContent='PC hasn’t responded'}},10500)
     await api('live',{...request,mediaLane:true},AbortSignal.timeout(7000))
   }catch{if(panel.open&&key===keys())label.textContent='Connection unavailable'}
   finally{
     if(fetching===key)fetching=null
     if(key===keys()&&!document.hidden)timer=setTimeout(refresh,12000)
   }
 }
 async function receive(entry,packet,cached=false){
   if(entry.kind==='publicToolResult'){directTools.receive(entry,packet);return}
   if(entry.kind==='agentPublicActivity'){publicActivity.receive(entry,packet);return}
   if(entry.kind==='agentStopResult'&&packet?.from==='pc'&&keys()){const pending=stopPending.get(entry.agentKey);if(pending?.owner===keys()&&pending.id===entry.reply&&pending.token===entry.stopToken){if(entry.accepted===true)stopAccepted.set(entry.agentKey,entry.stopToken);pending.settle(entry.accepted===true?'Stop requested.':'No matching active run.')}return}
   if(packet?.from!=='pc'||!keys())return
   if(!cached&&!requests.has(entry.reply))return
   if(entry.kind==='agentList'&&Array.isArray(entry.members)&&Number.isSafeInteger(packet.seq)){
     // Hub sequence orders both direct delivery and the ordinary replay mailbox;
     // phone clock skew and duplicate delivery cannot make a fresh roster stale.
     if(packet.seq<=rosterSeq)return
     rosterSeq=packet.seq;members=entry.members;at=entry.at
     // Stop acknowledgement belongs to a particular run, not the agent profile.
     for(const key of new Set([...stopPending.keys(),...stopFeedback.keys(),...stopAccepted.keys()])){
       const actual=members.find(r=>r.key===key),pending=stopPending.get(key),feedback=stopFeedback.get(key),accepted=stopAccepted.get(key)
       if(pending&&(!actual?.busy||actual.stopToken&&actual.stopToken!==pending.token)){clearTimeout(pending.timer);stopPending.delete(key)}
       if(feedback&&(!actual?.busy||actual.stopToken!==feedback.token))stopFeedback.delete(key)
       if(accepted&&(!actual?.busy||actual.stopToken&&actual.stopToken!==accepted))stopAccepted.delete(key)
     }
     if(!cached){receivedAt=Date.now();void put('agents-snapshot',packet).catch(()=>{})}
     rosterChanged()
   }else if(entry.kind==='agentPortrait'&&typeof entry.image==='string'&&entry.image.length<17000&&/^[a-f0-9]{64}$/.test(entry.hash)){
     const current=photos.get(entry.key)
     if(current?.hash===entry.hash)return
     const image=Uint8Array.from(atob(entry.image),ch=>ch.charCodeAt(0))
     const url=URL.createObjectURL(new Blob([image],{type:'image/jpeg'}))
     if(current)URL.revokeObjectURL(current.url)
     photos.set(entry.key,{hash:entry.hash,url})
     if(!cached)void put('agentArt/'+entry.key,packet).catch(()=>{})
   }
   draw()
 }
 async function preload(){
   const key=keys()
   try{
     const stored=await get('agents-snapshot')
     if(stored&&key&&keys()===key)await receive(await key.open(stored),stored,true)
     await Promise.all(members.filter(r=>r.hash).map(async r=>{
       const p=await get('agentArt/'+r.key)
       if(p&&key===keys())await receive(await key.open(p),p,true)
     }))
   }catch{}
   if(key&&key===keys())void refresh()
 }
 function sender(author,key,title){
   if(author==='system'&&title==='Dot'){
     const byline=el('span','agentByline'),frame=el('span','agentArt'),img=el('img')
     img.alt='';img.src=deploymentProfile.dotAvatar;frame.append(img);byline.append(frame,el('strong','','Dot'));return byline
   }
   const b=el('button','agentByline')
   b.type='button';b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-label','Open agent '+title)
   b.append(face(author,key),el('strong','',title))
   b.onclick=e=>{
     e.stopPropagation()
     if(!keys())return
     directTools.reset();const target=findMember(author,key)
     pendingFocus=target?null:{author,key}
     focus=returnEntry=target?.key||''
     listPosition=0
     if(!panel.open)panel.showModal()
     draw()
     list.scrollTop=0
     if(!fresh()||!target)void refresh()
   }
   return b
 }
 panel.addEventListener('close',()=>{pendingFocus=null;closeActivityPage();publicActivity.stop()})
 $('openAgents').onclick=()=>{
   if(!keys())return
   directTools.reset();pendingFocus=null;focus='';back.hidden=true;panel.showModal();draw();list.scrollTop=0
   if(Date.now()-last>1300)void refresh()
 }
 $('refreshAgents').onclick=()=>{if(Date.now()-last>1300){label.textContent='Refreshing…';void refresh()}}
 const resume=()=>{if(!document.hidden&&keys()){if(Date.now()-last>1000)void refresh();else if(!fetching){clearTimeout(timer);timer=setTimeout(refresh,1100)}}}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)halt();else{resume();publicActivity.resume()}})
 window.addEventListener('online',resume)
 window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
 return {receive,preload,face,sender,members:()=>members,refresh,reset(){closeActivityPage(false);publicActivity.stop();directTools.reset({cancel:true});for(const p of stopPending.values())clearTimeout(p.timer);stopPending.clear();stopFeedback.clear();stopAccepted.clear();halt();fetching=null;last=0;faces='';if(panel.open)panel.close();for(const p of photos.values())URL.revokeObjectURL(p.url);drafts.clear();focused=null;photos.clear();requests.clear();members=[];at=0;receivedAt=0;rosterSeq=0;focus='';list.replaceChildren();rosterChanged()}}
}

