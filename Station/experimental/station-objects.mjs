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
function objectTitle(item){
 if(item.title)return item.title
 const sentence=item.caption?.trim().match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim()||item.caption?.trim()||'Archived object'
 return sentence.replace(/[.!?]$/,'')
}
function objectDate(value){
 const time=new Date(value??NaN)
 return Number.isFinite(time.valueOf())?date.format(time):''
}
async function browse(){
 catalogueRequest?.abort()
 const controller=new AbortController();catalogueRequest=controller
 const query=search.elements.q.value.trim()
 grid.replaceChildren();count.textContent=query?'Searching the archive…':'Loading the archive…'
 try{
  const data=await json(endpoint('',{q:query}),controller.signal)
  if(controller.signal.aborted)return
  const items=data.items||[]
  count.textContent=query?items.length+(data.semantic?' ranked results':' text matches'):data.total+' archived '+(data.total===1?'object':'objects')
  for(const item of items){
   const card=node('button',null,'object-card');card.type='button'
   const cover=node('div',null,'object-card-cover')
   const image=item.sourceImages?.[0]
   if(image)cover.append(sourceImage(item.id,image.name,{lazy:true}))
   card.append(cover,node('strong',objectTitle(item)),node('small',objectDate(item.at)))
   card.addEventListener('click',()=>void openObject(item));grid.append(card)
  }
  if(!items.length)grid.append(node('p',query?'Try another description.':'Completed objects will appear here.','object-empty'))
 }catch{if(!controller.signal.aborted)count.textContent='Archive unavailable. Try Search again.'}
}

function clearPreview(){
 modelRequest?.abort();viewer?.dispose();viewer=null
 stage.replaceChildren();previewStatus.textContent=''
}
function inspect(record){
 const choices=[['3D model',null],...record.sourceImages.map((image,index)=>[index===0?'Source image':'Source image '+(index+1),image.name])]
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
    const pivot=await loadKiosk3dModel(buffer)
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
 select(record.sourceImages[0]?.name??null)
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
dialog.addEventListener('close',()=>{detailRequest?.abort();clearPreview()})
gallery.addEventListener('station-gallery-change',()=>{
 if(gallery.hidden){catalogueRequest?.abort();if(dialog.open)dialog.close();return}
 void browse()
})
