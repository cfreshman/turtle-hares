import {decode} from './keys.mjs'
import {digest} from './render-codec.mjs'
const $=id=>document.getElementById(id)

// The phone shell owns the pairing. Only the 101 documents and search results
// cross this port, never credentials or general-purpose access to the PC.
export function referenceReader({channel,load,save,enter,send}){
 const box=$('reader101'),tab=$('readerTab'),status=$('readerNotice')
 let frame,port,html,book,edition='1gb',pending,revision='',generation=0,jump,bootTimer
 const visible=()=>!box.hidden
 const notice=text=>{status.hidden=!text;status.textContent=text}
 const stop=()=>{generation++;clearTimeout(pending?.timer);pending=null}
 function close(){
   if(!visible())return
   box.hidden=true;$('thread').removeAttribute('data-reader');tab.setAttribute('aria-pressed','false')
 }
 function reset(){
   stop();close();clearTimeout(bootTimer)
   port?.close();frame?.remove()
   frame=port=html=book=jump=null;edition='1gb';revision='';notice('')
 }
 const post=msg=>port?.postMessage(msg)
 const state=text=>{if(port)post({op:'status',text});else notice(text)}
 function offline(){
   stop()
   if(!book&&port)post({op:'status',text:'PC unavailable'})
   else if(!book)notice('PC unavailable · Tap to retry')
   else if(port)state('Saved copy')
 }
 async function fromReader(event){
   if(event.target!==port||!visible())return
   const m=event.data
   if(m?.op==='refresh'){void refresh();return}
   if(m?.op==='edition'&&['1gb','100gb'].includes(m.edition)){
     if(edition!==m.edition){stop();edition=m.edition;book=null;revision='';jump=null}
     else if(book)post({op:'snapshot',book,text:'Checking…'})
     void refresh();return
   }
   if(m?.op!=='jump'||!Number.isSafeInteger(m.id)||m.edition!==edition||typeof m.query!=='string'||!m.query||m.query.length>140||typeof m.node!=='string'||m.node.length>512)return
   const key=channel(),source=port
   if(!key)return
   try{
     const env=await key.seal({body:'101 Reader',kind:'reader101Request',edition,node:m.node,query:m.query})
     if(source!==port||channel()!==key||edition!==m.edition)return
     jump={id:m.id,reply:env.id}
     await send(env)
   }catch{if(source===port)post({op:'jump',id:m.id,failed:true,edition})}
 }
 window.addEventListener('message',e=>{
   if(!frame||e.source!==frame.contentWindow||e.origin!=='null'||!html||port)return
   if(e.data==='101:boot'&&e.ports[0]){
     e.ports[0].postMessage(html);return
   }
   if(e.data!=='101:ready')return
   clearTimeout(bootTimer)
   const link=new MessageChannel()
   port=link.port1;port.onmessage=fromReader
   frame.contentWindow.postMessage('101:connect','*',[link.port2])
   notice('');frame.hidden=false
   if(book)post({op:'snapshot',book,text:pending?'Checking…':'Up to date'})
 })
 function present(data,cached){
   const {readerApp,...snapshot}=data.result
   if(typeof readerApp!=='string'||!readerApp.includes('101:ready'))throw Error('Reader app not available')
   book=snapshot;revision=data.hash
   if(html===readerApp&&port){
     post({op:'snapshot',book,text:cached?'Saved copy':'Up to date'});return
   }
   if(html===readerApp&&frame)return
   port?.close();frame?.remove();port=null;jump=null
   html=readerApp
   frame=document.createElement('iframe')
   frame.title='101 Reader';frame.id='readerWindow';frame.hidden=true
   frame.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox')
   frame.referrerPolicy='no-referrer';frame.src='/v1/reader-frame'
   clearTimeout(bootTimer)
   bootTimer=setTimeout(()=>{if(!port){frame?.remove();frame=null;html=null;book=null;revision='';notice('Reader unavailable · Tap to retry')}},12000)
   notice('Opening 101…');box.append(frame)
 }
 async function readPackets(packets,key){
   const parts=await Promise.all(packets.map(p=>key.open(p)))
   const first=parts[0]
   if(!first||first.total!==parts.length||parts.some((p,i)=>p.kind!=='reader101'||p.edition!==edition||p.digest!==first.digest||p.reply!==first.reply||p.index!==i||packets[i].from!=='pc'))throw Error('Incomplete edition')
   const zipped=new Blob(parts.map(p=>decode(p.chunk)))
   if(await digest(await zipped.arrayBuffer())!==first.digest)throw Error('Invalid edition')
   const result=await new Response(zipped.stream().pipeThrough(new DecompressionStream('gzip'))).json()
   if(result.edition!==first.edition)throw Error('Mismatched edition')
   return {result,hash:first.digest}
 }

 const cacheKey=()=> 'reader-app-v1/'+edition
 async function refresh(){
   stop()
   const key=channel(),token=generation
   if(!key)return
   const current=()=>channel()===key&&token===generation
   state('Checking…')
   if(!book)try{
     const packets=await load(cacheKey())
     if(packets?.length){
       const data=await readPackets(packets,key)
       if(!current())return
       present(data,true)
     }
   }catch{}
   if(!current())return
   try{
     const env=await key.seal({kind:'reader101Request',body:'101 Reader',edition,digest:revision,includeFrame:true})
     if(!current())return
     pending={id:env.id,packets:[],timer:setTimeout(offline,20500)}
     await send(env)
   }catch{if(current()&&pending)offline()}
 }
 async function receive(item,packet){
   if(jump&&jump.reply===item.reply&&item.edition===edition){
     const {words,nearest,entries,model,unknown,failed}=item
     post({op:'jump',id:jump.id,jump:true,words,nearest,entries,model,unknown,failed,edition});jump=null;return
   }
   const request=pending,key=channel()
   if(!key||!request||item.reply!==request.id||item.edition!==edition)return
   if(item.failed){offline();return}
   if(item.same&&book&&item.digest===revision){stop();if(port)state('Up to date');return}
   if(!Number.isInteger(item.total)||item.total<1||item.total>128||!Number.isInteger(item.index)||item.index<0||item.index>=item.total)return
   request.packets[item.index]=packet
   if(request.packets.filter(Boolean).length!==item.total)return
   try{
     const data=await readPackets(request.packets,key)
     if(request!==pending||key!==channel())return
     present(data,false);stop()
     await save(cacheKey(),request.packets).catch(()=>state('Live only'))
   }catch{if(request===pending)offline()}
 }
 status.onclick=()=>void refresh()
 tab.onclick=()=>{
   if(visible()){post({op:'home'});void refresh();return}
   if(!enter())return
   box.hidden=false;$('thread').setAttribute('data-reader','')
   for(const id of ['all','attention','tasksTab'])$(id).setAttribute('aria-pressed','false')
   tab.setAttribute('aria-pressed','true')
   void refresh()
 }
 return {close,visible,reset,receive}
}
