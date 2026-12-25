import {showPanel} from './panels.mjs'
import {documents} from './documents.mjs'
import {voiceNotes} from './audio-notes.mjs'
import {unpack} from './voice-format.mjs'
import {download} from './photo.mjs'
import {unpackPhotos} from './keys.mjs'
import {digest} from './render-codec.mjs'
const $=id=>document.getElementById(id)
const el=(tag,cls,text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node}
const icon=id=>{const i=el('span','outIcon');i.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#'+id+'"/></svg>';return i}
const date=at=>new Date(at).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
export function gallery({device,reader,rows,picture,files,zoom,jump,allowed,notice}){
 const box=$('outputGallery'),grid=$('outputGrid'),detail=$('outputDetail'),body=$('outputBody')
 const notes=voiceNotes(device,reader)
 let generation=0,seq=0,key='',pending=[],running=0,observer
 const thumbnails=new Map(),sources=new Map(),urls=new Set()
 function clearViewer(){seq++;notes.reset();body.replaceChildren()}
 function clear(){
   generation++;clearViewer();observer?.disconnect();pending=[];key=''
   grid.replaceChildren();for(const url of urls)URL.revokeObjectURL(url)
   thumbnails.clear();sources.clear();urls.clear()
 }
 const keep=blob=>{const u=URL.createObjectURL(blob);urls.add(u);return u}
 async function asset(obj){
   const {m,type,index}=obj,who=device(),current=generation
   if(type==='mac')return picture(m)
   const cacheKey=m.id+'/'+type
   if(!sources.has(cacheKey)){
     const promise=(async()=>{
       const note=type==='note',count=m.photo?.count||1
       const bytes=await download(who,reader(m.device),m.id,count,m.author==='you'?'phone':'pc',note?'note':undefined)
       if(current!==generation||device()!==who)throw Error()
       if(note){
         if(bytes.byteLength!==m.note.size||await digest(bytes)!==m.note.sha256)throw Error()
         const {visual,m:meta}=await unpack(new Blob([bytes.slice(0,m.note.projectBytes||bytes.byteLength)]))
         if(current!==generation)throw Error()
         return [{blob:visual,label:meta.cues?.map(c=>c.text).join(' ')||meta.title}]
       }
       return unpackPhotos(bytes,count).map(x=>({blob:new Blob([x],{type:'image/jpeg'})}))
     })()
     sources.set(cacheKey,promise)
     void promise.finally(()=>{if(sources.get(cacheKey)===promise)sources.delete(cacheKey)}).catch(()=>{})
   }
   return (await sources.get(cacheKey))[index]
 }
 async function thumbnail({obj,target,rev}){
   if(rev!==generation||!target.isConnected)return
   let result=thumbnails.get(obj.id)
   if(!result){
     const file=await asset(obj)
     if(rev!==generation||!file)return
     if(obj.type==='mac')result={url:file}
     else{
       if(!file.blob)return
       const video=file.blob.type.startsWith('video/'),node=video?document.createElement('video'):new Image()
       const url=URL.createObjectURL(file.blob)
       try{
         if(video){node.muted=true;node.playsInline=true;node.preload='auto'}
         await new Promise((ok,no)=>{
           const timeout=setTimeout(no,12500)
           node.addEventListener(video?'loadeddata':'load',()=>{clearTimeout(timeout);ok()},{once:true})
           node.onerror=()=>{clearTimeout(timeout);no()};node.src=url
         })
         if(rev!==generation)return
         const w=node.videoWidth||node.naturalWidth,h=node.videoHeight||node.naturalHeight
         const size=Math.min(w,h),tile=document.createElement('canvas')
         tile.width=tile.height=288
         tile.getContext('2d').drawImage(node,(w-size)/2,(h-size)/2,size,size,0,0,288,288)
         const small=await new Promise(ok=>tile.toBlob(ok,'image/jpeg',.84))
         if(rev!==generation||!small)return
         result={url:keep(small),label:file.label}
       }finally{URL.revokeObjectURL(url);node.removeAttribute('src')}
     }
     thumbnails.set(obj.id,result)
   }
   if(!target.isConnected||rev!==generation)return
   const image=el('img','outImage');image.alt='';image.src=result.url;target.prepend(image)
   if(result.label)target.setAttribute('aria-label',target.getAttribute('aria-label')+' · '+result.label.slice(0,120))
 }
 function pump(){
   while(pending.length&&running<3){
     const entry=pending.shift()
     if(!entry.target.isConnected||!entry.target.inView)continue
     running++
     void thumbnail(entry).catch(()=>{}).finally(()=>{running--;pump()})
   }
 }
 async function open(obj,target){
   const {m,type,index,title}=obj
   if(type==='file'){await files.open(m,obj.file,target);return}
   clearViewer()
   const turn=seq
   $('outputLabel').textContent=type==='note'?'Voice note':'Picture'
   showPanel(detail,box);body.scrollTop=0
   if(type==='note'){body.append(notes.draw(m))}
   else{
     const waiting=el('p','outWait','Opening original…');body.append(waiting)
     try{
       const value=await asset(obj)
       if(turn!==seq||!detail.open)return
       const src=type==='mac'?value:keep(value.blob)
       const img=el('img','outFull');img.src=src;img.alt=title
       const larger=el('button','outZoom');larger.type='button';larger.append(img);larger.onclick=()=>zoom(src)
       const save=el('a','outSave',type==='mac'?'Save PNG':'Save image')
       save.href=src;save.download=(type==='mac'?'ming-':'photo-')+m.id.slice(0,8)+'-'+(index+1)+(type==='mac'?'.png':'.jpg')
       waiting.replaceWith(larger,save)
     }catch{if(turn===seq)waiting.textContent='Unable to open this image. Reopen it when connected.'}
   }
   if(turn!==seq)return
   if(title&&title!=='Voice note'&&title!=='Photo')body.append(el('p','outCaption',title))
   const footer=el('div','outFooter'),chat=el('button','outJump','Show in Chat')
   chat.type='button';chat.onclick=()=>{detail.close();box.close();jump(m)}
   footer.append(el('time','',date(m.at)),chat);body.append(footer)
 }
 function collect(){
   const results=[]
   for(const m of rows().slice().reverse()){
     if(m.queued||m.kind)continue
     const add=(type,index,title,file)=>results.push({type,m,index,title,file,id:m.id+'/'+type+'/'+index})
     if(m.localPicture&&m.status==='answered'&&m.opened?.result)add('mac',0,m.opened.result.body)
     if(m.photo)for(let n=0;n<(m.photo.count||1);n++)add('photo',n,m.body)
     if(m.note&&['THVN','Supertonic 3','Mac personal speech'].includes(m.note.engine))add('note',0,m.body)
     for(const [i,f] of (documents(m)||[]).entries())add('file',i,f.title,f)
   }
   return results
 }
 function refresh(){
   if(!box.open)return
   const results=collect(),sig=results.map(x=>x.id).join(' ')
   $('galleryCount').textContent=String(results.length)
   if(sig===key&&grid.childElementCount)return
   key=sig
   const top=grid.scrollTop
   observer?.disconnect();pending=[]
   if(window.IntersectionObserver)observer=new IntersectionObserver(entries=>{
     for(const e of entries){
       const target=e.target;target.inView=e.isIntersecting
       if(e.isIntersecting&&!target.started){
         target.started=true;observer.unobserve(target)
         pending.push({target,obj:target.record,rev:generation})
       }
     }
     pump()
   },{root:grid,rootMargin:'180px'})
   const content=document.createDocumentFragment()
   if(!results.length)content.append(el('p','emptyOutputs','Pictures, voice notes and files from Chat will appear here.'))
   let dateKey=''
   for(const obj of results){
     const {type,m,title}=obj
     const month=new Date(m.at).toLocaleDateString([],{month:'long',year:'numeric'})
     if(dateKey!==month){dateKey=month;content.append(el('h3','outMonth',month))}
     const b=el('button','outTile '+type)
     b.type='button';b.record=obj;b.dataset.output=obj.id
     b.setAttribute('aria-label',(type==='file'?'Document':type==='note'?'Voice note':'Picture')+' · '+date(m.at)+' · '+(title||'').slice(0,120))
     b.append(icon(type==='file'?'file-html':type==='note'?'waveform':'image-square'))
     if(type==='file'||type==='note')b.append(el('span','outText',title||'Voice note'))
     if(type==='note')b.append(icon('play'))
     if(type==='file')b.append(el('small','outType','HTML'))
     b.onclick=()=>void open(obj,b)
     content.append(b)
     if(type!=='file'&&(type!=='note'||m.note.engine==='THVN')){
       if(observer)observer.observe(b)
       else {b.inView=true;pending.push({target:b,obj,rev:generation})}
     }
   }
   grid.replaceChildren(content);grid.scrollTop=top;pump()
 }
 $('outputs').onclick=()=>{if(!allowed()){notice('Finish dictating first.');return}box.showModal();refresh()}
 detail.addEventListener('close',()=>{if(!detail.open)clearViewer()})
 box.addEventListener('close',()=>{if(!box.open)clear()})
 return {refresh,reset(){if(detail.open)detail.close();if(box.open)box.close();clear()}}
}
