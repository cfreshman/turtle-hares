const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n}
const when=t=>t==null?'—':new Date(t).toLocaleString()
const brief='Review the recent conversation for anything genuinely funny, topical, or relevant worth contributing. Inspect Main and other existing Tables and their descriptions. Add worthwhile material, rearrange things, or archive clearly stale material if useful. Preserve unique user material. Do nothing if nothing worthwhile comes up.'
export function automationPanel({anchor,api,seal,openEnvelope,agentRows=()=>[]}){
 const panel=el('details'),list=el('div'),form=el('form'),status=el('p')
 panel.id='automationSettings';panel.append(el('summary','Automations'),list,form,status);anchor.after(panel)
 const css=el('style');css.textContent='#automationSettings{margin:14px 0;padding:12px;background:#8881;border-radius:6px}#automationSettings summary{font-weight:600;cursor:pointer}#automationSettings form{display:grid;gap:9px;margin-top:14px}#automationSettings label{display:grid;gap:4px;font-size:13px}#automationSettings input,#automationSettings textarea,#automationSettings select{font-size:16px;width:100%;box-sizing:border-box;padding:9px;border-radius:5px;background:transparent;color:inherit;border:1px solid #7776}#automationSettings textarea{min-height:100px;resize:vertical}#automationSettings article{padding:10px 0;border-bottom:1px solid #7774;display:grid;gap:6px}#automationSettings small,#automationSettings p{font-size:12px;opacity:.8;overflow-wrap:anywhere}#automationSettings .buttons{display:flex;flex-wrap:wrap;gap:8px}#automationSettings button{padding:8px 12px;min-height:38px}#automationSettings fieldset{border:0;padding:0;display:grid;gap:7px;margin:0}#automationSettings [hidden]{display:none!important}';panel.prepend(css)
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
 const save=el('button','Save automation'),reset=el('button','New automation'),buttons=el('div');buttons.className='buttons';reset.type='button';save.type='submit';buttons.append(save,reset);form.append(buttons)
 function layout(){for(const[k,g]of Object.entries(groups))g.hidden=k!==kind.value;expiry.parentElement.hidden=policy.value!=='queue'}
 function roster(){const prior=target.value,rows=agentRows().filter(r=>r.localModel&&r.provider==='th-local-llama'&&!r.disabled&&!r.offline);target.replaceChildren(...[...rows.map(r=>[r.key,r.name+' - '+(r.detail||r.model)]),['local/qwen4','Qwen4 35B-A3B']].map(([v,t])=>{const o=el('option',t);o.value=v;return o}));if((editing||manualTarget)&&[...target.options].some(o=>o.value===prior))target.value=prior;else if(rows.length===0&&prior==='local/qwen4')target.value=prior;}
 target.addEventListener("change",()=>{manualTarget=true});
 function defaults(){editing=null;manualTarget=false;roster();text.value=brief;kind.value='interval';mins.value='5';count.value='';policy.value='discard';expiry.value='15';enabled.value='yes';days.value='1';time.value='09:00';zone.value=Intl.DateTimeFormat().resolvedOptions().timeZone;save.textContent='Save automation';layout()}
 defaults();reset.onclick=defaults;kind.onchange=policy.onchange=layout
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
    const row=el('article');row.append(el('strong',agentRows().find(r=>r.key===a.agent)?.name||(a.agent==='local/qwen4'?'Qwen4':a.agent)),el('small',(a.enabled?'Enabled':'Disabled')+' · '+a.schedule.kind+' · Next '+when(a.next_at)))
    let data;try{data=JSON.parse((await openEnvelope(JSON.parse(a.envelope))).body);row.append(el('span',data.instruction))}catch{row.append(el('small','Instruction unavailable'))}
    const bar=el('div');bar.className='buttons'
    const edit=el('button','Edit');edit.type='button';edit.disabled=!data;edit.onclick=()=>{
      editing=a;target.value=a.agent;text.value=data.instruction;kind.value=a.schedule.kind;policy.value=a.busy_policy;expiry.value=a.queue_expiry_ms/60000;enabled.value=a.enabled?'yes':'no';const s=a.schedule
      if(s.kind==='interval'){mins.value=s.everyMs/60000;count.value=s.count??''}
      if(s.kind==='once'){date.value=new Date(s.at-new Date(s.at).getTimezoneOffset()*60000).toISOString().slice(0,16)}
      if(s.kind==='weekly'){days.value=s.days.join(',');time.value=String(s.hour).padStart(2,'0')+':'+String(s.minute).padStart(2,'0');zone.value=s.zone}
      if(s.kind==='event'){topic.value=s.topic;path.value=s.condition?.path.join('.')||'';op.value=s.condition?.op||'eq';value.value=JSON.stringify(s.condition?.value??null)}
      save.textContent='Save changes';layout();text.focus()
    }
    const cancel=el('button','Cancel');cancel.type='button';cancel.disabled=!a.enabled;cancel.onclick=async()=>{if(!confirm('Cancel this automation? History will be retained.'))return;try{await api('automation-cancel',{id:a.id,version:a.version});await refresh()}catch(e){status.textContent=e.message}}
    const history=el('button','History');history.type='button';history.onclick=async()=>{try{const {runs}=await api('automation-history',{id:a.id});for(const x of runs)row.append(el('small',when(x.due)+' · '+x.state));if(!runs.length)row.append(el('small','No runs yet.'));history.disabled=true}catch(e){status.textContent=e.message}}
    bar.append(edit,cancel,history);row.append(bar);list.append(row)
   }
  }catch(e){list.replaceChildren(el('small','Automation service unavailable.'));status.textContent=e.message}
 }
 form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;status.textContent='';try{
  const s=schedule(),queueExpiryMs=Math.round(Number(expiry.value)*60000)
  if(!text.value.trim()||!Number.isSafeInteger(queueExpiryMs)||queueExpiryMs<1)throw Error('Enter instruction and valid queue expiry.')
  const config={agent:target.value,instruction:text.value.trim(),schedule:s,busyPolicy:policy.value,queueExpiryMs},envelope=await seal({kind:'automation-definition',body:JSON.stringify(config)})
  await api('automation-save',{...(editing?{id:editing.id,version:editing.version}:{}),agent:config.agent,schedule:s,busyPolicy:config.busyPolicy,queueExpiryMs,enabled:enabled.value==='yes',envelope})
  status.textContent='Saved.';defaults();await refresh()
 }catch(e){status.textContent=e.message}finally{save.disabled=false}})
 panel.addEventListener('toggle',()=>{if(panel.open)void refresh()})
 return {open(){roster();if(panel.open)void refresh()},roster}
}
