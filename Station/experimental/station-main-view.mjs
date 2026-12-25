import {createTablePane} from '/companion/table-pane.mjs'
import {occupiedBounds,cameraOrigin} from '/companion/table-data.mjs'

const eye=document.getElementById('station-eye'),map=document.getElementById('station-map'),objects=document.getElementById('station-objects')
const dashboard=document.querySelector('.body-grid'),panel=document.querySelector('.station-main-view'),host=document.getElementById('station-main-host')
const gallery=document.getElementById('station-object-gallery')
if(eye&&map&&dashboard&&panel&&host){
 let pane=null,snapshot=null,camera=null,visible=false,timer=null,reading=false,current='dashboard'
 function initialCamera(){
  if(camera)return camera
  const bounds=occupiedBounds(snapshot?.items||[])
  if(!bounds)return cameraOrigin(host.clientWidth)
  const w=Math.max(1,bounds.x2-bounds.x1),h=Math.max(1,bounds.y2-bounds.y1)
  return {x:(bounds.x1+bounds.x2)/2,y:(bounds.y1+bounds.y2)/2,
   scale:Math.max(.12,Math.min(1.1,(host.clientWidth-112)/w,(host.clientHeight-120)/h))}
 }
 async function readSnapshot(){
  const r=await fetch('/api/main-table',{cache:'no-store',signal:AbortSignal.timeout(25000)})
  if(!r.ok)throw Error('Main table unavailable')
  snapshot=await r.json()
  return snapshot
 }
 function cancel(){if(timer!==null){clearTimeout(timer);timer=null}}
 async function refresh(){
  if(reading||!visible||document.documentElement.dataset.crtSuspended==='true')return
  reading=true
  try{await pane.refresh()}finally{
   reading=false
   if(visible&&document.documentElement.dataset.crtSuspended!=='true')timer=setTimeout(()=>{timer=null;void refresh()},30000)
  }
 }
 function switchView(view){
  if(current===view)return
  current=view;visible=view==='map';cancel();dashboard.hidden=view!=='dashboard';panel.hidden=!visible
  map.setAttribute('aria-pressed',String(visible));eye.setAttribute('aria-pressed',String(view==='dashboard'))
  if(gallery&&objects){gallery.hidden=view!=='objects';objects.setAttribute('aria-pressed',String(view==='objects'));gallery.dispatchEvent(new Event('station-gallery-change'))}
  if(!visible)return
  if(!pane){
   pane=createTablePane({host,readSnapshot,loadCamera:initialCamera,saveCamera:(_id,value)=>{camera=value}})
   // Station uses the same official Phosphor close mark as the header icons.
   const close=panel.querySelector('.tableDisplayActions [aria-label="Close item"]')
   if(close){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 256 256');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','currentColor');path.setAttribute('d',"M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z");svg.append(path);close.replaceChildren(svg)}
  }
  void refresh()
 }
 // Only completed taps on the desktop backdrop dismiss an open item.
 // Capture the pointer's starting state so a tap that opens a map card cannot
 // immediately dismiss it, and text selection/scrolling inside stays native.
 let backdropTap=null
 panel.addEventListener('pointerdown',event=>{
  const detail=panel.querySelector('.tableDisplay:not([hidden])')
  backdropTap=event.button===0&&detail&&!detail.contains(event.target)?{id:event.pointerId,x:event.clientX,y:event.clientY}:null
 })
 panel.addEventListener('pointercancel',()=>{backdropTap=null})
 panel.addEventListener('pointerup',event=>{
  const tap=backdropTap;backdropTap=null
  const detail=panel.querySelector('.tableDisplay:not([hidden])')
  if(tap?.id===event.pointerId&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<=8&&detail&&!detail.contains(event.target))
   detail.querySelector('[aria-label="Close item"]')?.click()
 })
 eye.addEventListener('click',()=>switchView('dashboard'));map.addEventListener('click',()=>switchView('map'))
 objects?.addEventListener('click',()=>switchView('objects'))
 document.addEventListener('station-display-power',()=>{
  cancel()
  if(document.documentElement.dataset.crtSuspended!=='true'&&visible)void refresh()
 })
}
