// Station consumes only the current, acknowledged TV model; archive access
// stays in the existing local Station preview service. No music control.
import {loadKiosk3dModel,createKiosk3dViewer,disposeKiosk3dObject} from '/kiosk3d-viewer.mjs'
const tile=document.getElementById('art-frame'),root=document.documentElement,output=document.querySelector('.output'),dashboard=document.querySelector('.body-grid')
if(tile&&output&&dashboard){
 let canvas=null,viewer=null,current=null,request=null,poll=null,epoch=0,active=false,intersecting=false
 const enabled=()=>intersecting&&!dashboard.hidden&&document.visibilityState==='visible'&&root.dataset.crtSuspended!=='true'&&root.dataset.mode!=='music'&&tile.dataset.music!=='true'&&output.dataset.playing==='false'&&tile.clientWidth>0&&tile.clientHeight>0
 function hide(){delete root.dataset.kiosk3d;delete tile.dataset.kiosk3d;viewer?.dispose();viewer=null;canvas?.remove();canvas=null;current=null}
 function cancel(){clearTimeout(poll);poll=null;request?.abort();request=null;epoch++}
 function visibleModel(){root.dataset.kiosk3d='true';tile.dataset.kiosk3d='true'}
 async function refresh(){
  if(!active||request||!enabled())return
  const generation=epoch,controller=new AbortController();request=controller
  const still=()=>generation===epoch&&active&&enabled()
  try{
   const r=await fetch('/api/kiosk3d/current',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])})
   if(!r.ok){if(still())hide();return}
   const model=await r.json()
   if(!still())return
   if(!model||!model.id||!model.sha256||!Number.isSafeInteger(model.bytes)||model.bytes<1){hide();return}
   const id=model.id+'/'+model.sha256
   if(current===id&&viewer)return
   // Do not leave an older object visible after a newly acknowledged identity.
   hide()
   const url='/api/kiosk3d/model?id='+encodeURIComponent(model.id)+'&sha='+encodeURIComponent(model.sha256)
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])})
   if(!response.ok)return
   const buffer=await response.arrayBuffer()
   if(buffer.byteLength!==model.bytes||!still())return
   const pivot=await loadKiosk3dModel(buffer)
   if(!still()){disposeKiosk3dObject(pivot);return}
   // Context creation happens only when this visible card actually needs it.
   canvas=document.createElement('canvas');canvas.id='station-kiosk3d-canvas';canvas.setAttribute('aria-hidden','true');tile.append(canvas);visibleModel()
   try{viewer=createKiosk3dViewer({canvas,host:tile,pivot});viewer.start();current=id}catch{hide()}
  }catch{if(still())hide()}
  finally{if(request===controller)request=null;if(still())poll=setTimeout(()=>{poll=null;void refresh()},15000)}
 }
 function reconcile(){
  const wanted=enabled()
  if(wanted===active)return
  active=wanted;cancel()
  if(!wanted){hide();return}
  void refresh()
 }
 const changes=new MutationObserver(reconcile)
 changes.observe(root,{attributes:true,attributeFilter:['data-mode','data-crt-suspended']})
 changes.observe(tile,{attributes:true,attributeFilter:['data-music']})
 changes.observe(output,{attributes:true,attributeFilter:['data-playing']})
 changes.observe(dashboard,{attributes:true,attributeFilter:['hidden']})
 const visible=new IntersectionObserver(entries=>{intersecting=entries[0]?.isIntersecting===true;reconcile()})
 visible.observe(tile)
 document.addEventListener('visibilitychange',reconcile)
 document.addEventListener('station-display-power',reconcile)
 window.addEventListener('resize',reconcile)
 reconcile()
}
