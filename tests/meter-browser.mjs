import {machine as thMachineConfig} from "../config/machines.mjs"
// Mobile session with local keys and a fixture image. --live reads public
// assets only. All network writes go to the isolated relay.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {digest} from '../messages/local-speech.mjs'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {meterFixture,samples} from './meter-fixture.mjs'
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const safari=process.argv.includes('--webkit'),live=process.argv.includes('--live')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const binary=readdirSync(state).filter(v=>/^chromium_headless_shell-\d+$/.test(v)).sort().reverse().map(v=>join(state,v,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(f=>existsSync(f))
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:binary,args:['--disable-gpu']})
const context=await meterFixture()
const {pc,phone,device,client,message,meters}=context
const realPC=process.argv.includes('--real-pc-dictation')
let pcTranscript='PC dictation'
const origin='https://test.invalid',publicUrl=(thMachineConfig.hubOrigin)
const iphone=true,fullDisplay=process.argv.includes('--full-display'),primary={width:393,height:fullDisplay?852:793}
const page=await browser.newPage({viewport:primary,deviceScaleFactor:iphone?3:1,isMobile:true,hasTouch:true,serviceWorkers:'block'})
if(iphone){
 await page.addInitScript(fullDisplay=>{
   document.addEventListener('DOMContentLoaded',()=>{
     const style=document.createElement('style')
     style.textContent='#shell{--footSafe:34px!important}#scoreBody{padding-bottom:54px!important}#agentList{padding-bottom:54px!important}'+(fullDisplay?'#thread{padding-top:59px!important}#scores,#agents{max-height:calc(100dvh - 59px)!important}':'')
     document.head.append(style)
   })
 },fullDisplay)
}
const failures=[],assets=new Map()
const sent=[],streams=[],agentRequests=[],voices=[],chatSamples=new Map()
 let rosterStatus='No open requests',demoSource
const spacingOnly=process.argv.includes('--voice-action-spacing')
let art,memoryOld,memoryNew
if(!spacingOnly){
 const {thumbnail}=await import('../messages/agent-profiles.mjs')
 const picture=existsSync('work/artifacts/Astra-portrait-89.png')?readFileSync('work/artifacts/Astra-portrait-89.png'):execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=200x200','-frames:v','1','-f','image2pipe','-c:v','png','pipe:1'],{windowsHide:true})
 art=await thumbnail(picture)
}
const readerPackets=[],hostErrors=[],frameErrors=[]
let seq101=0,frameLoads=0
if(process.argv.includes('--trace-101')){
 page.on('console',msg=>{if(['warning','error'].includes(msg.type()))console.log(msg.type(),msg.text().slice(0,150))})
 page.on('framenavigated',f=>console.log('navigation',f.url().slice(0,90)))
}
if(live&&(process.argv.includes('--reader101')||process.argv.includes('--live-words')||process.argv.includes('--footer'))){
 // Measure the published, empty sandbox with no app, channel or test pairing.
 const baseline=await browser.newPage()
 try{
   baseline.on('pageerror',e=>hostErrors.push(e.message))
   const r=await fetch(publicUrl+'/v1/reader-frame'),body=await r.text()
   await baseline.route('**/*',route=>{
     const path=new URL(route.request().url()).pathname
     if(path==='/v1/reader-frame')return route.fulfill({contentType:'text/html',headers:{'content-security-policy':r.headers.get('content-security-policy')},body})
     if(path==='/')return route.fulfill({contentType:'text/html',body:'<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" src="/v1/reader-frame"></iframe>'})
     return route.abort()
   })
   await baseline.goto(origin+'/')
   await baseline.waitForTimeout(420)
 }finally{await baseline.close()}
}
page.on('pageerror',e=>{
 if(hostErrors.includes(e.message)&&/accessing a cross-origin frame/.test(e.message)&&frameErrors.length<frameLoads){
   frameErrors.push(e.message)
   if(frameErrors.length===1)console.warn('Hosted empty frame also reports a sandbox access exception. Isolation remains enabled.')
 }else failures.push(e.message)
})
page.setDefaultTimeout(17500)
try{
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname
   if(u.protocol==='blob:'&&u.origin===origin)return route.continue()
   if(u.origin!==origin)return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Test</title>'})
   if(path.startsWith('/v1/')){
     if(path==='/v1/reader-frame'){
       frameLoads++
       const res=live?await fetch(publicUrl+path,{cache:'no-store'}):await client(req.url(),{method:'GET'})
       assert.equal(res.status,200)
       assert.match(res.headers.get('content-security-policy'),/sandbox allow-scripts/)
       return route.fulfill({status:res.status,headers:{'content-type':'text/html;charset=UTF-8','content-security-policy':res.headers.get('content-security-policy')},body:await res.text()})
     }
     if(path==='/v1/document-frame'){
       const r=await client(req.url(),{method:'GET'})
       return route.fulfill({status:r.status,contentType:'text/html',body:await r.text()})
     }
     if(path==='/v1/document'){
       const r=await client(req.url(),{method:'POST',headers:req.headers(),body:req.postData()})
       return route.fulfill({status:r.status,contentType:'application/octet-stream',body:Buffer.from(await r.arrayBuffer())})
     }
     if(path==='/v1/upload'){
       const result=await client(req.url(),{method:'POST',headers:req.headers(),body:req.postDataBuffer()})
       return route.fulfill({status:result.status,contentType:'application/json',body:await result.text()})
     }
     if(path==='/v1/live'){
       const msg=await context.sender.open(req.postDataJSON())
       if(msg.kind==='recallRequest'&&process.argv.includes('--recall')){
         if(msg.source){
           for(const part of [1,0])readerPackets.push({...await context.sender.seal({kind:'recall',reply:msg.id,body:'Saved',source:msg.source,originalDevice:device,part,total:2,text:part?'Last sentence.':'A saved message. '.repeat(88)}),seq:++seq101,at:Date.now()})
         }else{
         const items=msg.offset?[{source:{...memoryOld,id:'00000000-0000-4000-8000-000000000002',text:'Archived text'}}]:[{source:memoryOld,newer:{...memoryNew,linked:true}},...Array.from({length:5},(_,i)=>({source:{...memoryOld,kind:i?'document':'screenshot',text:'Long example '+i+' · '+('abcdefghijk '.repeat(22))}}))]
         readerPackets.push({...await context.sender.seal({kind:'recall',body:'Results',reply:msg.id,host:'macold',indexed:92,available:92,items,...(!msg.offset?{next:6}:{})}),seq:++seq101,at:Date.now()})
         }
       }
       if(msg.kind==='reader101Request'){
         // Seeded messages can already have live score events. Resume past their sequence.
         seq101=Math.max(seq101,context.db.prepare('SELECT COALESCE(MAX(seq),0) AS last FROM live').get().last)
         if(process.argv.includes('--trace-101'))console.log('101 request',Date.now(),msg.query||msg.edition)
         const {send101}=await import('../control/reader101.mjs')
         const {library}=await import('../control/library101.mjs')
         const lib=library({root:(thMachineConfig.windowsDevDirectorySlash+"/101GB"),dbPath:':memory:',background:false})
         try{await send101({message:msg,keys:context.sender,connected:()=>true,read:lib.call,send:env=>readerPackets.push({...env,seq:++seq101,at:Date.now()})})}
         finally{lib.close();if(process.argv.includes('--trace-101'))console.log('101 response',Date.now(),readerPackets.length)}
       }
       if(msg.kind==='voiceRequest'&&!msg.clip)streams.push(await context.sender.seal({kind:'voiceList',body:'My voices',reply:msg.id,profiles:voices}))
       if(msg.kind==='voiceRequest'&&msg.clip&&chatSamples.has(msg.clip)){
         const raw=chatSamples.get(msg.clip),total=Math.ceil(raw.length/15500)
         for(let i=0;i<total;i++)streams.push(await context.sender.seal({body:'My voices',kind:'voicePart',reply:msg.id,clip:msg.clip,index:i,total,chunk:raw.subarray(i*15500,(i+1)*15500).toString('base64url')}))
       }
       if(msg.kind==='agentRequest'&&art){
         agentRequests.push(msg.viewport)
         const members=[['coordinator','Sol','Coordinator','PC','#ffbc28',rosterStatus],['worker/astra','Astra','Worker','PC','#173cde','4 open requests'],['local/qwen4','Turtle','Local lead','PC','#44c5ae','Loaded'],['local/spark4','Hares','Local worker','PC','#fd8a74','On disk'],['speech/old','Supertonic 3','Speech','macold','#ffc783','Connected'],['image/broke','Ming','Image','macbroke','#9b81fe','Connected'],['speech/owner','My Voice','Speech','macold','#d8a9ed','Connected'],['mac/old','Astra','Worker','macold','#e9a0c7','Connected'],['mac/broke','Astra','Worker','macbroke','#92bef0','Rendering']].map(([key,name,role,host,color,status])=>({key,name,role,host,color,status,...(key==='local/spark4'?{monikers:['Rabbit','Rabbits']}:{}),model:key.startsWith('mac/')?'gpt-6.3-astra':undefined,link:'demo',local:key==='mac/broke'?[{model:'local-test',provider:'ollama'}]:[],...(['worker/astra','local/qwen4','local/spark4'].includes(key)?{hash:art.hash,chosen:true,...(key==='worker/astra'?{busy:true}:{})}:{})}))
         if(process.argv.includes('--composer-models')){
           members.splice(1,0,{key:'worker/gpt-6-luna/low/low',name:'Luna Max',role:'Worker',host:'PC',color:'#998aff',status:'Connected',disabled:rosterStatus==='Luna offline'})
           members.find(item=>item.key==='mac/broke').local.push({model:'loyal-puli-30b',provider:'mlx',label:'Puli 30B'})
           for(let i=0;i<10;i++)members.push({key:'local/model-'+i,name:'Installed model '+i,role:'Local worker',host:'PC',color:'#9bd0b6',status:'On disk'})
         }
         if(process.argv.includes('--thinking')){
           members.splice(2,0,{key:'worker/gpt-6.3-astra/repo-discovery/high',name:'Repo Scout',role:'Public projects',host:'PC',color:'#997abb',status:'Connected'},
             {key:'worker/gpt-6-luna/low/low',name:'Luna Medium',role:'Worker',host:'PC',color:'#998aff',status:'Connected'},
             {key:'worker/gpt-6.2-sol/default/medium',name:'Horse',role:'Worker',host:'PC',color:'#aaaaff',status:'Connected',hash:art.hash},{key:'dreamer',name:'Dreamer',role:'Creative worker',host:'PC',color:'#cab8eb',status:'Painting',detail:'qwen3.5:9b',busy:true,readOnly:true})
         }
         if(process.argv.includes('--outputs')){
           const requests=n=>Array.from({length:n},(_,i)=>({id:crypto.randomUUID(),message:demoSource,title:i?'Verify the saved output and caption timing for note '+i:'Check the exported title',status:'In progress'}))
           members[0].status='No open requests'
           members[1].requests=requests(rosterStatus==='2 open requests'?2:12)
           members[1].status=members[1].requests.length+' open requests'
           members.splice(2,0,{key:'worker/gpt-6.3-astra/repo-discovery/high',name:'Repo Scout',role:'Public projects',host:'PC',color:'#997abb',status:'No open requests',requests:[]},{key:'worker/gpt-6-luna/low/low',name:'Luna Medium',role:'Worker',host:'PC',color:'#998aff',status:'2 open requests',requests:requests(2)})
         }
         for(const part of [{kind:'agentList',members,at:Date.now()},{kind:'agentPortrait',key:'worker/astra',...art},{kind:'agentPortrait',key:'local/qwen4',...art},{kind:'agentPortrait',key:'local/spark4',...art},...(process.argv.includes('--thinking')?[{kind:'agentPortrait',key:'worker/gpt-6.2-sol/default/medium',...art}]:[])])streams.push(await context.sender.seal({body:'Agents',reply:msg.id,...part}))
       }
       return route.fulfill({json:{ok:true}})
     }
     const posted=path==='/v1/send'?await context.sender.open(req.postDataJSON()):null
     const fresh=posted&&!sent.some(p=>p.id===posted.id)
     if(fresh)sent.push(posted)
     if(path==='/v1/photo'||path==='/v1/messages'||path==='/v1/send'||path.startsWith('/v1/meter-')||path.startsWith('/v1/board-')){
       const body=req.postDataJSON()
       if(path==='/v1/messages'){
         // Keep long polling local and do not use the streaming DB.batch
         // mock, which only supports write statements.
         body.wait=0
         // Match the real reader relay. A canceled poll must not consume frames before acknowledgment.
         seq101=Math.max(seq101,body.liveAfter||0)
         if(body.ackLive)while(readerPackets[0]?.seq<=body.liveAfter)readerPackets.shift()
         delete body.liveAfter
       }
       const result=await client(req.url(),{method:'POST',headers:req.headers(),body:JSON.stringify(body)})
       if(fresh&&posted.kind==='voiceProfile'){
         const m=posted
         if(m.action==='choose'){
           const person=m.profilePerson??'Cyrus'
           voices.push({person,name:m.profileName,clip:m.profileId,seconds:m.dictations[0].seconds,
             preferred:!voices.some(p=>(p.person??'Cyrus')===person)})
         }
         if(m.action==='forget')voices.splice(voices.findIndex(p=>p.clip===m.profileId),1)
         await context.desk('send',await context.sender.seal({body:'Updated',reply:m.id,author:'system',voiceProfiles:voices}))
       }
       if(fresh&&posted.kind==='voice'){
         if(realPC){
           const response=await client(origin+'/v1/photo',{method:'POST',headers:{'content-type':'application/json','x-th-key':pc.token},body:JSON.stringify({id:posted.id,device,from:'phone'})})
           assert.equal(response.status,200)
           const pcm=await context.sender.photoOpen(await response.arrayBuffer(),posted.id,'phone','voice')
           const {transcribe}=await import('../messages/speech.mjs')
           pcTranscript=await transcribe(pcm,null,{device,report:info=>console.log('PC dictation',info)})
           assert.match(pcTranscript,/microphone.*lazy dog/i)
         }
         await context.desk('send',await context.sender.seal({kind:'draft',reply:posted.id,body:pcTranscript,author:'system'}))
       }
       if(path==='/v1/messages'&&readerPackets.length)return route.fulfill({json:{...await result.json(),streams:readerPackets.filter(p=>p.seq>(req.postDataJSON().liveAfter||0)).slice(0,12)}})
       if(path==='/v1/messages'&&streams.length)return route.fulfill({json:{...await result.json(),streams:streams.splice(0).map(p=>({...p,seq:++seq101,at:Date.now()}))}})
       return route.fulfill({status:result.status,contentType:result.headers.get('content-type'),body:Buffer.from(await result.arrayBuffer())})
     }
     return route.fulfill({json:{ok:true}})
   }
   if(path!=='/'&&!/^\/[\w.-]+$/.test(path))return route.abort()
   const file=path==='/'?join(root,'shell.html'):join(root,'public',path.slice(1))
   if(!existsSync(file))return route.abort()
   if(live&&!assets.has(path)){
     const r=await fetch(publicUrl+path,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(13000)})
     const body=Buffer.from(await r.arrayBuffer())
     if(!r.ok||path!=='/'&&!body.equals(readFileSync(file)))failures.push('Public asset mismatch '+path)
     assets.set(path,{body,contentType:r.headers.get('content-type'),...(path==='/'&&r.headers.get('content-security-policy')?{headers:{'content-security-policy':r.headers.get('content-security-policy')}}:{})})
   }
   return route.fulfill(live?assets.get(path):{path:file,...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })
 await page.goto(origin+'/seed')
 const jwk=await crypto.subtle.exportKey('jwk',phone.privateKey)
 await page.evaluate(async({jwk,token,pk,desk,code,boardKey})=>{
   const {put}=await import('/store.mjs')
   const privateKey=await crypto.subtle.importKey('jwk',jwk,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits'])
   await put('device',{token,pk,privateKey,desk,code,paired:true,archive:null})
   const {channel}=await import('/keys.mjs')
   const keys=await channel({privateKey},desk,'phone',code)
   await put('workspaceKey',await keys.seal({body:'Workspace access',boardKey}))
 },{jwk,token:phone.token,pk:phone.pk,desk:pc.pk,code:device,boardKey:context.secret})

 const $=css=>page.locator(css).first(),click=css=>$(css).click()
 const slide=async(selector,dx=-132,dy=1)=>{
   const target=$(selector)
   await target.scrollIntoViewIfNeeded()
   const rect=await target.boundingBox()
   const x=Math.round(rect.x+rect.width*(dx>0?.2:.81)),y=Math.round(rect.y+Math.min(rect.height*.5,130))
   if(!safari){
     const session=await page.context().newCDPSession(page)
     const send=(type,k)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+Math.round(dx*k),y:y+Math.round(dy*k)}]})
     await send('touchStart',0)
     for(let i=1;i<=6;i++){await send('touchMove',i/6);await page.waitForTimeout(14)}
     await send('touchEnd',1);await session.detach()
   }else{
     await target.evaluate((n,{x,y,dx,dy})=>{
       for(const [type,t] of [['touchstart',0],['touchmove',.35],['touchmove',.85],['touchend',1]]){
         const touch={identifier:14,clientX:x+t*dx,clientY:y+t*dy}
         const e=new Event(type,{bubbles:true,cancelable:true})
         Object.assign(e,{touches:type==='touchend'?[]:[touch],changedTouches:[touch]})
         n.dispatchEvent(e)
       }
     },{x,y,dx,dy})
   }
   await page.waitForTimeout(140)
 }
 const checkTop=async selector=>{
   const info=await $(selector).evaluate(panel=>{
     const r=panel.getBoundingClientRect(),close=panel.querySelector('.top .close').getBoundingClientRect()
     const visible=[...panel.querySelectorAll('.top .panelBack,.top .stepBack')].filter(n=>n.getBoundingClientRect().width)
     return [Math.round(r.right-close.right),Math.round(close.top-r.top),close.width,close.height,visible.length]
   })
   assert(info[0]>=0&&info[0]<17&&info[1]>=0&&info[1]<15&&info[2]>=40&&info[3]>=40&&info[4]===1,selector+' '+JSON.stringify(info))
 }
 const screenshot=async name=>{if(process.argv.includes('--screens'))await page.waitForTimeout(260)
 if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-score-'+(iphone?(fullDisplay?'15pro-full-':'15pro-'):'')+name+(safari?'-webkit':'')+'.png'})}

 if(process.argv.includes('--voice-file')){
   const {readRecording,wav}=await import('../messages/public/recording-data.mjs')
   voices.push({name:'Normal',clip:crypto.randomUUID(),seconds:6,preferred:1})
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   await click('#settings');await click('#manageVoice')
   await $('#voiceList button').waitFor()
   assert.equal(await $('#voicePeople').inputValue(),'Cyrus')
   await click('#addVoicePerson')
   await $('#voicePersonName').fill('Riley')
   await $('#voiceName').fill('Normal')
   await $('#voiceSampleFile').setInputFiles({name:'broken.wav',mimeType:'audio/wav',buffer:Buffer.from('bad audio')})
   await page.waitForFunction(()=>document.querySelector('#voiceHint').textContent.includes('Could not open'))
   const pcm=Buffer.alloc(33*48000*2)
   for(let i=0;i<33*48000;i++)pcm.writeInt16LE(Math.round(8200*Math.sin(i*2*Math.PI*440/48000)),i*2)
   await $('#voiceSampleFile').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:Buffer.from(wav(pcm,48000))})
   await page.waitForFunction(()=>!document.querySelector('#voiceChoose').disabled)
   assert.match(await $('#voiceHint').textContent(),/first 30 seconds/)
   if(!safari){
     await $('#voicePreview').evaluate(audio=>{audio.muted=true;return audio.play()})
     await page.waitForFunction(()=>document.querySelector('#voicePreview').currentTime>0)
     await $('#voicePreview').evaluate(audio=>audio.pause())
   }
   await screenshot('voice-file-profile')
   await click('#voiceChoose')
   for(let i=0;i<70&&voices.length<2;i++)await page.waitForTimeout(80)
   const imported=sent.find(m=>m.kind==='voiceProfile'&&m.profilePerson==='Riley')
   assert.equal(imported?.profileName,'Normal')
   const clip=imported.dictations[0]
   assert.equal(clip.seconds,30)
   const response=await client(origin+'/v1/photo',{method:'POST',headers:{'content-type':'application/json','x-th-key':pc.token},body:JSON.stringify({id:imported.id,clip:clip.id,device,from:'phone'})})
   assert.equal(response.status,200)
   const sample=readRecording(await context.sender.photoOpen(await response.arrayBuffer(),clip.id,'phone','dictation'))
   assert.equal(sample.rate,48000)
   assert.equal(sample.seconds,30)
   assert.equal(sample.source,'enroll')
   assert(Buffer.from(sample.pcm).equals(pcm.subarray(0,30*48000*2)))
   await click('#settings');await click('#manageVoice')
   await page.waitForFunction(()=>[...document.querySelector('#voicePeople').options].some(o=>o.value==='Riley'))
   assert.equal(await $('#voicePeople').inputValue(),'Cyrus')
   await $('#voicePeople').selectOption('Riley')
   assert.equal(await page.locator('#voiceList button').count(),1)
   assert.match(await $('#voiceList button').textContent(),/Normal/)
   console.log('PASS import, preview, private save, 30-second sample and separate named voice profiles at 393px')
 }else if(process.argv.includes('--composer-models')){
   const luna='worker/gpt-6-luna/low/low'
   const choice=key=>page.locator('[data-model-route="'+key+'"]')
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   await $('#text').fill('Keep this while choosing Luna')
   await click('#route')
   await choice(luna).waitFor()
   assert.equal(await page.locator('[data-model-route]').count(),19)
   assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),[393,793,3])
   assert(await $('#choices').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   assert.equal(await $('#choices #pickVoice,#choices #makePicture').count(),0)
   assert(!/Supertonic|Ming/.test(await $('#choices').textContent()))
   const modes=()=>$('#routeModes').evaluate(el=>[...el.querySelectorAll('button')].map(b=>{
     const r=b.getBoundingClientRect()
     if(r.top<0||r.bottom>innerHeight||r.left<0||r.right>innerWidth)throw Error('Default route outside the screen')
     return [r.top,r.bottom]
   }))
   const initialModes=await modes()
   assert(await $('#directRoutes').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0}))
   assert.deepEqual(await modes(),initialModes)
   await $('#directRoutes').evaluate(el=>el.scrollTop=0)
   await screenshot('composer-model-picker')
   await choice(luna).tap()
   assert.equal(await $('#text').inputValue(),'Keep this while choosing Luna')
   assert.equal(await $('#to').textContent(),'Luna Max')
   await page.waitForFunction(async key=>(await (await import('/store.mjs')).get('preferredRoute'))===key,luna)
   await page.evaluate(async()=>{
     const {get,put}=await import('/store.mjs')
     const {channel}=await import('/keys.mjs')
     const device=await get('device')
     const keys=await channel(device,device.desk,'phone',device.code)
     await put('reloadDraft',await keys.seal({body:'Draft',draft:'Keep this while choosing Luna',to:'auto'}))
   })
   await page.reload();await $('#starting').waitFor({state:'hidden'})
   await page.waitForFunction(()=>document.querySelector('#to').textContent==='Luna Max')
   assert.equal(await $('#text').inputValue(),'Keep this while choosing Luna')
   await screenshot('composer-luna-selected')
   const sendTo=async(body,key)=>{
     await $('#text').fill(body);await click('#send')
     for(let n=0;n<80&&!sent.some(m=>m.body===body);n++)await page.waitForTimeout(60)
     const message=sent.find(m=>m.body===body)
     assert.equal(message?.to,'agent');assert.equal(message?.agentKey,key)
     return message
   }
   await sendTo('LINA, is this the right draft?',luna)
   await sendTo('Still the same model without a mention',luna)
   await click('#route');await choice('local/spark4').tap()
   const local=await sendTo('Send this to an individual PC model','local/spark4')
   assert(!local.jev)
   await click('#route');await choice('runtime/broke/ollama/local-test').tap()
   assert.equal(await $('#to').textContent(),'local-test · macbroke')
   const remote=await sendTo('Send this to the individual Mac model','runtime/broke')
   assert.equal(remote.agentProvider,'ollama');assert.equal(remote.agentModel,'local-test')
   await click('#route');await choice('runtime/broke/mlx/loyal-puli-30b').tap()
   assert.equal(await $('#to').textContent(),'Puli 30B · macbroke')
   const puli=await sendTo('Send this directly to Puli on macbroke','runtime/broke')
   assert.equal(puli.agentProvider,'mlx');assert.equal(puli.agentModel,'loyal-puli-30b')
   await click('#route');await choice(luna).tap()
   rosterStatus='Luna offline'
   await click('#route')
   await page.waitForFunction(key=>document.querySelector('[data-model-route="'+key+'"]')?.disabled,luna)
   await click('#choices .close')
   const n=sent.length
   await $('#text').fill('Keep my draft if Luna is offline');await click('#send')
   assert.equal(sent.length,n)
   assert.equal(await $('#text').inputValue(),'Keep my draft if Luna is offline')
   await $('#text').blur()
   await click('#openAgents')
   await $('#pickVoice').waitFor()
   assert.match(await $('#agentList').textContent(),/Supertonic 3/)
   assert.equal(await $('#pickVoice b').textContent(),'My Voice')
   const profile={clip:crypto.randomUUID(),name:'Normal',seconds:6,fromPC:1,preferred:1}
   voices.push(profile)
   await click('#pickVoice')
   await $('#ownerVoiceText').fill('Speak this in my voice.')
   await click('#ownerVoiceSend')
   for(let i=0;i<70&&!sent.some(m=>m.agentKey==='speech/owner');i++)await page.waitForTimeout(75)
   const ownVoice=sent.find(m=>m.agentKey==='speech/owner')
   assert.equal(ownVoice?.to,'agent')
   assert.deepEqual(ownVoice.voiceProfile,{clip:profile.clip,name:profile.name})
   assert.equal(ownVoice.body,'Speak this in my voice.')
   assert.equal(await $('#text').inputValue(),'Keep my draft if Luna is offline')
   console.log('PASS direct Luna across reload and sends, exact PC and Mac models, offline draft protection, and outputs in Agents at 393px')
 }else if(process.argv.includes('--recall')){
   const original=await context.user.seal({author:'you',body:'Use blue dots to identify who is working on each project.',to:'cloud'})
   await context.mobile('send',original)
   const follow=await context.user.seal({author:'you',reply:original.id,body:'Actually use the profile pictures. I cannot tell the colors apart.',to:'cloud'})
   await context.mobile('send',follow)
   memoryOld={from:'You',at:Date.now()-50000,kind:'message',id:original.id,text:'Use blue dots to identify who is working on each project.'}
   memoryNew={from:'You',at:Date.now(),kind:'message',id:follow.id,text:'Actually use the profile pictures. I cannot tell the colors apart.'}
   for(let i=1;i<=90;i++)await context.desk('send',await context.sender.seal({author:'astra',body:'Later message '+i}))
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await click('#settings');await click('#openSearch')
   await $('#meaning').tap()
   await $('#find').fill('How do I recognize the different agents?')
   await page.locator('.recallEntry').first().waitFor({timeout:12000})
   await page.keyboard.press('Enter')
   await page.locator('.recallMore').waitFor()
   await screenshot('recall')
   assert.equal(await page.evaluate(()=>innerWidth),393)
   assert(await $('#recallList').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
   await $('.recallMore').tap()
   await page.waitForFunction(()=>document.querySelectorAll('.recallEntry').length===7)
   await page.locator('.recallEntry').last().locator('button').first().tap()
   await $('.archiveText').waitFor()
   assert.equal(await $('.archiveText').textContent(),'A saved message. '.repeat(88)+'Last sentence.')
   await $('.archiveClose').tap()
   await page.locator('.recallEntry').first().locator('button').nth(1).tap()
   await $('#m-'+follow.id+'.targeted').waitFor()
   await $('#meaning').tap()
   await page.locator('.recallEntry').first().locator('button').first().tap()
   await $('#m-'+original.id+'.targeted').waitFor()
   await $('#literal').tap()
   await $('#find').fill('profile pictures')
   await page.waitForFunction(()=>document.querySelector('#matches').textContent==='1/1')
   await $('#closeSearch').tap()
   assert(await $('#dock').isVisible())
   console.log('PASS older source, later correction, exact search, more results, return and phone geometry')
 }else if(process.argv.includes('--outputs')){
   const fs=await import('node:fs/promises')
   const {prepareDocuments}=await import('../messages/documents.mjs')
   const dir=await fs.mkdtemp(join(process.cwd(),'work','gallery-'))
   const path=join(dir,'report.html')
   await fs.writeFile(path,'<!doctype html><html><head><title>Attachment</title></head><body><h1>Original output</h1></body></html>')
   const doc=await prepareDocuments({files:[{path,title:'Field report with a long title to check the grid'}],body:'Report',requestKey:'gallery-'+crypto.randomUUID(),model:'astra'},context)
   await context.desk('send',await context.sender.seal({author:'astra',body:doc.body,detail:doc.detail}))
   const photo=Buffer.from(art.image,'base64')
   const post=async (kind,bytes,fields)=>{
     const env=await context.sender.seal({author:'astra',...fields})
     const packed=await context.sender.photoSeal(bytes,env.id,kind)
     const r=await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':pc.token,'x-th-id':env.id,'x-th-device':device,'x-th-kind':kind},body:packed})
     assert(r.ok);await context.desk('send',env)
   }
   for(let i=0;i<68;i++)await context.desk('send',await context.sender.seal({author:'astra',body:'Text only '+i}))
   for(let i=0;i<25;i++)await post('photo',photo,{body:'Photo '+i,photo:{width:200,height:200,count:1,captioned:true}})
   const source=readFileSync('voice-notes/sample.thvn')
   const {voiceAttachment}=await import('../voice-notes/export.mjs')
   const {attachment,projectBytes}=await voiceAttachment(source)
   await post('note',attachment,{body:'Sample',note:{engine:'THVN',size:attachment.length,projectBytes,sha256:digest(attachment)}})
   const own=await context.user.seal({body:'Can you check my exported title?',to:'cloud'})
   demoSource=own.id;await context.mobile('send',own)
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   await click('#settings')
   await $('#manageComputers').scrollIntoViewIfNeeded()
   const atSettings=await $('#preferences').evaluate(n=>n.scrollTop)
   await $('#manageComputers').tap()
   await checkTop('#computers')
   await slide('#computers .top')
   assert(await $('#preferences').isVisible())
   assert(Math.abs(await $('#preferences').evaluate(n=>n.scrollTop)-atSettings)<3)
   await $('#manageComputers').tap();await click('#computers .close')
   assert(!await $('#preferences').isVisible()&&!await $('#computers').isVisible())
   await click('#settings');await click('#openSearch')
   await $('#find').fill('exported title')
   await page.waitForFunction(()=>document.querySelector('#matches').textContent.includes('1/1'))
   await click('#closeSearch')
   await $('#outputs').tap()
   await page.waitForFunction(()=>document.querySelectorAll('.outTile').length===27,undefined,{timeout:13000})
   await $('.outTile.note img').waitFor({timeout:7000})
   assert(await $('#outputGrid').evaluate(g=>getComputedStyle(g).gridTemplateColumns.split(' ').length===3&&g.scrollHeight>g.clientHeight&&g.scrollWidth<=g.clientWidth+1))
   assert(await $('#outputGrid').evaluate(g=>{
     const all=[...g.querySelectorAll('.outTile')].map(n=>n.getBoundingClientRect())
     return all.every((r,i)=>Math.abs(r.width-r.height)<2&&(i<3||r.top>=all[i-3].bottom+2))
   }))
   const checkPlay=async selector=>{
     const control=$(selector+' .notePlay').first()
     await page.waitForFunction(selector=>{
       const group=document.querySelector(selector+' .voiceControls')
       return group&&(group.hidden||!group.querySelector('.noteSeek').disabled)
     },selector,{timeout:7500})
     if(safari&&await control.isHidden()){
       const backup=page.locator(selector+' .voiceSource a').filter({hasText:'Open audio file'}).first()
       assert(await backup.isVisible())
       assert(await backup.evaluate(async a=>(await (await fetch(a.href)).arrayBuffer()).byteLength>100))
       console.log('WebKit without WAV playback verified original audio link',selector)
       return
     }
     await control.waitFor({state:'visible',timeout:6500})
     const dims=await control.evaluate(n=>{
       const r=n.getBoundingClientRect(),icon=n.querySelector('svg').getBoundingClientRect()
       return [r.width,r.height,getComputedStyle(n).borderRadius,icon.width,icon.height]
     })
     console.log('Voice control',selector,dims)
     assert.deepEqual(dims,[44,44,'50%',23,23])
     await control.tap()
     await page.waitForFunction(selector=>Number(document.querySelector(selector+' .noteSeek').value)>.15,selector,{timeout:6500})
     await control.tap()
     await page.waitForFunction(selector=>document.querySelector(selector+' .notePlay').getAttribute('aria-label')==='Play voice note',selector)
   }
   const sheet=async selector=>{
     const dims=await $(selector).evaluate(n=>{
       const r=n.getBoundingClientRect(),style=getComputedStyle(n)
       return [Math.round(r.left),Math.round(r.bottom-innerHeight),Math.round(innerWidth-r.right),style.borderTopLeftRadius,style.borderBottomLeftRadius]
     })
     assert.deepEqual(dims,[0,0,0,'20px','0px'])
   }
   await sheet('#outputGallery')
   await screenshot('outputs')
   for(let round=0;round<2;round++){
     await $('.outTile.note').tap()
     const link=$('#outputBody .exportMovie')
     await link.waitFor({timeout:5000})
     assert.equal(await link.evaluate(async a=>(await (await fetch(a.href)).arrayBuffer()).byteLength),attachment.length-projectBytes)
     await sheet('#outputDetail')
     await screenshot('output-voice')
     await checkTop('#outputDetail')
     if(!round){
       await checkPlay('#outputBody')
       if(!safari){
         const slider=$('#outputBody .noteSeek')
         await slide('#outputBody .noteSeek',-82)
         assert(await $('#outputDetail').isVisible())
         assert(Number(await slider.inputValue())>0)
       }
       await slide('#outputBody .voiceFrame',115)
       assert(await $('#outputDetail').isVisible())
       await slide('#outputBody .voiceFrame')
     }else await click('#outputDetail .panelBack')
     assert(!await $('#outputDetail').isVisible()&&await $('#outputGallery').isVisible())
   }
   await $('.outTile.photo').tap()
   const saved=await $('#outputBody .outSave').evaluate(async a=>(await (await fetch(a.href)).arrayBuffer()).byteLength)
   assert.equal(saved,photo.length)
   await click('#outputDetail .close')
   assert(!await $('#outputGallery').isVisible()&&!await $('#outputDetail').isVisible())
   await $('#outputs').tap();await $('.outTile.file').waitFor({state:'attached'})
   if(!safari){
     const cdp=await page.context().newCDPSession(page)
     for(const [type,y] of [['touchStart',620],['touchMove',590],['touchMove',520],['touchMove',410],['touchMove',330],['touchMove',325],['touchEnd',325]]){
       await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:110,y}]})
       await page.waitForTimeout(45)
     }
     assert(await $('#outputGrid').evaluate(g=>g.scrollTop>90))
     assert.equal(await $('#outputDetail[open]').count(),0)
   }
   await $('.outTile.file').scrollIntoViewIfNeeded()
   await screenshot('output-files')
   await $('.outTile.file').tap()
   await $('#documentReader[open]').waitFor()
   await page.waitForFunction(()=>!!document.querySelector('#documentSave').getAttribute('href'),undefined,{timeout:5000})
   await checkTop('#documentReader')
   await click('#documentReader .panelBack');assert(await $('#outputGrid').evaluate(g=>g.scrollTop>0))
   await $('.outTile.file').tap()
   await click('#documentReader .close')
   assert(!await $('#outputGallery').isVisible())
   console.log('PASS left swipe, right swipe ignored, vertical scroll, seek, Back and X from opened file and note')
   await checkPlay('#conversation')
   await $('#outputs').tap()
   await page.waitForFunction(()=>document.querySelectorAll('.outTile').length===27)
   await page.touchscreen.tap(160,4);await $('#outputGallery').waitFor({state:'hidden'})
   await $('#openAgents').tap()
   await page.waitForFunction(()=>document.querySelectorAll('.agentEntry').length>=10)
   const row=page.locator('.agentEntry').filter({hasText:'12 open requests'}).first()
   const idle=await row.evaluate(e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).transform,e.getBoundingClientRect().width])
   if(!safari){
     const cdp=await page.context().newCDPSession(page),rect=await row.boundingBox(),x=rect.x+65,y=rect.y+35
     const finger=(type,delta=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y-delta}]})
     await finger('touchStart');await page.waitForTimeout(130)
     assert.deepEqual(await row.evaluate(e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).transform,e.getBoundingClientRect().width]),idle)
     for(let k=1;k<=6;k++)await finger('touchMove',k*18)
     await finger('touchEnd');await page.waitForTimeout(410)
     assert(await $('#agentList').evaluate(g=>g.scrollTop>0))
     assert.equal(await page.locator('.agentFocus').count(),0)
     await row.focus();await page.keyboard.press('Tab')
     await row.scrollIntoViewIfNeeded()
   }
   const originalTop=await $('#agentList').evaluate(g=>g.scrollTop)
   await row.tap()
   await page.waitForFunction(()=>document.querySelectorAll('.agentTask').length===12)
   await checkTop('#agents')
   await screenshot('agent-requests')
   const compose=$('.agentCompose textarea'),sendToAgent=$('.agentSend')
   const visibleForm=async()=>{
     const t=await compose.boundingBox(),send=await sendToAgent.boundingBox(),list=await $('#agentList').boundingBox()
     assert(t.y>=list.y-1&&send.y+send.height<=list.y+list.height+1)
     assert((await $('.agentTask').boundingBox()).y>=send.y+send.height)
   }
   await visibleForm()
   await compose.tap();assert(await compose.evaluate(n=>document.activeElement===n))
   await compose.fill('Keep this draft')
   const originalSize=page.viewportSize()
   await page.setViewportSize({...originalSize,height:420})
   await page.waitForTimeout(240)
   await visibleForm()
   assert(await compose.evaluate(n=>document.activeElement===n))
   await screenshot('agent-keyboard')
   await page.setViewportSize(originalSize)
   await page.waitForTimeout(150)
   // Task refreshes can replace a row during Playwright's stability wait.
   // Resolve and scroll the current row together, retaining the scroll assertion.
   await page.locator('.agentTask').last().evaluate(row=>row.scrollIntoView({block:'nearest',behavior:'instant'}))
   assert(await $('#agentList').evaluate(n=>n.scrollTop>0))
   await compose.scrollIntoViewIfNeeded()
   assert.equal(await compose.inputValue(),'Keep this draft')
   await compose.evaluate(t=>t.blur())
   await slide('#agents .top')
   assert.equal(await page.locator('.agentFocus').count(),0)
   assert(Math.abs((await $('#agentList').evaluate(g=>g.scrollTop))-originalTop)<=2)
   await row.tap()
   assert.equal(await compose.inputValue(),'Keep this draft')
   rosterStatus='2 open requests'
   await click('#refreshAgents')
   await page.waitForFunction(()=>document.querySelectorAll('.agentTask').length===2,undefined,{timeout:15000})
   assert.equal(await $('.agentCompose textarea').inputValue(),'Keep this draft')
   await $('.agentTask').tap()
   await page.waitForFunction(()=>!document.querySelector('#agents').open)
   assert(await $('#m-'+own.id).isVisible())
   await $('#openAgents').tap()
   await screenshot('updated-agents')
   await page.locator('.agentEntry').filter({hasText:'Repo Scout'}).first().tap()
   assert.equal(await page.locator('.agentFocus .agentTask').count(),0)
   await click('.agentBack')
   await page.locator('.agentEntry').filter({hasText:'Luna Medium'}).first().tap()
   assert.equal(await $('.agentFocus h3').textContent(),'Luna Medium')
   assert.equal(await page.locator('.agentTask').count(),2)
   await click('#agents .close')
   await page.reload();await $('#starting').waitFor({state:'hidden'})
   await $('#outputs').tap()
   await page.waitForFunction(()=>document.querySelectorAll('.outTile').length===27)
   await $('.outTile.note').tap();await $('#outputBody .exportMovie').waitFor()
   console.log('PASS three columns, history paging, saved HTML, original photo and MP4 reopened, agent press, focus, scroll and tap, 12 to 2 refresh, separate zero-count Astra and Luna Light')
 }else if(process.argv.includes('--reader101')){
   const app=page.frameLocator('#readerWindow'),inside=selector=>app.locator(selector).first()
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   await $('#text').fill('Keep this thought')
   await $('#text').blur()
   await page.waitForTimeout(550)
   await $('#readerTab').tap()
   await inside('#rPage .rAtlas').waitFor({timeout:12500})
   assert(await $('#dock').isHidden())
   assert.equal(await $('#readerTab').getAttribute('aria-pressed'),'true')
   assert.match(await inside('#rPage').innerText(),/knowledge map/)
   assert.equal(await app.locator('.rBranch').count(),6)
   assert(await inside('body').evaluate(()=>{try{return !parent.document}catch{return true}}))
   assert.equal(await page.locator('#rPage').count(),0)
   await screenshot('reader101')
   for(const word of ['monarch','Cyrus']){
     await inside('#rSearch').fill(word)
     await inside('.rWordHit').waitFor({timeout:18000}).catch(async error=>{console.log('Search status',word,(await inside('#rPage').innerText()).slice(0,180));throw error})
     const words=await app.locator('.rWordHit').allTextContents()
     assert(words.includes('king')&&words.includes('queen'),word+JSON.stringify(words))
   }
   await screenshot('reader101-cyrus')
   await inside('#rSearch').fill('')
   console.log('PASS isolated 101 iframe and automatic semantic results for monarch and Cyrus')
   await inside('.rBranch').tap()
   await inside('#rPage .rRow').tap()
   await inside('#rPage .rRow').tap()
   await inside('#rPage .rRow').tap()
   assert(await inside('#rPage .rCrumbs').isVisible())
   await inside('#rPage .rCrumbs button').tap()
   await inside('#rPage [data-route="words"]').tap()
   await app.getByRole('button',{name:'king',exact:true}).tap()
   await inside('#rPage .rSense').waitFor()
   assert.equal(await app.locator('.rSense').count(),1)
   assert.match(await inside('.rSense').innerText(),/chess/)
   await inside('#rSearch').fill('king - man + woman')
   await inside('.rSem').tap()
   await inside('.rRelated .rCombo button').first().waitFor({timeout:9000})
   assert.equal(await inside('.rRelated .rCombo button').first().textContent(),'queen')
   await screenshot('reader101-word')
   await inside('#rSearch').fill('smelly + fish')
   await inside('.rSem').tap()
   await inside('.rRelated .rRow').waitFor()
   assert.match(await inside('.rRelated .rRow').innerText(),/fish/i)
   await inside('.rRelated .rRow').tap()
   assert.match(await inside('#rPage').innerText(),/Planned/)
   await $('#readerTab').tap()
   await inside('#rPage [data-route="previews"]').tap()
   await inside('#rPage [data-route="water"]').tap()
   assert.match(await inside('#rPage').innerText(),/hydrogen atoms/i)
   await screenshot('reader101-entry')
   await inside('#rPage input[type=range]').fill('3')
   assert.match(await inside('#rPage output').textContent(),/9 atoms/)
   await inside('#rPage summary').tap()
   assert.match(await inside('#rPage .rCheck p').innerText(),/nine atoms/)
   assert(await inside('#rPage').evaluate(e=>e.scrollTop>0))
   await inside('#rPage [data-route="atoms"]').tap()
   assert.match(await inside('#rPage h2').innerText(),/oxygen/)
   assert.equal(await inside('#rPage').evaluate(e=>e.scrollTop),0)
   await inside('#rBack').tap()
   assert(await inside('#rPage').evaluate(e=>e.scrollTop>0))
   await inside('#rBack').tap()
   await inside('#rBack').tap()
   await inside('#rSearch').fill('chlorine')
   await inside('#rPage [data-route="z17"]').tap()
   assert.match(await inside('#rPage').innerText(),/35\.45/)
   assert.match(await inside('#rPage').innerText(),/0\.755/)
   await screenshot('reader101-chlorine')
   assert(await inside('#rPage a').first().getAttribute('href').then(url=>url.startsWith('https://ciaaw.org/')))
   await inside('#rBack').tap()
   assert.equal(await inside('#rSearch').inputValue(),'chlorine')
   await inside('#rSearch').fill('')
   await inside('#rPage [data-route="previews"]').tap()
   await inside('#rPage [data-route="elements"]').tap()
   assert.equal(await app.locator('#rPage [data-z]').count(),118)
   await inside('#rPage [data-z="118"]').tap()
   assert.match(await inside('#rPage h2').innerText(),/Oganesson/)
   await inside('#rBack').tap();await inside('#rBack').tap()
   await inside('#rPage [data-route="air"]').tap()
   await inside('#rPage input[type=range]').fill('806')
   assert.match(await inside('#rPage output').textContent(),/430.51/)
   await screenshot('reader101-air')
   await inside('#rPage select').selectOption('1959')
   assert.match(await inside('#rPage').innerText(),/318\.29/)
   await inside('#rBack').tap()
   await inside('#rPage [data-route="files"]').tap()
   await inside('#rPage summary').first().tap()
   assert.match(await inside('#rPage code').first().innerText(),/reference/)
   await inside('#rBack').tap()
   await inside('#rBack').tap()
   await inside('#rLarge').tap()
   await inside('#rPage [data-route="return"]').waitFor({timeout:9500})
   assert(!/water made of/i.test(await inside('#rPage').innerText()))
   assert.match(await inside('#rPage').innerText(),/areas to develop/)
   await screenshot('reader101-plan')
   await inside('#rSmall').tap()
   await inside('#rPage .rAtlas').waitFor()
   await $('#tasksTab').tap();assert(await $('#reader101').isHidden());assert(await $('#workspace').isVisible())
   await $('#readerTab').tap()
   await inside('#rPage .rAtlas').waitFor()
   for(const width of [primary.width]){
     await page.setViewportSize({width,height:793})
     await page.waitForTimeout(150)
     const ok=await page.evaluate(()=>{const bar=document.getElementById('tabs')
       return [bar,document.getElementById('readerWindow')].every(b=>b.scrollWidth<=b.clientWidth+1)&&[...bar.querySelectorAll('button:not([hidden])')].every(b=>b.getBoundingClientRect().right<=innerWidth+1&&b.offsetHeight>=39)})
     assert(await inside('#rPage').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
     assert(ok,'101 navigation overflow at '+width)
     if(width===primary.width)await screenshot('reader101-small')
   }
   await $('#all').tap()
   assert.equal(await $('#text').inputValue(),'Keep this thought')
   await page.reload();await $('#starting').waitFor({state:'hidden'})
   await $('#readerTab').tap()
   await inside('#rPage .rAtlas').waitFor({timeout:7000})
   const {mkdtempSync,writeFileSync,unlinkSync,rmdirSync}=await import('node:fs')
   const temp=mkdtempSync(join('work','reader-reload-'))
   const original=process.env.TURTLE_READER_HOME
   const testFile=join(temp,'index.html')
   const start=await page.evaluate(()=>performance.timeOrigin)
   const variant=readFileSync(join(original||(thMachineConfig.windowsDevDirectorySlash+"/101GB-reader"),'index.html'),'utf8').replace('<strong id="rTitle">','<strong data-probe="new-101" id="rTitle">')
   writeFileSync(testFile,variant,{flag:'wx'})
   try{
     await $('#all').tap()
     process.env.TURTLE_READER_HOME=temp
     await $('#readerTab').tap()
     await inside('[data-probe="new-101"]').waitFor({timeout:11000})
     assert.equal(await page.evaluate(()=>performance.timeOrigin),start)
     await $('#all').tap()
     if(original)process.env.TURTLE_READER_HOME=original;else delete process.env.TURTLE_READER_HOME
     await $('#readerTab').tap()
     await inside('#rTitle:not([data-probe])').waitFor({timeout:11000})
     assert.equal(await page.evaluate(()=>performance.timeOrigin),start)
     console.log('PASS independent app changes picked up on tab reopen in both directions without phone reload')
   }finally{
     if(original)process.env.TURTLE_READER_HOME=original;else delete process.env.TURTLE_READER_HOME
     unlinkSync(testFile);rmdirSync(temp)
   }
   console.log('PASS 101 Reader, paired live envelopes from active library, article, back and scroll, 118 elements, search, sources, air series, edition isolation, encrypted cache, preserved draft, mobile layout')
 }else if(process.argv.includes('--recordings')){
   const {readRecording}=await import('../messages/public/recording-data.mjs')
   const card=await context.sender.seal({body:'Choose the recording to use.',voiceEnrollment:true,cardType:'action',ask:true,author:'astra'})
   await context.desk('send',card)
   const source=label=>execFileSync('ffmpeg',['-v','error','-i','work/artifacts/Supertonic-'+label+'.wav','-ac','1','-ar','48000','-t','7','-f','s16le','pipe:1'],{windowsHide:true})
   const longTake=process.argv.includes('--long-sample')
   const samples=realPC?execFileSync('ffmpeg',['-v','error','-i','work/phone-sample.wav','-ac','1','-ar','48000','-f','s16le','pipe:1'],{windowsHide:true}):source('F4')
   const other=longTake?Buffer.concat(Array(5).fill(source('M3'))):source('M3')
   await page.addInitScript(encoded=>{
     const from=b=>Float32Array.from(new Int16Array(Uint8Array.from(atob(b),c=>c.charCodeAt(0)).buffer),v=>v/32768)
     const signals=encoded.map(from);window.take=0
     // Inspect only blobs that this synthetic phone creates. The public CSP
     // allows playback but correctly disallows network fetches to blob URLs.
     const created=new Map(),make=URL.createObjectURL.bind(URL),drop=URL.revokeObjectURL.bind(URL)
     URL.createObjectURL=blob=>{const url=make(blob);created.set(url,blob);return url}
     URL.revokeObjectURL=url=>{created.delete(url);drop(url)}
     window.fixtureBuffer=url=>created.get(url).arrayBuffer()
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async opts=>{window.constraints=opts.audio;return {getAudioTracks:()=>[{}],getTracks:()=>[{stop(){}}]}}}})
     const node={connect(){},disconnect(){}}
     window.AudioContext=class {
       constructor(){this.state='running';this.sampleRate=48000}
       close(){return Promise.resolve()} resume(){return Promise.resolve()}
       createGain(){return {...node,gain:{}}} createMediaStreamSource(){return node}
       createScriptProcessor(){const processor={...node};setTimeout(()=>processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>signals[window.take]}}),110);return processor}
     }
     window.SpeechRecognition=class{
       start(){window.recognizer=this;this.onaudiostart?.();this.onresult?.({results:[[{transcript:'Browser dictation'}]]})}
       stop(){this.onend?.()} abort(){}
     }
   },[samples,other].map(b=>b.toString('base64')))
   await page.evaluate(async()=>{
     const {put}=await import('/store.mjs')
     await put('inlineDictation',true);await put('dictateMode','browser')
   })
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   for(const mode of ['browser','pc']){
     await page.evaluate(mode=>{document.querySelector('#dictateMode').value=mode},mode)
     await click('#mic')
     await page.waitForFunction(()=>document.querySelector('#composer').dataset.voice==='recording')
     await page.waitForTimeout(290)
     await click('#mic')
     if(realPC&&mode==='pc')await page.waitForFunction(()=>[...document.querySelectorAll('article.you .bubble')].some(e=>/microphone.*lazy dog/i.test(e.textContent)),null,{timeout:35000})
     const expected=mode==='pc'?pcTranscript:'Browser dictation'
     await page.waitForFunction(t=>[...document.querySelectorAll('article.you .bubble')].some(e=>e.textContent.includes(t)),expected)
     for(let i=0;i<70&&!sent.some(m=>m.body===expected);i++)await page.waitForTimeout(80)
     const msg=sent.find(m=>m.body===expected)
     assert(msg,expected);assert.equal(msg.dictated,true);assert(!('spokenRanges' in msg));assert.equal(msg.dictations[0].source,mode)
     const ref=msg.dictations[0]
     const res=await client(origin+'/v1/photo',{method:'POST',headers:{'content-type':'application/json','x-th-key':pc.token},body:JSON.stringify({id:msg.id,clip:ref.id,device,from:'phone'})})
     assert.equal(res.status,200)
     const clip=readRecording(await context.sender.photoOpen(await res.arrayBuffer(),ref.id,'phone','dictation'))
     assert.equal(clip.transcript,expected);assert.equal(clip.source,mode);assert(clip.seconds>6.5);assert.equal(clip.rate,48000);assert(Buffer.from(clip.pcm).equals(samples))
     assert.deepEqual(await page.evaluate(()=>window.constraints),{echoCancellation:false,noiseSuppression:false,autoGainControl:false})
   }
   await page.reload()
   await page.waitForFunction(()=>document.querySelectorAll('article.you .bubble').length>=2)
   assert.equal(await page.locator('.recordingLink,.moreActions').count(),0)
   await screenshot('recordings')
   const touch=async (b,type,y)=>b.dispatchEvent(type,{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:46,clientY:y,bubbles:true})
   if(realPC){
     assert.equal(sent.filter(m=>m.body===pcTranscript).length,1)
     console.log('PASS microphone fixture through encrypted upload, real PC Whisper, single original submission and reloaded phone bubble')
   }
   for(const [i,label] of ['Browser dictation',pcTranscript].entries()){
     const b=$('#m-'+sent.find(m=>m.body===label).id+' .bubble')
     await touch(b,'pointerdown',100);await touch(b,'pointermove',130);await touch(b,'pointerup',130)
     await page.waitForTimeout(480);assert(!await $('#messageActions').isVisible())
     await touch(b,'pointerdown',100);await page.waitForTimeout(505);await touch(b,'pointerup',100)
     await b.dispatchEvent('contextmenu',{button:2,bubbles:true,cancelable:true})
     assert(!await $('#messageActions').isVisible())
     assert(await b.evaluate(e=>getComputedStyle(e).userSelect!=='none'))
     await b.tap();await b.tap()
     await $('#messageActions[open] #originalAudio:not([hidden])').waitFor({timeout:5000})
     assert.equal(await $('#excerpt').textContent(),label)
     assert.equal(await page.evaluate(async()=>new DataView(await window.fixtureBuffer(document.querySelector('#originalAudio').src)).getUint32(24,true)),48000)
     await screenshot('recording-details')
     if(!safari){await $('#originalAudio').evaluate(a=>a.play());await page.waitForFunction(()=>document.querySelector('#originalAudio').currentTime>0)}
     await click('#messageActions .close')
   }
   await click('#attention')
   await page.getByText('Choose my voice',{exact:true}).tap()
   assert(await $('#voiceChoose').isDisabled())
   await $('#sampleChoices').selectOption('1')
   await page.waitForFunction(()=>!document.querySelector('#voiceChoose').disabled)
   await screenshot('select-voice')
   await click('#voiceChoose')
   for(let i=0;i<50&&!sent.some(x=>x.kind==='voiceProfile');i++)await page.waitForTimeout(80)
   const chosen=sent.find(x=>x.kind==='voiceProfile')
   assert.equal(chosen.reply,card.id);assert.equal(chosen.dictations[0].source,'enroll')
   assert.equal(chosen.profileName,'Normal')
   await click('#settings');await click('#manageVoice')
   await $('#voiceList button').waitFor({timeout:6500})
   await checkTop('#myVoice')
   await click('#addVoice')
   await checkTop('#myVoice')
   await slide('#myVoice .top')
   assert(await $('#voiceList button').isVisible())
   await slide('#myVoice .top')
   assert(await $('#preferences').isVisible()&&!await $('#myVoice').isVisible())
   await click('#manageVoice');await $('#voiceList button').waitFor({timeout:6500})
   await click('#myVoice .close')
   assert(!await $('#preferences').isVisible())
   await click('#settings');await click('#manageVoice')
   await $('#voiceList button').waitFor({timeout:6500})
   await click('#addVoice');await $('#voiceName').fill('Low voice')
   await page.evaluate(()=>{window.take=1})
   await click('#recordSample')
   await page.waitForFunction(()=>document.querySelector('#recordSample').classList.contains('recording'))
   await click('#recordSample')
   await page.waitForFunction(()=>!document.querySelector('#voiceChoose').disabled)
   await screenshot('second-voice')
   await click('#voiceChoose')
   for(let i=0;i<70&&voices.length<2;i++)await page.waitForTimeout(80)
   assert.deepEqual(voices.map(p=>p.name),['Normal','Low voice'])
   if(longTake){
     const saved=sent.find(x=>x.profileName==='Low voice')
     const clip=saved.dictations[0]
     assert.equal(clip.seconds,30)
     const response=await client(origin+'/v1/photo',{method:'POST',headers:{'content-type':'application/json','x-th-key':pc.token},body:JSON.stringify({id:saved.id,clip:clip.id,device,from:'phone'})})
     const plain=readRecording(await context.sender.photoOpen(await response.arrayBuffer(),clip.id,'phone','dictation'))
     assert.equal(plain.rate,48000);assert.equal(plain.seconds,30)
     assert.deepEqual(Buffer.from(plain.pcm),other.subarray(0,30*96000))
     console.log('PASS 30 second native-rate enrollment and encrypted upload exact through the last sample')
   }
   await page.waitForFunction(async()=>!(await (await import('/store.mjs')).get('out'))?.length)
   await page.reload();await $('#starting').waitFor({state:'hidden'})
   if(!process.argv.includes('--voice-proof')){
     const {encodeRecording}=await import('../messages/public/recording-data.mjs')
     const clip=crypto.randomUUID()
     const raw=encodeRecording(other.subarray(0,6*96000),'','enroll',48000)
     const preview=await context.sender.photoSeal(raw,clip,'dictation')
     voices.push({clip,name:'Impassioned',seconds:6,fromPC:1,preferred:0})
     chatSamples.set(clip,Buffer.from(preview))
   }
   for(const [i,p] of voices.entries()){
     const body='Make a voice note '+i
     await $('#text').fill(body)
     await $('#text').blur()
     await click('#settings');await click('#manageVoice')
     await page.locator('#voiceList button').filter({hasText:p.name}).tap({timeout:6000})
     await page.waitForFunction(label=>document.querySelector('#voiceList button[aria-pressed=true] span')?.textContent===label&&!document.querySelector('#voiceChoose').disabled,p.name,{timeout:5000})
     const result=await page.evaluate(async()=>Array.from(new Uint8Array(await window.fixtureBuffer(document.querySelector('#voicePreview').src)).slice(44+42000,44+48000)))
     assert.deepEqual(Buffer.from(result),(i?other:samples).subarray(42000,48000))
     if(p.fromPC&&!safari){await $('#voicePreview').evaluate(a=>a.play());await page.waitForFunction(()=>document.querySelector('#voicePreview').currentTime>0);await $('#voicePreview').evaluate(a=>a.pause())}
     await screenshot('named-voice-'+i)
     await click('#voiceChoose');assert.equal(await $('#chosenVoice span').textContent(),p.name)
     assert.equal(await $('#text').inputValue(),body)
     await click('#send')
     for(let n=0;n<60&&!sent.some(m=>m.body===body);n++)await page.waitForTimeout(80)
     assert.equal(sent.find(m=>m.body===body)?.voiceProfile?.clip,p.clip)
     assert(await $('#chosenVoice').isHidden())
     if(process.argv.includes('--voice-proof')){
       const file='work/voice-proof-102/'+i
       const {note,sourceHash}=JSON.parse(readFileSync(file+'.json'))
       assert.equal(sourceHash,digest(i?other:samples));assert.equal(note.voiceName,p.name)
       const attachment=readFileSync(file+'.dat')
       assert.equal(digest(attachment),note.sha256)
       const m=await context.sender.seal({author:'astra',note,body:'Voice note',reply:sent.find(x=>x.body===body).id})
       const bytes=await context.sender.photoSeal(attachment,m.id,'note')
       const up=await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':pc.token,'x-th-id':m.id,'x-th-device':device,'x-th-kind':'note'},body:bytes})
       assert(up.ok);await context.desk('send',m)
       const sel='#m-'+m.id+' '
       await $(sel+'.exportMovie').waitFor({timeout:10000})
       const movie=await $(sel+'.exportMovie').evaluate(async a=>(await window.fixtureBuffer(a.href)).byteLength)
       assert.equal(movie,attachment.length-note.projectBytes)
       if(!safari){
         await $(sel+'.notePlay').tap()
         await page.waitForFunction(sel=>Number(document.querySelector(sel+'.noteSeek')?.value)>.24,sel,{timeout:6500})
         await $(sel+'.notePlay').tap()
       }
       await $(sel+'.bubble').press('Space')
       assert.equal(await $('#messageVoice').textContent(),'Voice · '+p.name)
       await click('#messageActions .close')
       console.log('PASS '+p.name+' output tied to source PCM, MP4 and phone viewer')
     }
   }
   console.log('PASS 48 kHz originals, native hold, double tap for Details, manual and PC-enrolled encrypted previews, individual selections')
 }else if(process.argv.includes('--progress')){
   const folder=process.env.TH_PLAYBACK_NOTES
   const names=folder?['scanner','access']:['sample']
   const ids=[]
   for(const name of names){
     const project=readFileSync(folder?join(folder,name+'.thvn'):'voice-notes/sample.thvn')
     const attachment=folder?Buffer.concat([project,readFileSync(join(folder,name+'.mp4'))]):project
     const note={engine:'THVN',size:attachment.length,projectBytes:project.length,sha256:digest(attachment)}
     const env=await context.sender.seal({body:'Voice note',author:'astra',note})
     ids.push(env.id)
     const data=await context.sender.photoSeal(attachment,env.id,'note')
     assert((await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':pc.token,'x-th-id':env.id,'x-th-device':device,'x-th-kind':'note'},body:data})).ok)
     await context.desk('send',env)
   }
   await page.addInitScript(()=>{
     const proto=CanvasRenderingContext2D.prototype,move=proto.moveTo,measure=proto.measureText
     const media=HTMLMediaElement.prototype,clock=Object.getOwnPropertyDescriptor(media,'currentTime')
     window.countText=0
     proto.measureText=function(...a){if(this.canvas.className==='voiceFrame')window.countText++;return measure.apply(this,a)}
     proto.moveTo=function(x,y){
       if(this.canvas.className==='voiceFrame'&&Math.abs(y-this.canvas.height*.831)<.5)this.canvas.cursor=x
       return move.call(this,x,y)
     }
     Object.defineProperty(media,'currentTime',{...clock,get(){
       const value=clock.get.call(this)
       if(this instanceof HTMLAudioElement){
         if(this.src&&this.src.startsWith('blob:'))window.activeSound=this
         if(window.holdTime&&value>=.95&&value<1.97)return .95
       }
       return value
     }})
   })
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   for(const id of ids.toReversed()){
     const name=names[ids.indexOf(id)]
     for(const pane of ['chat','outputs']){
       const sel=pane==='chat'?'#m-'+id:'#outputBody'
       if(pane==='outputs'){
         await $('#outputs').tap()
         await $('.outTile[data-output^="'+id+'"]').tap()
       }
       const toggle=$(sel+' .notePlay'),seek=$(sel+' .noteSeek')
       await $(sel+' .voiceFrame').scrollIntoViewIfNeeded()
       await page.waitForFunction(s=>!document.querySelector(s+' .noteSeek').disabled,sel)
       for(const hold of [false,true]){
         await seek.fill('0')
         await page.evaluate(flag=>{window.holdTime=flag;window.countText=0},hold)
         await toggle.tap()
         const stats=await page.evaluate(async s=>{
           const root=document.querySelector(s),canvas=root.querySelector('.voiceFrame'),input=root.querySelector('.noteSeek')
           const t=performance.now()
           let cursor=-1,seek=-1,last=t,lastSeek=t,maxGap=0,maxSeek=0,frames=0,changes=0
           while(performance.now()-t<2400){
             await new Promise(requestAnimationFrame)
             const now=performance.now()
             frames++
             if(canvas.cursor!==cursor){maxGap=Math.max(now-last,maxGap);last=now;changes++;cursor=canvas.cursor}
             if(input.value!==seek){maxSeek=Math.max(now-lastSeek,maxSeek);lastSeek=now;seek=input.value}
           }
           return {frames,changes,maxGap:Math.round(maxGap),maxSeek:Math.round(maxSeek),text:window.countText,seek}
         },sel)
         console.log(name,pane,hold?'clock held':'cold',JSON.stringify(stats))
         await toggle.tap()
         await page.waitForFunction(s=>document.querySelector(s+' .notePlay').ariaLabel==='Play voice note',sel)
         const at=await seek.inputValue()
         await page.waitForTimeout(180)
         assert.equal(await seek.inputValue(),at)
         await page.evaluate(()=>window.holdTime=false)
         await seek.fill('1.25')
         await page.waitForFunction(s=>Math.abs(Number(document.querySelector(s+' .noteSeek').value)-1.25)<.025,sel)
         assert(stats.changes>=18&&stats.maxGap<350&&stats.maxSeek<350&&Number(stats.seek)>2.0)
         if(hold){
           await toggle.tap()
           await page.waitForFunction(s=>Number(document.querySelector(s+' .noteSeek').value)>1.42,sel)
           const drift=await page.evaluate(async s=>{
             const bar=document.querySelector(s+' .noteSeek'),audio=window.activeSound
             const freeze=audio.currentTime
             Object.defineProperty(audio,'currentTime',{get:()=>freeze,configurable:true})
             audio.dispatchEvent(new Event('waiting'))
             const p=bar.valueAsNumber
             await new Promise(resolve=>setTimeout(resolve,240))
             const delta=Math.abs(bar.valueAsNumber-p)
             delete audio.currentTime
             audio.dispatchEvent(new Event('playing'))
             return delta
           },sel)
           assert(drift<.012)
           await page.waitForFunction(s=>Number(document.querySelector(s+' .noteSeek').value)>1.77,sel)
           await toggle.tap()
         }
       }
       if(pane==='outputs'){await click('#outputDetail .panelBack');await click('#outputGallery .close')}
     }
   }
   console.log('PASS measured cursor and seek bar from start, pause, replay and scrub in Chat and Outputs')
 }else if(process.argv.includes('--animated')||spacingOnly){
   const source=readFileSync(spacingOnly?'work/voice-originals/both-lines.thvn':'voice-notes/sample.thvn')
   const {attachment,projectBytes}=spacingOnly?{
     attachment:Buffer.concat([source,readFileSync('work/voice-originals/both-lines.mp4')]),projectBytes:source.length
   }:await (await import('../voice-notes/export.mjs')).voiceAttachment(source)
   // Live pages do not allow fetch(blob:) under connect-src. Track the
   // actual Blob backing each live link and exercise normal download behavior.
   await page.addInitScript(()=>{
     const make=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL)
     const blobs=window.voiceBlobLinks=new Map()
     URL.createObjectURL=file=>{const url=make(file);blobs.set(url,file);return url}
     URL.revokeObjectURL=url=>{blobs.delete(url);return revoke(url)}
   })
   if(spacingOnly)await page.addInitScript(()=>{
     window.Audio=new Proxy(window.Audio,{construct(Audio,args){
       const audio=Reflect.construct(Audio,args)
       window.voiceActionAudio=audio
       return audio
     }})
   })
   const note={engine:'THVN',size:attachment.length,sha256:digest(attachment),projectBytes,captioned:true}
   const dream=process.argv.includes('--current-dream')
   const m=await context.sender.seal(dream?{body:'A spare umbrella',author:'system',agentLabel:'Dreaming',note:{...note,captioned:false}}:{body:'The latest dispatch.',author:'astra',note})
   const bytes=await context.sender.photoSeal(attachment,m.id,'note')
   const up=await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':pc.token,'x-th-id':m.id,'x-th-device':device,'x-th-kind':'note'},body:bytes})
   assert(up.ok);await context.desk('send',m)
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await $('.voiceFrame').waitFor()
   const expand=async()=>{
     await $('.voiceFrame').tap()
     await $('.voiceZoom[open] .voiceFrame').waitFor()
     assert(await $('.voiceZoom .voiceFrame').evaluate(n=>{
       const r=n.getBoundingClientRect()
       const sheet=n.closest('dialog'),frame=sheet.getBoundingClientRect()
       return Math.abs(r.width-innerWidth)<1&&r.height>100&&Math.abs(frame.height-innerHeight)<1&&getComputedStyle(n).objectFit==='contain'&&sheet.scrollWidth<=innerWidth+1
     }))
   }
   const shrink=async()=>{
     await $('.voiceZoom .voiceFrame').tap()
     await $('.animatedNote .voiceFrame').waitFor()
     assert.equal(await $('.voiceZoom').count(),0)
   }
   if(!spacingOnly){
     await expand()
     assert.equal(await $('.voiceZoom .voiceSource .exportMovie').count(),1)
     assert.equal(await $('.voiceZoom .voiceControls').count(),1)
     await screenshot('voice-full')
     if(await $('.voiceZoom .voiceControls').isVisible()){
       await $('.voiceZoom .showTranscript').tap()
       await $('.voiceZoom .spokenText').waitFor()
       assert.match(await $('.voiceZoom .spokenText').textContent(),/tortoise/i)
       await screenshot('voice-transcript')
       await $('.voiceZoom .showTranscript').tap()
       await $('.voiceZoom .noteSeek').fill('1.2')
       assert(Math.abs(Number(await $('.voiceZoom .noteSeek').inputValue())-1.2)<.1)
       await $('.voiceZoom .notePlay').tap()
       await page.waitForFunction(()=>Number(document.querySelector('.voiceZoom .noteSeek').value)>1.4)
       await $('.voiceZoom .notePlay').tap()
       console.log('PASS full player play, pause, seek, transcript and MP4 action remain in the dialog')
     }
     await page.setViewportSize({width:793,height:393})
     await page.waitForFunction(()=>document.querySelector('.voiceZoom canvas')?.clientWidth===innerWidth)
     assert.equal(await $('.voiceZoom canvas').evaluate(n=>getComputedStyle(n).objectFit),'contain')
     await page.setViewportSize(primary)
     await shrink()
     assert.equal(await $('.animatedNote .notePlay').count(),1)
     console.log('PASS voice visual contains the whole frame on tap, rotation, and tap back')
   }
   assert(await $('.voiceFrame').evaluate(e=>e.width===900&&e.height===900&&e.getContext('2d').getImageData(220,260,1,1).data[3]===255))
   if(dream)assert.match(await $('#m-'+m.id).textContent(),/Dreaming/)
   else assert.match(await $('#m-'+m.id+' .markdown').textContent(),/latest dispatch/)
   const movieLink=$('.animatedNote .exportMovie')
   await movieLink.waitFor()
   assert.equal(await movieLink.getAttribute('download'),'voice-note.mp4')
   assert.equal(await movieLink.textContent(),'MP4')
   const checkActions=async()=>{
     const geometry=await movieLink.evaluate(a=>{
       const row=a.closest('.voiceSource')
       const ctx=document.createElement('canvas').getContext('2d')
       const boxes=[...row.querySelectorAll('.voiceOriginal,.voiceSeparator,a')].map(node=>{
         const text=node.firstChild,range=new Range(),label=text.textContent.trim()
         const offset=text.textContent.indexOf(label)
         range.setStart(text,offset);range.setEnd(text,offset+1)
         const first=range.getBoundingClientRect(),style=getComputedStyle(node)
         range.setStart(text,offset+label.length-1);range.setEnd(text,offset+label.length)
         const last=range.getBoundingClientRect()
         ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
         const leftInk=ctx.measureText(label[0]),rightInk=ctx.measureText(label.at(-1))
         return {left:first.left-leftInk.actualBoundingBoxLeft,right:last.left+rightInk.actualBoundingBoxRight,
           baseline:first.top+(leftInk.fontBoundingBoxAscent||0)}
       })
       const gaps=boxes.flatMap((box,i)=>i%2?[box.left-boxes[i-1].right,boxes[i+1].left-box.right]:[])
       const baselines=boxes.map(box=>box.baseline)
       const links=[...row.querySelectorAll('a')].map(link=>link.getBoundingClientRect().toJSON())
       return {viewport:innerWidth,labels:row.textContent.trim(),gaps,baselineSpread:Math.max(...baselines)-Math.min(...baselines),
         links,overflow:row.scrollWidth-row.clientWidth}
     })
     assert.match(geometry.labels,/^Original - Save - MP4(?: - Open audio file)?$/)
     assert(geometry.baselineSpread<.6,JSON.stringify(geometry))
     assert(geometry.gaps.every(gap=>gap>=4.5)&&Math.max(...geometry.gaps)-Math.min(...geometry.gaps)<=2.5,JSON.stringify(geometry))
     const minWidth=geometry.links.length===3?40:44
     assert(geometry.overflow<=1&&geometry.links.every((r,i)=>r.width>=minWidth&&r.height>=44&&(!i||r.left>=geometry.links[i-1].right-1)),JSON.stringify(geometry))
     console.log('Voice action geometry',JSON.stringify({viewport:geometry.viewport,labels:geometry.labels,
       inkGaps:geometry.gaps.map(g=>+g.toFixed(2)),baselineSpread:geometry.baselineSpread,
       tapTargets:geometry.links.map(r=>[+r.width.toFixed(2),r.height])}))
   }
   await checkActions()
   const movie=await movieLink.evaluate(async a=>{const b=new Uint8Array(await window.voiceBlobLinks.get(a.href).arrayBuffer());return [b.length,String.fromCharCode(...b.slice(4,8))]})
   assert.deepEqual(movie,[attachment.length-projectBytes,'ftyp'])
   if(!safari){
     const download=page.waitForEvent('download')
     await movieLink.tap()
     const saved=await download
     assert.equal(saved.suggestedFilename(),'voice-note.mp4')
     assert.equal(digest(readFileSync(await saved.path())),digest(attachment.subarray(projectBytes)))
   }
   assert.match(await $('.voiceSource a').getAttribute('download'),/thvn/)
   assert.equal(await $('.voiceSource a').evaluate(el=>window.voiceBlobLinks.get(el.href).size),source.length)
   await page.waitForFunction(()=>!document.querySelector('.noteSeek').disabled||document.querySelector('.voiceControls').hidden)
   if(spacingOnly){
     if(!await $('.voiceFallback').count())await page.evaluate(()=>window.voiceActionAudio.dispatchEvent(new Event('error')))
     const backup=$('.voiceFallback a')
     await backup.waitFor()
     assert.equal(await backup.textContent(),'Open audio file')
     assert.match(await backup.getAttribute('href'),/^blob:/)
     await checkActions()
     await screenshot('voice-action-spacing')
   }else if(await $('.voiceControls').isVisible()){
     await $('.noteSeek').fill('3.4')
     await page.waitForFunction(()=>document.querySelector('.voiceFrame').ariaLabel?.includes('passed the sign')||document.querySelector('.voiceFrame').getAttribute('aria-label').includes('passed the sign'))
     await screenshot('animated')
     const before=await $('.noteSeek').inputValue()
     await expand();await shrink()
     assert.equal(await $('.noteSeek').inputValue(),before)
     await $('.notePlay').tap()
     await expand()
     await page.waitForFunction(()=>Number(document.querySelector('.noteSeek').value)>3.65)
     await shrink()
     console.log('PASS zoom preserves paused playback and keeps the playing note advancing')
     const moved=await page.evaluate(async()=>{
       const start=performance.now(),values=new Set()
       while(performance.now()-start<720){
         await new Promise(requestAnimationFrame)
         values.add(document.querySelector('.noteSeek').value)
       }
       return values.size
     })
     assert(moved>=7,'Progress must update between timeupdate events')
     await $('.notePlay').tap()
     await page.waitForFunction(()=>document.querySelector('.notePlay')?.getAttribute('aria-label')==='Play voice note')
     const held=await $('.noteSeek').inputValue();await page.waitForTimeout(150)
     assert.equal(await $('.noteSeek').inputValue(),held)
     await $('.noteSeek').fill('1.2')
     await $('.notePlay').tap()
     await page.waitForFunction(()=>Number(document.querySelector('.noteSeek').value)>1.48)
     await $('.notePlay').tap()
     await page.waitForFunction(()=>document.querySelector('.notePlay')?.getAttribute('aria-label')==='Play voice note')
   }
   await $('.showTranscript').tap()
   assert.match(await $('.spokenText').textContent(),spacingOnly?/uploaded my mind/:/appealing the result/)
   await page.reload()
   await $('.voiceFrame').waitFor()
   assert(await $('.voiceNote').evaluate(el=>el.clientWidth+1>=el.scrollWidth))
   if(dream){
     assert.equal(await page.locator('#m-'+m.id).count(),1)
     assert.match(await $('#m-'+m.id).textContent(),/Dreaming/)
     console.log('PASS single Dreaming attribution on the actual Chat note and after reload')
   }
   console.log('PASS encrypted inline animated note, canvas, caption, transcript, saved container, reload and playback when a decoder is available')
 }else if(process.argv.includes('--thinking')){
   const m=await message(5)
   await meters.activity(m.id,'Astra','working','Thinking',device,true,'worker/astra')
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await $('.activityLine').waitFor()
   assert.match(await $('#activity').textContent(),/AstraThinking/)
   await $('.activityLine .agentArt[data-agent="worker/astra"] img').waitFor()
   await meters.activity(m.id,'Astra','checking','Checking the new toolbar',device,true,'worker/astra')
   const info=await context.sender.seal({author:'astra',body:'I reproduced the jump.',reply:m.id,ongoing:true})
   await context.desk('send',info)
   await $('#m-'+info.id).waitFor()
   assert(await $('#activity').isVisible())
   await page.reload()
   await $('.activityLine').waitFor()
   assert.match(await $('#activity').textContent(),/Checking the new toolbar/)
   await meters.activity(m.id,'Astra · macbroke','working','Testing the shared plan',device,true)
   await $('.activeNames').waitFor()
   assert.equal(await $('.activeNames').textContent(),'2 agents thinking')
   assert.equal(await page.locator('.activityDots .agentArt').count(),2)
   await $('.activityDots .agentArt img').waitFor()
   assert.equal(await $('.activityDots .agentArt svg').count(),1)
   await screenshot('joined-collapsed')
   await click('.activeNames')
   await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===2)
   await page.locator('.activityLine').filter({hasText:'AstraChecking'}).locator('.agentArt img').waitFor()
   assert.equal(await page.locator('.activityLine').filter({hasText:'macbroke'}).locator('.agentArt svg').count(),1)
   await screenshot('active-turn')
   const anchor=$('#conversation .agentByline')
   const pos=await $('#conversation').evaluate(n=>n.scrollTop)
   await $('#text').fill('Draft stays here')
   await anchor.tap()
   await $('.agentFocus h3').waitFor()
   assert.equal(await $('.agentFocus h3').textContent(),'Astra')
   const profile=await $('.agentFocus').evaluate(node=>{
     const image=node.querySelector('.agentArt').getBoundingClientRect()
     const bio=node.querySelector('.agentBio')
     return {width:image.width,artRight:image.right,bioLeft:bio.getBoundingClientRect().left,
       align:getComputedStyle(bio).textAlign,overflow:node.scrollWidth-node.clientWidth}
   })
   assert(profile.width>78&&profile.artRight<profile.bioLeft&&profile.align==='left'&&profile.overflow<=1)
   await click('#agents .close')
   assert.equal(await $('#text').inputValue(),'Draft stays here')
   assert(Math.abs((await $('#conversation').evaluate(n=>n.scrollTop))-pos)<2)
   console.log('PASS Chat sender opens correct profile with draft and scroll preserved')
   await meters.activity(m.id,'Astra · macbroke','idle','',device,true)
   await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===1)
   assert.equal(await $('.activityLine strong').textContent(),'Astra')
   const final=await context.sender.seal({author:'astra',body:'The check passed.',reply:m.id})
   await context.desk('send',final)
   await $('#m-'+final.id).waitFor()
   assert(await $('#activity').isHidden())
   await click('#openAgents')
   await page.locator('.agentEntry').filter({hasText:'Dreamer'}).waitFor()
   await $('#agents').evaluate(async sheet=>{await Promise.all(sheet.getAnimations().map(animation=>animation.finished))})
   const sheetBounds=()=>$('#agents').evaluate(sheet=>{
     const {top,bottom}=sheet.getBoundingClientRect()
     return {top,bottom}
   })
   const rosterBounds=await sheetBounds()
   await page.locator('.agentEntry').filter({hasText:'Dreamer'}).tap()
   assert.match(await $('.agentFocus').textContent(),/Dreamer.*Painting.*qwen3.5:9b/)
   assert.equal(await $('.agentFocus .agentCompose').count(),0)
   assert.deepEqual(await sheetBounds(),rosterBounds,'The shortest profile keeps the roster sheet height')
   await $('#agentBack').tap()
   assert.deepEqual(await sheetBounds(),rosterBounds)
   await page.locator('.agentEntry').filter({hasText:'Hares'}).tap()
   assert.match(await $('.agentFocus').textContent(),/Also answers to Rabbit or Rabbits/)
   assert.deepEqual(await sheetBounds(),rosterBounds,'A profile with a composer keeps the roster sheet height')
   await click('#agents .close')
   const oldHorse=await context.sender.seal({author:'sol',agentLabel:'Sol Medium',body:'Older worker progress without a profile ID.'})
   await context.desk('send',oldHorse)
   const horseFace=$('#m-'+oldHorse.id+' .agentArt[data-agent="worker/gpt-6.2-sol/default/medium"] img')
   await horseFace.waitFor()
   const localSource=await message(6)
   await meters.activity(localSource.id,'Turtle','working','Checking the local queue',device,true,'local/qwen4')
   await page.locator('.activityLine .agentArt[data-agent="local/qwen4"] img').waitFor()
   await meters.activity(localSource.id,'Hares','working','Reviewing a local assignment',device,true,'local/spark4')
   await page.locator('.activityDots .agentArt[data-agent="local/qwen4"] img').waitFor()
   await page.locator('.activityDots .agentArt[data-agent="local/spark4"] img').waitFor()
   await click('.activeNames')
   assert.deepEqual(await page.locator('.activityLine strong').allTextContents(),['Turtle','Hares'])
   await meters.activity(localSource.id,'Turtle','idle','',device,true,'local/qwen4')
   await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===1&&document.querySelector('.activityLine strong')?.textContent==='Hares')
   await meters.activity(localSource.id,'Hares','idle','',device,true,'local/spark4')
   await $('#activity').waitFor({state:'hidden'})
   const checkNames=[['luna','worker/gpt-6-luna/low/low','Luna Light','Luna Medium'],['sol','worker/gpt-6.2-sol/default/medium','Sol Light','Horse'],['astra','worker/gpt-6.3-astra/repo-discovery/high','Astra','Repo Scout'],['sol','coordinator','Sol','Sol']]
   for(const [author,agentKey,agentLabel,name] of checkNames){
     const msg=await context.sender.seal({author,agentKey,agentLabel,body:'This is my own message.'})
     await context.desk('send',msg)
     const sender=$('#m-'+msg.id+' .agentByline')
     await sender.waitFor()
     assert.equal(await sender.textContent(),name)
     await sender.tap()
     await $('.agentFocus h3').waitFor()
     assert.equal(await $('.agentFocus h3').textContent(),name)
     if(name==='Repo Scout')assert.match(await $('.agentFocus p').textContent(),/Public projects/)
     await click('#agents .close')
   }
   await page.reload()
   await page.waitForFunction(()=>[...document.querySelectorAll('#conversation .agentByline')].some(b=>b.textContent==='Luna Medium'))
   assert(!/Luna Light|Sol Light/.test(await $('#conversation').textContent()))
   await click('#openAgents');await $('.agentEntry').waitFor()
   await screenshot('real-profile-labels')
   await click('#agents .close')
   console.log('PASS Luna Medium, Horse, Repo Scout and Sol coordinator profile taps and reload')
   console.log('PASS Thinking at start, intermediate update stays active after reload, live Mac label, individual idle, final clears')
 }else if(process.argv.includes('--photos')){
   async function photo(owner,body,captioned,reply){
     const keys=owner?context.user:context.sender
     const packet=await keys.seal({body,author:owner?'you':'astra',photo:{count:1,width:200,height:200,captioned},reply})
     const bytes=await keys.photoSeal(Buffer.from(art.image,'base64'),packet.id,'photo')
     const up=await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':owner?phone.token:pc.token,'x-th-id':packet.id,'x-th-device':device,'x-th-kind':'photo'},body:bytes})
     assert(up.ok)
     await (owner?context.mobile:context.desk)('send',packet)
     return '#m-'+packet.id
   }
   const old=await photo(true,'Photo')
   const captioned=await photo(false,'A real caption')
   const literal=await photo(true,'Photo',true)
   const bare=await photo(false,'Photo',false,old.slice(3))
   const fresh=await photo(true,'Photo',false)
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await $(bare+' .picture img').waitFor({state:'attached'})
   for(const sel of [fresh,old,bare]){
     const v=await $(sel+' .bubble').evaluate(b=>[b.classList.contains('imageOnly'),getComputedStyle(b).padding,getComputedStyle(b).backgroundColor,b.textContent])
     assert.deepEqual(v.slice(0,3),[true,'0px','rgba(0, 0, 0, 0)'])
     assert.notEqual(v[3],'Photo')
   }
   assert.match(await $(captioned+' .bubble').textContent(),/A real caption/)
   assert.match(await $(literal+' .bubble').textContent(),/Photo/)
   assert.equal(await page.locator(literal+' .imageOnly').count(),0)
   await screenshot('image-alone')
   await $(bare+' .cited').tap();await $('#replyTrail .imageOnly').waitFor()
   await click('#replyTrail .close')
   await $(bare+' .picture').tap()
   await page.waitForFunction(()=>document.querySelector('dialog[open] img')?.naturalWidth>0)
   console.log('PASS bare legacy and new photo messages, caption including literal Photo, nested preview and image tap')
 }else if(process.argv.includes('--footer')){
   for(let i=0;i<18;i++)await message(5)
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   const verifyFooter=async board=>{
     const a=await page.evaluate(()=>{
       const rect=id=>document.getElementById(id).getBoundingClientRect()
       const nav=rect('tabs'),buttons=[...document.querySelectorAll('#tabs button:not([hidden])')].map(b=>b.getBoundingClientRect())
       return {top:nav.top,end:nav.bottom,inside:buttons.every(r=>r.x>=0&&r.right<=innerWidth&&r.top>=nav.top&&r.height>=39),count:buttons.length,space:innerHeight-Math.max(...buttons.map(r=>r.bottom)),composer:rect('dock').bottom,tasks:rect('workspace').bottom}
     })
     assert.equal(a.count,8);assert(a.inside,JSON.stringify(a));assert(a.space>=34&&a.space<42,JSON.stringify(a))
     assert(Math.abs((board?a.tasks:a.composer)-a.top)<1,JSON.stringify(a))
   }
   const checkGroup=async()=>{
     const status=await page.evaluate(()=>{
       const ids=['all','attention','tasksTab','readerTab','openAgents','ratings','outputs','settings']
       const nodes=ids.map(id=>document.getElementById(id)),r=nodes.map(el=>el.getBoundingClientRect())
       const weight=el=>getComputedStyle(el).fontWeight
       const selected=nodes.slice(0,4).filter(n=>n.getAttribute('aria-pressed')==='true')
       return {order:nodes.every((el,i)=>!i||r[i].left>=r[i-1].right-1),gap:r[3].left-r[2].right,right:r[4].left-r[3].right,
         active:selected.map(weight),idle:nodes.slice(0,4).filter(el=>!selected.includes(el)).map(weight)}
     })
     assert(status.order&&status.gap>=12&&status.right<=2,JSON.stringify(status))
     assert.equal(new Set(status.idle).size,1)
     assert.equal(status.active.length,1)
     return status.active[0]
   }
   const activeWeight=await checkGroup()
   await verifyFooter(false);await screenshot('footer')
   await $('#readerTab').tap();await page.frameLocator('#readerWindow').locator('#rPage .rAtlas').waitFor({timeout:12000}).catch(async e=>{
     if(process.argv.includes('--trace-101'))console.log('reader state',await $('#readerNotice').textContent(),await Promise.all(page.frames().map(f=>f.evaluate(()=>document.body.innerText.slice(0,60)).catch(()=>''))))
     throw e
   })
   assert.equal(await checkGroup(),activeWeight)
   await screenshot('footer-reader')
   for(const [button,dialog] of [['openAgents','agents'],['ratings','scores'],['outputs','outputGallery'],['settings','preferences']]){
     await $('#'+button).tap()
     await $('#'+dialog+'[open]').waitFor({timeout:4000})
     await page.keyboard.press('Escape')
     await $('#'+dialog).waitFor({state:'hidden',timeout:4000})
     assert(await $('#reader101').isVisible())
   }
   await $('#all').tap()
   console.log('PASS all eight footer taps, 101 grouped next to Agents, matching active and inactive font weights')
   await click('#attention');await verifyFooter(false)
   await click('#tasksTab');await verifyFooter(true);await screenshot('foot-tasks')
   await click('#all')
   await $('#text').tap()
   await $('#text').fill('A note above the keyboard')
   assert(await $('#tabs').isHidden())
   await page.setViewportSize({width:393,height:461})
   await page.waitForTimeout(200)
   assert(await $('#tabs').isHidden())
   assert(await $('#composer .bar').evaluate(e=>Math.abs(innerHeight-e.getBoundingClientRect().bottom-4)<1))
   await screenshot('footer-keyboard')
   await $('#text').blur()
   await page.setViewportSize(primary)
   await page.waitForTimeout(180)
   await verifyFooter(false)
   assert.equal(await $('#text').inputValue(),'A note above the keyboard')
   console.log('PASS footer controls, 34px home area, Chat, Cards, Tasks, simulated keyboard, focus and draft')
 }else if(process.argv.includes('--reading-position')){
   const post=async (text,reply,owner=false,detail)=>{
     const packet=await (owner?context.user:context.sender).seal({author:owner?'you':'astra',body:text,reply,detail})
     await (owner?context.mobile:context.desk)('send',packet)
     return packet.id
   }
   const ids=[]
   for(let i=0;i<86;i++)ids.push(await post('Reading marker '+i+' · '+('This sentence stays on the same line. '.repeat(i%4+1)),null,i%3===0,i===70?'Details to keep open':undefined))
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await page.waitForTimeout(1100)
   const chat=$('#conversation')
   const gap=()=>chat.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)
   const place=async pixels=>{
     await chat.evaluate((b,g)=>b.scrollTop=b.scrollHeight-b.clientHeight-g,pixels)
     await page.waitForTimeout(150)
     const focus=await chat.evaluate(b=>{
       const top=b.getBoundingClientRect().top
       const article=[...b.querySelectorAll('article')].find(a=>a.querySelector('.bubble')?.getBoundingClientRect().bottom>=top+80)
       return [article.id,article.querySelector('.bubble').getBoundingClientRect().top,b.scrollTop]
     })
     return focus
   }
   const stays=async ([id,y],reason)=>{
     await page.waitForTimeout(180)
     const delta=await page.evaluate(([id,y])=>document.getElementById(id)?.querySelector('.bubble')?.getBoundingClientRect().top-y,[id,y])
     console.log(reason,'screen movement',delta)
     assert(Math.abs(delta)<=1,reason+' shifted the visible message by '+delta+' px')
   }
   const arrived=async id=>{await $('#m-'+id).waitFor({state:'attached'});await page.waitForTimeout(130)}
   assert(Math.abs(await gap())<=1)
   const first=await place(765)
   await screenshot('held-before')
   const incoming=await post('New answer while I am reading',ids[84])
   await arrived(incoming)
   await screenshot('held-after')
   await stays(first,'Page-window rollover')
   const batch=await Promise.all(Array.from({length:9},(_,i)=>post('Incoming answer '+i+' '+('More text. '.repeat(i)),ids[84])))
   await arrived(batch.at(-1))
   await stays(first,'Burst of nine replies')
   assert(await $('#latest').isVisible())
   const signal=async(phase,seq)=>{
     const packet=await context.sender.seal({kind:'activity',body:'Checking a long reader status above the composer',reply:ids[75],label:'Astra',phase,observedAt:Date.now()})
     streams.push({...packet,seq,at:Date.now()})
   }
   const composerUnderlap=selector=>page.evaluate(selector=>{
     const chat=document.querySelector('#conversation')
     const edge=chat.getBoundingClientRect().bottom
     const clip=getComputedStyle(chat).clipPath
     const inset=Number(clip.match(/inset\([^ ]+ [^ ]+ ([\d.]+)px/)?.[1]||0)
     return edge-inset-document.querySelector(selector).getBoundingClientRect().top
   },selector)
   assert(await composerUnderlap('#composer .bar')>0,'Messages must underlap the plain composer')
   await signal('working',1)
   await $('#activity .activityText').waitFor()
   await stays(first,'Activity expanded')
   assert(await composerUnderlap('#activity')>0,'Messages must underlap the joined Thinking header')
   const second=await place(12)
   const near=await post('Only twelve pixels above the end',ids[75])
   await arrived(near)
   await $('#activity').waitFor({state:'hidden'})
   await stays(second,'Just above the bottom while activity closes')
   const exact=await place(3)
   const exactReply=await post('Still reading just above the bottom',ids[84])
   await arrived(exactReply)
   await stays(exact,'Three pixels from the bottom')
   const pixel=await place(1)
   await arrived(await post('A one-pixel gap is already above the bottom.',ids[84]))
   await stays(pixel,'One pixel from the bottom')
   const change=await place(900)
   const above=await chat.evaluate(b=>{
     const a=[...b.querySelectorAll('article')].find(a=>a.getBoundingClientRect().bottom<b.getBoundingClientRect().top)
     a.dataset.grow='yes'
     return a.id
   })
   assert(above)
   await page.evaluate(async id=>{
     const c=document.createElement('canvas');c.width=170;c.height=192
     const blob=await new Promise(resolve=>c.toBlob(resolve))
     const url=URL.createObjectURL(blob)
     const img=new Image()
     try{
       img.src=url
       await img.decode()
       document.getElementById(id).append(img)
     }finally{URL.revokeObjectURL(url)}
   },above)
   await stays(change,'Late image above the reading position')
   await page.evaluate(id=>document.querySelector('#'+id+' > img').remove(),above)
   await stays(change,'Content above the reading position shrank')
   await chat.evaluate(b=>{b.scrollTop=250})
   await page.waitForTimeout(220)
   const older=await chat.evaluate(b=>{const e=[...b.querySelectorAll('article .bubble')].find(e=>e.getBoundingClientRect().top>b.getBoundingClientRect().top+250);return [e.closest('article').id,e.getBoundingClientRect().top]})
   await chat.evaluate(b=>b.scrollTop-=150)
   await page.waitForTimeout(320)
   await stays([older[0],older[1]+150],'Loading the previous page')
   const another=await post('Reply after an older page loaded',ids[84])
   await arrived(another);await stays([older[0],older[1]+150],'Reply after earlier history')
   await click('#latest')
   await page.waitForTimeout(120)
   assert(Math.abs(await gap())<=1)
   const following=await post('When already at the bottom, follow the next reply.',ids[84])
   await arrived(following)
   assert(Math.abs(await gap())<1,'Bottom following stopped')
   console.log('PASS incoming messages keep visible content anchored, unread jump and bottom follow')
 }else if(process.argv.includes('--trail')){
   const post=async(body,reply,owner=false)=>{
     const packet=await (owner?context.user:context.sender).seal({author:owner?'you':'astra',body,reply})
     await (owner?context.mobile:context.desk)('send',packet)
     return packet.id
   }
   const start=await post('**Original question**\n\n- Measure first\n- Report the units\n\n[Reference](https://example.org/units)')
   const mp3='https://p057.co/:bzr28mvmsd1v.mp3'
   const plain='My reply, including **literal** characters.\n'+mp3+("\nSee "+thMachineConfig.hubHostname+", or (https://example.org/")+('q'.repeat(65))+'?a=1&b=2).\n<script> javascript:alert(1)'
   const mine=await post(plain,start,true)
   for(let i=0;i<68;i++)await post('Another question '+i)
   const long=await post('**Method**\n\n'+('Use the same units in both columns. '.repeat(80))+'\n\nLast paragraph.',mine)
   const here=await post('Here is where I was reading.',long,true)
   const linkTest=await post(plain,undefined,true)
   for(let i=0;i<12;i++)await post('Later message '+i+' · One more paragraph to keep the view scrollable.')
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await $('#text').fill('Unsent test draft')
   await $('#text').blur()
   await page.waitForTimeout(1200)
   const own=$('#m-'+linkTest+' .bubble')
   await own.evaluate(e=>e.scrollIntoView({block:'center'}))
   await page.waitForTimeout(180)
   assert.equal(await own.textContent(),plain)
   assert.equal(await own.locator('script,strong').count(),0)
   assert.deepEqual(await own.locator('a').evaluateAll(items=>items.map(a=>a.href)),[mp3,(thMachineConfig.hubOrigin+"/"),'https://example.org/'+('q'.repeat(65))+'?a=1&b=2'])
   assert(await own.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&[...el.querySelectorAll('a')].every(a=>a.target==='_blank'&&a.rel==='noopener noreferrer')))
   await own.locator('a').first().evaluate(a=>document.addEventListener('click',e=>{window.tapped=e.target.href;e.preventDefault()},{once:true}))
   await own.locator('a').first().tap()
   assert.equal(await page.evaluate(()=>window.tapped),mp3)
   assert(!await $('#messageActions').isVisible())
   await screenshot('plain-links')
   await own.press('Space')
   assert.equal(await $('#excerpt a').first().getAttribute('href'),mp3)
   await click('#messageActions .close')
   await $('#m-'+here+' .cited').evaluate(e=>e.scrollIntoView({block:'center'}))
   await page.waitForTimeout(300)
   const top=()=>$('#conversation').evaluate(el=>el.scrollTop)
   const before=await top()
   assert(before>0)
   await $('#m-'+here+' .cited').tap()
   await $('#replyTrail[open]').waitFor()
   assert.equal(await $('#trailPosition').textContent(),'3 of 4')
   assert.equal(await $('#trailBody .markdown strong').textContent(),'Method')
   assert.equal(await top(),before)
   await screenshot('chain')
   const centers=async()=>page.evaluate(()=>['trailOlder','trailNewer'].map(id=>{
     const box=document.getElementById(id).getBoundingClientRect()
     return [box.x+box.width/2,box.y+box.height/2]
   }))
   const targets=await centers()
   const still=async()=>{assert.deepEqual(await centers(),targets)}
   const tapArrow=async(index,position)=>{
     await page.touchscreen.tap(...targets[index])
     assert.equal(await $('#trailPosition').textContent(),position+' of 4')
     await still()
   }
   await $('#trailBody .cited').tap()
   await still()
   assert.equal(await $('#trailPosition').textContent(),'2 of 4')
   assert.equal(await $('#trailBody .ownerText a').first().getAttribute('href'),mp3)
   console.log('PASS plain text, MP3 link tap, domain, punctuation, long URL, literal markup, Details and reply preview')
   assert.match(await $('#trailBody .ownerText').textContent(),/[*][*]literal[*][*]/)
   assert.equal((await $('#trailBody .cited span').textContent()).includes('**'),false)
   await screenshot('owner')
   await $('#trailBody .cited').tap()
   assert(await $('#trailOlder').isDisabled())
   assert.equal(await $('#trailBody .markdown strong').textContent(),'Original question')
   assert.equal(await page.locator('#trailBody li').count(),2)
   assert.equal(await $('#trailBody a').getAttribute('href'),'https://example.org/units')
   await screenshot('original')
   await still()
   await tapArrow(1,2);await tapArrow(1,3)
   const offset=await $('#trailBody').evaluate(el=>{el.scrollTop=320;return el.scrollTop})
   assert(offset>0)
   await still()
   await tapArrow(0,2)
   await page.evaluate(async()=>{
     const img=document.createElement('img')
     document.querySelector('#trailBody .bubble').append(img)
     const canvas=document.createElement('canvas')
     canvas.width=220;canvas.height=610
     img.src=canvas.toDataURL()
     await img.decode()
   })
   await still()
   await tapArrow(1,3)
   assert.equal(await $('#trailBody').evaluate(el=>el.scrollTop),offset)
   await tapArrow(1,4)
   assert(await $('#trailNewer').isDisabled())
   for(let i=0;i<2;i++){
     for(const k of [3,2,1])await tapArrow(0,k)
     for(const k of [2,3,4])await tapArrow(1,k)
   }
   console.log('PASS identical arrow centers through scrolling, changing heights, decoded image and repeated taps',targets)
   assert.match(await $('#trailBody').textContent(),/where I was reading/)
   assert.equal(await top(),before)
   await $('#replyTrail .close').tap()
   await page.waitForTimeout(300)
   assert.equal(await top(),before)
   assert.equal(await $('#text').inputValue(),'Unsent test draft')
   assert.equal(sent.length,0)
   console.log('PASS four-level reply chain across history pages, Markdown, owner text, two-way navigation, per-message position and Chat draft',before)
 }else if(process.argv.includes('--live-words')){
   const {activeWords}=await import('../control/wordbase-index.mjs')
   const index=activeWords()
   const app=page.frameLocator('#readerWindow'),r=sel=>app.locator(sel).first()
   await page.goto(origin+'/');await $('#starting').waitFor({state:'hidden'})
   await $('#readerTab').tap();await r('.rAtlas').waitFor({timeout:20000})
   await r('[data-route="words"]').tap()
   await r('.rWordRows [data-word]').waitFor({timeout:14000})
   assert.equal(await r('#rPage > .rLabel').textContent(),'Dictionary')
   const first=await r('.rWordRows [data-word]').getAttribute('data-word')
   assert(index.entry(first))
   const original=await r('.rCounts strong').textContent()
   console.log('Opened',first,original)
   await screenshot('live-words')
   if(process.argv.includes('--review-panel')){
     await r('.rReview summary').tap()
     await r('.rLowScore').waitFor()
     assert.match(await r('.rReview summary').innerText(),/rated/)
     await screenshot('live-review')
     await r('.rLowScore').tap()
     await r('.rDefinition .rSense').waitFor()
     assert.match(await r('.rDefinition .rLabel').innerText(),/jev/i)
     await r('#rBack').tap()
     await r('.rWordRows [data-word]').waitFor()
   }
   if(process.argv.includes('--advance-check')){
     await app.locator('.rCounts strong').filter({hasNotText:original}).first().waitFor({timeout:65000})
     console.log('Live count advanced without reopening',await r('.rCounts strong').textContent())
   }
   const recent=await r('.rWordRows [data-word]').getAttribute('data-word')
   const actual=index.entry(recent)
   await r('.rWordRows [data-word="'+recent+'"]').tap()
   await r('.rSense[data-spelling]').waitFor({timeout:13500})
   assert.equal(await r('.rSense h3').textContent(),recent)
   assert.deepEqual(await app.locator('.rSense p').allTextContents(),actual.senses.map((v,i)=>(i+1)+'. '+v))
   await screenshot('live-definition')
   await r('#rBack').tap()
   await r('input[aria-label="Filter dictionary"]').fill(first)
   await r('.rSense[data-spelling="'+first+'"]').waitFor({timeout:15000})
   await r('#rBack').tap()
   await r('#rSearch').fill(recent)
   await r('.rSense[data-spelling="'+recent+'"]').waitFor({timeout:17000})
   await r('#rSearch').fill('ca')
   await r('.rRelated .rWordRows [data-word]').waitFor({timeout:17000})
   assert.equal(await r('.rRelated .rLabel').textContent(),'Matching words')
   assert(!/word[ -]?base/i.test(await r('#rPage').innerText()))
   await r('#rSearch').fill('')
   await r('[data-route="vocabulary"]').tap()
   assert.match(await r('#rPage > .rLabel').textContent(),/^Dictionary\s*\/\s*PCA$/)
   const canvas=r('.rPlot')
   await r('.rPlot[data-loaded=yes]').waitFor({timeout:50000})
   const count=Number(await canvas.getAttribute('data-count'))
   assert(count>1000)
   const area=await canvas.boundingBox()
   const before=await canvas.getAttribute('data-selected')
   const driver=!safari?await page.context().newCDPSession(page):null
   const touch=async(type,x,y)=>{
     if(driver)await driver.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:area.x+area.width*x,y:area.y+area.height*y}]})
     else if(type==='touchStart'){await page.mouse.move(area.x+area.width*x,area.y+area.height*y);await page.mouse.down()}
     else if(type==='touchMove')await page.mouse.move(area.x+area.width*x,area.y+area.height*y,{steps:8})
     else await page.mouse.up()
   }
   await touch('touchStart',.35,.38)
   const startPick=await canvas.getAttribute('data-selected')
   await touch('touchMove',.72,.52)
   await page.waitForTimeout(130)
   const picked=await canvas.getAttribute('data-selected')
   assert.notEqual(picked,before);assert.notEqual(picked,startPick)
   await touch('touchEnd')
   await r('.rCurrent .rSense[data-spelling="'+picked+'"]').waitFor({timeout:16000})
   assert.equal(await canvas.getAttribute('data-selected'),picked)
   await screenshot('vocabmap')
   await r('button[aria-label="Zoom in"]').tap()
   await app.locator('.rScaleCaption').filter({hasText:'2×'}).waitFor({timeout:2500})
   await r('button[aria-label="Reset zoom"]').tap()
   await canvas.tap({position:{x:95,y:133}})
   await page.waitForTimeout(700)
   assert(await r('#rPage').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   console.log('PASS live entry read, global and prefix search, PCA map words',count,'drag and release',picked,'zoom, reset and tap')
 }else if(process.argv.includes('--pca')){
   await context.mobile('meter-preference',{packet:await context.user.seal({kind:'ratingSetting',body:'Scores',enabled:true})})
   for(let i=0;i<65;i++){
     const a=45+30*Math.cos(i*1.2),b=40+20*Math.sin(i*2.1)
     const scores=[a,a*.9+7,a*.7+17,80-a*.55,b,90-b*.94,35+.55*b,50+15*Math.cos(i*.15)]
     const ratings=scores.map((v,k)=>[Math.round(v+7*Math.sin((k+1)*i*.34)),79])
     samples.push({text:'Field notes '+i+' · '+('Testing the full message preview and the return to the map. ').repeat(6),result:{...samples[5].result,ratings}})
     await message(samples.length,false)
     if(i===34)await message(samples.length,false)
   }
   for(let i=0;i<6;i++)await message(5)
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await $('#ratings').tap()
   await page.waitForFunction(()=>document.querySelector('.scopeCount')?.textContent==='66 scored assistant messages')
   await $('.viewMode[data-mode=pca]').tap()
   await $('.pcaPoint').waitFor()
   assert.equal(await page.locator('.pcaTrait').count(),8)
   assert.equal(await page.locator('.pcaPoint').count(),65)
   assert.equal(await page.locator('.pcaAxis.row option').count(),8)
   await screenshot('pca')
   const panel=await $('.pcaPanel svg').boundingBox(),original=await $('.pcaWho').textContent()
   const driver=safari?null:await page.context().newCDPSession(page)
   const move=async(type,x,y)=>{
     x=panel.x+x*panel.width;y=panel.y+y*panel.height
     if(driver)await driver.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
     else if(type==='touchStart'){await page.mouse.move(x,y);await page.mouse.down()}
     else if(type==='touchMove')await page.mouse.move(x,y,{steps:8})
     else await page.mouse.up()
   }
   await move('touchStart',.1,.1)
   const down=await $('.pcaWho').textContent()
   await move('touchMove',.86,.8)
   await page.waitForTimeout(125)
   const held=await $('.pcaWho').textContent()
   assert.notEqual(down,held)
   await move('touchEnd',.86,.8)
   await page.waitForTimeout(200)
   assert.equal(await $('.pcaWho').textContent(),held)
   assert(await $('.pcaSnippet').evaluate(e=>e.clientHeight>=4*parseFloat(getComputedStyle(e).lineHeight)))
   await screenshot('pca-held')
   const twice=$('.pcaPoint[data-count="2"]')
   const box=await twice.boundingBox()
   const tap=()=>page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2)
   await tap()
   const id=await $('.pcaWho').innerText()
   assert(id.includes('2 here'),id)
   await tap()
   assert.notEqual(await $('.pcaWho').innerText(),id)
   await $('.pcaAxis.row select').selectOption('1')
   assert.equal(await $('.pcaAxis.col select').inputValue(),'0')
   await $('.pcaAxis.col select').selectOption('2')
   assert.equal(await page.locator('.pcaChip').count(),8)
   await page.locator('.pcaChip').nth(1).tap()
   assert.match(await $('.pcaLegend').textContent(),/Funny/)
   await screenshot('pca-trait')
   const chosen=await $('.pcaWho').textContent()
   await $('.pcaOpen').tap();await $('.readMessage').waitFor()
   await $('#scoreBack').tap()
   assert.equal(await $('.pcaWho').textContent(),chosen)
   assert.equal(await $('.pcaAxis.col select').inputValue(),'2')
   await $('.authorTab[data-author=me]').tap();await $('.pcaEmpty').waitFor()
   await $('.authorTab[data-author=agents]').tap()
   assert.equal(await $('.pcaAxis.row select').inputValue(),'1')
   for(const width of [primary.width]){
     await page.setViewportSize({width,height:793});await page.waitForTimeout(120)
     assert(await $('#scoreBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'PCA overflow at '+width)
     if(width===primary.width)await screenshot('pca-small')
   }
   console.log('PASS PCA, 8 axes, 66 messages, cycling a stack, independent groups, constant scores, preview and back, 393px')
 }else if(process.argv.includes('--history')){
   await context.mobile('meter-preference',{packet:await context.user.seal({kind:'ratingSetting',body:'Scores',enabled:true})})
   // Synthetic UI content with fixture scores. Never sent to a model.
   for(const n of [5,10])samples[n].text+='\n\n**Build log**\n\n- Stage one\n- Stage two\n\n[Read the notes](https://example.org/notes)\n\n| Check | Result |\n|---|---|\n| Mobile | Passed |\n\n'+('Long body with `inline code`. '.repeat(46))+'\n\nFinal line.'
   for(let i=0;i<180;i++){
     if(i%6===0)await message(5)
     await message(i%2===0?6:11,false)
   }
   await page.setViewportSize(primary)
   await page.goto(origin+'/')
   await $('#starting').waitFor({state:'hidden'})
   await click('#ratings')
   await page.waitForFunction(()=>document.querySelector('.scopeCount')?.textContent==='180 scored assistant messages')
   await $('.scoreStack').waitFor()
   assert.equal(await $('.scoreStack').getAttribute('data-layers'),'180')
   assert.equal(await $('.stackPosition').textContent(),'180 of 180')
   await screenshot('3d-many')
   await $('.stackRange').fill('38')
   assert.equal(await $('.stackPosition').textContent(),'38 of 180')
   assert.equal(await $('.authorTab[aria-pressed=true]').textContent(),'Agents')
   await $('.authorTab[data-author=me]').tap()
   assert.equal(await $('.scoreStack').getAttribute('data-layers'),'30')
   assert.equal(await $('.stackPosition').textContent(),'30 of 30')
   assert.equal(await $('.stackMessage strong').textContent(),'You')
   const checkSurface=async()=>{
     const result=await $('.scoreStack').evaluate(async el=>{
       await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
       const {data}=el.getContext('2d').getImageData(0,0,el.width,el.height)
       let glass=0,lit=0,gold=0
       for(let i=0;i<data.length;i+=4){
         if(data[i+3]>=36)lit++
         if(data[i+3]>=62&&data[i+3]<=175&&data[i+2]>data[i]+50)glass++
         if(data[i]>235&&data[i+1]>185&&data[i+2]<130&&data[i+3]>200)gold++
       }
       return {glass:glass/lit,gold}
     })
     assert(result.glass>.40&&result.gold>100,JSON.stringify(result))
   }
   await checkSurface()
   await screenshot('3d-owner')
   const field=await $('.scoreStack').boundingBox()
   const drag=async(x,y)=>{
     await page.mouse.move(field.x+field.width*.4,field.y+field.height*.35)
     await page.mouse.down()
     await page.mouse.move(field.x+field.width*(.4+x),field.y+field.height*(.35+y),{steps:9})
     await page.mouse.up()
   }
   await drag(.32,0)
   const rotation=await $('.scoreStack').getAttribute('data-angle')
   assert.notEqual(rotation,'0.00')
   await drag(0,.21)
   assert.notEqual(await $('.stackPosition').textContent(),'30 of 30')
   await $('.stackRange').fill('9')
   await checkSurface()
   await screenshot('3d-rotated')
   await drag(-.28,0)
   await checkSurface()
   await screenshot('3d-side')
   await drag(.28,0)
   await checkSurface()
   const beforeSwitch=await $('.scoreStack').getAttribute('data-angle')
   await click('.stackMessage')
   await $('.readMessage .ownerText').waitFor({timeout:3500})
   await checkTop('#scores')
   await slide('#scores .top')
   assert.equal(await $('.stackPosition').textContent(),'9 of 30')
   await $('.authorTab[data-author=agents]').tap()
   assert.equal(await $('.stackPosition').textContent(),'38 of 180')
   await $('.authorTab[data-author=me]').tap()
   assert.equal(await $('.scoreStack').getAttribute('data-angle'),beforeSwitch)
   assert.equal(await $('.stackPosition').textContent(),'9 of 30')
   assert.equal(await page.locator('article.you .scoreLine').count(),0)
   await $('.authorTab[data-author=agents]').tap()
   await click('.viewMode[data-mode=radar]')
   assert.equal(await page.locator('.conversationRadar .axisLabel').count(),8)
   assert.deepEqual(await page.locator('.conversationRadar .percent').allTextContents(),['38%','42%','46%','37%','10%','30%','37%','33%'])
   assert.equal(await $('.conversationRadar .percent').textContent(),'38%')
   assert.equal(await page.locator('.mapDot,#scoreBody select').count(),0)
   assert(await $('.conversationRadar').evaluate(svg=>[...svg.querySelectorAll('.axisLabel')].every(v=>{const r=v.getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight&&r.x>=0&&r.right<=innerWidth})))
   assert.equal(await page.locator('.trendRow').count(),8)
   assert.equal(await page.locator('.scoreMessage').count(),0)
   assert.equal(await page.locator('article.you .scoreLine').count(),0)
   assert(await $('#scoreBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   await screenshot('history')
   await click('.peakScore')
   assert.equal(await $('#scoresTitle').textContent(),'Message')
   await $('.readMessage .markdown').waitFor()
   assert.equal(await $('.readMessage .markdown strong').textContent(),'Build log')
   assert.equal(await page.locator('.readMessage li').count(),2)
   assert.equal(await $('.readMessage .markdown a').getAttribute('href'),'https://example.org/notes')
   assert.equal(await $('.readMessage .markdown a').getAttribute('target'),'_blank')
   assert.equal(await $('.readMessage .messageTable td').textContent(),'Mobile')
   assert(await $('#scoreBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   if(iphone)assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),[primary.width,primary.height,3])
   await screenshot('history-message')
   const lastLine=page.locator('.readMessage p').last()
   await lastLine.scrollIntoViewIfNeeded()
   await assert.doesNotReject(()=>lastLine.waitFor())
   assert.equal(await lastLine.textContent(),'Final line.')
   await click('.allScores')
   assert.equal(await $('#scoresTitle').textContent(),'Message scores')
   await click('#scoreBack')
   await $('.readMessage').waitFor()
   await click('#scoreBack')
   assert.equal(await $('.scopeCount').textContent(),'180 scored assistant messages')
   console.log('PASS '+(live?'published':'local')+' 180 agent and 30 personal slices kept separate, rotation and vertical drag, independent positions, aggregate math, drill-down and back')
 }else{
 const a=await message(5),b=await message(6,false,a.id),q=await message(7)
 await context.mobile('meter-preference',{packet:await context.user.seal({kind:'ratingSetting',body:'Scores',enabled:true})})
 const alone=await message(11,false)
 await meters.activity(q.id,'Astra','working','Reading the bus timetable to check the last evening departure and the connection at the next stop',device)
 await meters.activity(q.id,'Qwen4','working','Read 2 sections in 1 file',device,true)
 const stale=await context.sender.seal({kind:'meter',group:'appearance',body:'Old tint',content:{background:'#edf6ff'},stamp:Date.now(),ref:'color'})
 context.db.prepare("INSERT INTO meters(device,kind,ref,stamp,packet) VALUES(?,?,?,?,?)").run(device,'appearance','color',Date.now(),JSON.stringify(stale))
 await page.goto(origin+'/')
 const ready=async()=>{
   await $('#starting').waitFor({state:'hidden'})
   await page.waitForFunction(()=>document.querySelectorAll('.scoreLine').length===1)
   assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--chat-bg')),'')
   assert.equal(await page.locator('[id*="dream" i]').count(),0)
   assert.equal(await page.locator('article.you .scoreLine').count(),0)
   assert.equal(await $('#m-'+a.id+' .scoreLine').count(),0)
   assert.equal(await $('#m-'+alone.id+' .scoreLine').count(),0)
   assert.match(await $('#m-'+b.id+' .scoreLine').textContent(),/90% weird82% funny/)
   assert.equal(await $('.scoreWord b').evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)')
   await $('#activity .activeNames').waitFor()
   await click('.activeNames')
   await $('#activity .activityLine').waitFor()
   assert.match(await $('#activity').textContent(),/bus timetable/)
   assert.match(await $('#activity').textContent(),/Read 2 sections/)
 }
 await ready()
 await page.reload()
 await ready()
 await screenshot('chat')
 const progress=await page.evaluate(()=>{
   const line=document.querySelector('.activityText'),bubble=document.querySelector('#conversation .bubble'),hit=line.closest('button')
   return [parseFloat(getComputedStyle(line).fontSize),parseFloat(getComputedStyle(bubble).fontSize),hit.offsetHeight,line.scrollWidth>line.clientWidth]
 })
 assert(progress[0]===12&&progress[0]<progress[1]&&progress[2]>=40&&progress[3],JSON.stringify(progress))
 if(process.argv.includes('--sync')){
   assert(agentRequests.length)
   const n=agentRequests.length
   assert.deepEqual(agentRequests.at(-1),{...primary,scale:3})
   rosterStatus='2 open requests'
   for(let i=0;agentRequests.length===n&&i<150;i++)await page.waitForTimeout(110)
   assert(agentRequests.length>n)
   await page.waitForTimeout(900)
   const warmed=agentRequests.length
   await click('#openAgents')
   assert.equal(await $('.agentEntry .agentState').textContent(),rosterStatus)
   assert.equal(agentRequests.length,warmed)
   await click('.agentEntry')
   await $('.agentCompose textarea').fill('A draft I am still writing')
   await $('.agentCompose textarea').focus()
   rosterStatus='3 open requests'
   await page.waitForFunction(()=>document.querySelector('.agentFocus strong')?.textContent==='3 open requests')
   assert.equal(await $('.agentCompose textarea').inputValue(),'A draft I am still writing')
   assert(await $('.agentCompose textarea').evaluate(el=>el===document.activeElement))
   await click('#agents .close')
   const priorCount=agentRequests.length
   rosterStatus='4 open requests'
   await page.evaluate(()=>{
     Object.defineProperty(document,'hidden',{configurable:true,value:true})
     document.dispatchEvent(new Event('visibilitychange'))
   })
   await page.waitForTimeout(1200)
   assert.equal(agentRequests.length,priorCount)
   await page.evaluate(()=>{
     delete document.hidden
     document.dispatchEvent(new Event('visibilitychange'))
   })
   for(let i=0;agentRequests.length===priorCount&&i<35;i++)await page.waitForTimeout(80)
   assert.equal(agentRequests.length,priorCount+1)
   await page.waitForTimeout(800)
   await click('#openAgents')
   assert.equal(await $('.agentEntry .agentState').textContent(),rosterStatus)
   await click('#agents .close')
   console.log('PASS foreground recovery after visibility change')
   console.log('PASS closed-panel status refresh, instant open, focus and draft preserved on the next refresh',progress)
 }
 assert.equal(await page.locator('#activity .activityToggle').count(),1)
 await click('.activityToggle')
 assert.equal(await $('.activeNames').textContent(),'2 agents thinking')
 assert.equal(await page.locator('.activityPreview').count(),0)
 await screenshot('collapsed')
 await click('.activeNames')
 assert.equal(await page.locator('.activityPreview').count(),2)
 await page.locator('.activityLine').nth(1).click()
 assert.deepEqual(await page.locator('#activityLines strong').allTextContents(),['Turtle'])
 assert(!/bus timetable/.test(await $('#activityLines').textContent()))
 await click('#activityDetail .close')
 await page.locator('.activityLine').nth(0).click()
 assert.deepEqual(await page.locator('#activityLines strong').allTextContents(),['Astra'])
 await click('#activityDetail .close')
 const dual=$('#m-'+alone.id+' .bubble')
 await dual.tap();await dual.tap()
 await $('#messageActions[open]').waitFor({timeout:3000})
 await page.waitForTimeout(390)
 assert(!await $('#scores').isVisible())
 assert(await $('#excerpt').evaluate(el=>{
   const r=document.createRange();r.selectNodeContents(el)
   const selection=getSelection();selection.removeAllRanges();selection.addRange(r)
   const ok=selection.toString()===el.textContent&&getComputedStyle(el).userSelect!=='none'
   selection.removeAllRanges();return ok
 }))
 await click('#messageActions .close')
 await click('#m-'+alone.id+' .bubble')
 await $('#scores[open]').waitFor()
 assert.equal(await $('#scoresTitle').textContent(),'Message scores')
 assert.match(await $('.scoreExcerpt').textContent(),/Your build finished/)
 assert(await $('#scoreBack').isHidden())
 await click('#scores .close')
 await click('#m-'+q.id+' .bubble')
 assert(await $('#scores').isHidden())
 await $('#m-'+q.id+' .bubble').tap()
 await $('#messageActions[open]').waitFor({timeout:3400})
 await click('#messageActions .close')
 console.log('PASS group collapse, independent activity, touch double tap for both speakers, selection in Details and single tap for scores')
 await $('#m-'+alone.id+' .bubble').press('Space')
 await click('#rateReply')
 assert.match(await $('.scoreExcerpt').textContent(),/Your build finished/)
 await click('#scores .close')
 console.log('PASS quiet standalone update has full ratings in its menu, linked highlights exclude Cool, no tint or owner scores')
 await meters.activity(q.id,'Qwen4','idle','',device,true)
 await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===1)
 assert.match(await $('#activity').textContent(),/bus timetable/)
 await page.reload()
 await $('#activity .activityLine').waitFor()
 assert.match(await $('#activity').textContent(),/bus timetable/)
 assert.doesNotMatch(await $('#activity').textContent(),/Read 2 sections/)
 console.log('PASS same-request parallel progress, individual finish and durable activity recovery')
 await click('#m-'+b.id+' .scoreWord')
 await $('#scores .radar').waitFor()
 assert.equal(await page.locator('.radar circle').count(),8)
 assert.equal(await page.locator('.scoreTabs').count(),0)
 assert.equal(await page.locator('.axisLabel').count(),8)
 await screenshot('detail')
 await click('.axisLabel:last-child')
 assert.match(await $('.scoreDetailHead strong').textContent(),/Useful/)
 await page.locator('.axisLabel').nth(2).click()
 assert.match(await $('.scoreDetailHead strong').textContent(),/Weird/)
 await $('.scoreTrail').scrollIntoViewIfNeeded()
 await screenshot('trend')
 assert.equal(await page.locator('.scoreTrail circle').count(),2)
 await click('.stepMessage:last-child')
 assert.match(await $('.scoreExcerpt').textContent(),/Your build finished/)
 await $('.scoreScrub').evaluate(s=>{s.value='0';s.dispatchEvent(new Event('input'));s.dispatchEvent(new Event('change'))})
 assert.match(await $('.scoreExcerpt').textContent(),/Absolutely/)
 for(const width of [primary.width]){
   await page.setViewportSize(primary)
   assert(await page.evaluate(()=>['tabs','scoreBody'].every(k=>{const el=document.getElementById(k);return el.scrollWidth<=el.clientWidth+1})))
 }
 await page.setViewportSize(primary)
 await click('#scores .close')
 await meters.activity(q.id,'Astra','idle','',device)
 await $('#activity').waitFor({state:'hidden'})
 const partial=await message(9,false,q.id)
 await $('#m-'+partial.id).waitFor()
 await $('#m-'+partial.id+' .bubble').press('Space')
 await click('#rateReply')
 await $('.scoreRows').waitFor()
 assert.match(await $('.scoreRows').textContent(),/2 of 3 parts addressed/)
 await click('#scores .close')
 await click('#ratings')
 await $('.scoreStack').waitFor()
 assert.equal(await $('.scoreStack').getAttribute('data-layers'),'3')
 assert.deepEqual(await page.locator('.viewMode').allTextContents(),['3D history','Averages','1 vs 1','PCA'])
 assert.equal(await page.locator('.stackMetric').count(),8)
 assert.equal(await $('.stackPosition').textContent(),'3 of 3')
 await screenshot('3d')
 const stackBox=await $('.scoreStack').boundingBox()
 await page.mouse.move(stackBox.x+62,stackBox.y+130)
 await page.mouse.down()
 await page.mouse.move(stackBox.x+190,stackBox.y+130,{steps:7})
 await page.mouse.up()
 assert.notEqual(await $('.scoreStack').getAttribute('data-angle'),'0.00')
 await $('.stackStep').tap()
 assert.equal(await $('.stackPosition').textContent(),'2 of 3')
 assert.match(await $('.stackMessage').textContent(),/Your build finished/)
 await screenshot('3d-chosen')
 await click('.stackMessage')
 assert.match(await $('.scorePreview .markdown').textContent(),/Your build finished/)
 await click('#scoreBack')
 assert.equal(await $('.stackPosition').textContent(),'2 of 3')
 assert.notEqual(await $('.scoreStack').getAttribute('data-angle'),'0.00')
 await page.locator('.stackMetric').nth(1).tap()
 await $('.conversationRadar').waitFor()
 assert.match(await $('.ranking').textContent(),/Funny/)
 await click('.allTraits')
 console.log('PASS default 3D time stack, rotation, chronological slice, eight labels, Markdown and preserved selection')
 assert.equal(await $('#scoresTitle').textContent(),'Conversation scores')
 assert.equal(await page.locator('.scoreMessage,.scoreTabs,.scoreExcerpt').count(),0)
 assert.equal(await $('.scopeCount').textContent(),'3 scored assistant messages')
 assert.equal(await page.locator('.trendRow').count(),8)
 assert.equal(await $('.conversationRadar .percent').textContent(),'27%')
 assert.deepEqual(await page.locator('.conversationRadar .name').allTextContents(),['Cool','Funny','Weird','Bold','Curious','Warm','Vivid','Useful'])
 assert.equal(await page.locator('#scoreBody select,.scoreMap').count(),0)
 assert(await $('.conversationRadar').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
 await screenshot('radar')
 for(let i=0;i<8;i++){
   await page.locator('.conversationRadar .axisLabel').nth(i).tap()
   await $('.rankMessage').waitFor()
   const ranked=(await page.locator('.rankValue').allTextContents()).map(v=>parseInt(v))
   assert.equal(ranked.length,3)
   assert.deepEqual(ranked,[...ranked].sort((a,b)=>b-a))
   if(i===1){
     await screenshot('ranked')
     await click('.rankMessage')
     assert.match(await $('.scorePreview').textContent(),/Funny/)
     await click('#scoreBack')
     assert.match(await $('.ranking').textContent(),/Funny/)
   }
 }
 await click('.allTraits')
 await $('.traitHistory').scrollIntoViewIfNeeded()
 await screenshot('changes')
 for(const width of [primary.width]){
   await page.setViewportSize(primary)
   assert(await $('.traitHistory').evaluate(el=>[...el.querySelectorAll('.trendRow')].every(cell=>cell.scrollWidth<=cell.clientWidth+1)))
 }
 await page.setViewportSize(primary)
 await click('.viewMode[data-mode=compare]')
 assert.equal(await page.locator('.compareTrait').count(),8)
 assert.equal(await page.locator('#scoreBody select').count(),0)
 assert.match(await $('.pairMean').textContent(),/27% cool/)
 console.log('PASS eight-axis conversation radar, ranked messages on all traits, best-message shortcut and secondary comparison')
 assert.equal(await page.locator('.mapDot').count(),3)
 assert.equal(await page.locator('.mapPick').count(),2)
 assert.match(await $('.mapPick').textContent(),/Absolutely/)
 await screenshot('all')
 assert.equal(await page.locator('.playPair,.blindPick,.gameRecord,.guess').count(),0)
 assert.doesNotMatch(await $('#scores').textContent(),/Predict Cool|Which scored higher|Round [0-9]|Each dot|Tap a trait|Tap to read/i)
 assert.equal(await page.locator('.mapHint').count(),0)
 assert(await $('.mapPicks').evaluate(p=>p.getBoundingClientRect().top-document.querySelector('.pairMean').getBoundingClientRect().bottom<=12))
 await page.locator('.compareTrait').nth(1).tap()
 assert.match(await $('.pairMean').textContent(),/28% funny/)
 await click('.pairChoice.x')
 await page.locator('.compareTrait').nth(0).tap()
 for(const width of [primary.width]){
   await page.setViewportSize(primary)
   assert(await $('#scoreBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   assert(await $('.scoreMap').evaluate(el=>el.getBoundingClientRect().height>165))
 }
 await page.setViewportSize(primary)
 await $('.scoreMap').scrollIntoViewIfNeeded()
 const point=await page.locator('.mapDot').nth(1).boundingBox()
 await page.touchscreen.tap(point.x+point.width/2,point.y+point.height/2)
 await $('.scorePreview .markdown').waitFor()
 assert.equal(await $('#scoresTitle').textContent(),'Message')
 assert.equal(await page.locator('.mapPick,.scoreExcerpt,.radar').count(),0)
 assert.match(await $('.scorePreview .markdown').textContent(),/Your build finished/)
 assert.equal(await $('.scorePreview .markdown').innerHTML(),await $('#m-'+alone.id+' .markdown').innerHTML())
 assert(await $('.previewValues').evaluate(el=>[...el.querySelectorAll('span')].every(v=>v.clientHeight<55&&v.scrollWidth<=v.clientWidth+1)))
 if(iphone)assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),[primary.width,primary.height,3])
 await screenshot('preview')
 await click('.allScores')
 assert.equal(await $('#scoresTitle').textContent(),'Message scores')
 assert.match(await $('.scoreExcerpt').textContent(),/Your build finished/)
 await click('#scoreBack')
 await $('.scorePreview .markdown').waitFor()
 await click('#scoreBack')
 assert.equal(await $('.scopeCount').textContent(),'3 scored assistant messages')
 assert.match(await $('.pairMean').textContent(),/27% cool/)
 console.log('PASS toolbar aggregate excludes owner, trends, paired map, per-message drill-down and back across narrow screens')
 await click('#scores .close')
 await click('#openAgents')
 await page.waitForFunction(()=>document.querySelector('.agentArt img')?.naturalWidth>0)
 assert.equal(await page.locator('.agentEntry').count(),9)
 await screenshot('agents')
 await page.locator('.agentEntry').nth(1).click()
 await $('.agentFocus img').waitFor()
 await screenshot('portrait')
 assert.match(await $('.agentFocus').textContent(),/Ming/)
 await click('.agentBack')
 await click('#agents .close')
 await $('#text').fill('Keep this draft')
 const direct=async(key,body,voice)=>{
   await $('#text').blur()
   await click('#openAgents')
   const row=$('[data-agent-key="'+(key==='runtime/broke'?'mac/broke':key)+'"]')
   await row.tap()
   await $('.agentCompose textarea').fill(body)
   if(key==='runtime/broke')await $('.agentCompose select').selectOption('1')
   if(voice){
     assert(await $('.agentSend').isDisabled())
     await $('.agentCompose select').selectOption(voice)
     await screenshot('speech')
   }
   if(key==='worker/astra'){
     await click('.agentBack')
     await row.tap()
     assert.equal(await $('.agentCompose textarea').inputValue(),body)
     await screenshot('direct')
   }
   assert(await $('.agentCompose').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
   const n=sent.length
   await click('.agentSend')
   for(let i=0;i<60&&sent.length===n;i++)await page.waitForTimeout(90)
   assert.equal(sent.length,n+1)
   const msg=sent.at(-1)
   assert.equal(msg.to,'agent');assert.equal(msg.agentKey,key)
   assert.equal(msg.body,body);assert.equal(msg.voice,voice)
   if(/^(local|speech|runtime)\//.test(key))assert(!msg.jev)
   if(key.startsWith('mac/'))assert.equal(msg.agentModel,'gpt-6.3-astra')
   assert.equal(await $('#text').inputValue(),'Keep this draft')
   assert.match(await $('#m-'+msg.id+' .meta').textContent(),/You → /)
   return msg
 }
 await direct('coordinator','One question for the coordinator')
 await direct('worker/astra','An independent message for Astra')
 await direct('local/qwen4','A private local message')
 await page.setViewportSize(primary)
 await direct('speech/old','The quick brown fox.','M2')
 const selected=await direct('runtime/broke','Ask a local Mac model')
 assert.equal(selected.agentModel,'local-test');assert.equal(selected.agentProvider,'ollama')
 assert.equal(selected.agentLink,'demo')
 const mac=await direct('mac/old','A note to the Mac')
 const reply=await context.sender.seal({body:'Answer from the right Mac',agentLabel:'Astra · macold',agentKey:mac.agentKey,author:'astra',reply:mac.id})
 await context.desk('send',reply)
 await $('#m-'+reply.id).waitFor()
 assert.match(await $('#m-'+reply.id+' .meta').textContent(),/Astra · macold/)
 assert.equal(await $('#m-'+reply.id+' .agentArt').getAttribute('data-agent'),'mac/old')
 await page.setViewportSize(primary)
 await $('#text').fill('')
 console.log('PASS direct PC, coordinator, local, Mac and exact stock voice with draft preservation')
 console.log('PASS native agent roster, authenticated avatar, single ratings view, arrows and scrubber')
 const send=async text=>{
   const n=sent.length
   await $('#text').fill(text);await click('#send')
   for(let i=0;i<40&&n===sent.length;i++)await page.waitForTimeout(70)
   assert.equal(sent.length,n+1)
   return sent.at(-1)
 }
 assert.equal((await send('A new thought about the bus')).jev,true)
 await $('#text').blur()
 await click('#settings')
 assert.equal(await page.locator('#rateImages').count(),0)
 await screenshot('settings')
 await $('#rateChat').uncheck()
 await page.keyboard.press('Escape')
 if(await $('#rateChat').isVisible())await click('dialog[open] .close')
 await page.waitForFunction(()=>!document.querySelector('#conversation .scoreLine'))
 assert.equal(await page.locator('#conversation .scoreLine').count(),0)
 assert.equal((await send('No scoring for this one')).jev,undefined)
 // Silent PCM or AAC fixture. No model or recording is used.
 const aac=process.argv.includes('--aac')
 const wav=Buffer.alloc(44+6*88200)
 wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16)
 wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28)
 wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
 const audio=aac?execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','anullsrc=r=44100:cl=mono','-t','6','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true}):wav
 const note={engine:'Supertonic 3',voice:process.argv.includes('--layered')?'layered':'F3',transcript:'A sample transcript.',size:audio.length,sha256:digest(audio)}
 const clip=await context.sender.seal({body:'A different written caption.',author:'astra',note})
 const bytes=await context.sender.photoSeal(audio,clip.id,'note')
 const up=await client(origin+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-key':pc.token,'x-th-id':clip.id,'x-th-device':device,'x-th-kind':'note'},body:bytes})
 assert(up.ok);await context.desk('send',clip)
 await $('.voiceNote').waitFor()
 await page.waitForFunction(()=>document.querySelector('.noteSeek')?.disabled===false||document.querySelector('.voiceControls')?.hidden)
 assert(await $('.spokenText').isHidden())
 assert.match(await $('#m-'+clip.id+' .bubble').textContent(),/A different written caption/)
 await click('.showTranscript')
 assert.equal(await $('.spokenText').textContent(),'A sample transcript.')
 await screenshot('voice')
 if(await $('.voiceControls').isHidden()){
   assert(safari&&await page.evaluate(()=>!window.AudioContext&&!window.webkitAudioContext),'Unexpected decoder failure')
   assert.match(await $('.voiceSource a').getAttribute('href'),/^blob:/)
   assert.equal(await $('.voiceSource a').evaluate(async a=>(await (await fetch(a.href)).arrayBuffer()).byteLength),audio.byteLength)
   console.log('Windows WebKit has no audio backend. Verified the decrypted file link and size.')
 }else{
   await click('.notePlay')
   await page.waitForFunction(()=>Number(document.querySelector('.noteSeek')?.value)>0)
   await click('.notePlay')
   await page.waitForFunction(()=>document.querySelector('.notePlay')?.getAttribute('aria-label')==='Play voice note')
   console.log('PASS '+(aac?'AAC':'PCM')+' playback, elapsed position and pause')
 }
 for(const width of [primary.width]){
   await page.setViewportSize(primary)
   assert(await $('.voiceNote').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 await page.reload();await $('.voiceNote').waitFor()
 assert(await $('.spokenText').isHidden())
 await click('.showTranscript')
 assert.equal(await $('.spokenText').textContent(),'A sample transcript.')
 assert.match(await $('#m-'+clip.id+' .bubble').textContent(),/A different written caption/)
 await click('.showTranscript')
 assert(await $('.spokenText').isHidden())
 console.log('PASS encrypted voice note, transcript and narrow phone layouts')
 const tables=await context.sender.seal({author:'astra',body:[
   '**Release 90 is live. Release 91 is in the local checkout.**',
   '',
   '| What you asked for | Where it stands |',
   '| --- | --- |',
   '| Pixel-level redesign across the app | Astra owns it. The broader mobile design pass is underway. |',
   '| One conversation ratings overview | New overview previewed. The revised entry point is being verified. |',
   '',
   '| Agent | Computer | Current status | Progress | Next check |',
   '| --- | --- | --- | --- | --- |',
   '| Qwen4 | Desktop | Reviewing changes | 62% | Verify the candidate |'
 ].join('\n')})
 await context.desk('send',tables)
 await $('.messageTable').waitFor()
 assert.equal(await page.locator('.messageTable').count(),2)
 for(const width of [primary.width]){
   await page.setViewportSize(primary)
   assert(await $('#conversation').evaluate(box=>box.scrollWidth<=box.clientWidth+1))
   const first=$('.messageTable .tableScroll')
   assert(await first.evaluate(v=>parseFloat(getComputedStyle(v.firstChild).fontSize)<14&&v.querySelector('th').offsetWidth>=133))
   const wide=page.locator('.messageTable .tableScroll').nth(1)
   if(width<=430)assert(await wide.evaluate(v=>{v.scrollLeft=100;return v.scrollLeft>0}))
   else assert(await wide.evaluate(v=>v.scrollWidth<=v.clientWidth+1))
   if(width===354){
     await first.scrollIntoViewIfNeeded()
     await screenshot('table')
     await click('.messageTable .tableExpand')
     await $('#tableView').waitFor()
     assert.match(await $('#tableFull').textContent(),/Pixel-level redesign/)
     await screenshot('table-open')
     await click('#tableView .close')
     await page.locator('.tableExpand').nth(1).click()
     assert.equal(await page.locator('#tableFull th').count(),5)
     assert(await $('#tableFull').evaluate(v=>v.scrollWidth>v.clientWidth))
     await click('#tableView .close')
     assert(!await $('#scores').isVisible())
   }
 }
 console.log('PASS release status and five-column tables, in-message scroll and full-screen reader, 393px')
 }
 assert.deepEqual(failures,[])
 if(!process.argv.includes('--history'))console.log('PASS '+(live?'published':'local')+' '+(safari?'WebKit':'Chromium')+' approved Jev sample replay, inline ratings, radar, comparisons, trends, partial answers, activity restore, background, opt-out and phone layouts')
}catch(e){
 await page.screenshot({path:'work/th-score-fail'+(safari?'-webkit':'')+'.png'})
 console.error(failures,await page.locator('#conversation').textContent().then(t=>t.slice(-280)).catch(()=>''))
 throw e
}finally{await browser.close();await context.close()}
