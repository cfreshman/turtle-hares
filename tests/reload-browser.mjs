import {machine as thMachineConfig} from "../config/machines.mjs"
// Mobile session with local keys and a fixture image. --live reads public
// assets only. All network writes go to the isolated relay.
import {strict as assert} from 'node:assert'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {photoRelay} from './image-relay.mjs'
import {channel} from '../messages/public/keys.mjs'
import {setTimeout as delay} from 'node:timers/promises'
const root=fileURLToPath(new URL(process.argv.includes('--baseline')?'../work/baseline-public-78/':'../messages/site/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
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
const failures=[],assets=new Map(),history=[],media=new Map()
const total=960,rtt=110,firstPhotoLag=165,baseline=process.argv.includes('--baseline')
let pageRequests=0,downloads=0,legacy=0,older=0,afterCursor=0,recent=0
const seal=await channel(pc,phone.pk,'pc',device)
let photoBody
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
     if(path==='/v1/messages'){
       const d=req.postDataJSON()
       pageRequests++
       await delay(rtt)
       const back=d.before>0
       if(d.recent)recent++
       if(back)older++
       else afterCursor=Math.max(afterCursor,d.after||0)
       const reverse=back||d.recent
       const cap=back?144:48
       const found=history.filter(x=>back?x.seq<d.before:x.seq>d.after)
       const items=reverse?found.slice(-cap):found.slice(0,cap)
       if(!reverse&&items.length)legacy++
       return route.fulfill({json:{items,streams:[],more:!reverse&&items.length===48,olderBefore:reverse&&found.length>items.length?items[0].seq:0}})
     }
     if(path==='/v1/photo'){
       downloads++
       const m=req.postDataJSON()
       if(!media.has(m.id))media.set(m.id,Buffer.from(await seal.photoSeal(photoBody,m.id)))
       await delay(firstPhotoLag)
       return route.fulfill({body:media.get(m.id),contentType:'application/octet-stream'})
     }
     if(path==='/v1/send')messages++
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


 const jpg=await page.evaluate(async()=>{
   const c=document.createElement('canvas');c.width=768;c.height=512
   const g=c.getContext('2d'),data=g.createImageData(c.width,c.height)
   let v=42
   for(let k=0;k<data.data.length;k+=4){
     v=(Math.imul(v,1664525)+1013904223)>>>0
     data.data.set([v>>24&255,v>>16&255,v>>8&255,255],k)
   }
   g.putImageData(data,0,0)
   return c.toDataURL('image/jpeg',.85).split(',')[1]
 })
 photoBody=Buffer.from(jpg,'base64')
 for(let i=1;i<=total;i++){
   const msg={body:i===1?'begin-of-thread':i===total?'newest text visible':'Work record '+i+' · '+('More project notes. '.repeat(4)),author:'astra'}
   if(i%5===0)msg.photo={width:768,height:512,count:1}
   if(i===3){msg.ask=true;msg.cardType='decision'}
   history.push({...await seal.seal(msg),at:Date.now()-(total-i)*60000,seq:i})
 }
 const measure=async reload=>{
   pageRequests=downloads=recent=legacy=older=afterCursor=0
   if(reload)await page.reload()
   else await page.goto(origin+'/')
   const timing=await page.evaluate(async id=>{
     const start=performance.now()
     let text
     while(performance.now()-start<30000){
       const m=document.getElementById('m-'+id)
       const showing=el=>{const r=el?.getBoundingClientRect();return r?.width>5&&r.bottom>5&&r.top<innerHeight}
       if(m&&document.getElementById('starting').hidden&&showing(m)){
         if(text===undefined)text=Math.round(performance.now())
         const img=m.querySelector('img')
         if(img?.complete&&img.naturalWidth&&showing(img))return {text,image:Math.round(performance.now())}
       }
       await new Promise(requestAnimationFrame)
     }
     return {text,image:null}
   },history.at(-1).id)
   const receipt={...timing,pageRequests,downloads,legacy,older,recent}
   console.log(JSON.stringify({reload,...receipt}))
   assert(timing.image&&timing.text)
   if(!baseline){
     if(!live||reload)assert(timing.text<2600&&timing.image<3200,'Newest messages should not wait for old pages')
     assert.equal(legacy,0)
     if(reload)assert.equal(downloads,0,'Previously displayed photo must use the encrypted cache')
   }
   return receipt
 }
 const cold=await measure(false)
 await page.waitForTimeout(390)
 const warm=await measure(true)
 if(!baseline){
   await page.waitForFunction(()=>document.getElementById('count').textContent==='1')
   await page.locator('#attention').click();await page.locator('#m-'+history[2].id).waitFor()
   await page.locator('#all').click()
   await page.locator('#conversation').evaluate(b=>b.scrollTop=0)
   await page.waitForFunction(()=>document.querySelectorAll('#conversation article').length>55)
   await page.locator('#conversation').evaluate(b=>b.scrollTop=b.scrollHeight)
   await page.waitForFunction(()=>document.querySelector('#conversation article:last-of-type img')?.naturalWidth>0)
   assert.equal(messages,0)
 }
 assert.deepEqual(failures,[])
 console.log('PASS '+(live?'live':'local')+' '+(safari?'WebKit':'Chromium')+' '+(baseline?'baseline':'latest-first')+' 960 messages, 192 photos, '+photoBody.length+' byte JPEG, 110ms/page, 165ms/photo')
}finally{await browser.close();await context.close()}
