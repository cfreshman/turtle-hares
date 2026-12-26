import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {openKiosk3DArchive} from '../KioskArchive/kiosk3d-reader.mjs'
import {createLoadingServer} from '../KioskArchive/LoadingSite/server.mjs'
// Real archive models, isolated local preview only. No production writes.
const archive=openKiosk3DArchive()
const {items}=await archive.list()
assert(items.length>=2,'At least two completed archives are required')
let current=await archive.read(items[0].id),clock=0
const next=await archive.read(items[1].id)
const projection={readCurrent:async()=>({available:true,current:{id:current.id,modelSha256:current.model.sha256},record:current}),artifact:archive.artifact}
const server=await createLoadingServer({archive:projection,clock:()=>clock})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
const browser=await chromium.launch({executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 await page.addInitScript(()=>{
  const originalRAF=window.requestAnimationFrame,originalInterval=window.setInterval
  let ts=0;const frames=new Set(),contexts=new WeakSet()
  window.__renderProbe={frames,contextCount:0}
  window.requestAnimationFrame=cb=>originalRAF(t=>{ts=t;cb(t)})
  window.setInterval=(cb,delay,...args)=>originalInterval(cb,delay===30000?500:delay,...args)
  const get=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(...args){const context=get.apply(this,args);if(args[0]==='webgl2'&&context&&!contexts.has(this)){contexts.add(this);window.__renderProbe.contextCount++}return context}
  for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
   const original=WebGL2RenderingContext.prototype[key]
   WebGL2RenderingContext.prototype[key]=function(...args){frames.add(ts);return original.apply(this,args)}
  }
 })
 const origin='http://127.0.0.1:'+server.address().port
 await page.goto(origin,{waitUntil:'domcontentloaded'})
 await page.waitForFunction(sha=>document.documentElement.dataset.modelSha===sha,current.model.sha256,{timeout:60000})
 assert.equal(await page.locator('#name').textContent(),current.name??'')
 const stats=await page.evaluate(()=>new Promise(resolve=>{
  const start=performance.now(),before=window.__renderProbe.frames.size;let raf=0
  function step(t){raf++;if(t-start<1800)requestAnimationFrame(step);else resolve({raf,drawn:window.__renderProbe.frames.size-before,ms:t-start})}
  requestAnimationFrame(step)
 }))
 assert(stats.raf>5&&stats.drawn>=stats.raf-2,'Expected native frame cadence, not a software cap: '+JSON.stringify(stats))
 const first=await page.locator('#stage canvas').elementHandle()
 await page.route('**/model/'+next.model.sha256+'.glb',async route=>{await new Promise(r=>setTimeout(r,4500));await route.continue()})
 current=next;clock+=6000
 await page.waitForRequest(r=>r.url().endsWith('/model/'+next.model.sha256+'.glb'))
 await page.waitForTimeout(3200)
 assert.notEqual(await page.locator('html').getAttribute('data-model-sha'),next.model.sha256)
 assert.equal(await page.locator('#stage canvas').count(),1)
 await page.waitForFunction(sha=>document.documentElement.dataset.modelSha===sha,next.model.sha256,{timeout:60000})
 assert(await first.evaluate(c=>c===document.querySelector('#stage canvas')),'Same canvas and GL context after successor publication')
 assert.equal(await page.evaluate(()=>window.__renderProbe.contextCount),1)
 assert.equal(await page.locator('#name').textContent(),next.name??'')
 assert.equal(await page.locator('#loading-status').isVisible(),false)
 assert.deepEqual(errors,[])
 console.log(JSON.stringify({nativeCallbacks:stats.raf,actualRenderedFrames:stats.drawn,intervalMs:stats.ms,renderedFps:stats.drawn*1000/stats.ms,sameCanvas:true,contexts:1,slowUpdatePreserved:true,errors}))
}finally{await browser.close();await new Promise(ok=>server.close(ok))}
