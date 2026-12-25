import {animatedNote} from './animated-note.mjs'
import {download} from './photo.mjs'
const el=(tag,cls,text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n}
const clock=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'–:––'
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
export function voiceNotes(identity,reader){
 const players=new Map()
 const observer=window.IntersectionObserver&&new IntersectionObserver(events=>{
   for(const e of events)if(e.isIntersecting){observer.unobserve(e.target);void e.target.prime()}
 },{rootMargin:'120px'})
 function remove(s){
   observer?.unobserve(s.row)
   s.stopProgress?.();s.closeVisual?.();s.audio.pause()
   s.audio.removeAttribute('src')
   if(s.url)URL.revokeObjectURL(s.url)
   players.delete(s.id)
 }
 function draw(m){
   const existing=players.get(m.id)
   if(existing)return existing.row
   const row=el('section','voiceNote'),note=m.note
   const audio=new Audio()
   audio.preload='metadata'
   const state={id:m.id,audio,row,waiting:null,url:null}
   players.set(m.id,state)
   const line=el('div','voiceControls'),toggle=el('button','notePlay')
   const seek=el('input','noteSeek'),time=el('span','noteTime','–:––')
   const source=note.engine==='Mac personal speech'?'My Voice · '+(note.voiceName||'Owner'):note.engine+' · '+note.voice
   const caption=el('div','voiceSource',note.engine==='THVN'?'Voice note':source)
   const appendAction=(link,extraClass='')=>{
     const group=el('span','voiceActionGroup'+extraClass),separator=el('span','voiceSeparator',' - ')
     separator.setAttribute('aria-hidden','true')
     group.append(separator,link);caption.append(group)
   }
   const transcript=el('p','spokenText',note.transcript||m.body)
   transcript.id='transcript-'+m.id;transcript.hidden=true
   const words=el('button','showTranscript')
   words.type='button'
   words.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#subtitles"/></svg>'
   words.setAttribute('aria-controls',transcript.id)
   const show=opened=>{
     words.setAttribute('aria-label',opened?'Hide transcript':'Show transcript')
     words.title=opened?'Hide transcript':'Show transcript'
     words.setAttribute('aria-expanded',String(opened))
     transcript.hidden=!opened
   }
   show(false)
   words.onclick=()=>show(transcript.hidden)
   toggle.type='button'
   seek.type='range';seek.min='0';seek.max='1';seek.step='0.01';seek.value='0';seek.disabled=true;seek.setAttribute('aria-label','Voice note position')
   const paint=()=>{
     const playing=!audio.paused&&!audio.ended
     toggle.setAttribute('aria-label',(playing?'Pause':'Play')+' voice note')
     toggle.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#'+(playing?'pause':'play')+'"/></svg>'
   }
   // Drive the scrubber and canvas from one sample of the actual media clock.
   // Native timeupdate can be a quarter-second apart even during smooth playback.
   let frame=0,disposed=false
   // A fully buffered local recording can play while the browser repeats
   // a media timestamp. Interpolate only between actual playing samples.
   let running=false,sample=-1,sampledAt=0
   const position=()=>{
     const t=audio.currentTime||0,now=performance.now()
     if(!running||audio.paused||audio.ended||audio.seeking||audio.readyState<3||audio.playbackRate<=0){
       sample=-1
       return t
     }
     if(t!==sample){sample=t;sampledAt=now;return t}
     const buffered=audio.buffered
     for(let i=0;i<buffered.length;i++){
       if(buffered.start(i)<=t&&t<buffered.end(i))return Math.min(buffered.end(i),t+(now-sampledAt)*audio.playbackRate/1000)
     }
     return t
   }
   const sync=()=>{
     if(disposed)return
     const t=position(),duration=audio.duration
     state.drawProgress?.(t)
     if(!Number.isFinite(duration)||duration<=0)return
     if(seek.disabled)seek.disabled=false
     if(seek.max!==String(duration))seek.max=String(duration)
     if(Math.abs(seek.valueAsNumber-t)>=.005)seek.value=String(t)
     const spoken=clock(t)+' of '+clock(duration),label=clock(audio.paused&&(!t||audio.ended)?duration:t)
     if(seek.getAttribute('aria-valuetext')!==spoken)seek.setAttribute('aria-valuetext',spoken)
     if(time.textContent!==label)time.textContent=label
   }
   const tick=()=>{
     frame=0
     sync()
     if(!disposed&&running&&!audio.paused&&!audio.ended)frame=requestAnimationFrame(tick)
   }
   const update=event=>{
     const type=event.type
     if(type==='playing')running=true
     if(['waiting','pause','ended','emptied','seeking'].includes(type))running=false
     if(type==='seeked'&&!audio.paused&&audio.readyState>=3)running=true
     sample=-1
     cancelAnimationFrame(frame)
     tick()
   }
   state.stopProgress=()=>{disposed=true;cancelAnimationFrame(frame)}
   const fallback=()=>{
     if(!state.url||!players.has(m.id))return
     const link=el('a','','Open audio file')
     link.href=state.url;link.download=note.engine==='THVN'?'recording':'voice-'+note.voice+state.ext
     line.hidden=true
     caption.before(words)
     if(state.noteFile)appendAction(link,' voiceFallback')
     else caption.replaceChildren(link)
     paint()
   }
   seek.oninput=()=>{if(Number.isFinite(audio.duration)){audio.currentTime=Number(seek.value);sync()}}
   for(const event of ['loadedmetadata','durationchange','playing','play','pause','ended','seeking','seeked','waiting','emptied','ratechange'])audio.addEventListener(event,update)
   audio.addEventListener('timeupdate',()=>{if(!frame)sync()})
   for(const event of ['play','pause','ended'])audio.addEventListener(event,paint)
   audio.addEventListener('error',fallback)
   row.prime=async()=>{
     if(state.url)return true
     if(state.waiting)return state.waiting
     const device=identity()
     const loading=(async()=>{
       try{
         const bytes=await download(device,reader(m.device),m.id,1,'pc','note')
         if(bytes.byteLength!==note.size||await sha(bytes)!==note.sha256)throw Error('Voice verification failed.')
         if(identity()!==device||players.get(m.id)!==state)return false
         const wav=String.fromCharCode(...bytes.slice(0,4))==='RIFF'
         state.ext=wav?'.wav':'.m4a'
         if(note.engine==='THVN'){
           if(!await animatedNote({bytes,projectBytes:note.projectBytes,audio,row,state,transcript,words,toggle}))return false
           if(players.get(m.id)!==state||identity()!==device){state.closeVisual?.();return false}
         }else state.url=URL.createObjectURL(new Blob([bytes],{type:wav?'audio/wav':'audio/mp4'}))
         audio.src=state.url;audio.load()
         const downloadFile=el('a','','Save')
         downloadFile.href=state.noteFile||state.url;downloadFile.download=state.noteFile?'voice-note.thvn':'voice-'+note.voice+state.ext
         if(state.noteFile){
           caption.classList.add('voiceActions')
           caption.replaceChildren(el('span','voiceOriginal','Original'))
           appendAction(downloadFile)
           if(state.exportLink)appendAction(state.exportLink)
         }else caption.replaceChildren(source+'  ',downloadFile)
         return true
       }catch{
         caption.textContent='Audio unavailable · tap to retry'
         return false
       }
     })()
     state.waiting=loading
     try{return await loading}finally{state.waiting=null}
   }
   toggle.onclick=async()=>{
     if(!audio.paused){audio.pause();return}
     if(!state.url&&!await row.prime())return
     for(const other of players.values())if(other!==state&&!other.audio.paused)other.audio.pause()
     if(audio.ended)audio.currentTime=0
     try{await audio.play()}catch(error){
       if(error.name==='NotAllowedError')caption.textContent='Tap play to listen'
       else fallback()
     }
   }
   paint()
   line.append(toggle,seek,time,words);row.append(line,caption,transcript)
   if(observer)observer.observe(row)
   else void row.prime()
   return row
 }
 return {draw,trim(){for(const item of players.values())if(!item.row.isConnected&&item.audio.paused)remove(item)},
   reset(){observer?.disconnect();for(const s of players.values())remove(s)}}
}
