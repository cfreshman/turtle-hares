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
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const live=process.argv.includes('--live')
const origin=(thMachineConfig.legacySiteOrigin1)
const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const errors=[],packets=[],assets=new Map()
let seq=0
try{
 const page=await browser.newPage({viewport:{width:393,height:780},isMobile:true,hasTouch:true,serviceWorkers:'block'})
 page.setDefaultTimeout(8500)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),path=u.pathname
   if(u.origin!=='https://test.invalid')return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'})
   if(path.startsWith('/v1/'))return route.fulfill({json:path==='/v1/messages'?{items:[],streams:packets.splice(0)}:{ok:true}})
   if(path!=='/'&&!/^\/[\w.-]+$/.test(path))return route.abort()
   const local=path==='/'?join(root,'shell.html'):join(root,'public',path.slice(1))
   if(!existsSync(local))return route.abort()
   const body=readFileSync(local)
   if(live&&!assets.has(path)){
     const response=await fetch(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
     if(!response.ok){errors.push('GET '+path+' failed');return route.abort()}
     const bytes=Buffer.from(await response.arrayBuffer())
     if(path==='/'?!bytes.toString().includes('id="dreamArchive"'):!bytes.equals(body))errors.push('Deployed asset mismatch '+path)
     assets.set(path,{body:bytes,contentType:response.headers.get('content-type')||'application/octet-stream'})
   }
   return route.fulfill(live?assets.get(path):{path:local,...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })
 await page.goto('https://test.invalid/seed')
 await page.evaluate(async()=>{
   const {identity,fingerprint,hash,channel}=await import('/keys.mjs'),{put}=await import('/store.mjs')
   const phone=await identity(),pc=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
   await put('device',{...phone,code,desk:pc.pk,paired:true,archive:null})
   await put('testDesktop',pc)
   const keys=await channel(phone,pc.pk,'phone',code)
   const image=document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]
   await put('dreams',[await keys.seal({body:'Old undated idea',image})])
 })
 const current=page.locator('#dreamToggle')
 const archive=()=>page.evaluate(async()=>{
   const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
   const phone=await get('device'),keys=await channel(phone,phone.desk,'phone',phone.code),boxes=await get('dreams')
   return {encrypted:!JSON.stringify(boxes).includes('idea'),items:await Promise.all(boxes.map(async box=>{
     const {body,archived,observedAt,expiresAt}=await keys.open(box)
     return {body,archived,observedAt,expiresAt}
   }))}
 })
 async function send(body,timing={}){
   const packet=await page.evaluate(async({body,timing})=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const phone=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,phone.pk,'pc',phone.code)
     const image=document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]
     return keys.seal({kind:'activity',phase:'suggestion',label:'Dreaming',body,image,...timing})
   },{body,timing})
   packets.push({...packet,at:Date.now(),seq:++seq})
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
   await page.waitForFunction(async n=>(await (await import('/store.mjs')).get('dreams')).length>=n,Math.min(1+seq,3))
   return packet.id
 }
 const open=async()=>{
   await page.goto('https://test.invalid/')
   await page.locator('#starting').waitFor({state:'hidden'})
   await page.locator('#thread').waitFor()
 }
 const past=async()=>{
   await page.locator('#settings').click()
   await page.locator('#dreamArchive').click()
   await page.locator('#dreamHistory').waitFor()
   const ideas=await page.locator('#pastIdeas p').allTextContents()
   await page.locator('#dreamHistory .close').click()
   return ideas
 }
 await open()
 assert(await current.isHidden())
 assert.deepEqual(await past(),['Old undated idea'])
 assert.equal((await archive()).items[0].archived,true)
 const t=Date.now()
 await send('First current idea',{observedAt:t})
 await current.waitFor()
 assert.equal((await archive()).items[0].expiresAt,t+3600000)
 const end=Date.now()+3000
 const timing={observedAt:Date.now(),expiresAt:end}
 const original=await send('Short idea',timing)
 await page.waitForFunction(()=>document.getElementById('dreamIdea').textContent==='Short idea')
 await page.locator('#dreamToggle').click()
 await page.locator('#dreamPast').click()
 await current.waitFor({state:'hidden'})
 assert.equal(await page.locator('#dreamSky img').count(),0)
 assert.equal(await page.locator('#dreamToggle').getAttribute('aria-expanded'),'false')
 assert.deepEqual(await page.locator('#pastIdeas p').allTextContents(),['Short idea','First current idea','Old undated idea'])
 await page.locator('#dreamHistory .close').click()
 await send('Short idea',{...timing,receipt:original})
 await page.waitForTimeout(320)
 assert(await current.isHidden())
 await open()
 assert(await current.isHidden())
 assert.equal((await archive()).items[0].expiresAt,end)
 const expired=await past()
 assert.equal(expired.length,3);assert.equal(expired[0],'Short idea')
 const old=Date.now()
 await send('Superseded idea',{observedAt:old,expiresAt:old+1500})
 await page.waitForFunction(()=>document.getElementById('dreamIdea').textContent==='Superseded idea')
 const at=Date.now()+5
 await send('Replacement idea',{observedAt:at,expiresAt:at+120000})
 await page.waitForFunction(()=>document.getElementById('dreamIdea').textContent==='Replacement idea')
 await send('Late idea',{receipt:crypto.randomUUID(),observedAt:old-2500,expiresAt:old-5})
 await page.waitForTimeout(1650)
 assert.equal(await page.locator('#dreamIdea').textContent(),'Replacement idea')
 assert((await archive()).encrypted)
 await open()
 assert.equal(await page.locator('#dreamIdea').textContent(),'Replacement idea')
 await page.evaluate(()=>{
   const real=Date.now
   Date.now=()=>real()+180000
   window.dispatchEvent(new Event('pageshow'))
 })
 assert(await current.isHidden())
 assert.equal((await past())[0],'Replacement idea')
 await open()
 assert(await current.isHidden(),'An expired idea reappeared on a fresh page')
 assert.deepEqual(errors,[])
 console.log('PASS '+(live?'published':'local')+' Dream timer, history access, legacy migration, encrypted persistence, replacement, delayed retry, wake and reload')
}finally{await browser.close()}
