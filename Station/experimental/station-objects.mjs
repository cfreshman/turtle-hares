const gallery=document.getElementById('station-object-gallery')
const search=document.getElementById('object-search')
const grid=document.getElementById('object-grid')
const count=document.getElementById('object-count')
const dialog=document.getElementById('object-detail')
const title=document.getElementById('object-title')
const stage=document.getElementById('object-stage')
const views=document.getElementById('object-views')
const description=document.getElementById('object-description')
const previewStatus=document.getElementById('object-preview-status')
let catalogueRequest,detailRequest,modelRequest,viewer
const date=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'})

function node(tag,text,className){
 const element=document.createElement(tag)
 if(text)element.textContent=text
 if(className)element.className=className
 return element
}
const endpoint=(path,params)=>'/api/objects'+path+'?'+new URLSearchParams(params)
const media=(id,name)=>endpoint('/media',{id,name})
async function json(url,signal){
 const response=await fetch(url,{signal})
 if(!response.ok)throw Error('Archive request failed')
 return response.json()
}
function sourceImage(id,name,{lazy=false,alt=''}={}){
 const image=node('img')
 image.alt=alt;image.decoding='async'
 if(lazy)image.loading='lazy'
 image.src=media(id,name)
 return image
}
function objectTitle(item){return item.name||item.title||'Archived object'}
function objectDate(value){
 const time=new Date(value??NaN)
 return Number.isFinite(time.valueOf())?date.format(time):''
}
// One immutable model render per model digest, on demand. Keep the original
// source pictures as explicit inspection choices, never as catalogue covers.
const thumbnails=new Map()
let thumbnailQueue=Promise.resolve(),thumbnailObserver
function thumbnail(item,cover,signal){
 const hash=item.model?.sha256
 if(!hash)return
 const show=url=>{if(signal.aborted||!cover.isConnected)return;const img=node('img');img.alt=objectTitle(item)+' — 3D render';img.decoding='async';img.src=url;cover.replaceChildren(img)}
 thumbnailQueue=thumbnailQueue.catch(()=>{}).then(async()=>{
  if(signal.aborted||!cover.isConnected)return
  if(thumbnails.has(hash)){show(thumbnails.get(hash));return}
  let host,renderer
  try{
   const {loadKiosk3dModel,createKiosk3dViewer,disposeKiosk3dObject}=await import('/kiosk3d-viewer.mjs')
   const response=await fetch(media(item.id,item.model.name),{signal})
   if(!response.ok)throw Error('Model unavailable')
   const bytes=await response.arrayBuffer()
   if(bytes.byteLength!==item.model.bytes)throw Error('Incomplete model')
   const pivot=await loadKiosk3dModel(bytes,{retryImageTexture:true})
   if(signal.aborted||!cover.isConnected){disposeKiosk3dObject(pivot);return}
   host=node('div');host.setAttribute('aria-hidden','true')
   Object.assign(host.style,{position:'fixed',left:'-10000px',top:'0',width:'384px',height:'384px',pointerEvents:'none'})
   const canvas=node('canvas');host.append(canvas);document.body.append(host)
   renderer=createKiosk3dViewer({canvas,host,pivot,pixelRatio:1})
   renderer.start({immediate:true});renderer.stop()
   // Synchronous capture of the first submitted GL frame, before disposal.
   const url=canvas.toDataURL('image/png')
   if(!url.startsWith('data:image/png;base64,'))throw Error('Empty thumbnail')
   thumbnails.set(hash,url);show(url)
  }catch{if(!signal.aborted&&cover.isConnected)cover.textContent='3D preview unavailable'}
  finally{renderer?.dispose();host?.remove()}
 })
}

async function browse(){
 catalogueRequest?.abort();thumbnailObserver?.disconnect()
 const controller=new AbortController();catalogueRequest=controller
 const query=search.elements.q.value.trim()
 grid.replaceChildren();count.textContent=query?'Searching the archive…':'Loading the archive…'
 try{
  const data=await json(endpoint('',{q:query}),controller.signal)
  if(controller.signal.aborted)return
  const items=data.items||[]
  const pending=new Map()
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){
    observer.unobserve(entry.target)
    const item=pending.get(entry.target);pending.delete(entry.target)
    if(item)thumbnail(item,entry.target,controller.signal)
   }
  },{root:gallery});thumbnailObserver=observer
  count.textContent=query?items.length+(data.semantic?' ranked results':' text matches'):data.total+' archived '+(data.total===1?'object':'objects')
  for(const item of items){
   const card=node('button',null,'object-card');card.type='button'
   const cover=node('div',null,'object-card-cover')
   pending.set(cover,item)
   card.append(cover,node('strong',objectTitle(item)))
   const error=Number.isFinite(item.errorProbability)?' · '+Math.round(item.errorProbability*100)+'% error':''
   card.append(node('small',objectDate(item.at)+error))
   card.addEventListener('click',()=>void openObject(item));grid.append(card);observer.observe(cover)
  }
  if(!items.length)grid.append(node('p',query?'Try another description.':'Completed objects will appear here.','object-empty'))
 }catch{if(!controller.signal.aborted)count.textContent='Archive unavailable. Try Search again.'}
}

function clearPreview(){
 modelRequest?.abort();viewer?.dispose();viewer=null
 stage.replaceChildren();previewStatus.textContent=''
}
function inspect(record){
 const choices=[['3D model',null],...([['Front image','ming.png'],['Back image','opposite.png']].filter(([,name])=>record.sourceImages.some(image=>image.name===name)))]
 function select(name){
  clearPreview()
  for(const [button,source] of buttons)button.setAttribute('aria-pressed',String(source===name))
  if(name){stage.append(sourceImage(record.id,name,{alt:'Source image for the archived object'}));return}
  const controller=new AbortController();modelRequest=controller
  previewStatus.textContent='Loading 3D model…'
  void (async()=>{
   try{
    const [{loadKiosk3dModel,createKiosk3dViewer,disposeKiosk3dObject},{OrbitControls}]=await Promise.all([
     import('/kiosk3d-viewer.mjs'),import('three/addons/controls/OrbitControls.js')])
    const response=await fetch(media(record.id,record.model.name),{signal:controller.signal})
    if(!response.ok)throw Error('Model unavailable')
    const buffer=await response.arrayBuffer()
    if(buffer.byteLength!==record.model.bytes)throw Error('Incomplete model')
    const pivot=await loadKiosk3dModel(buffer,{retryImageTexture:true})
    if(controller.signal.aborted){disposeKiosk3dObject(pivot);return}
    const canvas=node('canvas');canvas.setAttribute('aria-label','Interactive 3D preview');stage.append(canvas)
    viewer=createKiosk3dViewer({canvas,host:stage,pivot,fps:30,createControls(camera,element){
     const controls=new OrbitControls(camera,element)
     controls.enablePan=false;controls.minDistance=1.4;controls.maxDistance=12
     return controls
    }})
    viewer.start();previewStatus.textContent='Drag to turn · Scroll to zoom'
   }catch{if(!controller.signal.aborted){stage.replaceChildren();previewStatus.textContent='3D preview unavailable. You can still view the source image.'}}
  })()
 }
 const buttons=choices.map(([label,name])=>{
  const button=node('button',label);button.type='button';views.append(button)
  button.addEventListener('click',()=>select(name));return [button,name]
 })
 select(null)
 description.append(node('p',record.caption,'object-caption'))
 const facts=node('dl')
 for(const [label,value] of [['Archived',objectDate(record.at)],['Idea model',record.ideaModel],['Image model',record.imageModel],['Reconstruction',record.reconstruction],['Caption source',record.captionSource]]){
  if(value)facts.append(node('dt',label),node('dd',value))
 }
 description.append(facts)
 if(record.prompt){const prompt=node('details');prompt.append(node('summary','Generation prompt'),node('p',record.prompt));description.append(prompt)}
 const download=node('a','Download GLB');download.href=media(record.id,record.model.name);download.download=record.model.name
 description.append(download)
}
async function openObject(item){
 detailRequest?.abort();clearPreview()
 const controller=new AbortController();detailRequest=controller
 title.textContent=objectTitle(item);views.replaceChildren();description.replaceChildren();previewStatus.textContent='Opening archive record…'
 if(!dialog.open)dialog.showModal()
 try{
  const record=await json(endpoint('/detail',{id:item.id}),controller.signal)
  if(!controller.signal.aborted)inspect(record)
 }catch{if(!controller.signal.aborted)previewStatus.textContent='This archive record is unavailable.'}
}

search.addEventListener('submit',event=>{event.preventDefault();void browse()})
search.elements.q.addEventListener('search',()=>{if(!search.elements.q.value)void browse()})
function onObjectBackdrop(event){
 if(event.target!==dialog)return false
 const {left,right,top,bottom}=dialog.getBoundingClientRect()
 return event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom
}
let backdropDown=false
dialog.addEventListener('pointerdown',event=>{backdropDown=onObjectBackdrop(event)})
dialog.addEventListener('click',event=>{if(backdropDown&&onObjectBackdrop(event))dialog.close();backdropDown=false})
dialog.addEventListener('close',()=>{backdropDown=false;detailRequest?.abort();clearPreview()})
gallery.addEventListener('station-gallery-change',()=>{
 if(gallery.hidden){catalogueRequest?.abort();thumbnailObserver?.disconnect();if(dialog.open)dialog.close();return}
 void browse()
})
