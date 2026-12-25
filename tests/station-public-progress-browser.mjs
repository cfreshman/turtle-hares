import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../Station/experimental/',import.meta.url))
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(name=>/^chromium_headless_shell-\d+$/.test(name)).sort().reverse().map(name=>join(state,name,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
assert(executablePath,'Install the existing headless Chromium test browser.')
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
const now=Date.now()
const events=[
 {id:'1',kind:'status',text:'Starting',at:now-3000},
 {id:'2',kind:'tool',text:'read · complete',at:now-2000},
 {id:'3',kind:'progress',text:'Inspecting the existing Station event flow.',at:now-1000},
]
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'})
 page.setDefaultTimeout(8000)
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin!=='https://station.test')return route.abort()
  const path=url.pathname
  if(path==='/api/glimmer')return route.fulfill({json:{source:'glimmer',active:true,label:'Glimmer',run:'public-progress-fixture',events}})
  if(path==='/api/hibernate')return route.fulfill({json:{hibernate:{enabled:false,version:0}}})
  if(path==='/api/reload-generation')return route.fulfill({json:{generation:'0'}})
  if(path==='/api/status'||path==='/api/audio')return route.fulfill({json:{}})
  if(path==='/api/iii')return route.fulfill({json:null})
  const files=new Map([
   ['/',['index.html','text/html']],
   ['/station.css',['station.css','text/css']],
   ['/station.js',['station.js','text/javascript']],
   ['/ambient-viz.js',['empty.js','text/javascript']],
   ['/font-sans.woff2',[join('..','..','public','vendor','dm-sans.woff2'),'font/woff2']],
   ['/font-mono.ttf',[join('..','..','public','vendor','noto-sans-mono.ttf'),'font/ttf']],
  ])
  const file=files.get(path)
  if(!file)return route.abort()
  return route.fulfill({contentType:file[1],body:path==='/ambient-viz.js'?'':readFileSync(join(root,file[0]))})
 })
 await page.goto('https://station.test/')
 const progress=page.locator('.glimmer-line[data-transient="progress"]')
 await progress.waitFor({state:'visible'})
 assert.equal(await progress.textContent(),'Inspecting the existing Station event flow.')
 assert.equal(await progress.count(),1)
 const presentation=await progress.evaluate(element=>({opacity:getComputedStyle(element).opacity,fontStyle:getComputedStyle(element).fontStyle,whiteSpace:getComputedStyle(element).whiteSpace}))
 assert.deepEqual(presentation,{opacity:'0.68',fontStyle:'italic',whiteSpace:'pre-wrap'})
 assert.equal(await page.locator('[data-agent-footer="true"]').textContent(),'Glimmer')
 assert.equal(await page.locator('.glimmer-line[data-kind="tool"]').count(),1)
 const footer=await page.locator('[data-agent-footer="true"]').boundingBox()
 const block=await progress.boundingBox()
 assert(footer.y>block.y,'The active agent remains below the progress block.')
 assert.equal(await page.locator('[data-agent-footer="true"]').evaluate(element=>getComputedStyle(element).textAlign),'right')
 await page.screenshot({path:join(root,'..','..','work','station-public-progress.png')})

 events.push({id:'4',kind:'progress',text:'Running the Station regression checks.',at:Date.now()})
 await page.waitForFunction(()=>document.querySelector('.glimmer-line[data-transient="progress"]')?.textContent==='Running the Station regression checks.')
 assert.equal(await progress.count(),1)
 events.push({id:'5',kind:'tool',text:'bash · running',at:Date.now()})
 await progress.waitFor({state:'detached'})
 assert.equal(await page.locator('.glimmer-line[data-kind="tool"]').count(),2)
 events.push({id:'6',kind:'progress',text:'Checking the final rendered output.',at:Date.now()})
 await progress.waitFor({state:'visible'})
 events.push({id:'7',kind:'output',text:'The substantive answer is ready.',at:Date.now()})
 await progress.waitFor({state:'detached'})
 assert.equal(await page.locator('.glimmer-line[data-kind="output"]').textContent(),'The substantive answer is ready.')
 assert.equal(await page.locator('.glimmer-line[data-kind="tool"]').count(),2)
 assert.equal(await page.locator('[data-agent-footer="true"]').textContent(),'Glimmer')
 assert.deepEqual(errors,[])
 console.log('PASS actual 1920x1080 Station: one dim italic replacing progress block, clearing on tools/output, intact tool history and active-agent footer')
}finally{
 await browser.close()
}
