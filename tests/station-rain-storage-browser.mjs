import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseRainStorage,readRainStorage} from '../Station/experimental/rain-storage-read.mjs'
assert.deepEqual(parseRainStorage('1B-blocks Avail\n1000 900\n'),{total:1000,free:900})
for(const value of ['junk','x\n100 101','x\n0 0','x\n1 -1','x\n1 1\n1 1'])assert.throws(()=>parseRainStorage(value))
let called=false
await readRainStorage({exec:async(program,args)=>{called=true;assert.equal(program,'ssh');assert(args.includes('StrictHostKeyChecking=yes'));assert.equal(args.at(-1),'LC_ALL=C df -B1 --output=size,avail /');return {stdout:'size avail\n1000 900'}}});assert(called)
const repo=fileURLToPath(new URL('../',import.meta.url)),root=join(repo,'Station','experimental')
const served=process.argv.includes('--served'),stage=process.argv.includes('--stage')?join(repo,'work','station-rain-storage-stage','canonical'):root
const {chromium}=createRequire(join(repo,'work','pwa-browser-check','package.json'))('playwright-core')
const executablePath=readdirSync(join(process.env.LOCALAPPDATA,'ms-playwright')).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(process.env.LOCALAPPDATA,'ms-playwright',n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
const disk={value:{total:917*2**30,free:844*2**30},at:Date.now(),error:false};
let data={disk:{value:{C:{total:200*2**30,free:100*2**30},D:{total:500*2**30,free:380*2**30},E:{total:900*2**30,free:820*2**30}},at:Date.now(),error:false},rainStorage:disk,media:{value:{state:'playing',source:'webcast',title:'Fixture'},at:Date.now(),error:false}}
if(process.argv.includes('--live')){
 const real=await readRainStorage();console.log('Actual Rain total/free GiB',Math.round(real.total/2**30),Math.round(real.free/2**30))
 const d=await(await fetch('http://127.0.0.1:18773/api/status',{signal:AbortSignal.timeout(6000)})).json();if(served){assert(d.rainStorage?.value&&!d.rainStorage.error);data=d}else data={...d,rainStorage:{value:real,at:Date.now(),error:false}}
}
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'})
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;if(url.origin!=='https://station.test')return route.abort()
  if(p==='/api/status')return route.fulfill({json:data})
  if(p==='/api/hibernate')return route.fulfill({json:{hibernate:{enabled:false,version:0}}})
  if(p==='/api/reload-generation')return route.fulfill({json:{generation:'0'}})
  if(p==='/ambient-viz.js'||p==='/station-kiosk3d.mjs'||p==='/station-main-view.mjs')return route.fulfill({body:'',contentType:'text/javascript'})
  if(p.startsWith('/api/'))return route.fulfill({json:{}})
  const n=p==='/'?'index.html':p.slice(1),file=join(stage,n);const fallback=join(root,n)
  if(['font-sans.woff2','font-mono.ttf'].includes(n)){const rr=await fetch('http://127.0.0.1:18773/'+n);return route.fulfill({body:Buffer.from(await rr.arrayBuffer()),contentType:rr.headers.get('content-type')})}
  if(!['index.html','station.js','station.css'].includes(n))return route.abort()
  if(served){const rr=await fetch('http://127.0.0.1:18773'+p);return route.fulfill({body:Buffer.from(await rr.arrayBuffer()),contentType:rr.headers.get('content-type')})}
  return route.fulfill({body:readFileSync(existsSync(file)?file:fallback),contentType:n.endsWith('.html')?'text/html':n.endsWith('.css')?'text/css':'text/javascript'})
 })
 await page.goto('https://station.test/')
 const expected=Math.round(data.rainStorage.value.free/2**30)+' GiB free'
 await page.waitForFunction(expected=>document.querySelector('#rain-free')?.textContent===expected,expected)
 assert(Math.abs(await page.locator('#rain-fill').evaluate(e=>parseFloat(e.style.width))-(1-data.rainStorage.value.free/data.rainStorage.value.total)*100)<.001)
 const geometry=await page.locator('.storage-panel').evaluate(e=>{const box=e.getBoundingClientRect(),r=e.querySelector('#rain-free').getBoundingClientRect(),budget=e.querySelector('.ai-usage').getBoundingClientRect();return {card:[box.width,box.height],rain:[r.x,r.y,r.width,r.height],budgetBottom:budget.bottom,cardBottom:box.bottom,rail:e.querySelector('#rain-fill').parentElement.getBoundingClientRect().width,recording:e.querySelector('#recording-hours').getBoundingClientRect().bottom}})
 console.log('Actual 1920×1080 Storage geometry',JSON.stringify(geometry))
 assert(geometry.rain[3]>0&&geometry.rail>0&&geometry.budgetBottom<=geometry.cardBottom+1,JSON.stringify(geometry))
 data.rainStorage={...data.rainStorage,error:true}
 await page.reload();await page.waitForFunction(()=>document.querySelector('#rain-free')?.textContent.endsWith('stale'))
 data.rainStorage={value:null,at:0,error:true}
 await page.reload();await page.waitForFunction(()=>document.querySelector('#rain-free')?.textContent==='Unavailable')
 console.log('PASS Rain row actual layout, used bar, stale and unavailable states')
}finally{await browser.close()}
