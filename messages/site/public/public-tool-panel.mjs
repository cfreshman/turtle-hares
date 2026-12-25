// Existing Tools group, not a new agent. Explicit form submission is the only API trigger.
const node=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n}
const presets=[['image','Generate / edit image'],['analysis','Analyze selected media']]
function select(items){const e=node('select');for(const [value,text] of items){const o=node('option',text);o.value=value;e.append(o)}return e}
const field=(name,input)=>{const e=node('label',name+' ');e.className='voiceChoice';e.append(input);return e}
function safeLink(url,label){
 const a=node('a',label)
 try{const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.username||parsed.password)return node('span',label);a.href=parsed.href}catch{return node('span',label)}
 a.rel='noopener noreferrer';a.target='_blank';return a
}
export function publicToolPanel({keys,api,history=()=>[],list}){
 let selected='',pending=null,root=null,status=null,result=null,timer,updateForm=()=>{}
 function reset({cancel=false}={}){selected='';root=null;status=null;result=null;if(cancel){clearTimeout(timer);pending=null}}
 function entries(open){
  return presets.map(([id,label])=>{
   const b=node('button');b.type='button';b.className='agentEntry';b.dataset.publicTool=id
   const icon=node('span');icon.className='agentArt';icon.style.setProperty('--agent-color',id==='image'?'#b8c8ff':'#b4dec9')
   icon.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#'+(id==='image'?'image-square':'files')+'"/></svg>'
   const s=node('span');s.className='agentSummary';s.append(node('b',label),node('span','OpenAI API / PC'))
   const action=node('span','Open');action.className='agentState';b.append(icon,s,action);b.onclick=()=>open(id)
   return b
  })
 }
 function choose(id){selected=presets.some(([tool])=>tool===id)?id:'';root=null}
 function show(){
  if(!selected)return false
  if(root?.isConnected)return true
  const tool=selected,label=presets.find(([id])=>id===tool)?.[1]
  if(!label)return false
  root=node('section');root.className='agentFocus';root.append(node('h3',label))
  const form=node('form');form.className='agentCompose';root.append(form)
  const input=node('textarea');input.required=true;input.rows=4;input.maxLength=tool==='research'?600:tool==='image'?1200:1000
  input.placeholder=tool==='research'?'Public search query':tool==='image'?'Image prompt':'Question about selected media'
  input.setAttribute('aria-label',input.placeholder);form.append(input)
  const mode=select([['text','Text'],['images','Image references'],['both','Both']]),aspect=select([['square','Square'],['landscape','Landscape'],['portrait','Portrait']]),quality=select([['medium','Medium'],['low','Low']])
  if(tool==='research')form.append(field('Results',mode))
  if(tool==='image')form.append(field('Aspect',aspect),field('Quality',quality))
  const media=select([['',tool==='image'?'No reference (new image)':'Choose a user attachment']]), selections=new Map()
  if(tool!=='research')for(const m of history().filter(m=>m.author==='you'&&!m.kind).slice(-40).reverse()){
   if(m.photo)for(let i=0;i<Math.min(16,m.photo.count||1);i++){
    const key='image:'+m.id+':'+i;selections.set(key,{message:m.id,index:i,kind:'image'})
    const option=node('option','Image '+(i+1)+' — '+String(m.body||'Photo').slice(0,65));option.value=key;media.append(option)
   }
   if(tool==='analysis')for(let i=0;i<Math.min(16,m.dictations?.length||0);i++){
    const key='dictation:'+m.id+':'+i;selections.set(key,{message:m.id,index:i,kind:'dictation'})
    const option=node('option','Recording '+(i+1)+' — '+String(m.body||'Dictation').slice(0,65));option.value=key;media.append(option)
   }
  }
  const consent=node('input');consent.type='checkbox'
  const disclosure=node('label');disclosure.append(consent,node('span',' Send this selected attachment to OpenAI for this request.'))
  if(tool!=='research'){form.append(field('Reference',media),disclosure)}
  const submit=node('button',tool==='research'?'Search public web':tool==='image'?'Generate image':'Analyze')
  submit.type='submit';submit.className='agentSend';form.append(node('p','Uses the configured project API; usage can incur charges.'),submit)
  status=node('p');status.setAttribute('role','status');form.append(status)
  result=node('div');root.append(result)
  const update=()=>{disclosure.hidden=!media.value;submit.disabled=!!pending||!input.value.trim()||tool==='analysis'&&!media.value||!!media.value&&!consent.checked;status.textContent=pending?'Request running…':status.textContent}
  updateForm=update
  form.oninput=update;form.onchange=update
  form.onsubmit=async e=>{
   e.preventDefault();update();if(submit.disabled)return
   const key=keys();if(!key)return
   result.replaceChildren();status.textContent='Sending…'
   try{
    const envelope=await key.seal({kind:'publicToolRequest',body:'Direct API tool',tool,text:input.value.trim(),...(tool==='research'?{mode:mode.value}:tool==='image'?{aspect:aspect.value,quality:quality.value}:{}),...(media.value?{selection:selections.get(media.value),confirmExternal:consent.checked}:{})})
    if(key!==keys()||selected!==tool)return
    pending={id:envelope.id,key,tool};clearTimeout(timer);timer=setTimeout(()=>{if(pending?.id===envelope.id){pending=null;if(status)status.textContent='Result timed out. Check Chat before trying again.';updateForm()}},210000)
    update();await api('live',envelope,AbortSignal.timeout(7000))
   }catch{pending=null;clearTimeout(timer);status.textContent='Could not confirm delivery. Check Chat before trying again.';update()}
  }
  list.replaceChildren(root);update();return true
 }
 function receive(entry,packet){
  if(packet?.from!=='pc'||!pending||pending.key!==keys()||entry.reply!==pending.id)return false
  clearTimeout(timer);const was=pending;pending=null
  if(selected!==was.tool||!result?.isConnected){updateForm();return true}
  status.textContent=entry.failed?entry.error||'Tool unavailable':'Complete'
  result.replaceChildren()
  const data=entry.result;if(data&&!entry.failed){
   const p=node('p',data.answer||'');p.style.whiteSpace='pre-wrap';result.append(p)
   for(const [title,rows,link] of [['Sources',data.sources||[],s=>safeLink(s.url,s.title||s.url)],['Image references',data.references||[],r=>safeLink(r.page,r.caption||r.page)]]){
    if(!rows.length)continue
    result.append(node('h4',title));const list=node('ul')
    for(const row of rows){const li=node('li');li.append(link(row));if(title==='Image references')li.append(node('span',' '),safeLink(row.url,'Image URL'));list.append(li)}result.append(list)
   }
  }updateForm();return true
 }
 return {entries,choose,show,reset,receive,focused:()=>!!selected}
}



