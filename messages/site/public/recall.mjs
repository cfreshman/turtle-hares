// Results come back over the authenticated live channel. Nothing typed in
// the search field is added to Chat or submitted as a model request.
export function recallPanel({channel,send,jump,exact,photos,openPhoto}){
 const get=id=>document.getElementById(id)
 const area=get('recallList'),mode=get('recallModes'),input=get('find')
 let semantic=false,showing=false,nonce=0,pending,debounce,timer,lastTop=0,query='',previous=''
 const el=(tag,cls,text)=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node}
 function visible(on){
   showing=on
   get('thread').classList.toggle('withRecall',on)
   area.hidden=!on
   get('meaning').textContent=semantic&&!on?'Back to results':'Meaning'
 }
 function invalidate(){
   nonce++
   clearTimeout(debounce);clearTimeout(timer);pending=null
 }
 function reset(){
   invalidate();semantic=false;query='';previous=''
   get('thread').classList.remove('byMeaning')
   mode.hidden=true;visible(false);area.replaceChildren()
   input.placeholder='Find messages'
 }
 function set(flag){
   if(flag&&semantic&&!showing){visible(true);area.scrollTop=lastTop;input.blur();return}
   if(flag===semantic)return
   semantic=flag;invalidate()
   get('meaning').setAttribute('aria-pressed',String(flag))
   get('literal').setAttribute('aria-pressed',String(!flag))
   get('thread').classList.toggle('byMeaning',flag)
   visible(flag);area.replaceChildren()
   input.placeholder=flag?'Describe an idea…':get('savedFilter').getAttribute('aria-pressed')==='true'?'Saved':'Find messages'
   if(flag){previous='';update(true)}
   else{query='';exact()}
 }
 function tell(msg){
   const status=el('div','recallState',msg)
   status.setAttribute('role','status');return status
 }
 function problem(message,offset){
   const line=tell(message),again=el('button','recallMore','Try again')
   again.onclick=()=>request(offset)
   line.append(again)
   if(offset){area.querySelector('.recallMore')?.remove();area.append(line)}
   else area.replaceChildren(line)
 }
 async function request(offset=0){
   invalidate()
   const seq=nonce,keys=channel()
   if(!semantic||!query)return
   if(!keys)return problem('Reconnect to search your messages.',offset)
   if(!offset)area.replaceChildren(tell('Finding related messages…'))
   else{const b=area.querySelector('.recallMore');if(b){b.disabled=true;b.textContent='Loading…'}}
   try{
     const env=await keys.seal({kind:'recallRequest',query,offset,body:'Find related messages'})
     if(nonce!==seq||channel()!==keys)return
     pending={id:env.id,seq,offset,keys}
     timer=setTimeout(()=>{if(pending?.seq===seq){pending=null;problem('Search took too long.',offset)}},17000)
     await send(env)
   }catch{
     if(nonce===seq){invalidate();problem('The PC could not be reached.',offset)}
   }
 }
 function update(force=false){
   if(!semantic)return
   const value=input.value.trim()
   if(!force&&value===previous)return
   previous=query=value
   invalidate();visible(true);area.scrollTop=0
   if(!value){
     area.replaceChildren(el('h3','','Find a half-remembered thought'),el('p','recallTip','Describe it in your own words. Tap a result to open the message in Chat.'))
     return
   }
   if(value.length>420){area.replaceChildren(tell('Describe the idea in 420 characters or fewer.'));return}
   area.replaceChildren(tell('Finding related messages…'))
   debounce=setTimeout(()=>request(),force?0:520)
 }
 async function archived(item,button,meta){
   invalidate()
   const seq=nonce,keys=channel()
   button.disabled=true
   function retry(){
     if(seq!==nonce)return
     invalidate();button.disabled=false
     meta.textContent='Couldn’t retrieve the saved message. Tap to retry.'
   }
   try{
     const env=await keys.seal({kind:'recallRequest',source:item.id,body:'Open original'})
     if(nonce!==seq||keys!==channel())return
     pending={seq,id:env.id,keys,source:item.id,parts:new Map(),retry,show:async(data,text)=>{
       button.disabled=false
       meta.textContent=item.from+' · PC archive · '+new Date(item.at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})
       const body=el('div','archiveBody','')
       const close=el('button','archiveClose','Back to results')
       const original=el('p','archiveText',text)
       body.append(close,original)
       button.after(body)
       const summary=button.querySelector('.recallText')
       summary.hidden=true
       button.classList.add('archived')
       const dismiss=()=>{
         body.remove();summary.hidden=false;button.classList.remove('archived')
         button.onclick=previousClick;area.scrollTop=lastTop
       }
       const previousClick=button.onclick
       button.onclick=dismiss;close.onclick=dismiss
       button.scrollIntoView({block:'start'})
       if(data.photos){
         const status=el('p','recallMeta','Checking photos on this device…')
         body.append(status)
         try{
           const urls=await photos(data)
           if(!body.isConnected||keys!==channel())return
           status.remove()
           for(const [i,url] of urls.entries()){
             const b=el('button','archivePhoto',''),img=el('img','','')
             img.alt='Photo '+(i+1);img.src=url;b.onclick=()=>openPhoto(url)
             b.append(img);body.append(b)
           }
         }catch{status.textContent='This photo is no longer available on this device.'}
       }
     }}
     timer=setTimeout(retry,18000)
     await send(env)
   }catch{retry()}
 }
 function entry(item,label){
   const b=el('button','recallSource','')
   if(label)b.append(el('strong','recallRel',label))
   const meta=el('span','recallMeta',item.from+' · '+new Date(item.at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})+(item.kind==='screenshot'?' · Screenshot':item.kind==='document'?' · Document':''))
   b.append(meta,el('span','recallText',item.text))
   b.onclick=async()=>{
     if(b.disabled)return
     lastTop=area.scrollTop
     input.blur();const seq=nonce
     b.disabled=true;meta.textContent='Opening message…'
     const ok=await jump(item.id,()=>seq===nonce&&semantic,()=>visible(false),item.seq).catch(()=>false)
     b.disabled=false
     if(seq!==nonce)return
     if(!ok){visible(true);await archived(item,b,meta)}
     else meta.textContent=item.from+' · '+new Date(item.at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})
   }
   return b
 }
 function receive(data){
   if(!pending||!semantic||pending.id!==data.reply||pending.keys!==channel())return
   if(pending.source){
     const {source,parts,show,retry}=pending
     if(data.failed)return retry()
     if(data.source!==source||!Number.isInteger(data.part)||!Number.isInteger(data.total)||data.part<0||data.part>=data.total||typeof data.text!=='string')return
     parts.set(data.part,data.text)
     if(parts.size===data.total){
       const text=Array.from({length:data.total},(_,i)=>parts.get(i)).join('')
       invalidate()
       void show(data,text)
     }
     return
   }
   const {offset}=pending
   invalidate()
   if(data.failed||!Array.isArray(data.items))return problem('Search is temporarily unavailable.',offset)
   if(!offset){
     const count=data.indexed<data.available?' · '+data.indexed.toLocaleString()+' of '+data.available.toLocaleString()+' indexed':''
     area.replaceChildren(tell((data.items.length?'Related messages':'No close matches')+' · '+data.host+count))
   }
   area.querySelector('.recallMore')?.remove()
   for(const {source,newer,original} of data.items){
     const card=el('article','recallEntry','')
     if(original)card.append(entry(original,'Original message'))
     card.append(entry(source,original?'Later reply':''))
     if(newer)card.append(entry(newer,newer.linked?'Later correction':'Possibly related correction'))
     area.append(card)
   }
   if(data.next){
     const more=el('button','recallMore','More results')
     more.onclick=()=>request(data.next)
     area.append(more)
   }
 }
 get('literal').onclick=()=>set(false)
 get('meaning').onclick=()=>set(true)
 return {receive,reset,update,get semantic(){return semantic},enter(){input.blur();if(!showing)set(true);else if(!pending&&!area.querySelector('.recallEntry'))update(true)},
  open(){reset();mode.hidden=false;get('literal').setAttribute('aria-pressed','true');get('meaning').setAttribute('aria-pressed','false')}}
}
