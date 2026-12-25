import {machine as thMachineConfig} from "../config/machines.mjs"
// Exercise the actual app with throwaway keys. With --live, GET the published
// public assets only. All relay traffic stays inside this isolated test.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const safari=process.argv.includes('--webkit')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const live=process.argv.includes('--live')
const origin=(thMachineConfig.legacySiteOrigin1)
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const errors=[],packets=[],assets=new Map()
let seq=0,syncs=0,original,desktop,offline=[],uploads=0
try{
 const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'})
 page.setDefaultTimeout(8500)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),path=u.pathname
   if(u.origin!=='https://test.invalid')return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'})
   if(path.startsWith('/v1/')){
     const packet=route.request().postDataJSON()
     if(path==='/v1/send')uploads++
     if(path==='/v1/live'){
       const request=await desktop.open(packet)
       if(request.kind==='receiptSync'){
         syncs++
         if(offline.length){
           const data=await desktop.seal({body:'Delivery history',kind:'receiptBatch',events:offline,reply:packet.id})
           packets.push({...data,seq:++seq,at:Date.now()})
         }
       }
     }
     return route.fulfill({json:path==='/v1/messages'?{items:packet.after?[]:[original],streams:packets.filter(p=>p.seq>(packet.liveAfter||0))}:{ok:true}})
   }
   if(path!=='/'&&!/^\/[\w.-]+$/.test(path))return route.abort()
   const local=path==='/'?join(root,'shell.html'):join(root,'public',path.slice(1))
   if(!existsSync(local))return route.abort()
   const body=readFileSync(local)
   if(live&&!assets.has(path)){
     const response=await fetch(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
     if(!response.ok){errors.push('GET '+path+' failed');return route.abort()}
     const bytes=Buffer.from(await response.arrayBuffer())
     if(path==='/'?!bytes.toString().includes('id="tasksTab"'):!bytes.equals(body))errors.push('Deployed asset mismatch '+path)
     assets.set(path,{body:bytes,contentType:response.headers.get('content-type')||'application/octet-stream'})
   }
   return route.fulfill(live?assets.get(path):{path:local,...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })

 await page.goto('https://test.invalid/seed')
 const {identity,fingerprint,hash,channel}=await import('../messages/public/keys.mjs')
 const pc=await identity(),phone=await identity(true),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
 desktop=await channel(pc,phone.pk,'pc',code)
 const out=await channel(phone,pc.pk,'phone',code)
 original={...await out.seal({body:'im not doing that',to:'cloud'}),at:Date.now()-3000,seq:1}
 await page.evaluate(async({jwk,pk,token,pc,code})=>{
   const {put}=await import('/store.mjs')
   const privateKey=await crypto.subtle.importKey('jwk',jwk,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits'])
   await put('device',{pk,token,privateKey,code,desk:pc,paired:true,archive:null})
 },{jwk:await crypto.subtle.exportKey('jwk',phone.privateKey),pk:phone.pk,token:phone.token,pc:pc.pk,code})
 const mark=page.locator('article.you .delivery')
 const waitMark=label=>page.waitForFunction(label=>document.querySelector('article.you .delivery')?.textContent.includes(label),label)
 const open=async()=>{
   packets.length=0 // Reload has to recover from persisted events or the desktop replay.
   await page.goto('https://test.invalid/')
   await page.locator('#starting').waitFor({state:'hidden'})
   await page.locator('#thread').waitFor()
 }
 const signal=async(phase,label,extra={})=>{
   const data={phase,label,observedAt:Date.now(),reply:original.id,...extra}
   packets.push({...await desktop.seal({kind:'activity',body:'Delivery status',...data}),at:Date.now(),seq:++seq})
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
   return data
 }
 await open()
 await page.evaluate(()=>document.fonts.ready)
 const bubble=page.locator('article.you .bubble')
 const before=await bubble.boundingBox()
 await signal('opened','Luna')
 await waitMark('Read on Luna')
 const start=await signal('assigned','Terra')
 await waitMark('Sent to Terra')
 assert.equal(await page.locator('#conversation article').count(),1)
 assert(await page.locator('#activity').isHidden())
 await open()
 await waitMark('Sent to Terra')
 const ack=await signal('accepted','Terra')
 await waitMark('Acknowledged by Terra')
 const after=await bubble.boundingBox(),receipt=await mark.boundingBox()
 assert(Math.abs(before.width-after.width)<1.1)
 assert(Math.abs(before.x-after.x)<1.1)
 assert(receipt.width-after.width>18)
 assert(Math.abs(receipt.x+receipt.width-after.x-after.width)<1.1)
 console.log('PASS short outgoing bubble fits its own body, right aligned independently of a wider receipt')
 await signal('opened','Luna')
 await signal('idle','Luna')
 await signal('assigned','Terra')
 await page.waitForTimeout(190)
 assert.match(await mark.textContent(),/Acknowledged by Terra/)
 assert.equal(await page.locator('#conversation article').count(),1)
 await mark.click();await page.locator('#timing').waitFor()
 const timing=await page.locator('#timing').textContent()
 assert.match(timing,/Read on Luna.*Sent to Terra.*Acknowledged by Terra/)
 assert.equal(timing.split('Sent to Terra').length,2)
 await page.locator('#messageActions .close').click()
 await page.evaluate(async()=>{await (await import('/store.mjs')).put('messagePhases',[])})
 offline=[ack,start,ack]
 await open();await waitMark('Acknowledged by Terra')
 assert(syncs>0)
 assert.equal(await page.locator('#conversation article').count(),1)
 assert.equal(uploads,0)
 if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-handoff.png'})
 await signal('withdrawn','Terra')
 await mark.waitFor({state:'hidden'})
 await signal('multiple','Multiple',{count:2})
 await waitMark('Multiple ×2')
 await signal('recipient','Leaf',{recipientStatus:'delivered'})
 await signal('recipient','Dumbo',{recipientStatus:'acknowledged'})
 assert(await page.locator('#activity').isHidden(),'aggregate and per-recipient receipts never create a fake worker stream')
 await mark.click();await page.locator('#timing').waitFor()
 assert.match(await page.locator('#timing').textContent(),/Leaf · delivered.*Dumbo · acknowledged/)
 await page.locator('#messageActions .close').click()
 assert.deepEqual(errors,[])
 console.log('PASS '+(live?'published':'local')+' '+(safari?'WebKit':'Chromium')+' original-message handoff, distinct acceptance, timing, out-of-order and duplicate events, durable recovery, withdrawal, zero chat bubbles sent')
}finally{await browser.close()}
