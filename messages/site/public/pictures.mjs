import {showPanel,closePanels} from './panels.mjs'
import {channel} from './keys.mjs'
import {connectionLabel} from './board-data.mjs'
import {get,put,mediaCache,rememberMedia} from './store.mjs'
import {imageOrder,openPicture,formats,renderer,galleryKey} from './render-codec.mjs'

const $=id=>document.getElementById(id)
const el=(type,cls='',text='')=>{const n=document.createElement(type);n.className=cls;n.textContent=text;return n}
const active=r=>['offered','running','stopping'].includes(r.status)
const label='Ming-Image 0.2 Design'
const errorText={setup:'The model files need checking.',memory:'The Mac ran out of memory.',dependencies:'The Mac could not load the image software.',startup:'The Mac could not start the renderer.',verification:'The image did not pass verification.',transfer:'The encrypted image could not be delivered.'}

// Render traffic never enters the normal messages endpoint, queue, replies,
// saved text drafts, or model context. Only visible, verified PNGs get a receipt.
export function macPictures({identity,api,changed,notice,viewPhoto}){
 let pinned='',sourceRequest=0,rows=[],machines=[],shape='1:1',version='',epoch=0,timer,refreshing=false,again=false,busy=false,resend=null
 const form=$('pictureForm'),composer=$('imageComposer'),text=$('pictureText'),source=$('pictureSource'),start=$('pictureStart'),status=$('pictureNotice')
 const urls=new Map(),inflight=new Map(),seen=new Set(),copies=new Set()
 const call=(name,body={})=>api('board-image-'+name,body,AbortSignal.timeout(14000))
 const stop=async id=>{
   try{await call('stop',{id});await refresh()}catch{notice('Could not confirm cancellation.')}
 }
 async function title(owner,row){
   try{
     const local=await get('workspaceKey')
     if(!local||!row.label)return 'Mac'
     const keys=await channel(owner,owner.desk,'phone',owner.code)
     const {boardKey}=await keys.open(local)
     const name=await connectionLabel(boardKey,{id:row.agent,label:row.label})
     return name?.trim()?.slice(0,42)||'Mac'
   }catch{return 'Mac'}
 }
 function reset(){
   epoch++;sourceRequest++;pinned='';clearTimeout(timer);rows=[];machines=[];version='';resend=null;busy=false;text.value=''
   for(const url of urls.values())URL.revokeObjectURL(url)
   observing?.disconnect();urls.clear();seen.clear();inflight.clear();copies.clear()
   if(composer.open)composer.close()
 }
 function renderForm(){
   const chosen=machines.find(m=>m.agent===source.value)
   const [w,h]=formats[shape]
   $('pictureSize').textContent=label+' · '+w+' × '+h+' PNG'
   for(const b of form.querySelectorAll('[data-shape]')){
     b.setAttribute('aria-pressed',String(shape===b.dataset.shape));b.disabled=busy||!!resend
   }
   source.disabled=busy||!!resend||machines.length<2
   text.readOnly=busy||!!resend
   start.textContent=busy?'Sending…':resend?'Retry delivery':'Create image'
   start.disabled=busy||!resend&&(!text.value.trim()||!chosen||!!chosen.busy)
 }
 function sourceNotice(){
   const chosen=machines.find(m=>m.agent===source.value)
   $('pictureRefresh').hidden=!!chosen&&!chosen.busy
   status.textContent=!chosen?'No Mac renderer is online. Your description stays here.':chosen.busy?'This Mac is working. Check again when it’s free.':'The Mac creates the image locally. You and Codex can open the finished PNG.'
   renderForm()
 }
 async function sources(){
   const owner=identity(),rev=epoch
   if(!owner||busy)return
   const selected=source.value,request=++sourceRequest
   machines=[];source.replaceChildren(new Option('Checking…',''));status.textContent='';renderForm()
   $('pictureRefresh').hidden=true
   try{
     const reply=await call('sources')
     const options=await Promise.all((reply.machines||[]).filter(m=>m.renderer===renderer&&(!pinned||pinned===m.agent)).map(async m=>({...m,name:await title(owner,m)})))
     if(request!==sourceRequest||rev!==epoch||owner!==identity()||!composer.open)return
     machines=options
     source.replaceChildren(...machines.map(m=>new Option(m.name,m.agent)))
     if(machines.some(m=>m.agent===selected))source.value=selected
     else if(machines.length)source.value=(machines.find(m=>!m.busy)||machines[0]).agent
     else source.add(new Option('Offline',''))
     sourceNotice()
   }catch{
     if(request===sourceRequest&&rev===epoch){source.replaceChildren(new Option('Unavailable',''));status.textContent='Could not reach your Mac. Nothing was sent.';$('pictureRefresh').hidden=false;renderForm()}
   }
 }
 function open(prompt,target=''){
   if(!identity())return
   if(target&&(busy||resend))return false
   pinned=target
   if(!resend)text.value=prompt
   showPanel(composer,target?$('agents'):null)
   if(!resend)void sources()
   else renderForm()
   return true
 }
 $('pictureRefresh').onclick=sources
 form.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>{shape=b.dataset.shape;renderForm()})
 source.onchange=sourceNotice;text.oninput=renderForm
 form.onsubmit=async e=>{
   e.preventDefault()
   const owner=identity(),rev=epoch,selected=machines.find(m=>m.agent===source.value)
   if(!owner||busy||start.disabled)return
   busy=true;renderForm()
   try{
     if(!resend)resend=await imageOrder(owner,'phone',selected,owner.code,text.value,shape)
     if(rev!==epoch||identity()!==owner)return
     await put('pendingImageOrder',resend)
     const ack=await call('start',resend)
     if(ack.id!==resend.id)throw Error('Check delivery.')
     if(rev!==epoch||identity()!==owner)return
     const id=resend.id
     resend=null
     await put('pendingImageOrder',null).catch(()=>{})
     text.value='';closePanels(composer)
     if(!rows.some(r=>r.id===id))rows.unshift({localPicture:true,id,at:Date.now(),agent:selected?.agent,status:ack.status,name:selected?.name||'Mac'})
     changed(true);void refresh()
   }catch(error){
     if(rev!==epoch)return
     if(error.status&&error.status<500){
       resend=null;await put('pendingImageOrder',null).catch(()=>{})
       status.textContent=error.status===409?'The Mac is busy or reconnected. Check again.':'The Mac did not accept this request.'
       $('pictureRefresh').hidden=false
     }else status.textContent='Couldn’t confirm delivery. Retry checks the same request.'
   }finally{if(rev===epoch){busy=false;renderForm()}}
 }
 function schedule(){
   clearTimeout(timer)
   if(!document.hidden&&rows.some(active))timer=setTimeout(()=>void refresh(),3300)
 }
 async function refresh(){
   const owner=identity(),rev=epoch
   if(!owner||document.hidden)return
   if(refreshing){again=true;return}
   refreshing=true;clearTimeout(timer)
   try{
     const response=await call('list')
     if(!Array.isArray(response.rows))throw Error()
     const fresh=await Promise.all(response.rows.map(async raw=>{
       const item={...raw,localPicture:true,name:'Mac',at:active(raw)?raw.created:raw.updated}
       const previous=rows.find(r=>r.id===raw.id&&r.status===raw.status&&r.updated===raw.updated&&r.step===raw.step&&r.renderPhase===raw.renderPhase)
       if(previous)return previous
       item.name=await title(owner,item)
       if(item.result){
         try{item.opened=await openPicture(owner,item)}
         catch{item.status='invalid'}
       }
       return item
     }))
     if(rev!==epoch||owner!==identity())return
     const state=r=>[r.id,r.status,r.step,r.renderPhase].join('/')
     const delta=rows.map(state).join()!==fresh.map(state).join()
     rows=fresh
     void repairCopies(owner,rev)
     for(const [key,url] of urls)if(!rows.some(r=>r.id===key)){URL.revokeObjectURL(url);urls.delete(key)}
     if(delta)changed(false)
   }catch{version=''}finally{
     refreshing=false
     if(again){again=false;void refresh()}
     else schedule()
   }
 }
 async function resume(){
   const owner=identity(),rev=epoch
   if(!owner||busy||resend)return
   const saved=await get('pendingImageOrder').catch(()=>null)
   if(!saved||saved.device!==owner.code||rev!==epoch||owner!==identity())return
   try{
     const prior=await call('status',{id:saved.id})
     if(prior.id===saved.id){await put('pendingImageOrder',null);void refresh()}
   }catch(error){
     if(error.status!==404||rev!==epoch||busy)return
     const key=await channel(owner,saved.pk,'phone','draw/'+saved.agent+'/'+saved.id)
     const input=await key.open(saved.request)
     if(rev!==epoch||busy||composer.open)return
     resend=saved;text.value=input.body;shape=input.shape
     status.textContent='The last delivery was interrupted. Retry checks the same request.'
     source.replaceChildren(new Option(label,saved.agent))
     notice('Image delivery paused. Open Image on Mac to retry.')
   }
 }
 const observing=window.IntersectionObserver?new IntersectionObserver(entries=>{
   for(const e of entries)if(e.isIntersecting&&e.target.isConnected){
     observing.unobserve(e.target);void e.target.loadPicture?.()
   }
 }):null
 async function readBytes(owner,item){
   const key='render/'+item.id,cached=await mediaCache(owner.code,key).catch(()=>null)
   if(cached)try{return await item.opened.decode(cached)}catch{}
   const r=await fetch('/v1/board-image-photo',{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
     headers:{'x-th-key':owner.token,'Content-Type':'application/json'},body:JSON.stringify({id:item.id,device:owner.code}),signal:AbortSignal.timeout(35000)})
   if(!r.ok||Number(r.headers.get('content-length'))>5000028)throw Error()
   const box=await r.arrayBuffer()
   const data=await item.opened.decode(box)
   void rememberMedia(owner.code,key,box).catch(()=>{})
   return data
 }
 // The first release delivered only a phone copy. Reuse those exact bytes
 // after authenticated decryption. Never ask a model to reproduce the picture.
 async function repairCopies(owner,rev){
   for(const item of rows){
     if(rev!==epoch||identity()!==owner||document.hidden)return
     if(item.copy!==0||!item.opened||item.status!=='answered'||copies.has(item.id))continue
     copies.add(item.id)
     try{
       await new Promise(resolve=>setTimeout(resolve,650))
       if(rev!==epoch||owner!==identity())return
       const bytes=await readBytes(owner,item)
       const desktop=await galleryKey(owner,owner.desk,'phone',item)
       const encrypted=await desktop.photoSeal(bytes,item.id,'picture')
       if(rev!==epoch||owner!==identity())return
       const r=await fetch('/v1/board-image-put',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
         headers:{'content-type':'application/octet-stream','x-th-key':owner.token,'x-th-agent':item.agent,'x-th-id':item.id,'x-th-device':owner.code,'x-th-copy':'desktop'},
         body:encrypted,signal:AbortSignal.timeout(40000)})
       if(!r.ok)throw Error()
       item.copy=1
     }catch{copies.delete(item.id);version=''}
   }
 }
 async function fetchURL(item){
   if(urls.has(item.id))return urls.get(item.id)
   if(inflight.has(item.id))return inflight.get(item.id)
   const owner=identity(),rev=epoch
   const fetching=(async()=>{
     const data=await readBytes(owner,item)
     if(rev!==epoch||owner!==identity())throw Error()
     const url=URL.createObjectURL(new Blob([data],{type:'image/png'}))
     urls.set(item.id,url)
     return url
   })()
   inflight.set(item.id,fetching)
   try{return await fetching}finally{inflight.delete(item.id)}
 }
 function card(item){
   const node=el('article','macPicture'),header=el('div','meta')
   node.id='image-'+item.id
   header.append(el('strong','',item.name),el('span','stamp',new Date(item.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})))
   node.append(header)
   const data=item.opened?.result
   const controls=el('div','imageControls')
   const add=(s,fn)=>{const b=el('button','',s);b.type='button';b.onclick=fn;controls.append(b)}
   if(active(item)){
     const phase=item.renderPhase
     const stage={encode:'Reading the prompt…',denoise:'Drawing with Ming…',decode:'Finishing the image…',transfer:'Sending the image…'}
     const info=el('div','bubble',item.status==='offered'?'Waiting for the Mac…':stage[phase]||'Creating image with Ming…')
     if(item.totalSteps===12&&Number.isInteger(item.step)&&item.step>=0&&item.step<=12&&phase!=='encode'){
       const line=el('div','renderSteps')
       line.append(el('span','','Step '+item.step+' of 12'),el('strong','',Math.round(item.step*100/12)+'%'))
       line.title='Drawing steps completed. Finishing and delivery take additional time.'
       info.append(line)
     }
     node.append(info)
     add('Cancel',()=>void stop(item.id))
   }else if(item.status==='answered'&&data){
     const b=el('button','picture pictureOutput','Open picture')
     b.type='button';b.setAttribute('aria-label','View image from '+item.name)
     b.style.aspectRatio=data.width+' / '+data.height
     b.loadPicture=async()=>{
       try{
         const url=await fetchURL(item)
         if(!b.isConnected)return
         const img=new Image()
         img.alt=data.body;img.width=data.width;img.height=data.height
         await new Promise((resolve,reject)=>{
           img.onload=resolve;img.onerror=()=>reject(Error('Image could not be displayed.'))
           img.src=url
         })
         if(img.naturalWidth!==data.width||img.naturalHeight!==data.height)throw Error('Wrong picture size.')
         if(!b.isConnected)return
         b.replaceChildren(img);b.onclick=()=>viewPhoto(url)
         const save=el('a','','Save PNG')
         save.href=url;save.download='ming-'+item.id.slice(0,8)+'.png'
         controls.prepend(save)
         if(!document.hidden&&!item.viewed&&!seen.has(item.id)){
           seen.add(item.id)
           call('seen',{id:item.id}).catch(()=>seen.delete(item.id))
         }
       }catch{b.textContent='Retry opening picture';b.onclick=b.loadPicture}
     }
     b.onclick=b.loadPicture;observing?.observe(b);node.append(b)
     node.append(el('small','pictureMeta',label+' · '+data.width+' × '+data.height+' · '+Math.round(data.elapsedMs/1000)+' s'))
   }else{
     const note=({failed:errorText[data?.stage]||'The Mac could not finish the image.',invalid:'The picture could not be verified.',declined:'The Mac could not accept this image.',expired:'The renderer did not respond in time.',cancelled:'Image cancelled.'})[item.status]||'Image unavailable.'
     node.append(el('div','bubble',note))
   }
   if(data?.body)add('Edit description',()=>open(data.body))
   node.append(controls)
   return node
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else if(identity()&&rows.some(active))void refresh()})
 return {reset,fetchURL,openFor:id=>open('',id),card,beforeDraw:()=>observing?.disconnect(),merge(all){
   if(!rows.length)return all
   const mixed=all.slice()
   for(const item of rows.filter(r=>!active(r)).sort((a,b)=>a.at-b.at)){
     const index=mixed.findIndex(m=>m.at>item.at)
     mixed.splice(index<0?mixed.length:index,0,item)
   }
   return mixed.concat(rows.filter(active).reverse())
 },receive(summary){
   if(!summary)return
   const next=summary.n+'-'+summary.changed
   if(!version)void resume().catch(()=>{})
   if(version!==next){version=next;if(summary.n||rows.length)void refresh()}
 }}
}
