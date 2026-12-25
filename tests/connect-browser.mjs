import {machine as thMachineConfig} from "../config/machines.mjs"
// Test the exact bootstrap output without executing downloaded shell code.
import {strict as assert} from 'node:assert'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
const require=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=require('playwright-core')
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const origin=(thMachineConfig.hubOrigin),live=process.argv.includes('--live')
const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:980,height:970},deviceScaleFactor:3,serviceWorkers:'block'})
 await page.addInitScript(()=>{
   let value=''
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{value=text},readText:async()=>value}})
 })
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),p=u.pathname
   if(u.origin!==origin||!['/connect','/icon-40.png','/connect.mjs','/icons.svg','/connect.css','/noto-sans-mono.ttf','/connector.sha256'].includes(p))return route.abort()
   const path=p==='/connect'?join(root,'connect.html'):join(root,'public',p.slice(1))
   if(live){
     const response=await fetch(origin+p,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
     const data=Buffer.from(await response.arrayBuffer())
     if(response.status!==200||!data.equals(readFileSync(path))&&p!=='/connect')errors.push('Published asset mismatch '+p)
     return route.fulfill({body:data,contentType:response.headers.get('content-type')})
   }
   return route.fulfill({path,...(p.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })
 await page.goto(origin+'/connect')
 const $=s=>page.locator(s)
 const binary=live?Buffer.from(await (await fetch(origin+'/turtle-hares-worker.mjs',{redirect:'error',cache:'no-store'})).arrayBuffer()):readFileSync(join(root,'public/turtle-hares-worker.mjs'))
 const digest=createHash('sha256').update(binary).digest('hex')
 const desktop=JSON.parse(readFileSync(join(root,'worker/desktop.json')))
 assert(binary.includes(desktop.pk));assert(!binary.includes(desktop.hash))
 assert(await $('#pairing').isHidden())
 await page.waitForFunction(()=>!document.querySelector('[data-copy=startCommand]').disabled)
 await page.evaluate(()=>document.fonts.ready)
 if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-mac-guide.png'})
 for(const m of ['codex','local','codex-local']){
   await $('#runtime').selectOption(m)
   await $('[data-copy=startCommand]').click()
   await page.waitForFunction(()=>document.getElementById('feedback').textContent.includes('Copied'))
   const command=(await page.evaluate(()=>navigator.clipboard.readText())).replaceAll('\r','')
   assert(command.includes(digest))
   assert(command.includes('curl -fsS --proto "=https" '+origin+'/turtle-hares-worker.mjs'))
   assert(command.includes('node "$f" work '+m+'\n'))
   assert(!command.includes(' pair')&&!command.includes('sudo')&&!command.includes('codex mcp'))
   assert(command.indexOf('shasum -a 256 -c -')<command.indexOf('node "$f" work'))
 }
 await $('#new').click()
 assert(await $('#pairing').isVisible())
 assert.match(await $('#pair').textContent(),/node "\$f" pair/)
 await $('#returning').click()
 await $('#runtime').selectOption('codex')
 assert(!await $('#full').isChecked())
 await $('#full').check()
 assert.match(await $('#startCommand').textContent(),/work codex --full-access/)
 assert.match(await $('#accessNote').textContent(),/across this Mac account/)
 await $('#runtime').selectOption('local')
 assert(!/--full-access/.test(await $('#startCommand').textContent()))
 await $('#runtime').selectOption('codex')
 await $('input[value=workspace]').check()
 await $('#pick').check()
 assert.match(await $('#startCommand').textContent(),/work codex --choose/)
 assert(await $('#chatHint').isVisible())
 await page.setViewportSize({width:393,height:793})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.goto(origin+'/connect#full')
 await page.waitForFunction(()=>!document.querySelector('[data-copy=startCommand]').disabled)
 assert(await $('#full').isChecked())
 assert(!await $('#pick').isChecked())
 assert.match(await $('#startCommand').textContent(),/work codex --full-access/)
 assert(!/--choose/.test(await $('#startCommand').textContent()))
 assert.deepEqual(errors,[])
 console.log('PASS '+(live?'published':'local')+' setup, clipboard command, verified file digest, pinned PC public key, separate new and existing pairing, three worker modes')
}finally{await browser.close()}
