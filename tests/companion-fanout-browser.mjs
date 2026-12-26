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
   if(url.protocol==='blob:'&&url.origin==='https://phone.test')return route.continue()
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
 await page.locator('#starting').waitFor({state:'hidden'})
 const input=page.locator('#text'),send=page.locator('#send')
 await page.locator('#mic').waitFor()
 await input.fill('wind down @astra @turtle')
 await send.tap()
 await page.waitForFunction(()=>document.querySelectorAll('#conversation article.you').length===1)
 const id=sent[0].id,receipt=page.locator('#conversation article.you').last().locator('.delivery')
 let seq=0
 async function feed(rows){
  const packets=await page.evaluate(async({rows,id})=>{const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs');const device=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,device.pk,'pc',device.code);return Promise.all(rows.map(r=>keys.seal({kind:'activity',body:r.label,reply:id,observedAt:Date.now(),...r})))},{rows,id})
  streams.push(...packets.map(packet=>({...packet,seq:++seq,at:Date.now()})))
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
 }
 await feed([{phase:'multiple',label:'Multiple',count:2,member:true},{phase:'recipient',label:'Astra',agentKey:'worker/astra',recipientStatus:'pending',member:true},{phase:'recipient',label:'Turtle',agentKey:'local/qwen4',recipientStatus:'queued',member:true}])
 await page.waitForTimeout(2500); await receipt.waitFor()
 assert.equal(await receipt.textContent(),'Multiple ×2')
 assert.equal(await page.locator('#activity').isVisible(),false)
 await feed([{phase:'working',label:'Astra',agentKey:'worker/astra',member:true},{phase:'working',label:'Turtle',agentKey:'local/qwen4',member:true}])
 await page.getByText('2 agents thinking',{exact:true}).waitFor()
 assert.equal(await page.locator('#activity .activityDots > *').count(),2)
 await feed([{phase:'opened',label:'Turtle',agentKey:'local/qwen4',member:true},{phase:'steered',label:'Astra',agentKey:'worker/astra',member:true}])
 await page.waitForTimeout(500)
 assert.equal(await receipt.textContent(),'Multiple ×2')
 assert.equal(await page.locator('#activity').getByText('2 agents thinking').count(),1)
 await feed([{phase:'idle',label:'Astra',agentKey:'worker/astra',member:true}])
 await page.waitForFunction(()=>document.querySelector('#activity')?.textContent.includes('Turtle')&&!document.querySelector('#activity').textContent.includes('Astra'))
 assert.equal(await receipt.textContent(),'Multiple ×2')
 await feed([{phase:'idle',label:'Turtle',agentKey:'local/qwen4',member:true}])
 await page.locator('#activity').waitFor({state:'hidden'})
 await page.reload();await page.locator('#starting').waitFor({state:'hidden'})
 // Isolated fake relay does not retain sent rows on reload; durable receipt
 // state is checked via the actual phone storage, not fabricated history.
 const saved=await page.evaluate(async id=>{const {get}=await import('/store.mjs');return (await get('messagePhases')).find(x=>x[0]===id)?.[1]},id)
 assert(saved?.some(e=>e.phase==='multiple'&&e.count===2))
 assert(saved?.some(e=>e.phase==='opened'&&e.agentKey==='local/qwen4'))
 assert(saved?.some(e=>e.phase==='steered'&&e.agentKey==='worker/astra'))
 assert.deepEqual(errors,[])
 console.log('PASS actual mobile browser: exact Multiple ×2, two genuine avatars, staggered read/steer, per-agent idle, persisted recipient receipts')
}finally{await browser.close()}
