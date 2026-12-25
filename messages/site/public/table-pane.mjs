import {tableSnapshot,tableQuery,tableBounds,tableCamera,cameraOrigin,screenToWorld,zoomCamera,itemAttachment,regionAttachment,tableBackground,tableGrid} from './table-data.mjs'
// Real read-only viewer component. The owning workspace supplies the authorized
// snapshot, media resolver, camera storage, and existing composer callback.
// This module neither creates network routes nor sends messages.
const ns='http://www.w3.org/2000/svg'
function icon(path){const s=document.createElementNS(ns,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');const p=document.createElementNS(ns,'path');p.setAttribute('d',path);p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.8');p.setAttribute('stroke-linejoin','round');p.setAttribute('stroke-linecap','round');s.append(p);return s}
const paths={close:'M6 6l12 12M18 6L6 18',search:'M15.5 15.5l5 5 M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13',select:'M9 4H4v5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M10.5 4h3 M20 10.5v3 M13.5 20h-3 M4 13.5v-3',home:'M3 10l9-7 9 7 M6 9v11h4v-6h4v6h4V9'}
const el=(tag,cls='',label='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=label;return n}
const button=(label,cls,action,name)=>{const n=el('button',cls,name?'':label);n.type='button';n.setAttribute('aria-label',label);if(name)n.append(icon(paths[name]));n.onclick=action;return n}
const safeImage=url=>typeof url==='string'&&(url.startsWith('blob:')||/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(url))
const tint=n=>n.color||(n.kind==='note'?'#fff0b1':n.kind==='document'?'#fff':'#f7f5eb')
export function createTablePane({host,readSnapshot,loadCamera,saveCamera,onAttach,resolveImage=async()=>null,notice=()=>{},onOpenTable=()=>{},onBackToDirectory=null}){
 let data=null,cam=null,mode='table',region=null,selecting=false,gesture=null,selected=null,disposed=false,generation=0,dragSave,touched=false
 const pointers=new Map(),root=el('section','workTable'),viewport=el('div','tableViewport'),world=el('div','tableWorld'),rect=el('div','tableSelection')
 rect.hidden=true;viewport.append(world,rect)
 const top=el('div','tableFloatTop'),search=button('Search table','tableSearchPill',openSearch,'search');search.append(el('span','','Search table'))
 const select=button('Select region','tableRound',()=>{selecting=!selecting;region=null;drawSelection();state()},'select')
 top.append(search);if(typeof onAttach==='function')top.append(select);viewport.append(top)
 const tableHeading=el('div','tableHeading');if(onBackToDirectory){tableHeading.append(button('‹ Tables','tableBack',onBackToDirectory),el('strong','tableHeadingName'));root.append(tableHeading)}
 const nav=el('div','tableNavigation'),zoom=el('div','tableZoom'),scaleText=el('span')
 zoom.append(button('−','',()=>zoomAt(.8)),scaleText,button('+','',()=>zoomAt(1.25)))
 nav.append(zoom,button('Return home','tableRound',()=>{cam=cameraOrigin(viewport.clientWidth);region=null;selecting=false;redraw();commit()},'home'))
 viewport.append(nav)
 const tray=el('div','tableSelectTray'),count=el('span'),actions=el('div')
 actions.append(button('Attach selection','tablePrimary',()=>{if(data&&region)attach(regionAttachment(data.id,region))}),button('Attach snip','',snip),button('×','tableClear',()=>{region=null;selecting=false;drawSelection();state()}))
 tray.append(count,actions);tray.hidden=true;viewport.append(tray)
 const status=el('p','tableStatus');status.setAttribute('aria-live','polite');viewport.append(status)
 const finder=el('section','tableFind'),findbar=el('div','tableFindBar'),field=el('input');field.type='search';field.placeholder='Search table';field.setAttribute('aria-label','Search table')
 const searchField=el('label','tableSearchPill');searchField.append(icon(paths.search),field);findbar.append(searchField,button('Close search','tableRound',back,'close'));finder.append(findbar)
 const caption=el('p','tableFindCaption'),results=el('div','tableResults');finder.append(caption,results);field.oninput=drawResults
 const display=el('section','tableDisplay'),paper=el('article','tablePaper'),title=el('h2'),picture=el('figure'),body=el('div','tableFullText'),credit=el('p','tableCredit'),bottom=el('div','tableDisplayActions')
 paper.append(title,picture,body,credit);if(typeof onAttach==='function')bottom.append(button('Attach to chat','',()=>{if(data&&selected)attach(itemAttachment(data.id,selected))}));bottom.append(button('Close item','tableRound',back,'close'));display.append(paper,bottom)
 root.append(viewport,finder,display);host.append(root);finder.hidden=true;display.hidden=true
 function changeView(next){mode=next;viewport.hidden=next!=='table';finder.hidden=next!=='search';display.hidden=next!=='display'}
 function state(){select.setAttribute('aria-pressed',String(selecting));viewport.toggleAttribute('data-selecting',selecting);nav.hidden=!!region;status.textContent=selecting?'Drag to surround items':!data?'Loading table.':data.items.length?'':'The table is empty.'}
 function redraw(){if(!cam||!viewport.clientWidth)return;const s=cam.scale,tx=viewport.clientWidth/2-cam.x*s,ty=viewport.clientHeight/2-cam.y*s;world.style.transform='translate('+tx+'px,'+ty+'px) scale('+s+')';viewport.style.backgroundSize=(18*s)+'px '+(18*s)+'px';viewport.style.backgroundPosition=tx+'px '+ty+'px';world.classList.toggle('far',s<.55);scaleText.textContent=Math.round(s*100)+'%';drawSelection();state()}
 function commit(){if(!cam||!data)return;touched=true;Promise.resolve(saveCamera?.(data.id,{...cam})).catch(()=>{})}
 function scheduleSave(){clearTimeout(dragSave);dragSave=setTimeout(commit,150)}
 function drawSelection(){rect.hidden=!region;tray.hidden=!region;if(!region||!cam)return;const s=cam.scale;rect.style.left=viewport.clientWidth/2+(region.x1-cam.x)*s+'px';rect.style.top=viewport.clientHeight/2+(region.y1-cam.y)*s+'px';rect.style.width=(region.x2-region.x1)*s+'px';rect.style.height=(region.y2-region.y1)*s+'px';const n=tableQuery(data?.items||[],{bounds:region}).length;count.textContent=n+' '+(n===1?'item':'items')+' in selection'}
 async function populateImage(container,n){container.replaceChildren();if(n.kind!=='image'||!n.asset)return;const url=await resolveImage(n).catch(()=>null);if(disposed||!container.isConnected)return;if(!safeImage(url)){container.textContent='Image unavailable';return}const img=el('img');img.alt=n.title;img.src=url;container.append(img)}
 function renderItems(){if(!data)return;world.replaceChildren();for(const n of tableQuery(data.items)){
   const card=el('button','tableObject '+n.kind);card.type='button';card.dataset.item=n.id;card.setAttribute('aria-label','Read '+n.title)
   Object.assign(card.style,{left:n.x+'px',top:n.y+'px',width:n.width+'px',height:n.height+'px',zIndex:String(Math.round(n.z)),background:tint(n)})
   if(n.kind==='image'){const preview=el('figure');card.append(preview);void populateImage(preview,n)}
   card.append(el('small','tableKind',n.kind),el('b','',n.title),el('span','tablePreview',n.body),el('small','tableAuthor',n.author))
   card.onclick=e=>{if(e.detail===0)openItem(n.id)};world.append(card)
 }redraw()}
 function back(){++generation;if(mode==='search')field.blur();changeView('table');redraw()}
 function openItem(id){const n=data?.items.find(x=>x.id===id&&!x.archived);if(!n)return;selected=n;changeView('display');display.dataset.kind=n.kind;display.style.background=tint(n);title.textContent=n.title;body.textContent=n.body;credit.textContent=n.author;picture.hidden=n.kind!=='image';picture.replaceChildren();if(!picture.hidden)void populateImage(picture,n)}
 function drawResults(){results.replaceChildren();const q=field.value.trim(),matches=tableQuery(data?.items||[],{search:q});const tables=q?(data?.tables||[]).filter(t=>t.id!==data.id&&(t.name+' '+t.description).toLowerCase().includes(q.toLowerCase())):[];caption.textContent=!data?'Loading table.':q?matches.length?matches.length+' matches':'No matching items':matches.length?'Landmarks':'No landmarks yet';if(tables.length){caption.textContent='Tables and items';results.append(el('p','tableFindCaption','Tables'));for(const t of tables)results.append(button(t.name,'tableResult',()=>onOpenTable(t.id)));if(matches.length)results.append(el('p','tableFindCaption','Items'))}for(const n of matches){const b=button(n.title,'tableResult',()=>{field.blur();changeView('table');cam={x:n.x+n.width/2,y:n.y+n.height/2,scale:Math.max(.85,cam.scale)};redraw();commit()});results.append(b)}}
 function openSearch(){changeView('search');field.value='';drawResults();field.focus()}
 function zoomAt(factor,p={x:viewport.clientWidth/2,y:viewport.clientHeight/2}){if(!cam)return;cam=zoomCamera(cam,viewport.clientWidth,viewport.clientHeight,p,factor);redraw();scheduleSave()}
 function pos(e){const r=viewport.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
 function wp(q){return screenToWorld(cam,viewport.clientWidth,viewport.clientHeight,q)}
 function pinch(){const [a,b]=pointers.values(),c={x:(a.x+b.x)/2,y:(a.y+b.y)/2};gesture={mode:'pinch',camera:{...cam},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),anchor:wp(c),moved:true};if(selecting){selecting=false;region=null}}
 viewport.addEventListener('pointerdown',e=>{
   if(!data||!cam||e.target.closest('.tableFloatTop,.tableNavigation,.tableSelectTray')||e.pointerType==='mouse'&&e.button!==0)return
   const q=pos(e);pointers.set(e.pointerId,q);viewport.setPointerCapture(e.pointerId)
   if(pointers.size===2){pinch();return}if(pointers.size>2)return
   gesture={mode:selecting?'select':'pan',point:q,camera:{...cam},item:e.target.closest('[data-item]')?.dataset.item,moved:false}
 })
 viewport.addEventListener('pointermove',e=>{
   if(!pointers.has(e.pointerId)||!gesture)return;const q=pos(e);pointers.set(e.pointerId,q)
   if(pointers.size>=2){if(gesture.mode!=='pinch')pinch();const [a,b]=pointers.values(),c={x:(a.x+b.x)/2,y:(a.y+b.y)/2},s=Math.max(.12,Math.min(4,gesture.camera.scale*Math.hypot(a.x-b.x,a.y-b.y)/gesture.distance));cam={scale:s,x:gesture.anchor.x-(c.x-viewport.clientWidth/2)/s,y:gesture.anchor.y-(c.y-viewport.clientHeight/2)/s};redraw();scheduleSave();return}
   if(!['pan','select'].includes(gesture.mode))return
   const dx=q.x-gesture.point.x,dy=q.y-gesture.point.y
   if(Math.hypot(dx,dy)>5)gesture.moved=true;if(!gesture.moved)return
   if(gesture.mode==='select'){region=tableBounds(wp(gesture.point),wp(q));drawSelection();return}
   cam={...gesture.camera,x:gesture.camera.x-dx/cam.scale,y:gesture.camera.y-dy/cam.scale};redraw();scheduleSave()
 })
 function end(e){if(!pointers.has(e.pointerId))return;pointers.delete(e.pointerId);if(!gesture)return
   if(pointers.size){if(gesture.mode==='pinch')gesture.mode='done';return}
   const g=gesture;gesture=null
   if(g.mode==='select'){selecting=false;if(!g.moved||e.type==='pointercancel')region=null;redraw();return}
   if(g.moved)commit();else if(e.type!=='pointercancel'&&g.item)openItem(g.item)
 }
 viewport.addEventListener('pointerup',end);viewport.addEventListener('pointercancel',end)
 viewport.addEventListener('wheel',e=>{if(e.target.closest('.tableFloatTop,.tableNavigation,.tableSelectTray'))return;e.preventDefault();zoomAt(Math.exp(-e.deltaY*.002),pos(e))},{passive:false})
 root.addEventListener('keydown',e=>{if(e.key==='Escape'){if(mode!=='table')back();else{selecting=false;region=null;redraw()}}else if(mode==='table'&&e.key==='Home'){e.preventDefault();cam=cameraOrigin(viewport.clientWidth);redraw();commit()}})
 async function attach(value){try{await onAttach(value)}catch{notice('Could not attach this table item.')} }
 async function snip(){
   if(!data||!region)return;const b={...region},items=tableQuery(data.items,{bounds:b}),w=Math.max(1,b.x2-b.x1),h=Math.max(1,b.y2-b.y1),scale=Math.min(2,1600/Math.max(w,h))
   const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const ctx=c.getContext('2d');if(!ctx){notice('Cannot render this view.');return}
   ctx.scale(scale,scale);ctx.translate(-b.x1,-b.y1);ctx.fillStyle=tableBackground(data.metadata?.hue);ctx.fillRect(b.x1,b.y1,w,h)
   for(const n of items){ctx.save();ctx.beginPath();ctx.rect(n.x,n.y,n.width,n.height);ctx.clip();ctx.fillStyle=tint(n);if(n.kind!=='landmark'){ctx.fillRect(n.x,n.y,n.width,n.height);ctx.strokeStyle='#272421';ctx.strokeRect(n.x,n.y,n.width,n.height)}ctx.fillStyle='#201f1b';ctx.font='bold '+(n.kind==='landmark'?30:16)+'px monospace';ctx.fillText(n.title,n.x+9,n.y+23,n.width-18)
     if(n.kind==='image'&&n.asset){try{const url=await resolveImage(n);if(!safeImage(url))throw Error();const im=new Image();im.src=url;await im.decode();const s=Math.min((n.width-18)/im.width,(n.height-36)/im.height);ctx.drawImage(im,n.x+9,n.y+30,im.width*s,im.height*s)}catch{ctx.font='13px monospace';ctx.fillText('Image unavailable',n.x+9,n.y+42,n.width-18)}}
     else{ctx.font='13px monospace';let line='',y=n.y+44;for(const word of n.body.replace(/\s+/g,' ').split(' ')){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>n.width-18){ctx.fillText(line,n.x+9,y,n.width-18);line=word;y+=16;if(y>n.y+n.height-10)break}else line=next}if(y<=n.y+n.height-10)ctx.fillText(line,n.x+9,y,n.width-18)}ctx.restore()
   }
   try{const blob=await new Promise((ok,no)=>c.toBlob(x=>x?ok(x):no(Error('No image')),'image/png'));await attach({kind:'table-snip',blob,source:regionAttachment(data.id,b)})}catch{notice('Unable to render this selection.')}
 }
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>redraw()):null;observer?.observe(viewport)
 async function refresh(){try{const next=tableSnapshot(await readSnapshot());if(disposed)return;const initial=!data||data.id!==next.id;data=next;root.style.setProperty('--table-bg',tableBackground(data.metadata?.hue));root.style.setProperty('--table-grid',tableGrid(data.metadata?.hue));if(onBackToDirectory)tableHeading.querySelector('.tableHeadingName').textContent=data.metadata.name;if(initial){selected=null;region=null;selecting=false;touched=false;changeView('table');cam=cameraOrigin(viewport.clientWidth);const saved=tableCamera(await loadCamera?.(next.id));if(saved&&!touched)cam=saved}renderItems();if(mode==='search')drawResults()}catch{status.textContent='Could not read the table.'}}
 function openRegion(ref){if(!data||ref?.table!==data.id||ref.kind!=='table-region')return false;region=tableBounds({x:ref.bounds.x1,y:ref.bounds.y1},{x:ref.bounds.x2,y:ref.bounds.y2});back();cam={x:(region.x1+region.x2)/2,y:(region.y1+region.y2)/2,scale:Math.max(.12,Math.min(2,(viewport.clientWidth-44)/Math.max(20,region.x2-region.x1),(viewport.clientHeight-44)/Math.max(20,region.y2-region.y1)))};redraw();commit();return true}
 function dispose(){disposed=true;clearTimeout(dragSave);observer?.disconnect();root.remove()}
 return {refresh,openRegion,openItem,dispose}
}
