import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
const origin=process.argv[2]||'http://127.0.0.1:18785'
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const executablePath=readdirSync(join(process.env.LOCALAPPDATA,'ms-playwright')).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(process.env.LOCALAPPDATA,'ms-playwright',n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
const browser=await chromium.launch({executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 for(const viewport of [{width:1280,height:720},{width:1024,height:768},{width:768,height:1024},{width:390,height:844}]){
  const page=await browser.newPage({viewport})
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/couldn.t load texture|failed to load texture|Content Security Policy/i.test(m.text()))errors.push(m.text())})
  let fetched
  page.on('response',async r=>{if(r.url().endsWith('/current.json')&&r.ok())fetched=await r.json()})
  await page.goto(origin,{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.documentElement.dataset.modelSha,{timeout:45000})
  assert.equal(await page.locator('#caption').textContent(),fetched.caption)
  const label=viewport.width/viewport.height<=1.5?'#name':'#caption';assert.equal(await page.locator(label).textContent(),viewport.width/viewport.height<=1.5?(fetched.name??''):fetched.caption);const stage=await page.locator('#stage').boundingBox(),caption=await page.locator(label).boundingBox()
  assert(stage.width>0&&stage.height>0&&caption.width>0)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width)
  if(viewport.width/viewport.height<=1.5){assert.equal(stage.width,viewport.width);assert.equal(stage.height,viewport.height);assert(caption.y>viewport.height*0.65);assert.equal(await page.locator(label).evaluate(e=>getComputedStyle(e).textAlign),'center')}
  else {assert(caption.x>=stage.x+stage.width);assert.equal(await page.locator('#name').textContent(),fetched.name??'');if(fetched.name){const name=await page.locator('#name').boundingBox();assert(name.y<viewport.height*.15&&name.x>=stage.x+stage.width-1);assert.equal(await page.locator('#name').evaluate(e=>getComputedStyle(e).textAlign),'right')}}
  await page.waitForTimeout(600)
  const first=await page.locator('#stage canvas').screenshot()
  await page.waitForTimeout(900)
  const second=await page.locator('#stage canvas').screenshot()
  assert(!first.equals(second),'Expected rotating model')
  assert.deepEqual(errors,[])
  if(process.argv[3])await page.screenshot({path:process.argv[3]+'-'+viewport.width+'.png',fullPage:true})
  await page.close()
  console.log('Loading Site actual layout PASS',viewport)
 }
}finally{await browser.close()}
