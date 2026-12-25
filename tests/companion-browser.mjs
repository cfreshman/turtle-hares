import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {readdirSync,existsSync,readFileSync} from 'node:fs'
import {relay} from './board-relay.mjs'
import {importCompanion,channel,agreement,encode} from '../messages/public/keys.mjs'

const require=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=require('playwright-core'),jsQR=createRequire(import.meta.url)('../work/pwa-build/node_modules/jsqr')
const {PNG}=createRequire(join(process.env.LOCALAPPDATA,'OrbitLocal','bridge','package.json'))('pngjs')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const root=fileURLToPath(new URL('../messages/site/',import.meta.url)),env=await relay(),browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'})
const types={html:'text/html',mjs:'text/javascript',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'}
try{
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),path=url.pathname
  if(path==='/v1/info')return route.fulfill({contentType:'application/json',body:JSON.stringify({pk:env.pc.pk,vapid:'BFixture',version:1})})
  if(path.startsWith('/v1/')){
   const body=route.request().postDataJSON()||{},headers={'Content-Type':'application/json','x-th-key':route.request().headers()['x-th-key']||env.pc.token}
   const response=await env.client('https://test.invalid'+path,{method:'POST',headers,body:JSON.stringify(body)})
   return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()})
  }
  const file=path==='/'?'shell.html':path.slice(1)
  try{return route.fulfill({contentType:types[file.split('.').at(-1)]||'application/octet-stream',body:readFileSync(join(root,file==='shell.html'?file:'public/'+file))})}catch{return route.fulfill({status:404,body:''})}
 })
 await page.goto('https://test.invalid/')
 await page.locator('#companionJoin').click()
 await page.waitForFunction(()=>document.querySelector('#companionQR')?.src.startsWith('data:image/png'))
 const data=await page.locator('#companionQR').evaluate(img=>img.src)
 const png=PNG.sync.read(Buffer.from(data.split(',')[1],'base64')),decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height)
 assert(decoded?.data.startsWith('THC1.'),'desktop renders a scannable companion QR')
 const next=await importCompanion(decoded.data),nextKeys=await channel(next,env.pc.pk,'pc',next.code)
 const archive=await nextKeys.seal({body:JSON.stringify([[env.device,encode(await agreement(env.phone,env.pc.pk))]])},'backlog')
 await env.mobile('replace',{...next,previous:env.device,archive,companion:true})
 await page.waitForFunction(()=>!document.querySelector('#thread')?.hidden,{timeout:20000})
 assert.equal(await page.locator('#gate').isVisible(),false)
 assert.equal(await page.locator('#companionPanel').isVisible(),false)
 await page.locator('#text').focus()
 assert(await page.locator('#tabs').isVisible(),'desktop navigation remains visible when composer is focused')
 await page.locator('#tasksTab').click()
 await page.locator('#cardsTab').click()
 await page.locator('#workFilters').waitFor({state:'visible'})
 const head=await page.locator('.workTop').boundingBox(),filters=await page.locator('#workFilters').boundingBox(),workspace=await page.locator('#workspace').boundingBox()
 assert(filters.y>=head.y+head.height-1,'desktop task filters must be below the top row')
 assert(filters.x>=workspace.x-1&&filters.x+filters.width<=workspace.x+workspace.width+1,'filters fit within workspace')
 console.log('PASS desktop QR scans correctly, phone approval migrates pairing, and desktop enters the synchronized interface')
}finally{await browser.close();await env.close()}
