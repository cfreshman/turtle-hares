import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import vm from 'node:vm'
const root=fileURLToPath(new URL('../Station/experimental/',import.meta.url))
const source=readFileSync(join(root,'station.js'),'utf8')
// Exercise stale callback identity and the 2-second display refresh separately
// from the 15-second RSS poll using the actual renderer function.
let layout=0
const context=vm.createContext({requestAnimationFrame:fn=>fn(),fitIIIText:()=>layout++})
vm.runInContext(source.slice(source.indexOf('const iiiImageState='),source.indexOf('function renderIII(')),context)
const element={hidden:true,_src:null,hasAttribute(k){return this._src!==null},getAttribute(k){return this._src},removeAttribute(k){this._src=null},set src(v){this._src=v;this.attempts=(this.attempts||0)+1}}
const set=context.setIIIImage
const first='https://images.test/first.png',next='https://images.test/next.png'
set(element,first);const stale=element.onload;element.onerror();assert.equal(element.hidden,true)
set(element,first);assert.equal(element.attempts,1,'Status redraw never retries')
set(element,first,true);assert.equal(element.attempts,2)
stale();assert.equal(element.hidden,true,'Stale callback ignored even on same URL')
element.onload();assert.equal(element.hidden,false)
set(element,first,true);assert.equal(element.attempts,2,'Successful URL never reloaded')
const oldOnError=element.onerror;set(element,next,true);oldOnError();element.onload();assert.equal(element.hidden,false);assert.equal(element.getAttribute('src'),next)
set(element,null,true);assert.equal(element.hidden,true);assert.equal(element.getAttribute('src'),null)
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
const browser=await chromium.launch({executablePath,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'})
 const image='https://images.test/loading-preview.png?v=4'
 const validPng=readFileSync(join(root,'../../KioskArchive/LoadingSite/preview.png'))
 let hits=0,polls=0,lastFailed=false
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle fill="green" cx="16" cy="16" r="16"/></svg>'
 await page.addInitScript(()=>{const orig=window.setInterval;window.setInterval=(fn,ms,...args)=>orig(fn,ms===15000?700:ms,...args)})
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url()),path=u.pathname
  if(u.href===image){hits++;if(hits===1){lastFailed=true;return route.fulfill({status:200,contentType:'text/html',body:'<p>old DNS response</p>'})}return route.fulfill({status:200,contentType:'image/png',headers:{'Cache-Control':'no-store'},body:validPng})}
  if(u.origin==='https://images.test')return route.fulfill({status:200,contentType:'image/svg+xml',body:svg})
  if(u.origin!=='https://station.test')return route.abort()
  if(path==='/api/hibernate')return route.fulfill({json:{hibernate:{enabled:false,version:0}}})
  if(path==='/api/reload-generation')return route.fulfill({json:{generation:'0'}})
  if(path==='/api/status'||path==='/api/audio'||path==='/api/glimmer')return route.fulfill({json:{}})
  if(path==='/api/iii'){
   polls++;return route.fulfill({json:{at:Date.now(),xml:'<rss><channel><item><title>Loading</title><link>https://loading.freshman.dev/</link><guid>https://iii.social/p/page89y0laq8?=iptvonl7</guid><description>Skyrim loading screen, for Earth</description><pubDate>Fri, 25 Dec 2026 19:00:00 GMT</pubDate></item></channel></rss>',metadata:{id:'iptvonl7',pageId:'page89y0laq8',url:'https://loading.freshman.dev/',image,icon:'https://images.test/icon.svg',unspam:true}}})
  }
  const files=new Map([['/',['index.html','text/html']],['/station.css',['station.css','text/css']],['/station.js',['station.js','text/javascript']],['/ambient-viz.js',['empty.js','text/javascript']]])
  const file=files.get(path);if(!file)return route.abort()
  return route.fulfill({contentType:file[1],body:path==='/ambient-viz.js'?'':readFileSync(join(root,file[0]))})
 })
 await page.goto('https://station.test/')
 await page.waitForFunction(()=>{const i=document.querySelector('#iii-image');return i&&!i.hidden&&i.naturalWidth===1280},{},{timeout:12000})
 assert(lastFailed&&hits===2,'failed image requested once again')
 assert.equal(await page.locator('#iii-image').getAttribute('src'),image)
 await page.waitForTimeout(1800)
 assert(polls>=3);assert.equal(hits,2,'Successful image was not reloaded on subsequent RSS polls')
 console.log(JSON.stringify({hits,polls,successfulWidth:1280,staleCallback:true}))
}finally{await browser.close()}
