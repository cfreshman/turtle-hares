import {unpack} from './voice-format.mjs'
import {paint,paintBars,paintCursor,activeCue} from './voice-paint.mjs'
const loaded=(node,ev)=>new Promise((resolve,reject)=>{
 node.addEventListener(ev,resolve,{once:true})
 node.addEventListener('error',()=>reject(Error('Could not decode this background.')),{once:true})
})
function elink(file,href){
 const a=document.createElement('a')
 a.className='exportMovie';a.textContent='MP4';a.setAttribute('aria-label','Export MP4');a.href=href;a.download=file.name
 a.onclick=event=>{
   event.stopPropagation()
   if(navigator.canShare?.({files:[file]})){
     event.preventDefault()
     navigator.share({files:[file]}).catch(error=>{
       if(error.name!=='AbortError'){a.onclick=null;a.title='Download MP4'}
     })
   }
 }
 return a
}
export async function animatedNote({bytes,projectBytes=bytes.byteLength,audio,row,state,transcript,words,toggle}){
 if(!Number.isSafeInteger(projectBytes)||projectBytes<12||projectBytes>bytes.byteLength)throw Error('Invalid voice note size.')
 const file=new Blob([bytes.slice(0,projectBytes)],{type:'application/x-thvn'})
 const {m,audio:recording,visual}=await unpack(file)
 const urls=[]
 const url=blob=>{const u=URL.createObjectURL(blob);urls.push(u);return u}
 let image=null,closed=false
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
 const [w,h]=m.aspect
 const scale=900/Math.max(w,h)
 canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
 canvas.className='voiceFrame'
 // Repaint a still and its type only on a caption change. Between cues
 // copy the played and unplayed strips and draw the current playhead.
 let strips,lastCue
 function renderStill(t,cue){
   const {width,height}=canvas,d=Math.min(width,height)
   const y=Math.floor(height-d*.18),size=height-y
   if(!strips||lastCue!==cue){
     lastCue=cue
     paint(ctx,m,t,image,false)
     if(!strips)strips=[0,1].map(()=>{
       const strip=document.createElement('canvas')
       strip.width=width;strip.height=size
       return strip.getContext('2d')
     })
     strips.forEach((layer,i)=>{
       layer.clearRect(0,0,width,size)
       layer.drawImage(canvas,0,y,width,size,0,0,width,size)
       layer.save();layer.translate(0,-y)
       paintBars(layer,m,i,width,height)
       layer.restore()
     })
   }
   const x=Math.round(d*.055+(width-d*.11)*Math.max(0,Math.min(1,t/m.seconds)))
   ctx.clearRect(0,y,width,size)
   if(x>0)ctx.drawImage(strips[1].canvas,0,0,x,size,0,y,x,size)
   if(x<width)ctx.drawImage(strips[0].canvas,x,0,width-x,size,x,y,width-x,size)
   paintCursor(ctx,m,t)
 }
 const render=(t=audio.currentTime||0)=>{
   if(closed)return
   if(image?.videoWidth&&Number.isFinite(image.duration)&&image.duration>0&&Math.abs(image.currentTime-t%image.duration)>.12)image.currentTime=t%image.duration
   const cue=activeCue(m.cues,t)
   if(!image?.play&&!audio.paused)renderStill(t,cue)
   else{strips=null;paint(ctx,m,t,image)}
   const label=cue?.text||m.title||'Voice note'
   if(canvas.getAttribute('aria-label')!==label)canvas.setAttribute('aria-label',label)
 }
 // Reparent the complete player so audio, captions and the playhead have one
 // clock. Keep its inline space during rotation and incoming messages.
 let viewer,space,player
 const restore=()=>{
   if(!viewer)return
   const dialog=viewer
   viewer=null
   if(space?.parentNode)space.replaceWith(...player.childNodes)
   player=null
   space=null
   canvas.setAttribute('aria-expanded','false')
   dialog.remove()
   if(!closed&&canvas.isConnected)canvas.focus({preventScroll:true})
 }
 const zoom=event=>{
   event.stopPropagation()
   if(viewer){viewer.close();restore();return}
   if(closed||!canvas.isConnected)return
   space=document.createElement('div')
   space.className='voiceFrameSpace'
   space.style.height=row.getBoundingClientRect().height+'px'
   player=document.createElement('section')
   player.className='voiceNote animatedNote'
   player.append(...row.childNodes)
   row.append(space)
   viewer=document.createElement('dialog')
   viewer.className='voiceZoom'
   viewer.setAttribute('aria-label','Full-screen voice note')
   const header=document.createElement('div')
   header.className='voiceHeading'
   const title=document.createElement('strong')
   title.textContent=m.title||'Voice note'
   const leave=document.createElement('button')
   leave.type='button';leave.textContent='Done';leave.onclick=zoom
   header.append(title,leave)
   viewer.addEventListener('close',e=>{if(viewer===e.currentTarget)restore()})
   viewer.addEventListener('click',e=>{if(e.target===viewer)zoom(e)})
   viewer.append(header,player)
   canvas.setAttribute('aria-expanded','true')
   document.body.append(viewer)
   viewer.showModal()
   leave.focus({preventScroll:true})
 }
 const start=()=>{if(image?.play)void image.play().catch(()=>{})}
 const pause=()=>{image?.pause?.()}
 state.closeVisual=()=>{
   closed=true
   if(viewer){viewer.close();restore()}
   strips=null;state.drawProgress=null;image?.pause?.()
   audio.removeEventListener('play',start);audio.removeEventListener('pause',pause)
   for(const p of urls)URL.revokeObjectURL(p)
   canvas.remove()
 }
 try{
   if(visual){
     const video=visual.type.startsWith('video/')
     const media=video?document.createElement('video'):new Image()
     if(video){media.playsInline=true;media.loop=true;media.muted=true;media.preload='auto'}
     const ready=loaded(media,video?'loadeddata':'load')
     media.src=url(visual)
     await ready
     if(closed)return false
     image=media
     if(video)media.onseeked=()=>{if(audio.paused)render()}
   }
   if(closed)return false
   row.classList.add('animatedNote')
   const src=url(recording)
   state.noteFile=url(file)
   if(projectBytes<bytes.byteLength){
     const movie=new File([bytes.slice(projectBytes)],'voice-note.mp4',{type:'video/mp4'})
     state.mp4=url(movie)
     state.exportLink=elink(movie,state.mp4)
   }
   canvas.onclick=zoom
   canvas.tabIndex=0
   canvas.setAttribute('role','button')
   canvas.setAttribute('aria-expanded','false')
   canvas.setAttribute('aria-haspopup','dialog')
   canvas.title='Tap to expand or return'
   canvas.onkeydown=event=>{
     if(!event.repeat&&['Enter',' '].includes(event.key)){event.preventDefault();zoom(event)}
   }
   row.prepend(canvas)
   transcript.textContent=m.cues.map(c=>c.text).join(' ')||m.title||''
   words.hidden=!transcript.textContent
   audio.addEventListener('play',start);audio.addEventListener('pause',pause)
   state.drawProgress=render
   render();state.url=src
   return true
 }catch(error){state.closeVisual();throw error}
}
