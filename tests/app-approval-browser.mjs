import {machine as thMachineConfig} from "../config/machines.mjs"
// Mobile approval flow using the real app, crypto and worker routes. Even
// --live loads only public assets. The identities and every write are local.
import {strict as assert} from 'node:assert'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {fixture} from './app-approvals.mjs'
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const safari=process.argv.includes('--webkit'),live=process.argv.includes('--live')
if(safari)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const binary=readdirSync(state).filter(v=>/^chromium_headless_shell-\d+$/.test(v)).sort().reverse().map(v=>join(state,v,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(f=>existsSync(f))
const browser=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:binary,args:['--disable-gpu']})
const boardChange=process.argv.includes('--board-change')
const context=await fixture(false,{boardChange,claimedName:'Impersonated computer'})
const {pc,phone,device,start,client}=context
const origin='https://test.invalid',publicUrl=(thMachineConfig.hubOrigin)
const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'})
const failures=[],decisions=[],assets=new Map()
let messages=0
page.on('pageerror',e=>failures.push(e.message))
page.setDefaultTimeout(10000)
try{
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname
   if(u.origin!==origin)return route.abort()
   if(path==='/seed')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Test</title>'})
   if(path.startsWith('/v1/')){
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
 const open=async()=>{
   if(page.url()===origin+'/#cards')await page.reload()
   else await page.goto(origin+'/#cards')
   await page.locator('#starting').waitFor({state:'hidden'})
   await page.locator('.appRequest').waitFor()
   assert.equal(await page.locator('#count').textContent(),'1')
   assert.equal(await page.locator('.appRequest strong').textContent(),'Test laptop')
   assert.equal(await page.locator('.appPrompt').textContent(),boardChange?'Allow board_save to create a task in 101GB?':'Allow Computer Use to use Calculator?')
   assert.equal(await page.locator('.appRequest .actionType').textContent(),boardChange?'Board change':'Computer Use')
   assert.equal(await page.locator('.appRequest select').first().inputValue(),'')
   assert(await page.locator('.appRequest').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 const first=await start()
 await open()
 const submit=page.getByRole('button',{name:'Submit choices'})
 await submit.click()
 assert.equal(decisions.length,0)
 assert.equal(context.result(),undefined)
 await page.locator('.appRequest select').first().selectOption('0')
 await submit.click()
 assert.equal(decisions.length,0)
 await open()
 assert.equal(decisions.length,0)
 await page.locator('.appRequest select').first().selectOption('0')
 await page.locator('.appRequest select').last().selectOption('0')
 await submit.click()
 await page.locator('.appRequest').waitFor({state:'hidden'})
 assert.equal(await page.locator('#count').textContent(),'')
 await first.dispatch
 assert.deepEqual(context.result(),{action:'accept',content:{allow:true,scope:'once'}})
 const second=await start()
 await open()
 await page.getByRole('button',{name:'Decline'}).click()
 await page.locator('.appRequest').waitFor({state:'hidden'})
 await second.dispatch
 assert.deepEqual(context.result(),{action:'decline',content:null})
 assert.equal(decisions.length,2)
 assert(!JSON.stringify(decisions).includes('Calculator')&&!JSON.stringify(decisions).includes('once'))
 assert.equal(messages,0)
 assert.deepEqual(failures,[])
 console.log('PASS '+(live?'published':'local')+' '+(safari?'WebKit':'Chromium')+' approval in Cards, no default approval, explicit choices, reload, decline and no chat message')
}finally{await browser.close();await context.close()}
