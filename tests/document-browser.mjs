import {machine as thMachineConfig} from "../config/machines.mjs"
// Only the published shell, viewer and public assets are requested in --live.
// All documents and keys are local fixtures.
import {strict as assert} from 'node:assert'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {docFixture} from './document-relay.mjs'
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const safari=process.argv.includes('--webkit'),live=process.argv.includes('--live')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const binary=readdirSync(state).filter(v=>/^chromium_headless_shell-\d+$/.test(v)).sort().reverse().map(v=>join(state,v,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(f=>existsSync(f))
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:binary,args:['--disable-gpu']})
const actual=process.argv.includes('--actual')
const context=await docFixture(false,actual)
const {pc,phone,device,client,files}=context
const origin='https://test.invalid',publicUrl=(thMachineConfig.hubOrigin)
const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'})
const failures=[],decisions=[],assets=new Map()
let messages=0,downloads=0
const violations=[],injectedAt=new Set()
const frameErrors=[]
page.on('pageerror',e=>frameErrors.push({message:e.message,stack:String(e.stack)}))
page.on('console',entry=>{
  const line=entry.text()
  if(line.startsWith('document-frame-error '))violations.push(JSON.parse(line.slice('document-frame-error '.length)))
})
await page.addInitScript(()=>{
 if(location.pathname==='/v1/document-frame')addEventListener('error',e=>console.info('document-frame-error '+JSON.stringify([e.filename,e.lineno,e.colno,e.message])))
})
page.setDefaultTimeout(13000)
try{
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname
   if(u.protocol==='blob:'&&u.origin===origin)return route.continue()
   if(u.origin!==origin)return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Test</title>'})
   if(path.startsWith('/v1/')){
     if(path==='/v1/document-frame'){
       const result=live?await fetch(publicUrl+path,{redirect:'error',cache:'no-store'}):await client(req.url(),{method:'GET'})
       const headers={'content-security-policy':result.headers.get('content-security-policy'),'content-type':'text/html;charset=utf-8'}
       const body=await result.text()
       if(live)body.split('\n').forEach((line,i)=>{if(line.includes('/cdn-cgi/challenge-platform/')&&line.includes('contentWindow.document'))injectedAt.add(i+1)})
       return route.fulfill({status:result.status,headers,body})
     }
     if(path==='/v1/document'){
       downloads++
       const response=await client(req.url(),{method:'POST',headers:req.headers(),body:req.postData()})
       return route.fulfill({status:response.status,contentType:'application/octet-stream',body:Buffer.from(await response.arrayBuffer())})
     }
     if(path==='/v1/send')messages++
     if(path==='/v1/board-app-decision')decisions.push(req.postDataJSON())
     if(path==='/v1/messages'||path.startsWith('/v1/board-')){
       const body=req.postDataJSON()
       if(path==='/v1/messages'){
         // Keep long polling local and do not use the streaming DB.batch
         // mock, which only supports write statements.
         body.wait=0
         delete body.liveAfter
       }
       const result=await client(req.url(),{method:'POST',headers:req.headers(),body:JSON.stringify(body)})
       return route.fulfill({status:result.status,contentType:'application/json',body:await result.text()})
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
     assets.set(path,{body,contentType:r.headers.get('content-type')})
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

 const shot=async name=>{if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-doc-'+name+(safari?'-webkit':'')+'.png'})}
 await page.goto(origin+'/')
 await page.locator('.openDocument').first().waitFor()
 assert.equal(await page.locator('.openDocument').count(),2)
 assert.equal(downloads,0)
 assert(!(await page.locator('#conversation').textContent()).includes('th-documents'))
 await shot('covers')
 for(const i of [0,1,0]){
   await page.locator('.openDocument').nth(i).click()
   await page.locator('#documentSpace iframe.opened').waitFor()
   const frame=page.frames().find(f=>f.url().includes('/v1/document-frame'))
   assert(frame)
   await frame.evaluate(()=>document.fonts.ready)
   const h=await frame.locator('h1').textContent()
   assert.equal(h,files[i].title)
   if(!actual)assert.equal(await frame.locator('#chart').textContent(),i?'orange':'navy')
   else{
     assert.equal(await frame.locator(i?'figure .bar':'section .node').count(),i?4:3)
     if(i)assert.equal(await frame.locator('#gain').textContent(),'28.6×')
     assert.equal(await frame.evaluate(()=>Array.from(document.fonts)[0].status),'loaded')
   }
   const doc=await frame.evaluate(()=>{
     let isolated=false
     try{void window.parent.document.title}catch{isolated=true}
     let storage=false
     try{localStorage.getItem('device')}catch{storage=true}
     return {isolated,storage,width:document.documentElement.scrollWidth,screen:innerWidth,height:document.documentElement.scrollHeight}
   })
   assert(doc.isolated&&doc.storage)
   assert(doc.width<=doc.screen+1)
   assert(doc.height>790)
   const value=await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(document.querySelector('#documentSave').href)).arrayBuffer())))
   assert.deepEqual(Buffer.from(value),readFileSync(files[i].path))
   await shot(String(i))
   if(!safari){
     const screen=await page.context().newCDPSession(page)
     const touch=(type,y)=>screen.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:158,y}]:[]})
     await touch('touchStart',604)
     for(let k=1;k<=12;k++){await touch('touchMove',604-k*29);await page.waitForTimeout(16)}
     await touch('touchEnd',0)
     await frame.waitForFunction(()=>scrollY>115)
     await screen.detach()
   }
   await frame.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
   await frame.waitForFunction(()=>window.scrollY>100&&document.querySelector('footer').getBoundingClientRect().top<innerHeight)
   await page.locator('#documentReader .close').click()
   await page.locator('#documentReader').waitFor({state:'hidden'})
   await page.locator('#documentReader iframe').waitFor({state:'detached'})
 }
 assert.equal(downloads,2)
 await page.reload()
 await page.locator('.openDocument').last().click()
 await page.locator('#documentSpace iframe.opened').waitFor()
 assert.equal(downloads,2)
 assert.equal(messages,0)
 // The live proxy can append an inline challenge frame to the viewer. It
 // cannot read a nested frame inside an opaque sandbox. Check the exact
 // injected line and the blocked operation. No first-party errors are allowed.
 for(const [index,err] of frameErrors.entries()){
   const chrome=violations[index]
   const line=Number(/\/v1\/document-frame:(\d+):\d+/.exec(err.stack)?.[1]||
     (chrome?.[0]===origin+'/v1/document-frame'&&chrome[3]?.includes(err.message)?chrome[1]:0))
   const originDenied=/Blocked a frame (with origin "null"|at "https:\/\/test\.invalid") from accessing a cross-origin frame/.test(err.message)
   if(!live||!originDenied||!injectedAt.has(line))failures.push(err.message)
   else assert.match(err.message,/sandboxed|Failed to read a named property 'document'/)
 }
 if(frameErrors.length)console.log('Observed sandbox rejection of nested frame access on the injected Cloudflare line',frameErrors.length)
 assert.deepEqual(failures,[])
 console.log('PASS '+(live?'published':'local')+' '+(safari?'WebKit':'Chromium')+' two independent HTML files, full scroll, data-driven layout, isolated storage, exact downloadable originals and lazy encrypted cache')
}catch(e){
 console.error(failures,await page.locator('#documentState').textContent().catch(()=>''),page.frames().map(f=>f.url().slice(0,70)))
 throw e
}finally{await browser.close();await context.close()}
