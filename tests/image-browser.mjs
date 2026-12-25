import {machine as thMachineConfig} from "../config/machines.mjs"
// Mobile session with local keys and a fixture image. --live reads public
// assets only. All network writes go to the isolated relay.
import {strict as assert} from 'node:assert'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {fleet} from '../control/fleet.mjs'
import {mingEntry} from '../control/agent-panel.mjs'
import {photoRelay} from './image-relay.mjs'
import {render} from '../control/render.mjs'
import {channel} from '../messages/public/keys.mjs'
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
const safari=process.argv.includes('--webkit'),live=process.argv.includes('--live')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const binary=readdirSync(state).filter(v=>/^chromium_headless_shell-\d+$/.test(v)).sort().reverse().map(v=>join(state,v,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(f=>existsSync(f))
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:binary,args:['--disable-gpu']})
const context=await photoRelay()
const {pc,phone,device,handle,client}=context
const origin='https://test.invalid',publicUrl=(thMachineConfig.hubOrigin)
const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'})
const failures=[],orders=[],assets=new Map()
const peer=await channel(pc,phone.pk,'pc',device),streams=[]
 const directTarget=(await context.desk('board-image-sources')).machines[0].agent
let messages=0
page.on('pageerror',e=>failures.push(e.message))
page.setDefaultTimeout(17500)
try{
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname
   if(u.protocol==='blob:'&&u.origin===origin)return route.continue()
   if(u.origin!==origin)return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Test</title>'})
   if(path.startsWith('/v1/')){
     if(path==='/v1/live'){
       const m=await peer.open(req.postDataJSON())
       if(m.kind==='agentRequest'){
         const hosts=(await fleet('computers',{},context)).computers
         const item=mingEntry(hosts.find(h=>h.id===directTarget))
         streams.push(await peer.seal({kind:'agentList',body:'Agents',reply:m.id,members:[item],at:Date.now()}))
       }
       return route.fulfill({json:{ok:true}})
     }
     if(path==='/v1/board-image-put'){
       const result=await client(req.url(),{method:'POST',headers:req.headers(),body:req.postDataBuffer()})
       return route.fulfill({status:result.status,contentType:'application/json',body:await result.text()})
     }
     if(path==='/v1/send')messages++
     if(path==='/v1/board-image-start')orders.push(req.postDataJSON())
     if(path==='/v1/messages'||path.startsWith('/v1/board-')){
       const body=req.postDataJSON()
       if(path==='/v1/messages'){
         // Keep long polling local and do not use the streaming DB.batch
         // mock, which only supports write statements.
         body.wait=0
         delete body.liveAfter
       }
       const result=await client(req.url(),{method:'POST',headers:req.headers(),body:JSON.stringify(body)})
       if(path==='/v1/messages'&&streams.length)return route.fulfill({json:{...await result.json(),streams:streams.splice(0).map((p,i)=>({...p,seq:i+1,at:Date.now()}))}})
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

 const $=css=>page.locator(css).first(),click=css=>$(css).click()
 const screenshot=async name=>{if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-image-'+name+(safari?'-webkit':'')+'.png'})}
 await page.goto(origin+'/')
 await $('#starting').waitFor({state:'hidden'})
 const desc='A small tortoise exploring a moss garden under a red maple tree'
 await $('#text').fill(desc)
 await $('#text').blur()
 await click('#openAgents');await click('.agentEntry');await click('.agentSend')
 assert.equal(await $('#pictureText').inputValue(),'')
 await $('#pictureText').fill(desc)
 await page.waitForFunction(()=>document.querySelector('#pictureStart').disabled===false)
 assert((await $('#pictureSource option').textContent()).includes('Test Mac'))
 assert.equal(await $('#pictureStart').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(16, 17, 19)')
 await click('[data-shape="16:9"]')
 assert((await $('#pictureSize').textContent()).includes('1280'))
 await screenshot('form')
 await click('#imageComposer .close')
 assert.equal(await $('#text').inputValue(),desc)
 await $('#text').blur()
 const bg=await render('start',{computer:'Test Mac',body:'Background fixture',id:crypto.randomUUID(),shape:'16:9',background:true},context)
 await click('#openAgents')
 await page.waitForFunction(()=>document.querySelector('.agentEntry.busy .agentState')?.textContent==='Rendering')
 await screenshot('background-ming')
 await click('.agentEntry')
 assert.match(await $('.agentFocus').textContent(),/Rendering/)
 await click('.agentSend')
 await $('#pictureText').waitFor()
 assert.equal(await $('#pictureText').inputValue(),'')
 await $('#pictureText').fill(desc)
 await click('#pictureStart')
 await $('.macPicture').waitFor()
 assert.equal((await render('status',bg,context)).status,'cancelled')
 assert.equal(mingEntry((await fleet('computers',{},context)).computers[0]).busy,true)
 console.log('PASS Agents shows background Ming as Rendering, selection stays available and the phone takes priority')
 await $('.macPicture').waitFor()
 assert.equal(await $('#text').inputValue(),desc)
 assert.equal(orders[0].agent,directTarget)
 await $('#text').fill('')
 console.log('PASS Agents → Ming targets the right Mac and preserves the main draft')
 assert.equal(orders.length,1)
 assert(!JSON.stringify(orders).includes(desc))
 const other=await channel(pc,phone.pk,'pc',device)
 const add=async body=>{
   const item=await other.seal({author:'astra',body})
   await context.desk('send',item)
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
   await page.locator('#m-'+item.id).waitFor()
   return 'm-'+item.id
 }
 const during=await add('Intervening message')
 const order=()=>page.locator('#conversation article').evaluateAll(nodes=>nodes.map(n=>n.id))
 const imageId='image-'+orders[0].id
 assert.deepEqual(await order(),[during,imageId])
 context.mode('progress')
 const started=context.started(),running=handle()
 await started
 await $('.renderSteps').waitFor()
 assert.equal(await $('.renderSteps strong').textContent(),'58%')
 assert.equal(await $('.renderSteps span').textContent(),'Step 7 of 12')
 await screenshot('progress')
 context.resume();context.mode('ok')
 assert.equal((await running).state,'answered')
 await page.waitForFunction(()=>document.querySelector('.pictureOutput img')?.naturalWidth===1280)
 await screenshot('result')
 assert.equal(await $('.pictureOutput img').getAttribute('alt'),desc)
 assert((await $('.imageControls a').getAttribute('href')).startsWith('blob:'))
 const thumbnail=await $('.pictureOutput img').boundingBox()
 await $('.pictureOutput img').tap()
 await $('#lightbox').waitFor()
 assert.equal(await page.locator('#lightbox .close,#lightbox svg').count(),0)
 for(const [width,height] of [[393,793],[793,393],[393,793]]){
   await page.setViewportSize({width,height})
   await page.waitForFunction(([w,h])=>{
     const img=document.getElementById('zoom'),r=img.getBoundingClientRect()
     return img.naturalWidth>0&&getComputedStyle(img).objectFit==='contain'&&r.x===0&&r.y===0&&r.width===w&&r.height===h
   },[width,height])
   assert(Math.min(width,height*1280/720)>thumbnail.width)
 }
 await $('#zoom').tap();assert(!await $('#lightbox').isVisible())
 console.log('PASS Mac PNG enlarges past thumbnail, remains flush on rotation and closes on second tap without X')
 // Exercise the pixels the browser actually paints, not just the img box.
 // The four quadrants reach all four natural-image corners. White outside
 // the expected bounds is unused viewport space, not part of the test image.
 for(const [w,h] of [[96,96],[128,64],[64,128]]){
   await $('.pictureOutput img').tap()
   const sample=await page.evaluate(async([w,h])=>{
     const c=document.createElement('canvas');c.width=w;c.height=h
     const ctx=c.getContext('2d')
     for(const [i,color] of ['#ff0000','#00ff00','#0000ff','#202020'].entries()){
       ctx.fillStyle=color;ctx.fillRect((i%2)*w/2,Math.floor(i/2)*h/2,w/2,h/2)
     }
     const img=document.getElementById('zoom')
     const url=URL.createObjectURL(await new Promise(resolve=>c.toBlob(resolve)))
     await new Promise((yes,no)=>{img.onload=yes;img.onerror=no;img.src=url})
     return url
   },[w,h])
   for(const [width,height] of [[393,852],[852,393]]){
     await page.setViewportSize({width,height})
     await page.waitForFunction(([w,h])=>document.getElementById('zoom').clientWidth===w&&document.getElementById('zoom').clientHeight===h,[width,height])
     const {data,info}=await sharp(await page.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true})
     assert.deepEqual([info.width,info.height],[width,height])
     const scale=Math.min(width/w,height/h)
     const left=(width-w*scale)/2,top=(height-h*scale)/2
     const test=(x,y,expected)=>{
       const start=(Math.floor(y)*width+Math.floor(x))*3
       const rgb=[...data.subarray(start,start+3)]
       assert(rgb.every((v,i)=>Math.abs(v-expected[i])<10),JSON.stringify({w,h,width,height,x,y,rgb,expected}))
     }
     const pad=1.75
     test(left+pad,top+pad,[255,0,0]);test(width-left-pad,top+pad,[0,255,0])
     test(left+pad,height-top-pad,[0,0,255]);test(width-left-pad,height-top-pad,[32,32,32])
     if(left>3)test(left-2,top+10,[255,255,255])
     if(top>3)test(left+10,top-2,[255,255,255])
   }
   await page.touchscreen.tap(6,6)
   await $('#lightbox').waitFor({state:'hidden'})
   await page.evaluate(url=>URL.revokeObjectURL(url),sample)
   await page.setViewportSize({width:393,height:793})
 }
 console.log('PASS painted edges, no crop or drawn controls for small square, landscape and portrait pictures in both orientations')
 await click('#attention')
 assert.equal(await page.locator('.macPicture').count(),0)
 await click('#all')
 const after=await add('After render')
 assert.deepEqual(await order(),[during,imageId,after])
 await page.reload()
 await $('.pictureOutput img').waitFor()
 assert.deepEqual(await order(),[during,imageId,after])
 assert.equal(messages,0)
 context.mode('legacy')
 const job=await render('start',{computer:'Test Mac',id:crypto.randomUUID(),body:'Automatic delivery to phone'},context)
 assert.equal((await handle()).state,'answered')
 context.mode('ok')
 await page.reload()
 await page.locator('.pictureOutput').nth(1).waitFor()
 await page.locator('.pictureOutput').first().scrollIntoViewIfNeeded()
 await page.locator('.pictureOutput').first().locator('img').waitFor({timeout:5500})
 await page.locator('.pictureOutput').nth(1).scrollIntoViewIfNeeded()
 await page.locator('.pictureOutput img').nth(1).waitFor()
 assert.equal((await page.locator('.pictureOutput img').last().getAttribute('alt')),'Automatic delivery to phone')
 await page.waitForTimeout(200)
 assert((await render('status',job,context)).viewed>0)
 for(let i=0;i<40&&!(await context.desk('board-image-library')).rows.find(x=>x.id===job.id)?.copy;i++)await page.waitForTimeout(120)
 const migrated=await render('open',job,context)
 assert.equal(migrated.info.source,'phone')
 assert.equal(migrated.info.sha256,(await render('status',job,context)).render.sha256)
 console.log('PASS original PNG recovered from earlier release, active indicator at end, finished time stable through messages and reload')
 for(const width of [393]){
   await page.setViewportSize({width,height:793})
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('#conversation').scrollWidth<=innerWidth+1))
 }
 await click('.imageControls button')
 await page.waitForFunction(()=>!document.querySelector('#pictureStart').disabled)
 await click('#pictureStart')
 await page.getByRole('button',{name:'Cancel',exact:true}).filter({visible:true}).first().click()
 await page.getByText('Image cancelled.',{exact:true}).waitFor()
 assert.equal((await context.station.poll()).offer,null)
 assert.equal(messages,0);assert.deepEqual(context.counts(),{runs:2,modelCalls:0})
 assert.equal(await $('#to').textContent(),'Auto')
 assert.deepEqual(failures,[])
 console.log('PASS '+(live?'published':'local')+' '+(safari?'WebKit':'Chromium')+' direct image delivery, draft safety, private prompt, PNG access, receipt, reload and cancellation across phone sizes')
}catch(e){
 console.error('Images',await page.locator('.pictureOutput').evaluateAll(els=>els.map(el=>[el.textContent,el.querySelector('img')?.naturalWidth,el.getBoundingClientRect().top])))
 await page.screenshot({path:'work/th-image-fail.png'})
 console.error(failures,await page.locator('#conversation').textContent().then(t=>t.slice(-135)).catch(()=>''),await page.evaluate(()=>document.querySelector('.pictureOutput')?.title))
 throw e
}finally{await browser.close();await context.close()}
