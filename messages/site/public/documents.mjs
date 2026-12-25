import {showPanel} from './panels.mjs'
import {mediaCache,rememberMedia} from './store.mjs'
import {digest} from './render-codec.mjs'
const $=id=>document.getElementById(id)
const text=new TextDecoder('utf-8',{fatal:true})
const tag='th-documents/1\n'
const el=(name,cls,body='')=>{const node=document.createElement(name);node.className=cls;node.textContent=body;return node}
const icon=name=>{const node=el('span','documentIcon');node.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>';return node}
export function documents(m){
 if(m.author==='you'||typeof m.detail!=='string'||!m.detail.startsWith(tag))return
 try{
   const docs=JSON.parse(m.detail.slice(tag.length))
   if(Array.isArray(docs)&&docs.length&&docs.length<=4&&docs.every(f=>
    typeof f.id==='string'&&/^[\w-]{43}$/.test(f.id)&&typeof f.name==='string'&&/^[a-z0-9 _.-]{1,110}\.html?$/i.test(f.name)&&
    typeof f.title==='string'&&f.title.trim()&&f.title.length<=110&&Number.isInteger(f.bytes)&&f.bytes>0&&f.bytes<=3100000&&
    typeof f.sha256==='string'&&/^[a-f0-9]{64}$/.test(f.sha256)))return docs
 }catch{}
}
export function documentReader({identity,reader,notice}){
 const panel=$('documentReader'),stage=$('documentSpace'),save=$('documentSave'),status=$('documentState'),retry=$('documentRetry')
 let current=0,url,channel,timeout,abort,waiting,focus
 function cleanup(){
   current++;clearTimeout(timeout);abort?.abort();abort=null;channel?.close();channel=null
   if(waiting)window.removeEventListener('message',waiting)
   waiting=null
   stage.replaceChildren()
   if(url)URL.revokeObjectURL(url)
   save.removeAttribute('href');save.hidden=true;url=null
 }
 panel.querySelector('.close').addEventListener('click',cleanup)
 panel.addEventListener('close',()=>{
   if(panel.open)return
   cleanup();focus?.focus({preventScroll:true});focus=null
 })
 async function read(owner,m,f,signal){
   const key=reader(m.device)
   if(!key)throw Error('This document belongs to another device.')
   const decode=async bytes=>{
     const clear=await key.photoOpen(bytes,f.id,'pc','document')
     if(clear.length!==f.bytes||await digest(clear)!==f.sha256)throw Error('The document did not match its message.')
     return clear
   }
   const index='report/'+f.id
   const local=await mediaCache(owner.code,index).catch(()=>null)
   if(local)try{return await decode(local)}catch{}
   const response=await fetch('/v1/document',{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
     headers:{'Content-Type':'application/json','x-th-key':owner.token},signal,
     body:JSON.stringify({device:owner.code,id:f.id,message:m.id})})
   if(!response.ok||Number(response.headers.get('content-length'))>3100028)throw Error('Document unavailable.')
   const box=await response.arrayBuffer(),bytes=await decode(box)
   void rememberMedia(owner.code,index,box).catch(()=>{})
   return bytes
 }
 async function open(m,f,target){
   const owner=identity()
   if(!owner)return
   cleanup()
   const version=current
   focus=target
   $('documentTitle').textContent=f.title
   retry.hidden=true;retry.onclick=()=>open(m,f,target)
   status.hidden=false;status.textContent='Opening document…'
   if(!panel.open)showPanel(panel,target?.closest('dialog'))
   abort=new AbortController()
   const live=()=>owner===identity()&&current===version&&panel.open
   const failed=()=>{
     if(!live())return
     clearTimeout(timeout);status.hidden=false;retry.hidden=false
     status.textContent='The document could not open.'
     stage.replaceChildren()
   }
   try{
     const bytes=await read(owner,m,f,AbortSignal.any([abort.signal,AbortSignal.timeout(28000)]))
     if(!live())return
     const html=text.decode(bytes)
     url=URL.createObjectURL(new Blob([bytes],{type:'text/html;charset=utf-8'}))
     save.href=url;save.download=f.name;save.hidden=false
     const file=new File([bytes],f.name,{type:'text/html'})
     save.onclick=async event=>{
       if(!navigator.canShare?.({files:[file]}))return
       event.preventDefault()
       try{await navigator.share({files:[file],title:f.title})}catch(err){if(err.name!=='AbortError'){save.onclick=null;notice('Tap Save again to download the HTML file.')}}
     }
     const frame=document.createElement('iframe')
     frame.title=f.title
     frame.setAttribute('sandbox','allow-scripts')
     frame.setAttribute('referrerpolicy','no-referrer')
     frame.src='/v1/document-frame'
     waiting=e=>{
       if(!live()||e.source!==frame.contentWindow||e.origin!=='null'||e.data!=='th-viewer-ready'||e.ports.length!==1)return
       window.removeEventListener('message',waiting);waiting=null
       channel=e.ports[0]
       channel.onmessage=event=>{
         if(event.data==='opened'&&live()){
           clearTimeout(timeout)
           status.hidden=true
           frame.classList.add('opened')
           channel.close()
         }
       }
       // Only this one file crosses the port. No parent credentials or APIs.
       channel.postMessage(html)
     }
     window.addEventListener('message',waiting)
     stage.append(frame)
     timeout=setTimeout(failed,18000)
   }catch{failed()}
 }
 function links(m,list){
   const group=el('div','documentList')
   for(const f of list){
     const b=el('button','openDocument')
     b.type='button';b.onclick=()=>void open(m,f,b)
     const copy=el('span','docName')
     copy.append(el('strong','',f.title),el('small','','HTML · '+Math.ceil(f.bytes/1024)+' KB'))
     b.append(icon('file-html'),copy,icon('arrow-right'))
     group.append(b)
   }
   return group
 }
 return {links,open,reset:()=>{if(panel.open)panel.close();cleanup()}}
}
