import {machine as thMachineConfig} from "../config/machines.mjs"
// Exercise the actual app with throwaway keys. With --live, GET the published
// public assets only. All relay traffic stays inside this isolated test.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
// Current Dreams are delivered as voice notes in Chat. Keep the old
// suggestion-tile fixture available only for its archived --prior UI.
if(!process.argv.includes('--prior')){
 process.argv.push('--animated','--current-dream','--iphone15pro')
 await import('./meter-browser.mjs')
}else{
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const safari=process.argv.includes('--webkit')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const live=process.argv.includes('--live')
const origin=(thMachineConfig.hubOrigin)
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const errors=[],packets=[],assets=new Map()
let seq=0
try{
 const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'})
 page.setDefaultTimeout(8500)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),path=u.pathname
   if(u.protocol==='blob:'&&u.origin==='https://test.invalid')return route.continue()
   if(u.origin!=='https://test.invalid')return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'})
   if(path.startsWith('/v1/'))return route.fulfill({json:path==='/v1/messages'?{items:[],streams:[],dream:packets.at(-1)}:{ok:true}})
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

 const at=Date.now()
 const send=async picture=>{
   const packet=await page.evaluate(async({at,picture,receipt})=>{
     const {get}=await import('/store.mjs'),{channel}=await import('/keys.mjs')
     const phone=await get('device'),pc=await get('testDesktop'),keys=await channel(pc,phone.pk,'pc',phone.code)
     const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360
     const image=picture?canvas.toDataURL('image/jpeg').split(',')[1]:undefined
     return keys.seal({kind:'activity',phase:'suggestion',current:true,label:'Dreaming',body:'A real idea',image,receipt,observedAt:at,expiresAt:at+3600000})
   },{at,picture,receipt:packets.at(-1)?.id})
   packets.push(packet)
 }
 await send(false)
 const open=async()=>{
   await page.goto('https://test.invalid/')
   await page.locator('#starting').waitFor({state:'hidden'});await current.waitFor()
   await page.waitForFunction(()=>document.getElementById('dreamIdea').textContent==='A real idea')
 }
 await open()
 const caption=page.locator('.dreamHeading'),caret=caption.locator('svg')
 const before=await caption.innerText()
 console.log('Placeholder title',JSON.stringify(before),'caret visible',await caret.isVisible())
 assert.equal(before.trim(),process.argv.includes('--prior')?'Dreaming':'')
 assert(await caret.isVisible())
 const box=await current.boundingBox()
 assert(box.x>200&&box.width>92&&box.x+box.width>370&&box.y<108)
 await current.tap();await page.locator('#dreamIdea').waitFor()
 assert(!await caption.locator('span').isVisible());await current.tap()
 await send(true);await open()
 await page.waitForFunction(()=>document.querySelector('#dreamSky img')?.naturalWidth===640)
 assert(await caption.isHidden())
 await current.tap();await page.locator('#dreamControls').waitFor()
 assert(await caption.locator('span').isHidden())
 assert.equal(await page.locator('#dreamIdea').textContent(),'A real idea')
 assert.deepEqual(errors,[])
 console.log('PASS text-only pending tile, picture after reload, expansion, unchanged controls',JSON.stringify(box))
}finally{await browser.close()}

}
