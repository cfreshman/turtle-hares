// A detail may share a dialog with its list (Agents, scores, tasks), or
// own a dialog (attachments, settings). Keep navigation identical for both.
const parents=new WeakMap()
const $=id=>document.getElementById(id)
const head=sheet=>sheet.querySelector(':scope > .top,:scope > form > .top')
const icon='<svg aria-hidden="true"><use href="/icons.svg#caret-left"/></svg>'
function backButton(sheet){
 const top=head(sheet)
 if(!top)return
 let b=top.querySelector('.panelBack')
 if(!b){
   b=document.createElement('button')
   b.type='button';b.className='icon panelBack'
   b.innerHTML=icon;b.setAttribute('aria-label','Back')
   b.hidden=true;top.prepend(b)
 }
 return b
}
export function showPanel(sheet,parent){
 const previous=parent?.open?parent:null
 if(previous){
   const body=previous.querySelector('#outputGrid,#scoreBody,#agentList,#trailBody')||previous
   parents.set(sheet,{previous,body,scroll:body.scrollTop,focus:document.activeElement})
   sheet.style.setProperty('--parent-sheet-height',previous.getBoundingClientRect().height+'px')
   previous.classList.add('behindPanel')
   const b=backButton(sheet)
   if(b){
     const name=head(previous)?.querySelector('h2')?.textContent
     b.setAttribute('aria-label',name?'Back to '+name:'Back')
     b.hidden=false;b.onclick=()=>back(sheet)
   }
 }else parents.delete(sheet)
 if(!sheet.open)sheet.showModal()
}
function unlink(sheet){
 const parent=parents.get(sheet)
 parents.delete(sheet)
 sheet.style.removeProperty('--parent-sheet-height')
 parent?.previous.classList.remove('behindPanel')
 return parent
}
export function closePanels(sheet){
 while(sheet?.open){
   const parent=unlink(sheet)
   sheet.close()
   sheet=parent?.previous
 }
}
function currentBack(sheet){
 const local=head(sheet)?.querySelector('.stepBack:not([hidden]):not(:disabled)')
 return local||parents.get(sheet)?.previous?.open
}
function back(sheet){
 const action=currentBack(sheet)
 if(!action)return false
 if(action===true){
   const {body,scroll,focus}=unlink(sheet)
   sheet.close()
   if(focus?.isConnected)focus.focus({preventScroll:true})
   body.scrollTop=scroll
 }else action.click()
 return true
}
function reserved(node,sheet){
 if(node.closest('input,textarea,select,summary,audio,video,iframe,[contenteditable=true],[role=slider],.voiceControls,.interactiveTrail,.scoreMap,.scoreStack,.radar,.tableScroll,.tableViewport,[data-swipe-own]'))return true
 for(let p=node;p&&p!==sheet;p=p.parentElement){
   if(p.scrollWidth>p.clientWidth+1&&/auto|scroll/.test(getComputedStyle(p).overflowX))return true
 }
 return false
}
export function installPanels(){
 document.querySelectorAll('.close').forEach(b=>b.onclick=()=>closePanels(b.closest('dialog')))
 for(const sheet of document.querySelectorAll('dialog:not(#recorder)')){
   const top=head(sheet)
   if(!top)continue
   if(!['reader','documentReader','tableView','replyTrail'].includes(sheet.id))sheet.classList.add('bottomPanel')
   const local=top.querySelector('#workBack,#scoreBack,#agentBack,#backVoices')
   if(local){local.classList.add('stepBack');local.innerHTML=icon}
   let start
   const clear=()=>{start=null}
   sheet.addEventListener('close',()=>{
     clear()
     if(sheet.open)return
     unlink(sheet)
     const b=top.querySelector('.panelBack')
     if(b)b.hidden=true
   })
   sheet.addEventListener('cancel',e=>{if(back(sheet))e.preventDefault()})
   // Only take over a clear leftward drag. Otherwise the browser handles it.
   sheet.addEventListener('touchstart',event=>{
     clear()
     if(!currentBack(sheet)||event.touches.length!==1||reserved(event.target,sheet))return
     const t=event.touches[0],rect=sheet.getBoundingClientRect()
     if(t.clientX<rect.left||t.clientX>rect.right||t.clientY<rect.top||t.clientY>rect.bottom)return
     start={x:t.clientX,y:t.clientY,id:t.identifier}
   },{passive:true})
   sheet.addEventListener('touchmove',event=>{
     if(!start)return
     const t=event.touches[0]
     if(event.touches.length!==1||t.identifier!==start.id||t.clientX>start.x+12||
       Math.abs(t.clientY-start.y)>Math.max(10,Math.abs(t.clientX-start.x)*.67))return clear()
     if(start.x-t.clientX>9&&start.x-t.clientX>Math.abs(t.clientY-start.y)*1.7&&event.cancelable)event.preventDefault()
   },{passive:false})
   sheet.addEventListener('touchcancel',clear)
   sheet.addEventListener('touchend',event=>{
     const origin=start
     clear()
     if(!origin||event.touches.length||!sheet.open)return
     const t=event.changedTouches[0]
     if(!t||t.identifier!==origin.id)return
     const dx=origin.x-t.clientX
     if(dx>=Math.max(48,Math.min(84,sheet.clientWidth*.17))&&dx>Math.abs(t.clientY-origin.y)*1.7&&back(sheet))event.preventDefault()
   },{passive:false})
 }
}
