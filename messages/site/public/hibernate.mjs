const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
const states={pending:'Pending',draining:'Winding down',hibernated:'Hibernated',resuming:'Resuming',active:'Ready',offline:'Offline',error:'Error',unsupported:'Unsupported'}
const valid=s=>s&&typeof s.enabled==='boolean'&&Number.isSafeInteger(s.version)&&s.version>=0&&Array.isArray(s.hosts)&&s.hosts.every(h=>h&&typeof h.id==='string'&&typeof h.label==='string'&&Object.hasOwn(states,h.state))
function stateLabel(s){
 const target=s.enabled?'hibernated':'active',hosts=s.hosts
 if(!hosts.length)return s.enabled?'Hibernate requested; awaiting hosts':'System awake; awaiting hosts'
 if(hosts.every(h=>h.state===target))return s.enabled?'System hibernated':'System awake'
 const waiting=hosts.filter(h=>h.state==='offline'||h.state==='error'||h.state==='unsupported').length
 return (s.enabled?'Hibernating':'Waking system')+(waiting?' · '+waiting+' host'+(waiting===1?'':'s')+' unresolved':'')
}
export function hibernatePanel({panel,api}){
 const section=el('section','hibernateSettings'),head=el('div','hibernateHead'),copy=el('div','hibernateCopy'),title=el('strong','','System'),status=el('div','hibernateStatus','Checking state…'),button=el('button','hibernateAction','Hibernate'),details=el('details','hibernateHosts'),summary=el('summary','','Computer status'),rows=el('div','hibernateRows'),notice=el('div','hibernateNotice')
 section.setAttribute('aria-label','Hibernate system');status.setAttribute('role','status');notice.setAttribute('role','status');button.type='button';button.disabled=true
 copy.append(title,status);head.append(copy,button);details.append(summary,rows);section.append(head,details,notice);details.hidden=true;notice.hidden=true
 const css=el('style');css.textContent='#preferences .hibernateSettings{margin:0 0 12px;padding:10px 0 12px;border-bottom:1px solid #ddd}#preferences .hibernateHead{display:flex;align-items:center;justify-content:space-between;gap:12px}#preferences .hibernateCopy{display:grid;gap:4px;min-width:0}#preferences .hibernateCopy strong{font-size:.88rem}#preferences .hibernateStatus,#preferences .hibernateNotice{font-size:.73rem;line-height:1.35;color:#595959;overflow-wrap:anywhere}#preferences .hibernateAction{width:auto;flex:none;min-height:42px;margin:0;padding:8px 14px;border:1px solid #15181d;background:transparent;color:#15181d;border-radius:9px;font:inherit;font-size:.8rem;font-weight:650;white-space:nowrap}#preferences .hibernateAction[data-wake=true]{background:var(--sun);color:#111}#preferences .hibernateAction:disabled{opacity:.45}#preferences .hibernateHosts{margin-top:8px;border:0;padding:0}#preferences .hibernateHosts summary{font-size:.74rem;color:#595959;cursor:pointer}#preferences .hibernateRows{display:grid;gap:0;margin-top:5px}#preferences .hibernateHost{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:4px 8px;padding:5px 0;border-bottom:1px solid #eee;font-size:.72rem}#preferences .hibernateHost b{text-align:right;font-weight:550;overflow-wrap:anywhere}#preferences .hibernateHost small{grid-column:1/-1;font-size:.68rem;color:#595959;overflow-wrap:anywhere}#preferences .hibernateHost[data-state=error] b,#preferences .hibernateHost[data-state=offline] b{color:#8f261a}#preferences .hibernateNotice{margin-top:7px}#preferences .hibernateSettings [hidden]{display:none!important}';section.prepend(css)
 panel.querySelector('.top').after(section)
 let state=null,online=false,busy=false,open=false,checking=true,timer=null,epoch=0
 function draw(){
   button.textContent=busy?'Saving…':state?.enabled?'Wake system':'Hibernate';button.dataset.wake=String(state?.enabled===true);button.disabled=busy||!online||!state
   status.textContent=checking?'Checking state…':!online?'Relay unavailable · state unknown':!state?'Checking state…':stateLabel(state)
   details.hidden=!online||!state||!state.hosts.length
   if(!details.hidden){summary.textContent='Computer status ('+state.hosts.length+')';rows.replaceChildren(...state.hosts.map(h=>{const r=el('div','hibernateHost');r.dataset.state=h.state;r.append(el('span','',h.label),el('b','',states[h.state]));if(h.detail)r.append(el('small','',String(h.detail)));return r}))}
 }
 const message=t=>{notice.textContent=t;notice.hidden=!t}
 let fetching=false
 function schedule(){clearTimeout(timer);if(open)timer=setTimeout(refresh,5000)}
 async function refresh(){
   if(!open||busy||fetching){schedule();return}
   fetching=true;const ticket=++epoch
   try{const {hibernate}=await api('hibernate-state',{},AbortSignal.timeout(8000));if(ticket!==epoch)return;if(!valid(hibernate))throw Error('Invalid state');const changed=!state||state.version!==hibernate.version||checking;state=hibernate;online=true;if(changed&&state.hosts.some(h=>h.state!==(state.enabled?'hibernated':'active')))details.open=true}
   catch{if(ticket===epoch)online=false}
   finally{fetching=false;checking=false;draw();schedule()}
 }
 button.onclick=async()=>{
   if(!online||!state||busy)return
   busy=true;const ticket=++epoch,desired=!state.enabled,version=state.version;message('');draw()
   try{const {hibernate}=await api('hibernate-set',{enabled:desired,version},AbortSignal.timeout(10000));if(ticket!==epoch)return;if(!valid(hibernate)||hibernate.enabled!==desired)throw Error('State not confirmed');state=hibernate;online=true;details.open=true}
   catch(e){if(ticket===epoch){online=false;message(e?.status===409?'State changed elsewhere. Refreshing.':'Change not confirmed. Checking relay state.')}}
   finally{busy=false;draw();if(open)void refresh()}
 }
 panel.addEventListener('close',()=>{open=false;clearTimeout(timer)})
 window.addEventListener('online',()=>{if(open)void refresh()})
 return {open(){open=true;online=false;checking=true;message('');draw();void refresh()}}
}
