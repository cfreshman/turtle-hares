import {createKiosk3dViewer,loadKiosk3dModel,disposeKiosk3dObject} from '/kiosk3d-viewer.mjs?v=3'
const stage=document.querySelector('#stage'),caption=document.querySelector('#caption'),name=document.querySelector('#name'),status=document.querySelector('#loading-status')
let displayed=null,viewer=null,canvas=null,busy=false
function showStatus(text){status.textContent=text;status.hidden=!text}
function renderError(error){
 console.error('Loading render failed:',error)
 document.documentElement.dataset.loadingState='render-error'
 showStatus('Unable to render the 3D object. Retrying…')
}
async function refresh(){
 if(busy||document.hidden)return
 busy=true
 try{
  if(!viewer){showStatus('Loading object…');document.documentElement.dataset.loadingState='loading'}
  const response=await fetch('/current.json',{cache:'no-store'})
  if(!response.ok)throw Error('Current object request failed ('+response.status+')')
  const next=await response.json()
  if(!next){if(!viewer)showStatus('Waiting for an object…');return}
  if(next.sha256===displayed&&viewer){
   viewer.start({immediate:true})
   document.documentElement.dataset.loadingState='ready'
   showStatus('')
   return
  }
  if(typeof next.caption!=='string'||!next.sha256)throw Error('Invalid current object manifest')
  const model=await fetch('/model/'+next.sha256+'.glb')
  if(!model.ok)throw Error('Model download failed ('+model.status+')')
  const bytes=await model.arrayBuffer()
  if(bytes.byteLength!==next.bytes)throw Error('Incomplete model download')
  const pivot=await loadKiosk3dModel(bytes,{retryImageTexture:true})
  if(document.hidden){disposeKiosk3dObject(pivot);return}
  if(viewer){
   viewer.replaceModel(pivot)
  }else{
   canvas=document.createElement('canvas')
   canvas.setAttribute('aria-hidden','true');stage.append(canvas)
   try{
    viewer=createKiosk3dViewer({canvas,host:stage,pivot,fps:Infinity,pixelRatio:2,powerPreference:'high-performance',onError:renderError})
    // A real synchronous render submits the complete first frame. No
    // artificial first-frame timeout, and no second WebGL context on updates.
    viewer.start({immediate:true})
    canvas.addEventListener('webglcontextrestored',()=>{try{viewer?.start({immediate:true});showStatus('');document.documentElement.dataset.loadingState='ready'}catch(error){renderError(error)}})
   }catch(error){viewer?.dispose();viewer=null;canvas?.remove();canvas=null;throw error}
  }
  displayed=next.sha256
  caption.textContent=next.caption
  name.textContent=next.name??''
  document.documentElement.dataset.modelSha=displayed
  document.documentElement.dataset.loadingState='ready'
  showStatus('')
 }catch(error){
  console.error('Loading object failed:',error)
  if(!viewer){document.documentElement.dataset.loadingState='error';showStatus('Unable to load the 3D object. Retrying…')}
 }finally{busy=false}
}
void refresh()
setInterval(refresh,30000)
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)viewer?.stop()
 else {try{viewer?.start({immediate:true})}catch(error){renderError(error)}void refresh()}
})
