import {machine as thMachineConfig} from "../config/machines.mjs"
// Test the real PWA modules with an isolated browser, temporary keys and a fake relay.
import {strict as assert} from 'node:assert'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
const require=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const useWebKit=process.argv.includes('--webkit')
if(useWebKit)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=require('playwright-core')
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(path=>existsSync(path))
const workerMotion=process.argv.includes('--worker-motion')
const pcMotion=workerMotion||process.argv.includes('--pc-motion')
const liveAssets=process.argv.includes('--live')?new Map():null
const browser=useWebKit?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:exe,args:pcMotion?['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']:[]})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',serviceWorkers:'block'})
 page.setDefaultTimeout(liveAssets?65000:10000)
 page.on('pageerror',e=>errors.push(e.message))
 const uploaded=[],sent=[],streams=[],incoming=[],livePosts=[]
 let holdSend,desktopImage
 await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname
   if(url.origin!=='https://phone.test')return route.abort()
   if(path==='/init')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'})
   if(path.startsWith('/v1/')){
     if(path==='/v1/photo'&&req.postDataJSON().from==='pc'&&desktopImage)return route.fulfill({body:desktopImage,contentType:'application/octet-stream'})
     if(path==='/v1/live')livePosts.push(req.postDataJSON())
     if(path==='/v1/upload')uploaded.push(req.postDataBuffer())
     if(path==='/v1/send'){sent.push(req.postDataJSON());if(holdSend)await holdSend}
     return route.fulfill({json:path==='/v1/messages'?{items:incoming.splice(0),streams:streams.splice(0)}:path==='/v1/send'?{seq:sent.length,at:Date.now()}:{}})
   }
   if(path!=='/'&&!/^\/[a-z0-9._-]+$/i.test(path))return route.abort()
   const file=path==='/'?join(root,'shell.html'):join(root,'public',path.slice(1))
   if(!existsSync(file))return route.fulfill({status:404})
   if(liveAssets){
     if(!liveAssets.has(path)){
       let r
       for(let attempt=0;attempt<3;attempt++){
         r=await fetch((thMachineConfig.hubOrigin)+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000)}).catch(()=>null)
         if(r?.ok)break
       }
       if(!r){errors.push('Could not reach '+path);return route.abort()}
       if(!r.ok){errors.push('Published file unavailable '+path);return route.abort()}
       const body=Buffer.from(await r.arrayBuffer())
       if(path!=='/'&&!body.equals(readFileSync(file)))errors.push('Published file mismatch '+path)
       liveAssets.set(path,{body,contentType:r.headers.get('content-type')||'application/octet-stream'})
     }
     return route.fulfill(liveAssets.get(path))
   }
   return route.fulfill({path:file,...(path==='/'?{headers:{'content-security-policy':"img-src 'self' blob:"}}:{}),...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })
 await page.goto('https://phone.test/init')
 await page.evaluate(async()=>{
   const {identity,fingerprint,hash}=await import('/keys.mjs')
   const {put}=await import('/store.mjs')
   const phone=await identity(),pc=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
   await put('device',{...phone,code,desk:pc.pk,paired:true,archive:null})
   await put('dictateMode','browser');await put('useSwitch',false)
   await put('testDesktop',pc)
 })
 await page.addInitScript(()=>{
   // Capture the actual quadratic path sent to the gold canvas, in viewport coordinates.
   const proto=CanvasRenderingContext2D.prototype
   const move=proto.moveTo,curve=proto.quadraticCurveTo
   proto.moveTo=function(x,y){
     if(this.canvas.id==='micBloom'||this.canvas.id==='recordBloom')window.goldPoints=[x,y]
     return move.call(this,x,y)
   }
   proto.quadraticCurveTo=function(a,b,x,y){
     if(this.canvas.id==='micBloom'||this.canvas.id==='recordBloom')window.goldPoints.push(a,b,x,y)
     return curve.call(this,a,b,x,y)
   }
   window.SpeechRecognition=class {
     start(){window.voice=this;window.starts=(window.starts||0)+1}
     stop(){this.onend()}
     abort(){}
   }
 })
 if(!workerMotion)await page.addInitScript(()=>{window.OffscreenCanvas=undefined})
 if(pcMotion)await page.evaluate(async()=>{const {put}=await import('/store.mjs');await put('dictateMode','pc')})
 await page.goto('https://phone.test/')
 await page.locator('#thread').waitFor()
 const input=page.locator('#text'),send=page.locator('#send')
 await page.locator('#mic').waitFor()
 if(process.argv.includes('--bubble-scroll')){
   const feed=await page.evaluate(async()=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const device=await get('device'),pc=await get('testDesktop')
     const desktop=await channel(pc,device.pk,'pc',device.code),phone=await channel(device,device.desk,'phone',device.code)
     const rows=[]
     for(let i=0;i<22;i++){
       const body='Message '+i+' '+('a few lines to scroll over '.repeat(6))
       rows.push(await (i%2?desktop:phone).seal({body,author:i%2?'luna':'you',to:'cloud'}))
     }
     const photo=await desktop.seal({body:'Photo',author:'astra',photo:{width:180,height:155,count:1}})
     const c=document.createElement('canvas');c.width=180;c.height=155
     const img=await new Promise(done=>c.toBlob(done,'image/jpeg'))
     rows.splice(12,0,photo)
     return {rows,bytes:Array.from(await desktop.photoSeal(await img.arrayBuffer(),photo.id))}
   })
   desktopImage=Buffer.from(feed.bytes)
   incoming.push(...feed.rows.map((v,i)=>({...v,at:Date.now()+i,seq:i+1})))
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
   await page.locator('.sentPhotos').scrollIntoViewIfNeeded()
   await page.waitForFunction(()=>document.querySelector('.sentPhotos img')?.naturalWidth===180)
   const session=await page.context().newCDPSession(page)
   const list=page.locator('#conversation')
   const swipe=async(node,label)=>{
     await node.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}))
     await page.waitForTimeout(220)
     const r=await node.boundingBox(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2)
     assert(await node.evaluate((n,p)=>n.contains(document.elementFromPoint(p.x,p.y)),{x,y}),label+' must be under the finger')
     const top=await list.evaluate(b=>b.scrollTop)
     const move=(type,dy=0)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y-dy,id:4}]})
     await move('touchStart')
     for(let i=1;i<=8;i++){await move('touchMove',i*20);await page.waitForTimeout(19)}
     await page.waitForTimeout(100);await move('touchEnd')
     await page.waitForTimeout(140)
     const travel=await list.evaluate(b=>b.scrollTop)-top
     assert(travel>70,label+' vertical swipe traveled '+travel+'px')
     assert.equal(await page.locator('#quote').isVisible(),false)
     assert.equal(await page.locator('#messageActions').isVisible(),false)
     console.log('PASS vertical touch on '+label+' scrolled '+travel+'px')
   }
   await swipe(page.locator('article.you .bubble').nth(4),'outgoing text')
   await swipe(page.locator('article:not(.you) .markdown').nth(5),'incoming Markdown')
   await swipe(page.locator('.sentPhotos img'),'message photograph')
   assert.deepEqual(errors,[])
 }else if(process.argv.includes('--landscape')){
   const canvasImage=await page.evaluate(async()=>{
     const canvas=document.createElement('canvas');canvas.width=840;canvas.height=416
     const ctx=canvas.getContext('2d')
     ctx.fillStyle='#0b506e';ctx.fillRect(0,0,840,416)
     ctx.fillStyle='#fad136';ctx.fillRect(0,0,12,416);ctx.fillRect(828,0,12,416)
     return canvas.toDataURL('image/png').split(',')[1]
   })
   const choose=page.waitForEvent('filechooser')
   await page.locator('#attach').tap()
   await (await choose).setFiles({name:'wide.png',mimeType:'image/png',buffer:Buffer.from(canvasImage,'base64')})
   await page.locator('#photoPreview').waitFor()
   await send.tap()
   const tile=page.locator('article.you .sentPhotos .picture')
   await tile.locator('img').evaluate(n=>n.decode())
   const measure=el=>el.evaluate(n=>{
     const img=n.querySelector('img'),r=n.getBoundingClientRect(),b=img.getBoundingClientRect()
     return {insets:[b.left-r.left,r.right-b.right,b.top-r.top,r.bottom-b.bottom],ratio:b.width/b.height,natural:img.naturalWidth/img.naturalHeight}
   })
   for(const width of [393]){
     await page.setViewportSize({width,height:793})
     const thumb=await measure(tile)
     assert(thumb.insets.every(px=>Math.abs(px-1)<.1),JSON.stringify(thumb))
     assert(Math.abs(thumb.ratio-840/416)<.002)
     await tile.tap()
     await page.locator('#zoom').evaluate(n=>n.decode())
     const zoom=await measure(page.locator('#lightbox'))
     assert(zoom.insets.every(px=>Math.abs(px)<.1),JSON.stringify(zoom))
     const fit=await page.locator('#zoom').evaluate(n=>{
       const box=n.getBoundingClientRect(),scale=Math.min(box.width/n.naturalWidth,box.height/n.naturalHeight)
       return {width:box.width,height:box.height,x:box.x,y:box.y,fit:getComputedStyle(n).objectFit,paint:[n.naturalWidth*scale,n.naturalHeight*scale]}
     })
     assert.equal(fit.fit,'contain')
     assert.deepEqual([fit.x,fit.y,fit.width,fit.height],[0,0,width,793])
     assert(Math.abs(fit.paint[0]/fit.paint[1]-zoom.natural)<.002&&Math.abs(fit.paint[0]-width)<.1)
     await page.locator('#zoom').tap()
     assert(!await page.locator('#lightbox').isVisible())
   }
   assert.equal(sent.length,1)
   assert.deepEqual(errors,[])
   console.log('PASS landscape in outgoing bubble and full-size viewer, no side gutters at 393px')
 }else if(process.argv.includes('--reply-mic')){
   const mic=page.locator('#mic')
   await input.focus()
   assert(await mic.isVisible())
   await input.fill('typed')
   assert(await mic.isHidden()&&await send.isVisible())
   await input.fill('  ')
   assert(await mic.isVisible()&&await send.isHidden())
   await input.fill('')
   const parent=await page.evaluate(async()=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code)
     return keys.seal({body:'Reply to this message',author:'astra'})
   })
   incoming.push({...parent,seq:1,at:Date.now()})
   await page.getByRole('button',{name:'Reply to Astra'}).tap()
   assert(await page.locator('#quote').isVisible())
   assert(await input.evaluate(n=>document.activeElement===n))
   assert(await mic.isVisible())
   await mic.tap()
   await page.evaluate(()=>{window.voice.onaudiostart();window.voice.onresult({results:[[{transcript:'Dictated reply'}]]})})
   await page.locator('#endFull').tap()
   await page.waitForFunction(()=>!document.querySelector('#recorder').open)
   assert.equal(sent.length,1)
   const msg=await page.evaluate(async box=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code)
     return keys.open(box)
   },sent[0])
   assert.equal(msg.body,'Dictated reply');assert.equal(msg.reply,parent.id)
   await page.evaluate(()=>{const sw=document.querySelector('#useSwitch');sw.checked=true;sw.dispatchEvent(new Event('change'))})
   await input.focus()
   assert(await page.locator('#switchMic').isVisible())
   assert.deepEqual(errors,[])
   console.log('PASS focused empty composer and quoted reply keep a working mic, one dictated reply retains its parent')
 }else if(process.argv.includes('--usage')){
   const panel=page.locator('#pcUsage'),prefs=page.locator('#preferences')
   const waitRequest=async index=>{
     for(let n=0;n<60;n++){
       while(livePosts.length>index){
         const packet=livePosts[index++]
         const kind=await page.evaluate(async packet=>{
           const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
           const client=await get('device'),desk=await get('testDesktop')
           return (await (await channel(desk,client.pk,'pc',client.code)).open(packet)).kind
         },packet)
         if(kind==='pcUsageRequest')return packet
       }
       await page.waitForTimeout(50)
     }
     throw Error('PC metrics request was not sent')
   }
   const answer=async(request,wrong=false,cpu=37)=>page.evaluate(async({request,wrong,cpu})=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code)
     const req=await keys.open(request)
     if(req.kind!=='pcUsageRequest')throw Error('Unexpected request')
     const series=k=>Array.from({length:120},(_,i)=>i>=22&&i<34?null:[
       Math.round(38+19*Math.sin(i*.155)+8*Math.sin(i*.45)+k),
       Math.round(55+6*Math.sin(i*.12)+k),null,Math.round(30+i*.31+k)])
     const at=Date.now()
     return keys.seal({kind:'pcUsage',body:'PC usage',reply:wrong?crypto.randomUUID():req.id,
       metrics:{at,measured:at,cpu,gpu:null,ram:{used:8192,total:16384},vram:{used:6144,total:8192},
       local:'Dreaming · Local lead',ranges:{1:series(1),24:series(6),168:series(12)}}})
   },{request,wrong,cpu})
   // The phone requests a current snapshot as soon as it connects, before Settings is opened.
   const first=await waitRequest(0)
   await page.locator('#settings').tap()
   await panel.waitFor()
   assert.equal(await page.locator('#usageMetrics b').first().textContent(),'—')
   streams.push({...await answer(first,true),seq:1})
   await page.waitForTimeout(2200)
   assert.equal(await page.locator('#usageMetrics b').first().textContent(),'—')
   streams.push({...await answer(first),seq:2})
   await page.waitForFunction(()=>document.querySelector('#usageModel').textContent.includes('Local lead'))
   assert.deepEqual(await page.locator('#usageMetrics b').allTextContents(),['37%','50%','—','75%'])
   assert.equal(await page.locator('#usageChart .line').count(),2)
   const shape=()=>page.locator('#usageChart .line').first().getAttribute('d')
   const initial=await shape()
   await page.locator('[data-hours="24"]').tap()
   assert.notEqual(initial,await shape())
   await page.locator('[data-hours="168"]').tap()
   assert.match(await page.locator('#usagePoint').textContent(),/84m avg/)
   await page.locator('[data-metric="2"]').tap()
   assert.equal(await page.locator('#usageChart .line').count(),0)
   assert.match(await page.locator('#usagePoint').textContent(),/No GPU samples/)
   await page.locator('[data-metric="3"]').tap()
   await page.locator('#usageCursor').evaluate(n=>{n.value=28;n.dispatchEvent(new Event('input'))})
   assert.match(await page.locator('#usagePoint').textContent(),/No sample/)
   await page.locator('[data-hours="1"]').tap()
   await page.locator('[data-hours="24"]').tap()
   await page.locator('[data-hours="168"]').tap()
   await page.locator('[data-metric="0"]').tap()
   assert.equal(await page.locator('#conversation').getByText('PC usage').count(),0)
   assert.equal(sent.length,0)
   for(const width of [393]){
     await page.setViewportSize({width,height:793})
     assert(await prefs.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
   }
   await page.waitForFunction(async()=>{const {get}=await import('/store.mjs');return (await get('pcUsage'))?.cpu===37})
   await prefs.locator('.close').tap()
   await page.waitForFunction(()=>!document.querySelector('#preferences').open)
   assert.deepEqual(await page.locator('#usageMetrics b').allTextContents(),['37%','50%','—','75%'])
   await page.locator('#settings').tap()
   await page.waitForFunction(()=>document.querySelector('#usageMetrics b').textContent==='37%')
   assert.match(await page.locator('#usageModel').textContent(),/Local lead/)
   await prefs.locator('.close').tap()
   const beforeReload=livePosts.length
   await page.reload()
   await page.locator('#thread').waitFor()
   const second=await waitRequest(beforeReload)
   await page.waitForFunction(()=>document.querySelector('#usageMetrics b').textContent==='37%')
   await page.locator('#settings').tap()
   await page.waitForFunction(()=>document.querySelector('#usageStamp').textContent.startsWith('Last seen'))
   assert.equal(await page.locator('[data-hours="168"]').getAttribute('aria-pressed'),'true')
   assert.deepEqual(await page.locator('#usageMetrics b').allTextContents(),['37%','50%','—','75%'])
   streams.push({...await answer(second,false,44),seq:3})
   await page.waitForFunction(()=>document.querySelector('#usageMetrics b').textContent==='44%')
   assert.deepEqual(errors,[])
   console.log('PASS PC metrics are prefetched on connect, cached across close and reload, refreshed live, encrypted, and reject stale responses')}else if(process.argv.includes('--inline')){
   const setting=page.locator('#inlineDictation'),mic=page.locator('#mic'),bar=page.locator('#composer .bar')
   const state=()=>bar.evaluate(n=>{
     const color=getComputedStyle(n).backgroundColor
     return color==='rgba(0, 0, 0, 0)'?getComputedStyle(n.parentElement).backgroundColor:color
   })
   const prefs=async enabled=>{
     await page.locator('#settings').tap()
     assert.equal(await setting.isChecked(),!enabled)
     await setting.setChecked(enabled)
     await page.waitForFunction(async expected=>(await (await import('/store.mjs')).get('inlineDictation'))===expected,enabled)
     await page.locator('#preferences .close').click()
   }
   await prefs(true)
   await page.reload()
   await mic.waitFor()
   await page.locator('#starting').waitFor({state:'hidden'})
   assert(await setting.isChecked())
   const cloud=process.argv.includes('--cloud-layout')
   const width=393
   if(cloud){
     await page.setViewportSize({width,height:793})
     await page.locator('#route').tap()
     await page.locator('#choices [data-to="cloud"]').tap()
     await page.waitForFunction(()=>document.getElementById('to').textContent==='Cloud')
     await page.waitForTimeout(300)
   }
   await page.evaluate(()=>document.fonts.ready)
   const toolGeometry=()=>page.evaluate(()=>['attach','route'].map(id=>{
     const b=document.getElementById(id),r=b.getBoundingClientRect(),style=getComputedStyle(b)
     return [r.x,innerHeight-r.bottom,r.width,r.height,style.borderRadius,style.fontSize,style.backgroundColor]
   }))
   const emptyHeight=(await bar.boundingBox()).height
   const geometry=await toolGeometry()
   const shot=async label=>{if(process.argv.includes('--composer-shots'))await page.screenshot({path:'work/composer-'+(useWebKit?'wk-':'')+width+'-'+label+'.png'})}
   await shot('idle')
   await mic.tap()
   assert.equal(await state(),'rgb(255, 255, 255)')
   assert.equal(await input.getAttribute('placeholder'),'Waiting for microphone…')
   assert.equal(await mic.evaluate(n=>getComputedStyle(n,'::after').animationName),'finish-spin')
   assert(await page.locator('#recorder').isHidden()&&await page.locator('#micBloom').isHidden())
   await mic.tap()
   assert(!await input.evaluate(n=>n.readOnly))
   await mic.tap()
   await page.evaluate(()=>{window.voice.onaudiostart();window.voice.onresult({results:[[{transcript:'A message from the composer.'}]]})})
   assert.equal(await input.inputValue(),'A message from the composer.')
   assert.equal(await state(),'rgb(255, 194, 28)')
   await page.waitForTimeout(250)
   const recordingGeometry=await toolGeometry()
   await shot('recording')
   assert.deepEqual(recordingGeometry,geometry)
   assert.equal(geometry[0][3],geometry[1][3])
   assert.equal(geometry[0][4],geometry[1][4])
   console.log('PASS stable composer buttons',JSON.stringify(geometry))
   if(cloud&&!process.argv.includes('--fold')){
     assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),[393,793,3])
     assert(await bar.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
     assert.deepEqual(errors,[])
     await browser.close()
     process.exit(0)
   }
   assert(await page.locator('#conversation').isVisible())
   assert(await page.locator('#recorder').isHidden())
   assert(await page.locator('#elapsed').isVisible())
   if(process.argv.includes('--fold')){
     if(process.argv.includes('--reduced-motion'))await page.emulateMedia({reducedMotion:'reduce'})
     const entries=await page.evaluate(async()=>{
       const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
       const device=await get('device'),pc=await get('testDesktop'),desktop=await channel(pc,device.pk,'pc',device.code)
       const rows=[]
       for(let i=0;i<23;i++)rows.push(await desktop.seal({body:'Earlier conversation '+i+' '+('Long message twenty lines. '.repeat(6)),author:'astra'}))
       const activity=await Promise.all(['Astra','Astra · macbroke','Sol'].map((label,i)=>desktop.seal({kind:'activity',body:'Thinking',reply:rows[i].id,label,phase:'working',observedAt:Date.now()})))
       return {rows,activity}
     })
     incoming.push(...entries.rows.map((row,i)=>({...row,at:Date.now()+i,seq:i+1})))
     streams.push(...entries.activity.map((row,i)=>({...row,at:Date.now()+i,seq:i+1})))
     await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
     await page.waitForFunction(()=>document.querySelector('#activity')?.textContent.includes('3 agents thinking'))
     const transcript=process.argv.includes('--one-line')?'A very long sentence.':'A very long sentence about reading the conversation while the recording gets ready. '.repeat(38).trim()
     await page.evaluate(text=>window.voice.onresult({results:[[{transcript:text}]]}),transcript)
     await page.waitForTimeout(225)
     await shot('multi-recording')
     assert.equal(await page.locator('#activity').evaluate(n=>getComputedStyle(n).backgroundColor),await bar.evaluate(n=>getComputedStyle(n).backgroundColor))
     assert.equal(await bar.evaluate(n=>getComputedStyle(n).borderWidth),'1px')
     const full=(await bar.boundingBox()).height
     assert(full>(process.argv.includes('--one-line')?120:195))
     const positions=()=>page.evaluate(()=>{
       const r=s=>document.querySelector(s).getBoundingClientRect(),bar=r('#composer .bar')
       return [r('#micState').left-bar.left,r('#listening').left-bar.left,r('#listening').top-bar.top,r('#text').left-bar.left,r('#text').top-bar.top+parseFloat(getComputedStyle(document.getElementById('text')).paddingTop),r('#tabs').top]
     })
     await page.evaluate(()=>{
       const encrypt=SubtleCrypto.prototype.encrypt
       SubtleCrypto.prototype.encrypt=async function(...args){
         if(!window.holdingOnce&&new TextDecoder().decode(args[2]).includes('A very long sentence')){
           window.holdingOnce=true
           await new Promise((resolve,reject)=>{window.failSeal=()=>reject(Error('fixture: outbox unavailable'))})
         }
         return encrypt.apply(this,args)
       }
     })
     await page.evaluate(()=>{
       const bar=document.querySelector('#composer .bar'),wave=document.getElementById('inlineWave')
       window.inkHeights=[];window.foldHeights=[]
       const composer=document.getElementById('composer')
       const foldObserver=new MutationObserver(()=>{
         if(!composer.dataset.fold)return
         foldObserver.disconnect()
         const animation=bar.getAnimations().find(item=>item.effect.getKeyframes().some(frame=>frame.height))
         if(!animation)return
         const at=animation.currentTime
         const {duration}=animation.effect.getComputedTiming()
         // Sample the real rendered animation with a fixed timeline. CI
         // frame pacing can skip most of the 300 ms transition.
         for(const fraction of [.1,.3,.5]){
           animation.currentTime=duration*fraction
           window.foldHeights.push(bar.getBoundingClientRect().height)
         }
         animation.currentTime=at
       })
       foldObserver.observe(composer,{attributes:true,attributeFilter:['data-fold']})
       const observer=new MutationObserver(()=>{
         if(wave.dataset.settled==='true'){observer.disconnect();return}
         if(!wave.hidden)window.inkHeights.push(bar.getBoundingClientRect().height)
       })
       observer.observe(wave,{attributes:true})
     })
     await mic.tap()
     const ink=await positions()
     await page.waitForFunction(()=>window.inkHeights.length>0)
     const clip=await page.locator('#composerSurface').evaluate(n=>getComputedStyle(n).clipPath)
     assert.match(clip,/inset\(0px round 19px\)/,'The active surface must clip the composited ink to its rounded corners')
     const color=await input.evaluate(n=>{
       const s=getComputedStyle(n)
       return {mix:s.mixBlendMode,rgb:s.color.match(/\d+/g)?.map(Number)}
     })
     assert.equal(color.mix,'normal')
     assert(color.rgb&&color.rgb[0]===color.rgb[1]&&color.rgb[1]===color.rgb[2],'Ink text must fade through gray')
     await shot('ink-clipped')
     const frames=await page.evaluate(()=>window.inkHeights)
     assert(frames.every(h=>Math.abs(h-full)<1),JSON.stringify([full,frames]))
     await page.waitForFunction(()=>document.querySelector('#composer').dataset.fold&&window.holdingOnce)
     await page.waitForTimeout(320)
     assert.equal(await input.inputValue(),transcript)
     const compactHeight=(await bar.boundingBox()).height
     assert(compactHeight>emptyHeight)
     if(!process.argv.includes('--one-line')){
       const middle=(await page.evaluate(()=>window.foldHeights)).filter(h=>h>compactHeight+2&&h<full-2)
       if(new Set(middle).size<3)console.log('Fold geometry',JSON.stringify({full,compactHeight,frames:await page.evaluate(()=>window.foldHeights)}))
       assert(new Set(middle).size>=3,'The ink-to-compact fold must render intermediate heights')
       assert(middle.every((h,i)=>!i||h<=middle[i-1]+1),'The height should ease downward')
     }
     assert(process.argv.includes('--one-line')?compactHeight<=full+2:compactHeight<full-20)
     for(const control of ['#attach','#route','#cancelMic','#mic'])assert(await page.locator(control).isVisible())
     assert(await page.locator('#mic').isDisabled())
     assert.equal(await page.locator('#activity').evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)')
     assert.equal(await page.locator('#composerSurface').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(0, 0, 0)')
     const [inkBox,headerBox]=await Promise.all([page.locator('#inlineWave').boundingBox(),page.locator('#activity').boundingBox()])
     assert(inkBox.y<=headerBox.y&&inkBox.y+inkBox.height>=headerBox.y+headerBox.height,'Ink must cover the Thinking header')
     const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
     const clipped=await page.locator('#composerSurface').screenshot({animations:'allow'})
     const raster=await sharp(clipped).removeAlpha().raw().toBuffer({resolveWithObject:true})
     const {width,height,channels}=raster.info
     const at=(x,y)=>[...raster.data.subarray((y*width+x)*channels,(y*width+x)*channels+3)]
     for(const [x,y] of [[1,1],[width-2,1],[1,height-2],[width-2,height-2]]){
       const rgb=at(x,y)
       assert(rgb.every(value=>value>=200),'Ink painted outside a rounded corner: '+rgb.join(','))
     }
     assert(at(Math.floor(width*.02),Math.floor(height*.5)).every(value=>value<50),'The inside of the surface must still be inked')

     assert.equal(await bar.evaluate(n=>getComputedStyle(n).borderWidth),'1px')
     const folded=await positions()
     assert.deepEqual(folded,ink)
     assert(folded[1]<52)
     assert.equal(await input.evaluate(n=>n.clientHeight),24)
     console.log('Fixed positions',JSON.stringify(folded))
     await shot(process.argv.includes('--one-line')?'folded-short':'folded-long')
     const sel=await input.evaluate(n=>{n.select();return [n.selectionStart,n.selectionEnd,getComputedStyle(n).pointerEvents]})
     assert.deepEqual(sel,[0,transcript.length,'auto'])
     await shot('folded')
     const chat=page.locator('#conversation')
     const scroll=await chat.evaluate(n=>{n.scrollTop-=320;return n.scrollTop})
     await page.waitForTimeout(100)
     await page.evaluate(()=>window.failSeal())
     await page.waitForFunction(()=>!document.querySelector('#text').readOnly)
     assert.equal(await input.inputValue(),transcript)
     assert.equal(sent.length,0)
     assert(Math.abs(await chat.evaluate(n=>n.scrollTop)-scroll)<=2)
     await page.locator('#send').tap()
     await page.waitForFunction(()=>document.querySelector('#text').value==='')
     await page.waitForTimeout(180)
     assert.equal(sent.length,1)
     assert.deepEqual(errors,[])
     console.log('PASS long dictation full ink, collapse to '+Math.round(compactHeight)+'px, three-agent header, complete selection, preserved scroll on failure and retry once')
     await browser.close()
     process.exit(0)
   }
   const chooser=page.waitForEvent('filechooser')
   await page.locator('#attach').tap()
   await (await chooser).setFiles({name:'note.png',mimeType:'image/png',buffer:readFileSync(join(root,'public','icon-40.png'))})
   await page.locator('#photoPreview').waitFor()
   assert.equal(await page.locator('#expandRecorder svg').count(),0)
   assert.equal(await page.locator('#expandRecorder').textContent(),'Recording')
   const alignment=await page.locator('#micState').evaluate(n=>n.querySelector('#listening').getBoundingClientRect().left-n.getBoundingClientRect().left)
   assert(Math.abs(alignment)<1)
   const rect=await bar.boundingBox()
   let release
   holdSend=new Promise(r=>{release=r})
   await page.evaluate(()=>{
     const chat=document.querySelector('#conversation')
     const seen=new MutationObserver(()=>{
       if(!chat.querySelector('article.you')?.textContent.includes('A message from the composer.'))return
       const $=id=>document.getElementById(id)
       window.arrival={phase:$('composer').dataset.voice||'',wave:$('inlineWave').hidden,
         text:$('text').value,readOnly:$('text').readOnly,placeholder:$('text').placeholder,
         height:$('composerSurface').querySelector('.bar').style.minHeight,photo:$('attachment').hidden,
         color:getComputedStyle($('composer').querySelector('.bar')).backgroundColor,
         mic:$('mic').disabled||$('mic').hidden}
       seen.disconnect()
     })
     seen.observe(chat,{childList:true,subtree:true})
   })
   const sentOnce=page.waitForRequest(r=>r.url().endsWith('/v1/send'))
   sentOnce.catch(()=>{})
   await mic.tap()
   await page.locator('#inlineWave').waitFor()
   assert(await page.locator('#sendWave').isHidden())
   assert.equal(await bar.evaluate(n=>getComputedStyle(n).overflow),'hidden')
   assert.equal(await page.locator('#micState').evaluate(n=>getComputedStyle(n).borderBottomColor),'rgba(255, 255, 255, 0.25)')
   const gap=await page.locator('#micState').evaluate(n=>{
     const spinner=getComputedStyle(n,'::before')
     return n.querySelector('#listening').getBoundingClientRect().left-n.getBoundingClientRect().left-parseFloat(spinner.width)-2*parseFloat(spinner.borderLeftWidth)
   })
   assert(Math.abs(gap-8)<1,'Finalizing must follow the spinner without an empty icon slot')
   assert(await page.locator('#photoPreview').isVisible())
   console.log('PASS compact recording label and 8px spinner gap with photo attached')
   await page.evaluate(()=>{
     const encrypt=SubtleCrypto.prototype.encrypt
     window.encryptionHeld=false
     SubtleCrypto.prototype.encrypt=async function(...args){
       if(!window.encryptionHeld&&new TextDecoder().decode(args[2]).includes('A message from the composer.')){
         window.encryptionHeld=true
         await new Promise(done=>{window.completeEncryption=done})
       }
       return encrypt.apply(this,args)
     }
   })
   await page.waitForFunction(()=>document.querySelector('#inlineWave').dataset.settled==='true')
   assert.equal(await state(),'rgb(0, 0, 0)')
   await page.waitForTimeout(320)
   assert((await bar.boundingBox()).height>emptyHeight)
   assert.equal(await input.evaluate(n=>n.clientHeight),24)
   for(const control of ['#attach','#route','#cancelMic','#mic'])assert(await page.locator(control).isVisible())
   const transcriptTop=(await input.boundingBox()).y
   await page.waitForFunction(()=>window.encryptionHeld===true)
   assert(await page.locator('#micState').isVisible(),'Finalizing vanished while sealing the outgoing message')
   assert.equal(await page.locator('#listening').textContent(),'Finalizing…')
   assert.equal(await input.inputValue(),'A message from the composer.')
   assert(Math.abs((await input.boundingBox()).y-transcriptTop)<1,'Transcript moved while sending')
   assert.equal(await page.locator('#conversation article.you').count(),0)
   await page.evaluate(()=>window.completeEncryption())
   console.log('PASS Finalizing and transcript remain in place until commit')
   await sentOnce
   try{
     await page.waitForFunction(()=>window.arrival)
     assert.deepEqual(await page.evaluate(()=>window.arrival),{phase:'',wave:true,text:'',readOnly:false,placeholder:'Message…',height:'',photo:true,color:'rgb(255, 255, 255)',mic:false})
     assert.equal(sent.length,1)
     assert.equal(await page.locator('#conversation article.you').count(),1)
     await input.fill('Next draft')
   }finally{release()}
   await page.waitForFunction(async()=>!(await (await import('/store.mjs')).get('out'))?.length)
   assert.equal(await input.inputValue(),'Next draft')
   await input.fill('');await input.blur()
   console.log('PASS small composer ready at first outgoing bubble while the relay is held; subsequent draft preserved')
   await page.waitForFunction(()=>!document.querySelector('#composer').dataset.voice)
   assert(await page.locator('#inlineWave').isHidden())
   assert.equal(await state(),'rgb(255, 255, 255)')
   await mic.tap();await page.evaluate(()=>window.voice.onaudiostart())
   await page.locator('#cancelMic').tap()
   assert.equal(sent.length,1)
   await page.locator('#settings').tap()
   await page.locator('#useSwitch').check()
   await page.locator('#preferences .close').click()
   await page.locator('#switchMic').tap()
   assert.equal(await input.getAttribute('placeholder'),'Waiting for microphone…')
   await page.evaluate(()=>window.voice.onaudiostart())
   assert.equal(await state(),'rgb(255, 194, 28)')
   assert(await page.locator('#recorder').isHidden())
   await page.locator('#cancelMic').click()
   await page.locator('#settings').tap()
   await page.locator('#useSwitch').uncheck()
   await page.locator('#preferences .close').click()
   await prefs(false)
   await mic.tap()
   assert(await page.locator('#recorder').isVisible())
   await page.locator('#cancelFull').click()
   assert.deepEqual(errors,[])
   const unlock=box=>page.evaluate(async box=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const d=await get('device'),keys=await channel(await get('testDesktop'),d.pk,'pc',d.code)
     return keys.open(box)
   },box)
   const photoMessage=await unlock(sent[0])
   assert(photoMessage.photo.captioned&&photoMessage.dictated)
   assert.equal(photoMessage.body,'A message from the composer.')
   assert(!('spokenRanges' in photoMessage))
   // A natural end leaves words for editing without requiring saved audio.
   const dictateDraft=async()=>{
     await input.fill('Typed first');await input.blur();await mic.tap()
     await page.evaluate(()=>{window.voice.onaudiostart();window.voice.onresult({results:[[{transcript:'then spoken'}]]});window.voice.onend()})
     await page.waitForFunction(()=>!document.querySelector('#text').readOnly&&document.querySelector('#text').value==='Typed first then spoken')
     await page.waitForFunction(async()=>{
       const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
       const d=await get('device'),keys=await channel(await get('testDesktop'),d.pk,'pc',d.code)
       const box=await get('localDraft')
       return box&&(await keys.open(box)).spokenRanges?.length===1
     })
   }
   await dictateDraft()
   await page.reload();await page.waitForFunction(()=>document.querySelector('#text').value==='Typed first then spoken')
   await input.press('End');await input.pressSequentially(' plus typing')
   await page.locator('#send').tap()
   for(let i=0;i<40&&sent.length<2;i++)await page.waitForTimeout(75)
   const mixed=await unlock(sent[1])
   assert.equal(mixed.body,'Typed first then spoken plus typing');assert.equal(mixed.dictated,true)
   await dictateDraft()
   await input.evaluate(n=>{n.focus();n.setSelectionRange(12,n.value.length)})
   await page.keyboard.insertText('all typed now')
   await page.locator('#send').tap()
   for(let i=0;i<40&&sent.length<3;i++)await page.waitForTimeout(75)
   const replaced=await unlock(sent[2])
   assert.equal(replaced.body,'Typed first all typed now');assert(!('dictated' in replaced))
   assert.deepEqual(errors,[])
   console.log('PASS spoken photo caption, mixed draft across reload and last spoken words replaced with typing')
   console.log('PASS inline dictation preference, reload, cancel, capture, photo, bounded ink, single send and return to full screen')
 }else if(pcMotion){

 if(workerMotion)await page.locator('#workerBloom').waitFor({state:'attached'})
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.evaluate(()=>{
   const open=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
   navigator.mediaDevices.getUserMedia=async options=>{
     const stream=await open(options)
     await new Promise(resolve=>{window.ready=resolve})
     return stream
   }
   window.framesSeen=[]
   const frame=t=>{
     const d=document.querySelector('#recorder'),n=d.open?d:document.querySelector('#micBloom')
     const m=d.open&&d.dataset.phase!=='opening'&&!d.hasAttribute('data-growing')?null:window.goldPoints
     if(d.open){
       const head=d.querySelector('.recordHead')
       if(getComputedStyle(head).backgroundColor!=='rgba(0, 0, 0, 0)'||getComputedStyle(head).opacity!=='1')window.badHead=true
     }
     if(m){
       let area=0,length=0,x=m[0],y=m[1]
       for(let i=2;i<m.length;i+=4){
         const [ax,ay,cx,cy,bx,by]=m.slice(i-2,i+4)
         for(let k=1;k<=6;k++){
           const u=k/6,v=1-u
           const nx=v*v*ax+2*v*u*cx+u*u*bx,ny=v*v*ay+2*v*u*cy+u*u*by
           area+=x*ny-nx*y;length+=Math.hypot(nx-x,ny-y);x=nx;y=ny
         }
       }
       framesSeen.push([t,d.open&&d.dataset.phase!=='opening',m[2],m[194],m[291],Math.abs(area)/2,length])
     }
     if(!d.open||d.dataset.phase==='opening'||m)requestAnimationFrame(frame)
   }
   requestAnimationFrame(frame)
 })
 const cdp=await page.context().newCDPSession(page)
 const box=await page.locator('#mic').boundingBox()
 const touch=type=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:box.x+box.width/2,y:box.y+box.height/2}]})
 await touch('touchStart')
 await page.waitForTimeout(60)
 await touch('touchEnd')
 await page.waitForFunction(()=>!!window.ready)
 await page.waitForTimeout(575)
 const waitingDialog=page.locator('#recorder[open][data-phase=opening]')
 assert(await waitingDialog.isVisible())
 assert.equal(await page.locator('#recordWords').textContent(),'Waiting for microphone…')
 assert.equal(await waitingDialog.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)')
 assert(await page.locator('#endFull').isHidden()&&await page.locator('#endSwitch').isHidden())
 assert(await page.locator('.recordBadge span').isHidden())
 assert.equal(await page.locator('.recordFoot').evaluate(n=>getComputedStyle(n,'::after').animationName),'finish-spin')
 const coords=()=>page.evaluate(()=>['.recordHead','#recordWords','.recordFoot'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()))
 const before=await coords()
 const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
 const screen=await sharp(await page.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true})
 const top=screen.data.subarray(screen.info.width*screen.info.channels*145,screen.info.width*screen.info.channels*230)
 assert(top.every(c=>c>=253),'The white recorder must cover conversation before audio starts')
 const headerPixel=buffer=>Array.from(buffer.subarray((5*393+5)*3,(5*393+6)*3))
 assert.deepEqual(headerPixel(screen.data),[255,255,255])
 assert.equal(await page.locator('.recordHead').evaluate(n=>getComputedStyle(n).color),'rgb(21, 21, 21)')
 console.log('PASS white reaches the top during delayed microphone readiness')
 assert(await page.locator('#mic svg').isHidden())
 assert.equal(await page.locator('#mic').evaluate(n=>getComputedStyle(n,'::after').animationName),'finish-spin')
 await page.evaluate(()=>window.ready())
 await page.locator('#recorder[open][data-phase=recording]').waitFor()
 assert.deepEqual(await coords(),before)
 assert.equal(await page.locator('#recordWords').textContent(),'')
 assert.equal(await page.locator('#recordWords').evaluate(n=>getComputedStyle(n,'::before').content),'"Speak now…"')
 console.log('PASS stable white waiting layout and readiness-only switch to live transcript')
 await page.waitForTimeout(55)
 await page.waitForTimeout(540)
 assert(!await page.evaluate(()=>window.badHead))
 const readyShot=await sharp(await page.screenshot({scale:'css'})).removeAlpha().raw().toBuffer()
 assert.deepEqual(headerPixel(readyShot),[255,194,28])
 console.log('PASS recorder header follows white and gold surfaces through the same mask')
 const rows=await page.evaluate(()=>window.framesSeen)
 const times=rows.slice(1).map((item,i)=>item[0]-rows[i][0]).sort((a,b)=>a-b)
 console.log('Rendered frame intervals ms',times[Math.floor(times.length*.5)],times[Math.floor(times.length*.95)])
 console.log('PC path',rows.length,rows.filter(r=>!r[1]).length,rows.filter(r=>r[1]).length,'frames')
 assert((workerMotion||rows.some(r=>!r[1]))&&rows.some(r=>r[1]))
 for(let i=1;i<rows.length;i++)assert(rows[i][2]>=rows[i-1][2]-.03&&rows[i][3]<=rows[i-1][3]+.03&&rows[i][4]<=rows[i-1][4]+.03)
 for(let i=1;i<rows.length;i++){
   assert(rows[i][5]>=rows[i-1][5],'Area shrank at frame '+i)
   assert(rows[i][6]>=rows[i-1][6],'Perimeter shrank at frame '+i)
 }
 const report=await page.evaluate(async packets=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code)
   for(const packet of packets){
     const msg=await keys.open(packet)
     if(msg.kind==='micFrames')return {worker:msg.worker,counts:[msg.wait,msg.expand]}
   }
 },livePosts)
 assert.equal(report?.worker,workerMotion)
 assert(report?.counts.every(a=>a.length===4&&a.every(Number.isInteger)&&a[0]>0))
 console.log('PASS encrypted frame timings',report)
 console.log('PASS monotonically growing area and perimeter with touch, PC audio and Reduce Motion')
 assert(await page.locator('#endFull').isVisible())
 await page.locator('#cancelFull').click()
 assert.deepEqual(errors,[])

 }else{
 await input.fill('keep this caption')
 await input.focus()
 assert.equal(await page.locator('#mic').isVisible(),false)
 assert.equal(await send.isVisible(),true)
 await page.locator('#route').tap()
 assert(await page.locator('#choices').isVisible())
 await page.locator('#choices .close').click()
 await input.focus()
 const chooser=page.waitForEvent('filechooser')
 await page.locator('#attach').tap()
 await (await chooser).setFiles([])
 assert.equal(await input.inputValue(),'keep this caption')
 await input.focus()
 const gap=await page.evaluate(()=>document.querySelector('.tools').getBoundingClientRect().right-document.getElementById('send').getBoundingClientRect().right)
 assert(Math.abs(gap)<2,'Send moved away from the right edge by '+gap)
 const paste=(style)=>page.evaluate(async({style,bytes})=>{
   const t=document.getElementById('text'),dt=new DataTransfer()
   if(style==='text')dt.setData('text/plain','ordinary text')
   else dt.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'screenshot.png',{type:'image/png'}))
   const e=new Event(style==='before'?'beforeinput':'paste',{bubbles:true,cancelable:true})
   if(style==='before')Object.defineProperties(e,{dataTransfer:{value:dt},inputType:{value:'insertFromPaste'}})
   else Object.defineProperty(e,'clipboardData',{value:style==='item'?{items:dt.items,files:[]}:dt})
   return !t.dispatchEvent(e)
 },{style,bytes:readFileSync(join(root,'public','icon-40.png')).toString('base64')})
 assert.equal(await paste('text'),false)
 for(const style of ['item','before','file']){
   assert.equal(await paste(style),true)
   await page.locator('#attachment').waitFor()
   assert.equal(await input.inputValue(),'keep this caption')
   assert.equal(await page.locator('#to').textContent(),'Auto')
   assert.equal(sent.length,0);assert.equal(uploaded.length,0)
   await input.focus()
   assert(await page.locator('#mic').isVisible())
   assert(await send.isVisible())
   assert((await send.boundingBox()).x>(await page.locator('#mic').boundingBox()).x)
   if(style!=='file'){
     await page.locator('#remove').click()
     assert.equal(await page.locator('#to').textContent(),'Auto')
     await input.focus()
   }
 }
 await input.focus()
 await send.tap()
 await page.locator('#attachment').waitFor({state:'hidden'})
 await page.waitForFunction(()=>document.getElementById('text').value==='')
 await page.waitForFunction(async()=>!(await (await import('/store.mjs')).get('out'))?.length)
 assert.equal(await page.evaluate(async packet=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
   return (await keys.open(packet)).to
 },sent[0]),'auto')
 assert.equal(uploaded.length,1)
 assert.equal(sent.length,1)
 assert(await input.evaluate(n=>document.activeElement===n))
 console.log('PASS first tap opens route and photo controls and sends once from focused input')
 assert(!JSON.stringify(sent).includes('keep this caption'))
 assert.notDeepEqual([...uploaded[0].subarray(0,3)],[255,216,255])
 await input.blur()
 assert(await page.locator('#mic').isVisible())
 // Real encrypted delivery events resize both the last bubble and the composer dock.
 await input.fill('A full screen of phone messages. '.repeat(75))
 const sentAgain=page.waitForResponse(r=>r.url().endsWith('/v1/send')&&r.status()===200)
 await input.focus()
 await page.evaluate(()=>{
   const button=document.getElementById('send'),r=button.getBoundingClientRect()
   const touch=x=>new Touch({identifier:1,target:button,clientX:x,clientY:r.y+r.height/2})
   const fire=(type,x)=>button.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,
      touches:type==='touchend'?[]:[touch(x)],changedTouches:[touch(x)]}))
   fire('touchstart',r.x+20);fire('touchmove',1);fire('touchend',r.x+20)
 })
 assert.equal(sent.length,1)
 await send.tap()
 await sentAgain
 await page.waitForFunction(async()=>document.querySelectorAll('#conversation article.you').length===2&&!(await (await import('/store.mjs')).get('out'))?.length)
 assert.equal(sent.length,2)
 const gapToEnd=()=>page.locator('#conversation').evaluate(b=>Math.round(b.scrollHeight-b.clientHeight-b.scrollTop))
 const activity=async(phase,seq,label="Desktop",body="Delivery "+phase,index=1)=>{
   const packet=await page.evaluate(async({phase,id,label,body})=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
     return keys.seal({kind:'activity',body,reply:id,phase,label})
   },{phase,id:sent[index].id,label,body})
   streams.push({...packet,seq,at:Date.now()})
 }
 await page.waitForTimeout(80)
 assert(await page.locator('#conversation').evaluate(el=>el.scrollHeight>el.clientHeight+400))
 assert(Math.abs(await gapToEnd())<=2,'Sending should pin the conversation to the bottom.')
 await activity('received',1)
 const receipt=page.locator('#conversation article.you').last().locator('.delivery')
 await receipt.waitFor()
 assert.equal(await page.locator('#activity').isVisible(),false,'PC receipts must not cover the conversation')
 assert.match(await receipt.textContent(),/Received on PC/)
 await page.waitForTimeout(90)
 assert(Math.abs(await gapToEnd())<=2,'The delivery receipt moved the conversation away from the bottom.')
 await activity('working',2)
 await page.waitForFunction(()=>document.querySelector('.activityText')?.textContent==='Delivery working')
 await page.waitForTimeout(90)
 assert(Math.abs(await gapToEnd())<=2,'The activity bar moved the conversation away from the bottom.')
 await activity('delivered',3)
 await page.waitForFunction(()=>document.querySelector('#conversation article.you:last-child .delivery')?.textContent.includes('Delivered to PC'))
 await activity('steered',4)
 await page.waitForFunction(()=>document.querySelector('#conversation article.you:last-child .delivery')?.textContent.includes('Steered on PC'))
 const top=await page.locator('#conversation').evaluate(b=>{b.scrollTop-=350;return b.scrollTop})
 await activity('opened',5)
 await page.waitForFunction(()=>document.querySelector('#conversation article.you:last-child .delivery')?.textContent.includes('Read on PC'))
 assert.equal(await page.locator('.activityText').first().textContent(),'Delivery working','Receipts must not replace actual work progress')
 await page.waitForTimeout(90)
 assert.equal(await page.locator('#conversation').evaluate(b=>b.scrollTop),top,'Reading earlier messages should preserve scroll position.')
 await page.evaluate(()=>{
   const scrolling=document.getElementById('conversation')
   window.lastMessageBeforeJump=scrolling.lastElementChild
   const move=()=>{scrolling.scrollTop-=12}
   move()
   const momentum=setInterval(move,12)
   setTimeout(()=>clearInterval(momentum),520)
 })
 await page.locator('#latest').click()
 await page.waitForTimeout(560)
 assert(Math.abs(await gapToEnd())<=2,'Old scroll momentum moved the list after a jump.')
 assert(await page.evaluate(()=>window.lastMessageBeforeJump===document.getElementById('conversation').lastElementChild))
 await page.locator('#conversation').evaluate(b=>{b.scrollTop-=210})
 await page.waitForTimeout(80)
 assert(await gapToEnd()>180,'An intentional new scroll should work immediately.')
 await page.locator('#latest').click()
 assert(Math.abs(await gapToEnd())<=2)
 await receipt.click()
 assert.match(await page.locator('#timing').textContent(),/Sent.*Received on PC.*Read on PC/)
 await page.locator('#messageActions .close').click()
 const long='Checking the live release\n'+'A second line of public status. '.repeat(5)
 await activity('working',6,'Astra',long)
 await page.locator('#activity .activeNames').click()
 await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===2)
 await activity('working',7,'Astra','Independent job',0)
 await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===3)
 const row=page.locator('.activityLine').nth(1)
 const caret=page.locator('#activity .activityToggle svg')
 assert.equal(await caret.count(),1)
 assert.equal(await caret.locator('use').getAttribute('href'),'/icons.svg#caret-down')
 assert.notEqual(await caret.evaluate(n=>getComputedStyle(n).transform),'none')
 await page.locator('#activity .activityToggle').click()
 assert.equal(await caret.evaluate(n=>getComputedStyle(n).transform),'none')
 assert.equal(await page.locator('.activityText').count(),0)
 assert.equal(await page.locator('.activeNames').textContent(),'2 agents thinking')
 await activity('checking',8,'Astra','Second step')
 await page.waitForTimeout(350)
 assert.equal(await page.locator('.activeNames').textContent(),'2 agents thinking')
 assert.equal(await page.locator('.activityLine').count(),0)
 await page.locator('#activity .activityToggle').click()
 await page.waitForFunction(()=>document.querySelectorAll('.activityPreview')[1]?.textContent.includes('Second step'))
 await row.locator('.activityText').first().click()
 assert.deepEqual(await page.locator('#activityLines p').allTextContents(),[long,'Second step'])
 await page.locator('#activityTitle').click()
 assert(await page.locator('#activityDetail').isVisible())
 await page.mouse.move(2,5);await page.mouse.down();await page.mouse.move(2,65);await page.mouse.up()
 assert(await page.locator('#activityDetail').isVisible())
 await page.touchscreen.tap(3,5)
 assert(!await page.locator('#activityDetail').isVisible())
 await page.locator('.activityLine strong').first().click()
 assert.equal(await page.locator('#activityLines section').count(),1)
 assert.deepEqual(await page.locator('#activityLines p').allTextContents(),['Delivery working'])
 await activity('checking',9,'Desktop','Another update')
 await page.waitForFunction(()=>document.querySelector('#activityLines').textContent.includes('Another update'))
 await page.locator('#activityDetail .close').click()
 await activity('idle',10,'Astra','Done',0)
 await page.waitForFunction(()=>document.querySelectorAll('.activityLine').length===2)
 const final=await page.evaluate(async reply=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
   return keys.seal({body:'Persistent final answer',detail:'Supplementary facts',author:'astra',reply})
 },sent[1].id)
 incoming.push({...final,seq:3,at:Date.now()})
 await page.waitForFunction(()=>document.querySelector('#activity').hidden)
 assert.equal(await page.getByText('Persistent final answer',{exact:true}).count(),1)
 assert.equal(await page.locator('#conversation').getByText('Second step').count(),0)
 const details=page.locator('details summary').filter({hasText:'See details'})
 assert.equal(await details.locator('svg use').getAttribute('href'),'/icons.svg#caret-down')
 assert.equal(await details.evaluate(n=>getComputedStyle(n).listStyleType),'none')
 await details.focus();await page.keyboard.press('Enter')
 assert(await page.getByText('Supplementary facts').isVisible())
 await details.click()
 assert(await page.getByText('Supplementary facts').isHidden())
 await page.locator('#text').blur()
 const composerHeight=(await page.locator('#composer .bar').boundingBox()).height
 const bar=page.locator('#composer .bar')
 const color=()=>bar.evaluate(n=>getComputedStyle(n).backgroundColor)
 const normal=await color()
 const backings=()=>page.evaluate(()=>['attach','route'].map(id=>getComputedStyle(document.getElementById(id)).backgroundColor))
 const backing=await backings()
 assert.deepEqual(backing,['rgba(0, 17, 51, 0.06)','rgba(0, 17, 51, 0.06)'])
 const mic=page.locator('#mic')
 const tap=await mic.boundingBox()
 const press=async()=>{await page.mouse.move(tap.x+tap.width/2,tap.y+tap.height/2);await page.mouse.down()}
 await press()
 const mask=await page.evaluate(()=>{
   const d=document.querySelector('#recorder'),a=d.getAnimations().find(a=>a.effect.getKeyframes().some(k=>k.clipPath))
   const frames=a.effect.getKeyframes()
   const foot=d.querySelector('.recordFoot'),fade=foot.getAnimations().find(f=>f.animationName==='recorder-content')
   fade.pause()
   const opacity=[0,105,200].map(ms=>{fade.currentTime=ms;return Number(getComputedStyle(foot).opacity)})
   fade.currentTime=0;fade.play()
   return [opacity,d.hasAttribute('data-staging'),d.open,d.querySelector('#recordWords').textContent,
     getComputedStyle(document.querySelector('#composer .tools')).opacity,frames.length,frames[0].clipPath!==frames.at(-1).clipPath]
 })
 const [empty,partial,visible]=mask.shift()
 assert(empty===0&&partial>0&&partial<1&&visible===1,'The new photo and recipient controls fade in together')
 assert.deepEqual(mask,[true,false,'Waiting for microphone…','0',21,true])
 console.log('PASS the full waiting recorder is masked on press before capture')
 assert.deepEqual(await backings(),backing)
 assert.equal(await color(),'rgb(255, 255, 255)')
 assert.equal(await page.evaluate(()=>window.starts||0),0)
 assert.equal((await bar.boundingBox()).height,composerHeight)
 await page.emulateMedia({reducedMotion:'reduce'})
 const growth=await page.locator('#micBloom').evaluate(async n=>{
   const rows=[]
   for(let i=0;i<32;i++){
     const now=await new Promise(requestAnimationFrame)
     const v=window.goldPoints
     const at=i=>v.slice(2+i*4,4+i*4)
     rows.push([at(48)[0],at(72)[1],at(0)[0],at(24)[1],Number(getComputedStyle(n.parentElement).backgroundColor.split(',')[1]),now,at(72)[0]])
   }
   return rows
 })
 for(let i=1;i<growth.length;i++){
   const [l,t,r,b,g,now]=growth[i],p=growth[i-1]
   if(now===p[5])continue
   // After the farthest corner is covered the drawing loop parks until audio.
   const covered=p[0]<0&&p[1]<0&&p[2]>=393&&p[3]>=793&&p[6]-p[0]>=Math.hypot(p[6],tap.y+tap.height/2)
   assert(l<=p[0]&&t<=p[1]&&r>=p[2]&&b>=p[3]&&g===255&&g===p[4], 'Button-side growth never pulls an edge back')
   if(!covered)assert(r>p[2]&&b>p[3],'Animation must advance until it covers the viewport')
   assert(p[1]-t<Math.min(32,now-p[5])*7+1,'A slow frame must not jump')
 }
 assert(growth.at(-1)[3]-growth.at(-1)[1]>225)
 assert(Math.abs(growth[0][6]-tap.x-tap.width/2)<1)
 console.log('PASS immediate continuous expansion and solid white on 32 animation frames')
 await page.mouse.move(5,5);await page.mouse.up()
 assert.equal(await color(),normal)
 assert(await page.locator('#recorder').isHidden())
 assert.equal(await page.locator('#composer .tools').evaluate(n=>getComputedStyle(n).opacity),'1')
 assert(await mic.locator('svg').isVisible())
 assert.equal(await mic.evaluate(n=>getComputedStyle(n,'::after').animationName),'none')
 await press()
 await page.mouse.move(5,5);await page.mouse.move(tap.x+tap.width/2,tap.y+tap.height/2);await page.mouse.up()
 assert.equal(await color(),normal)
 assert.equal(await page.evaluate(()=>window.starts||0),0)
 await page.evaluate(()=>{
   const sw=document.querySelector('#useSwitch')
   sw.checked=true;sw.dispatchEvent(new Event('change'))
   const swInput=document.querySelector('#micSwitch')
   const b=swInput.getBoundingClientRect()
   const fire=(type,x)=>swInput.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:77,isPrimary:true,clientX:x,clientY:b.y+b.height/2}))
   fire('pointerdown',b.x+b.width/2);fire('pointermove',5);fire('pointerup',5)
   swInput.click()
   if(window.starts)throw Error('A dragged switch started capture')
   fire('pointerdown',b.x+b.width/2)
 })
 assert.equal(await color(),'rgb(255, 255, 255)')
 await page.evaluate(()=>{
   document.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:77}))
   const sw=document.querySelector('#useSwitch')
   sw.checked=false;sw.dispatchEvent(new Event('change'))
 })
 assert.equal(await color(),normal)
 assert.equal(await page.evaluate(()=>window.starts||0),0)
 await mic.focus()
 await page.keyboard.down('Space')
 assert.equal(await color(),'rgb(255, 255, 255)')
 await page.keyboard.up('Space')
 assert.equal(await page.evaluate(()=>window.starts),1)
 console.log('PASS immediate white before activation, drag off, switch touch cancellation and keyboard activation')
 const full=page.locator('#recorder')
 assert(await full.isVisible())
 assert.equal(await full.getAttribute('data-phase'),'opening')
 assert.equal(await page.locator('#recordWords').textContent(),'Waiting for microphone…')
 assert.equal(await page.locator('#composer').getAttribute('data-voice'),'opening')
 assert(!await page.locator('.recordBadge span').isVisible());assert(!await page.locator('#expandRecorder svg').isVisible())
 assert.equal(await page.locator('#micBloom').evaluate(n=>n.getContext('2d').fillStyle),'#ffffff')
 assert(!await page.locator('#cancelMic').isVisible())
 assert(await mic.isHidden())
 assert(await page.locator('#route').isHidden())
 assert.equal(await mic.locator('use').getAttribute('href'),'/icons.svg#microphone')
 for(const selector of ['#mic','#switchMic']){
   const wait=await page.locator(selector).evaluate(n=>[getComputedStyle(n.querySelector('svg')).visibility,getComputedStyle(n,'::after').animationName])
   assert.deepEqual(wait,['hidden','finish-spin'])
 }
 assert.equal(await mic.getAttribute('aria-label'),'Cancel microphone startup')
 assert(!await page.locator('#expandRecorder').isVisible())
 assert(await page.locator('#micBloom').isVisible())
 assert.equal(await page.locator('#micBloom').evaluate(n=>getComputedStyle(n).backgroundImage),'none')
 assert(await page.locator('#micState').isHidden())
 assert(Math.abs((await page.locator('#composer .bar').boundingBox()).height-composerHeight)<4)
 await page.emulateMedia({reducedMotion:'reduce'})
 assert(await page.locator('#micState').isHidden())
 await page.emulateMedia({reducedMotion:'no-preference'})
 assert(await page.locator('#endFull').isHidden());assert(await page.locator('#endSwitch').isHidden())
 const frames=await page.evaluate(async()=>{
   const blob=document.querySelector('#micBloom'),dialog=document.querySelector('#recorder')
   const read=n=>n===blob||dialog.hasAttribute('data-growing')?[(n===blob?blob:document.querySelector('#recordBloom')).getContext('2d').fillStyle,window.goldPoints]:[getComputedStyle(n).backgroundColor,'none']
   const a=[read(blob)]
   window.voice.onaudiostart()
   a.push(read(dialog))
   while(dialog.hasAttribute('data-growing')&&a.length<80){await new Promise(requestAnimationFrame);a.push(read(dialog))}
   return a
 })
 assert.equal(await mic.evaluate(n=>getComputedStyle(n,'::after').animationName),'none')
 assert.equal(frames[0][0],frames[1][0])
 const after=frames[1][1]
 assert(frames[0][1].every((v,i)=>Math.abs(after[i]-v)<.02),'Handoff must preserve every curve within 0.02 pixels')
 assert.equal(frames[0][0],'#ffffff')
 assert(frames.length>8)
 const coords=frames.slice(1,-1).map(([,path])=>path)
 for(let i=1;i<coords.length;i++){
   const prev=coords[i-1],at=coords[i]
   for(let j=2;j<at.length;j+=4){
     const distance=a=>Math.hypot(a[j]-tap.x-tap.width/2,a[j+1]-tap.y-tap.height/2)
     assert(distance(at)>=distance(prev)-.04,'Every perimeter spring expands outward')
   }
 }
 assert.equal(frames.at(-1)[0],'rgb(255, 194, 28)')
 assert.equal(frames.at(-1)[1],'none')
 assert(coords.at(-1)[72*4+3]<0)
 await full.waitFor()
 assert.equal(await full.getAttribute('data-phase'),'recording')
 assert(await bar.isHidden(),'Compact UI must not peek through the expanding arc')
 assert.equal(await full.evaluate(n=>getComputedStyle(n).animationName),'none')
 await full.evaluate(n=>Promise.all(n.getAnimations().map(a=>a.finished)))
 assert(await page.locator('#endFull').isVisible())
 console.log('PASS composer bounds and color interpolate together on readiness')
 assert(await page.locator('.recordBadge span').isVisible())
 assert.equal(await page.locator('.recordBadge span').evaluate(n=>getComputedStyle(n).animationName),'recordBeat')
 assert.equal(await page.locator('#expandRecorder svg').count(),0)
 const box=await full.boundingBox()
 assert.equal(box.width,393);assert.equal(box.height,793)
 assert.equal(await full.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 194, 28)')
 assert.equal(await full.evaluate(n=>getComputedStyle(n).color),'rgb(21, 21, 21)')
 const checkHeader=async(sending=false)=>{
   const state=await page.locator('.recordHead').evaluate(n=>{
     const css=getComputedStyle(n),r=n.getBoundingClientRect()
     return [css.backgroundColor,css.color,css.opacity,r.left,innerWidth-r.right,
       getComputedStyle(n.querySelector('#recordTime')).color,getComputedStyle(n.parentElement,'::before').backgroundColor]
   })
   const rule=await page.locator('.recordHead').evaluate(n=>getComputedStyle(n).boxShadow)
   assert.equal(rule,'none')
   const textColor=sending?'rgb(255, 255, 255)':'rgb(21, 21, 21)'
   assert.deepEqual(state,['rgba(0, 0, 0, 0)',textColor,'1',0,0,textColor,'rgb(0, 0, 0)'])
 }
 await checkHeader()
 assert.equal(await full.evaluate(n=>getComputedStyle(n).boxShadow),'none')
 assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#000000')
 const surface=id=>page.locator(id).evaluate(n=>getComputedStyle(n).backgroundColor)
 assert.equal(await surface('#recordRoute'),'rgba(0, 0, 0, 0)')
 assert.equal(await surface('#recordAttach'),'rgba(0, 17, 51, 0.06)')
 for(const button of ['#endFull','#endSwitch'])assert.equal(await surface(button),'rgb(255, 255, 255)')
 assert.equal(await full.evaluate(n=>getComputedStyle(n).borderTopWidth),'0px')
 const pickPhoto=async()=>{
   const picker=page.waitForEvent('filechooser')
   await page.locator('#recordAttach').click()
   await (await picker).setFiles(join(root,'public','icon-40.png'))
   await page.locator('#recordPreview').waitFor()
   await page.waitForFunction(()=>document.querySelector('#recordThumb').naturalWidth>0)
   const preview=await page.locator('#recordThumb').boundingBox()
   assert(preview.width>=84&&preview.height>=70)
   assert(preview.y+preview.height<=(await page.locator('#recordWords').boundingBox()).y+1)
   await page.locator('#recordPreview').click()
   await page.locator('#lightbox').waitFor()
   await page.touchscreen.tap(3,5)
   assert(!await page.locator('#lightbox').isVisible())
   assert(await full.isVisible())
 }
 await pickPhoto()
 assert.equal(sent.length,2)
 assert.equal(uploaded.length,1)
 assert.equal(await page.evaluate(()=>window.starts),1)
 const words=page.locator('#recordWords')
 const dictate=async text=>page.evaluate(text=>window.voice.onresult({results:[[{transcript:text}]]}),text)
 await dictate('A short first line.')
 assert.equal(await words.evaluate(n=>getComputedStyle(n).textAlign),'start')
 assert(await page.locator('#recordTime').evaluate(n=>parseFloat(getComputedStyle(n).fontSize)<18))
 const story='A continuing transcript with a new detail. '.repeat(60)
 await dictate(story)
 await dictate(story+'Last phrase.')
 assert(await words.evaluate(n=>n.scrollTop>0&&n.scrollHeight-n.scrollTop-n.clientHeight<2))
 await words.evaluate(n=>n.scrollTop=90)
 await dictate(story+'Last phrase. One more.')
 assert.equal(await words.evaluate(n=>n.scrollTop),90)
 console.log('PASS compact header and left-aligned transcript follows the latest words without moving an earlier read position')
 await page.mouse.move(145,30);await page.mouse.down();await page.mouse.move(145,245,{steps:6});await page.mouse.up()
 assert(!await full.isVisible())
 assert(await page.locator('#attachment').isVisible())
 await page.locator('#conversation').evaluate(n=>n.scrollTop=0)
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.locator('#expandRecorder').click()
 assert.equal(await full.evaluate(n=>getComputedStyle(n).animationName),'expand-recorder')
 assert.equal(await full.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 194, 28)')
 await full.evaluate(n=>Promise.all(n.getAnimations().map(a=>a.finished)))
 assert(await full.isVisible())
 assert.equal(await page.evaluate(()=>window.starts),1)
 assert(await words.evaluate(n=>n.textContent.endsWith('One more.')&&n.scrollHeight-n.scrollTop-n.clientHeight<2))
 assert(await page.locator('#recordPreview').isVisible())
 await page.locator('#recordRemove').click()
 assert(await page.locator('#recordAttach').isVisible())
 await page.locator('#cancelFull').click()
 assert(!await full.isVisible());assert.equal(sent.length,2)
 const ask=await page.evaluate(async()=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
   return keys.seal({body:'**Test question?**\n\n- First\n- Second\n\n[link](https://example.com) <script>bad()</script> ![bad](https://example.com/bad.jpg)',author:'astra',ask:true})
 })
 incoming.push({...ask,seq:4,at:Date.now()})
 await page.locator('.opts').waitFor()
 assert.equal(await page.locator('.decision .markdown li').count(),2)
 assert.equal(await page.locator('.decision .markdown strong').textContent(),'Test question?')
 assert.equal(await page.locator('.decision .markdown img,.decision .markdown script').count(),0)
 assert.equal(await page.locator('.decision .markdown a').first().getAttribute('rel'),'noopener noreferrer')
 assert.equal(await page.locator('.you .bubble').last().evaluate(n=>getComputedStyle(n).fontSize),'14px')
 assert.equal(await page.locator('.decision .bubble').evaluate(n=>getComputedStyle(n).fontSize),'16px')
 assert.deepEqual(await page.locator('.opts button').allTextContents(),['Reply','Dismiss'])
 await page.locator('#attention').click()
 await page.locator('.opts').getByText('Dismiss').click()
 await page.waitForFunction(async id=>(await (await import('/store.mjs')).get('dismissedQuestions'))?.includes(id),ask.id)
 assert.equal(await page.locator('#count').textContent(),'')
 await page.locator('#all').click()
 assert.equal(await page.locator('article.decision small').textContent(),'Dismissed')
 assert.equal(sent.length,2)
 await input.focus();await paste('file');await page.locator('#attachment').waitFor()
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.locator('#mic').click()
 await page.evaluate(()=>window.voice.onaudiostart())
 await page.locator('#recordPreview').waitFor()
 assert(await page.locator('#recordRemove').isVisible())
 await page.locator('#recordRemove').click()
 await dictate('Photo caption')
 await pickPhoto()
 const files=Array.from({length:4},(_,i)=>({name:'sample'+i+'.png',mimeType:'image/png',buffer:readFileSync(join(root,'public','icon-40.png'))}))
 await page.locator('#recordFile').setInputFiles(files)
 await page.waitForFunction(()=>document.querySelectorAll('#recordAttachment .photoTile').length===5)
 assert(await page.locator('#recordAttachment').evaluate(n=>n.scrollWidth>n.clientWidth))
 await page.locator('#recordAttachment .tileRemove').nth(2).click()
 assert.equal(await page.locator('#regularStrip .tileView').count(),4)
 assert.equal(await page.locator('#recordAttachment .tileRemove').count(),4)
 let confirmSend
 holdSend=new Promise(resolve=>{confirmSend=resolve})
 const positions=()=>page.evaluate(()=>['recordAttachment','recordWords','recordTime','recordThumb'].map(id=>{
   const b=document.getElementById(id).getBoundingClientRect()
   return [b.x,b.y,b.width,b.height]
 }))
 const originalPositions=await positions()
 const photoSent=page.waitForRequest(r=>r.url().endsWith('/v1/send'))
 // A downstream assertion may close the page before the deferred request starts.
 photoSent.catch(()=>{})
 await page.locator('#endFull').click()
 assert.equal(await full.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(0, 0, 0)')
 assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#000000')
 await checkHeader(true)
 await page.evaluate(()=>{
   window.dividerFrames=[]
   const record=()=>{
     const d=document.querySelector('#recorder')
     if(!d.open)return
     window.dividerFrames.push(getComputedStyle(d.querySelector('.recordHead')).boxShadow)
     if(window.dividerFrames.length<70)requestAnimationFrame(record)
   }
   record()
 })
 assert(!await page.locator('.recordBadge span').isVisible());assert(!await page.locator('#expandRecorder svg').isVisible())
 assert(await page.locator('.recordFoot').isHidden())
 assert.deepEqual(await positions(),originalPositions)
 assert(await page.locator('#recordRoute').isHidden())
 await page.waitForFunction(()=>Number(document.querySelector('#sendWave').dataset.step)>=4)
 const firstStep=await page.locator('#sendWave').getAttribute('data-step')
 await page.waitForTimeout(1400)
 assert(await page.locator('#sendWave').isVisible())
 assert.equal(await page.locator('#sendWave').evaluate(n=>getComputedStyle(n).filter),'blur(3px)')
 assert.equal(await words.evaluate(n=>getComputedStyle(n).filter),'none')
 assert.equal(await words.evaluate(n=>getComputedStyle(n).textShadow),'none')
 assert(Number(firstStep)>=4)
 assert.equal(await page.locator('#sendWave').getAttribute('data-settled'),'true')
 const palette=await page.evaluate(async()=>{
   const {ripple}=await import('/ripple.mjs')
   const original=window.requestAnimationFrame
   try{return [false,true].map(cpu=>{
     const canvas=document.createElement('canvas')
     canvas.style.cssText='position:fixed;left:0;top:0;width:180px;height:320px;pointer-events:none'
     document.body.append(canvas)
     const get=canvas.getContext.bind(canvas)
     if(cpu)canvas.getContext=(type,...args)=>type==='webgl2'?null:get(type,...args)
     let frame
     window.requestAnimationFrame=cb=>{frame=cb;return 0}
     const stop=ripple(canvas,{left:104,top:270,width:60,height:42})
     const start=performance.now()
     const w=canvas.width,h=canvas.height,gl=canvas.getContext('webgl2')
     const sample=()=>{
       const pixels=gl?new Uint8Array(w*h*4):get('2d').getImageData(0,0,w,h).data
       if(gl)gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
       const red=(x,y)=>pixels[4*(Math.floor(x*w)+Math.floor((gl?1-y:y)*h)*w)]
       let black=0,bright=0,transition=0
       for(let k=0;k<pixels.length;k+=4){
         if(Math.abs(pixels[k+1]-194*pixels[k]/255)>2||Math.abs(pixels[k+2]-28*pixels[k]/255)>2||pixels[k+3]!==255)throw Error('Unexpected pigment')
         if(pixels[k]<2)black++
         else if(pixels[k]>210)bright++
         else transition++
       }
       return {black,bright,transition,origin:red(.744,.91),far:red(.03,.03)}
     }
     const first=sample()
     for(let t=16;t<=96;t+=16)frame(start+t)
     const plume=sample()
     for(let t=112;t<=256;t+=16)frame(start+t)
     const wide=sample()
     frame(start+640)
     const end=sample()
     stop();canvas.remove();return {total:w*h,first,plume,wide,end,gpu:!!gl}
   })}finally{window.requestAnimationFrame=original}
 })
 for(const {first,plume,wide,end,total} of palette){
   assert(first.bright>total*.97&&first.far>210)
   assert(plume.origin<10&&plume.far>205&&plume.transition>0)
   assert(wide.black>plume.black&&wide.transition>0)
   assert.equal(end.black,total)
 }
 console.log('PASS gold-to-black button plume, moving front and black corners in WebGL and Canvas')
 console.log('PASS continuous fluid through a long finalization')
 await page.waitForFunction(()=>document.querySelector('#recorder').dataset.phase==='sending')
 assert.equal(await full.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(0, 0, 0)')
 await photoSent
 await checkHeader(true)
 const lines=await page.evaluate(()=>window.dividerFrames)
 assert(lines.length>5&&lines.every(line=>line==='none'))
 const bottom=await page.locator('.recordHead').evaluate(n=>n.getBoundingClientRect().bottom)
 const strip=await page.screenshot({scale:'css',clip:{x:0,y:bottom-2,width:393,height:3}})
 const pixels=await createRequire(new URL('../messages/package.json',import.meta.url))('sharp')(strip).removeAlpha().raw().toBuffer()
 assert(pixels.every(c=>c===0),'There must be no line below Finalizing')
 console.log('PASS borderless header for every sampled send frame')
 console.log('PASS edge-to-edge transparent recorder header through capture, finalization and send')
 assert(!await page.locator('.recordBadge span').isVisible())
 assert.deepEqual(await positions(),originalPositions)
 assert.equal(await page.locator('#recordAttachment img').count(),4)
 console.log('PASS unchanged photo strip, timer and transcript layout throughout upload')
 assert(await page.locator('#sendWave').isVisible())
 confirmSend()
 await page.waitForFunction(()=>!document.querySelector('#recorder').open&&!document.querySelector('#text').value)
 await page.waitForFunction(async()=>!(await (await import('/store.mjs')).get('out'))?.length)
 assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#ffffff')
 assert.equal(sent.length,3);assert.equal(uploaded.length,2)
 assert.notEqual(await page.locator('#toast').textContent(),'Sent')
 const last=await page.evaluate(async packet=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
   return keys.open(packet)
 },sent.at(-1))
 assert.equal(last.to,'auto');assert.equal(last.body,'Photo caption');assert.equal(last.photo.count,4)
 assert.equal(await page.evaluate(async({id,raw})=>{
   const {get}=await import('/store.mjs'),{channel,unpackPhotos}=await import('/keys.mjs')
   const device=await get('device'),desktop=await get('testDesktop'),keys=await channel(desktop,device.pk,'pc',device.code)
   return unpackPhotos(await keys.photoOpen(new Uint8Array(raw),id,'phone','album'),4).length
 },{id:sent[2].id,raw:[...uploaded[1]]}),4)
 console.log('PASS scrolling multi-photo strip, individual removal, one encrypted album and one caption')
 assert.equal(await page.locator('#dreamToggle,#dreamAnchor,#dreamArchive,#dreamHistory').count(),0)
 const desktop=await page.evaluate(async()=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code)
   const canvas=document.createElement('canvas');canvas.width=320;canvas.height=640
   const jpg=await new Promise(done=>canvas.toBlob(done,'image/jpeg'))
   const env=await keys.seal({body:'Here is the picture',author:'astra',photo:{width:320,height:640,count:1}})
   return {env,bytes:[...await keys.photoSeal(await jpg.arrayBuffer(),env.id)]}
 })
 desktopImage=Buffer.from(desktop.bytes)
 await page.reload()
 await page.locator('#starting').waitFor({state:'hidden'})
 // Inject after restoration. The departing page must not drain a one-shot fake relay.
 incoming.push({...desktop.env,seq:28,at:Date.now()})
 await page.waitForFunction(()=>document.querySelector('.sentPhotos img')?.naturalWidth===320)
 assert.equal(await page.getByText('Here is the picture',{exact:true}).count(),1)
 const edge=await page.locator('.sentPhotos .picture').evaluate(button=>{
   const image=button.querySelector('img'),r=button.getBoundingClientRect(),b=image.getBoundingClientRect()
   return [b.left-r.left,r.right-b.right,b.top-r.top,r.bottom-b.bottom,b.width/b.height]
 })
 assert(edge.slice(0,4).every(inset=>Math.abs(inset-1)<.1)&&Math.abs(edge[4]-.5)<.002,'Border must follow the portrait, with only one border pixel per edge')
 await page.locator('.sentPhotos .picture').click()
 assert(await page.locator('#lightbox').isVisible())
 await page.keyboard.press('Escape')
 console.log('PASS Dreaming removed, ordinary desktop JPEG and zoom retained')
 console.log('PASS white opening, gold capture, attach, minimize, remove and send one encrypted photo with transcript')
 console.log('PASS local dismissal without a reply, photo mic and rightmost Send')
 console.log('PASS full viewport recording, swipe to collapse, scroll chat, reopen and cancel')
 console.log('PASS simultaneous models and jobs, collapse, updates, modal, independent idle and separate final')
 console.log('PASS send, delayed receipt, live activity resize, earlier history position and jump to latest')
 assert.deepEqual(errors,[])
 console.log('PASS isolated mobile Chromium layout, file/item/beforeinput paste, normal text, preserved draft, removal and one encrypted upload on Send')
 }
}finally{await browser.close()}
