import {createKiosk3dViewer,loadKiosk3dModel,disposeKiosk3dObject} from '/kiosk3d-viewer.mjs?v=2'
const stage=document.querySelector('#stage'),caption=document.querySelector('#caption'),name=document.querySelector('#name')
let displayed=null,viewer=null,canvas=null,busy=false
async function refresh(){
 if(busy||document.hidden)return
 busy=true
 try{
  const response=await fetch('/current.json',{cache:'no-store'})
  if(!response.ok)return
  const next=await response.json()
  if(!next||next.sha256===displayed||typeof next.caption!=='string')return
  const model=await fetch('/model/'+next.sha256+'.glb')
  if(!model.ok)return
  const bytes=await model.arrayBuffer()
  if(bytes.byteLength!==next.bytes)return
  const pivot=await loadKiosk3dModel(bytes)
  if(document.hidden){disposeKiosk3dObject(pivot);return}
  const candidate=document.createElement('canvas')
  candidate.setAttribute('aria-hidden','true')
  stage.append(candidate)
  let newViewer
  try{newViewer=createKiosk3dViewer({canvas:candidate,host:stage,pivot,fps:30,pixelRatio:2});newViewer.start()}
  catch{candidate.remove();return}
  // The model and its corresponding caption change together.
  const before=performance.now()
  while(!newViewer.frames()&&performance.now()-before<3000)await new Promise(requestAnimationFrame)
  if(!newViewer.frames()){newViewer.dispose();candidate.remove();return}
  viewer?.dispose();canvas?.remove()
  viewer=newViewer;canvas=candidate;displayed=next.sha256
  caption.textContent=next.caption
  name.textContent=next.name??''
  document.documentElement.dataset.modelSha=displayed
 }catch{}finally{busy=false}
}
void refresh()
setInterval(refresh,30000)
document.addEventListener('visibilitychange',()=>{if(document.hidden)viewer?.stop();else{viewer?.start();void refresh()}})
