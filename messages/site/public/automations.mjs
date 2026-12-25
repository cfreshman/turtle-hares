const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n}
const when=t=>t==null?'—':new Date(t).toLocaleString()
const brief='Review the recent conversation for anything genuinely funny, topical, or relevant worth contributing. Inspect Main and other existing Tables and their descriptions. Add worthwhile material, rearrange things, or archive clearly stale material if useful. Preserve unique user material. Do nothing if nothing worthwhile comes up.'
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export function matchesAutomationSave(row,data){
 if(!row||data.id&&row.id!==data.id||row.agent!==data.agent||row.enabled!==data.enabled||row.busy_policy!==data.busyPolicy||row.queue_expiry_ms!==data.queueExpiryMs||row.cancelled_at)return false;
 if(JSON.stringify(canonical(row.schedule))!==JSON.stringify(canonical(data.schedule)))return false;
 try{const actual=typeof row.envelope==='string'?JSON.parse(row.envelope):row.envelope;return ['id','device','from','iv','box'].every(k=>typeof data.envelope?.[k]==='string'&&data.envelope[k]===actual?.[k])}catch{return false}
}
export async function saveAutomationDefinition(api,data){
 let failure;
 try{const result=await api('automation-save',data);if(matchesAutomationSave(result?.automation,data))return result;failure=Error('Automation save acknowledgement was incomplete.')}
 catch(error){failure=error}
 // A commit can succeed before its acknowledgement arrives. Never submit a
 // second save or blindly overwrite a version; verify the exact sealed body.
 try{const {automations}=await api('automation-list',{});const found=automations.filter(row=>matchesAutomationSave(row,data));if(found.length===1)return {automation:found[0],recovered:true}}catch{}
 throw failure
}
export function automationOptions(all,{editing,prior,manualTarget}={}){
 const eligible=all.filter(r=>r.localModel&&['th-local-llama','th-mac-neutrino'].includes(r.provider)&&!r.disabled&&!r.offline);
 const entries=[...eligible.map(r=>[r.key,r.name+' - '+(r.detail||r.model)]),['local/qwen4','Qwen4 35B-A3B']];
 const intended=(editing||manualTarget)?prior||editing?.agent:null;
 for(const key of [editing?.agent,intended])if(key&&!entries.some(([v])=>v===key)){
  const row=all.find(r=>r.key===key);entries.push([key,row?.name||key]);
 }
 return {entries,selected:intended||(!eligible.length&&prior==='local/qwen4'?prior:null)}
}
export function automationPanel({anchor,api,seal,openEnvelope,agentRows=()=>[]}){
 const panel=el('details'),list=el('div'),form=el('form'),status=el('p'),create=el('button','New automation')
 panel.id='automationSettings';create.type='button';create.className='automationNew';form.hidden=true;status.setAttribute('role','status');panel.append(el('summary','Automations'),list,create,form,status);anchor.after(panel)
 const css=el('style');css.textContent='#automationSettings{margin:14px 0;padding:12px;background:#8881;border-radius:6px}#automationSettings summary{font-weight:600;cursor:pointer}#automationSettings form{display:grid;gap:9px;margin-top:14px}#automationSettings label{display:grid;gap:4px;font-size:13px}#automationSettings input,#automationSettings textarea,#automationSettings select{font-size:16px;width:100%;box-sizing:border-box;padding:9px;border-radius:5px;background:transparent;color:inherit;border:1px solid #7776}#automationSettings textarea{min-height:100px;resize:vertical}#automationSettings article{padding:13px 0;border-bottom:1px solid #7774;display:grid;gap:7px}#automationSettings .automationHead{display:flex;align-items:center;justify-content:space-between;gap:8px}#automationSettings .automationState{font-size:12px;white-space:nowrap}#automationSettings .automationInstruction{font-size:13px;white-space:pre-wrap;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}#automationSettings .automationNew{margin-top:12px}#automationSettings .automationRuns{display:grid;gap:4px}#automationSettings small,#automationSettings p{font-size:12px;opacity:.8;overflow-wrap:anywhere}#automationSettings .buttons{display:flex;flex-wrap:wrap;gap:8px}#automationSettings button{padding:8px 12px;min-height:38px}#preferences #automationSettings .buttons button{width:auto;min-width:0;flex:1 1 auto;margin:0;padding:7px 10px;border:1px solid #c9c9c9;border-radius:6px;background:transparent;font:inherit;font-size:12px;white-space:nowrap}#preferences #automationSettings .automationNew{width:auto;margin:12px 0 0;padding:7px 12px;border:1px solid #c9c9c9;border-radius:6px;background:transparent}#automationSettings fieldset{border:0;padding:0;display:grid;gap:7px;margin:0}#automationSettings [hidden]{display:none!important}';panel.prepend(css)
 let editing=null,manualTarget=false
 function field(parent,title,tag='input',type='text',opts=[]){let l=el('label',title),n=el(tag);if(tag==='input')n.type=type;if(tag==='select')for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}l.append(n);parent.append(l);return n}
 const target=field(form,'Agent','select','',[['local/qwen4','Qwen4 · Qwen4 35B-A3B']]),text=field(form,'Instruction','textarea')
 const kind=field(form,'Trigger','select','',[['interval','Interval'],['once','One time'],['weekly','Weekly'],['event','Event topic']])
 const groups={};for(const k of ['interval','once','weekly','event']){groups[k]=el('fieldset');form.append(groups[k])}
 const mins=field(groups.interval,'Every (minutes)','input','number');mins.step='any'
 const count=field(groups.interval,'Number of runs (blank = indefinite)','input','number')
 const date=field(groups.once,'At (local time)','input','datetime-local')
 const days=field(groups.weekly,'Days (0 Sun – 6 Sat, comma-separated)'),time=field(groups.weekly,'Time','input','time'),zone=field(groups.weekly,'Timezone (IANA)')
 const topic=field(groups.event,'Event topic'),path=field(groups.event,'Optional condition field path (dot-separated)'),op=field(groups.event,'Condition','select','',[['eq','Equals'],['ne','Not equal'],['gt','Greater'],['gte','At least'],['lt','Less'],['lte','At most'],['exists','Exists']]),value=field(groups.event,'Value (JSON string, number, boolean or null)')
 const policy=field(form,'If agent busy','select','',[['discard','Discard this run'],['queue','Queue this run']]),expiry=field(form,'Queue expiry (minutes)','input','number'),enabled=field(form,'Enabled','select','',[['yes','Enabled'],['no','Disabled']]);expiry.step='any'
 const save=el('button','Save automation'),reset=el('button','Close'),buttons=el('div');buttons.className='buttons';reset.type='button';save.type='submit';buttons.append(save,reset);form.append(buttons)
 function layout(){for(const[k,g]of Object.entries(groups))g.hidden=k!==kind.value;expiry.parentElement.hidden=policy.value!=='queue'}
 function roster(){const {entries,selected}=automationOptions(agentRows(),{editing,prior:target.value,manualTarget});target.replaceChildren(...entries.map(([v,t])=>{const o=el('option',t);o.value=v;return o}));if(selected)target.value=selected;}
 target.addEventListener("change",()=>{manualTarget=true});
 function defaults(){editing=null;manualTarget=false;roster();text.value=brief;kind.value='interval';mins.value='5';count.value='';policy.value='discard';expiry.value='15';enabled.value='yes';days.value='1';time.value='09:00';zone.value=Intl.DateTimeFormat().resolvedOptions().timeZone;save.textContent='Save automation';layout()}
 defaults();create.onclick=()=>{defaults();form.hidden=false;text.focus()};reset.onclick=()=>{defaults();form.hidden=true};kind.onchange=policy.onchange=layout
 function schedule(){
  if(kind.value==='interval'){const everyMs=Math.round(Number(mins.value)*60000),n=count.value?Number(count.value):null;if(!Number.isSafeInteger(everyMs)||everyMs<1||n!==null&&(!Number.isInteger(n)||n<1))throw Error('Choose valid interval and count.');return {kind:'interval',everyMs,startAt:editing?.schedule.kind==='interval'&&editing.schedule.everyMs===everyMs?editing.schedule.startAt:Date.now()+everyMs,count:n}}
  if(kind.value==='once')return {kind:'once',at:new Date(date.value).getTime()}
  if(kind.value==='weekly'){const [hour,minute]=time.value.split(':').map(Number);return {kind:'weekly',days:[...new Set(days.value.split(',').map(Number))],hour,minute,zone:zone.value.trim()}}
  return {kind:'event',topic:topic.value.trim(),condition:path.value.trim()?{path:path.value.split('.').map(x=>x.trim()),op:op.value,...(op.value==='exists'?{}:{value:JSON.parse(value.value)})}:null}
 }
 async function refresh(){
  try{
   const {automations}=await api('automation-list',{});list.replaceChildren()
   if(!automations.length)list.append(el('small','No automations yet.'))
   for(const a of automations){
    const row=el('article'),head=el('div'),badge=el('span',a.cancelled_at?'Cancelled':a.enabled?'Enabled':'Paused');head.className='automationHead';badge.className='automationState';head.append(el('strong',agentRows().find(r=>r.key===a.agent)?.name||(a.agent==='local/qwen4'?'Qwen4':a.agent)),badge);const s=a.schedule;const cadence=s.kind==='interval'?'Every '+(s.everyMs/60000)+' min'+(s.count?' · '+s.count+' runs':''):s.kind==='once'?'Once':s.kind==='weekly'?'Weekly · '+String(s.hour).padStart(2,'0')+':'+String(s.minute).padStart(2,'0')+' '+s.zone:'Event · '+s.topic;row.append(head,el('small',cadence+(a.enabled&&a.next_at?' · Next '+when(a.next_at):'')))
    let data;try{data=JSON.parse((await openEnvelope(JSON.parse(a.envelope))).body);const instruction=el('span',data.instruction);instruction.className='automationInstruction';row.append(instruction)}catch{row.append(el('small','Instruction unavailable'))}
    const bar=el('div');bar.className='buttons'
    const edit=el('button','Edit');edit.type='button';edit.disabled=!data||!!a.cancelled_at;edit.onclick=()=>{
      editing=a;roster();target.value=a.agent;text.value=data.instruction;kind.value=a.schedule.kind;policy.value=a.busy_policy;expiry.value=a.queue_expiry_ms/60000;enabled.value=a.enabled?'yes':'no';const s=a.schedule
      if(s.kind==='interval'){mins.value=s.everyMs/60000;count.value=s.count??''}
      if(s.kind==='once'){date.value=new Date(s.at-new Date(s.at).getTimezoneOffset()*60000).toISOString().slice(0,16)}
      if(s.kind==='weekly'){days.value=s.days.join(',');time.value=String(s.hour).padStart(2,'0')+':'+String(s.minute).padStart(2,'0');zone.value=s.zone}
      if(s.kind==='event'){topic.value=s.topic;path.value=s.condition?.path.join('.')||'';op.value=s.condition?.op||'eq';value.value=JSON.stringify(s.condition?.value??null)}
      save.textContent='Save changes';form.hidden=false;layout();text.focus()
    }
    const toggle=el('button',a.enabled?'Pause':'Resume');toggle.type='button';toggle.disabled=!data||!!a.cancelled_at;toggle.onclick=async()=>{toggle.disabled=true;status.textContent='';try{await saveAutomationDefinition(api,{id:a.id,version:a.version,agent:a.agent,schedule:a.schedule,busyPolicy:a.busy_policy,queueExpiryMs:a.queue_expiry_ms,enabled:!a.enabled,envelope:await seal({kind:'automation-definition',body:JSON.stringify({agent:a.agent,instruction:data.instruction,schedule:a.schedule,busyPolicy:a.busy_policy,queueExpiryMs:a.queue_expiry_ms})})});status.textContent=a.enabled?'Paused.':'Resumed.';await refresh()}catch(e){status.textContent=e.message;toggle.disabled=false}}
    const cancel=el('button','Cancel');cancel.type='button';cancel.disabled=!!a.cancelled_at;cancel.onclick=async()=>{if(!confirm('Cancel this automation? History will be retained.'))return;try{await api('automation-cancel',{id:a.id,version:a.version});await refresh()}catch(e){status.textContent=e.message}}
    const history=el('button','History'),runList=el('div');runList.className='automationRuns';runList.hidden=true;history.type='button';history.onclick=()=>{runList.hidden=!runList.hidden;history.textContent=runList.hidden?'History':'Hide history'};bar.append(toggle,edit,history,cancel);row.append(bar,runList);list.append(row);void api('automation-history',{id:a.id}).then(({runs})=>{if(!row.isConnected)return;const running=runs.some(x=>['dispatching','accepted'].includes(x.state));if(running)badge.textContent=(a.enabled?'':'Paused · ')+'Running';if(!runs.length)runList.append(el('small','No runs yet.'));else for(const x of runs)runList.append(el('small',when(x.due)+' · '+x.state))},()=>{runList.append(el('small','History unavailable.'))})
   }
  }catch(e){list.replaceChildren(el('small','Automation service unavailable.'));status.textContent=e.message}
 }
 form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;status.textContent='';try{
  const s=schedule(),queueExpiryMs=Math.round(Number(expiry.value)*60000)
  if(!target.value||!text.value.trim()||!Number.isSafeInteger(queueExpiryMs)||queueExpiryMs<1)throw Error('Enter instruction and valid queue expiry.')
  const config={agent:target.value,instruction:text.value.trim(),schedule:s,busyPolicy:policy.value,queueExpiryMs},envelope=await seal({kind:'automation-definition',body:JSON.stringify(config)})
  await saveAutomationDefinition(api,{...(editing?{id:editing.id,version:editing.version}:{}),agent:config.agent,schedule:s,busyPolicy:config.busyPolicy,queueExpiryMs,enabled:enabled.value==='yes',envelope})
  status.textContent='Saved.';defaults();form.hidden=true;await refresh()
 }catch(e){status.textContent=e.message}finally{save.disabled=false}})
 panel.addEventListener('toggle',()=>{if(panel.open)void refresh()})
 return {open(){roster();if(panel.open)void refresh()},roster}
}
