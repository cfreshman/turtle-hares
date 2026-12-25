import {channel} from './keys.mjs'
import {connectionLabel} from './board-data.mjs'
import {get} from './store.mjs'

const element=(tag,text,cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n}
export function appPermissions({identity,api,changed,notice}){
 const entries=new Map(),answered=new Set()
 let timer,generation=0
 async function pairedLabel(owner,row){
   // Only the pairing owner sets the display name. A receiver cannot claim
   // a different machine's name by adding a label to an encrypted prompt.
   const fallback='Computer '+String(row.agent).slice(0,8)
   try{
     const local=await get('workspaceKey')
     if(!local||!owner.code||!owner.desk)return fallback
     const session=await channel(owner,owner.desk,'phone',owner.code)
     const {boardKey}=await session.open(local)
     const name=await connectionLabel(boardKey,{id:row.agent,label:row.connectionLabel})
     return typeof name==='string'&&name.trim()&&name.length<=42?name:fallback
   }catch{return fallback}
 }
 function schedule(){
   clearTimeout(timer)
   if(!entries.size)return
   const end=Math.min(...Array.from(entries.values(),r=>r.expires))
   timer=setTimeout(()=>{
     for(const [id,row] of entries)if(row.expires<=Date.now())entries.delete(id)
     schedule();changed()
   },Math.max(0,end-Date.now()))
 }
 async function receive(rows){
   if(!Array.isArray(rows))return
   const owner=identity()
   if(!owner)return
   const round=++generation
   const active=new Set()
   let refresh=false
   for(const r of rows.slice(0,8)){
     if(!r?.id||answered.has(r.id)||!Number.isSafeInteger(r.expires)||r.expires<=Date.now())continue
     if(entries.has(r.id)){active.add(r.id);continue}
     try{
       const keys=await channel(owner,r.pk,'phone','approval/'+r.agent+'/'+r.assignment)
       const packet=JSON.parse(r.request)
       if(packet.id!==r.id||packet.from!=='pc')continue
       const data=await keys.open(packet)
       if(data.kind!=='appPermission'||data.order!==r.assignment||data.body.length>1600||!Array.isArray(data.fields)||data.fields.length>5||
          !data.fields.every(f=>/^[a-zA-Z][\w-]{0,48}$/.test(f.key)&&typeof f.label==='string'&&Array.isArray(f.choices)&&f.choices.length&&f.choices.length<=8&&
            f.choices.every(c=>typeof c.label==='string'&&c.label.trim()&&['string','boolean'].includes(typeof c.value)))||
          new Set(data.fields.map(f=>f.key)).size!==data.fields.length)continue
       data.label=await pairedLabel(owner,r)
       if(identity()!==owner||round!==generation)return
       if(answered.has(r.id)||r.expires<=Date.now())continue
       entries.set(r.id,{...r,keys,data,owner,values:new Map()})
       active.add(r.id);refresh=true
     }catch{}
   }
   for(const id of entries.keys())if(!active.has(id)){entries.delete(id);refresh=true}
   schedule()
   if(refresh)changed()
 }
 async function submit(item,allow){
   if(item.posting||entries.get(item.id)!==item||identity()!==item.owner)return
   if(allow&&item.data.fields.some(f=>!item.values.has(f.key))){notice('Choose an answer for each setting.');return}
   if(item.expires<=Date.now()){entries.delete(item.id);changed();return}
   item.posting=true;changed()
   try{
     const decision=await item.keys.seal({kind:'appDecision',order:item.assignment,action:allow?'accept':'decline',
       body:item.data.category==='board'?'Board decision':'Computer Use decision',values:allow?Object.fromEntries(item.values):{}},item.id)
     if(entries.get(item.id)!==item||identity()!==item.owner||item.expires<=Date.now())return
     await api('board-app-decision',{id:item.id,agent:item.agent,order:item.assignment,decision},AbortSignal.timeout(12000))
     if(identity()!==item.owner)return
     answered.add(item.id)
     if(answered.size>160)answered.delete(answered.values().next().value)
     entries.delete(item.id)
     notice(allow?'Decision sent':'Declined')
   }catch(e){
     if([401,403,409,410].includes(e.status)){entries.delete(item.id);notice('This request is no longer active.')}
     else notice('Could not confirm delivery. Check your connection.')
   }finally{item.posting=false;changed();schedule()}
 }
 function render(container){
   for(const item of entries.values()){
     const card=element('article','','decision appRequest')
     const head=element('div','','meta')
     head.append(element('strong',item.data.label),element('span',item.data.category==='board'?'Board change':'Computer Use','actionType'))
     card.append(head,element('p',item.data.body,'appPrompt'))
     for(const f of item.data.fields){
       const label=element('label',f.label)
       if(f.description)label.append(element('small',f.description))
       const select=document.createElement('select')
       select.add(new Option('Choose…',''))
       f.choices.forEach((c,i)=>select.add(new Option(String(c.label),String(i))))
       const choice=f.choices.findIndex(c=>c.value===item.values.get(f.key))
       select.value=choice<0?'':String(choice)
       select.disabled=item.posting===true
       select.onchange=()=>select.value===''?item.values.delete(f.key):item.values.set(f.key,f.choices[Number(select.value)].value)
       label.append(select);card.append(label)
     }
     const options=element('div','','opts')
     for(const [label,allow] of [[item.data.fields.length?'Submit choices':'Allow',true],['Decline',false]]){
       const action=element('button',label,'option')
       action.type='button';action.disabled=!!item.posting;action.onclick=()=>void submit(item,allow)
       options.append(action)
     }
     card.append(element('small','Expires '+new Date(item.expires).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'})),options)
     container.append(card)
   }
 }
 function reset(){generation++;entries.clear();answered.clear();clearTimeout(timer)}
 return {receive,render,reset,count:()=>entries.size}
}
