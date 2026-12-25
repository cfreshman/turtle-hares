import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'

const origin=process.argv[2]||'http://127.0.0.1:18783'
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(name=>/^chromium_headless_shell-\d+$/.test(name)).sort().reverse()
 .map(name=>join(state,name,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
const browser=await chromium.launch({executablePath,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080}})
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**/solar-granulation.mp4',route=>route.abort())
 await page.goto(origin,{waitUntil:'domcontentloaded'})
 assert.deepEqual(await page.locator('.station-view-switch button').evaluateAll(buttons=>buttons.map(button=>button.id)),['station-eye','station-map','station-objects'])
 await page.getByRole('button',{name:'Object archive'}).click()
 await page.waitForFunction(()=>{
  const images=[...document.querySelectorAll('.object-card img')]
  return images.length>0&&images.every(image=>image.complete&&image.naturalWidth)
 })
 assert.equal(await page.locator('.body-grid').isVisible(),false)
 if(process.argv[3])await page.screenshot({path:resolve(process.argv[3]+'-gallery.png')})
 const search=page.getByRole('searchbox',{name:'Search objects'})
 await search.fill('Rubik')
 await search.press('Enter')
 await page.waitForFunction(()=>document.querySelector('.object-card strong')?.textContent.includes('Rubik'))
 await page.locator('.object-card').first().click()
 await page.getByRole('link',{name:'Download GLB'}).waitFor()
 await page.getByText('Generation prompt',{exact:true}).click()
 await page.getByRole('button',{name:'3D model',exact:true}).click()
 const canvas=page.locator('#object-stage canvas')
 await canvas.waitFor({timeout:35000})
 await page.waitForFunction(()=>document.querySelector('#object-preview-status').textContent.includes('Drag to turn'))
 await page.waitForTimeout(350)
 const before=await canvas.screenshot()
 const box=await canvas.boundingBox()
 const x=box.x+box.width/2,y=box.y+box.height/2
 await page.mouse.move(x,y)
 await page.mouse.down()
 await page.mouse.move(x+140,y+30,{steps:6})
 await page.mouse.up()
 await page.waitForTimeout(400)
 const rotated=await canvas.screenshot()
 assert(!rotated.equals(before),'Dragging should rotate the archived model')
 await page.mouse.wheel(0,-240)
 await page.waitForTimeout(400)
 assert(!(await canvas.screenshot()).equals(rotated),'Scrolling should zoom the archived model')
 if(process.argv[3])await page.screenshot({path:resolve(process.argv[3]+'-detail.png')})
 await page.keyboard.press('Escape')
 assert.equal(await page.locator('#object-detail').isVisible(),false)
 await canvas.waitFor({state:'detached'})
 await page.getByRole('button',{name:'Main table'}).click()
 assert.equal(await page.locator('.station-main-view').isVisible(),true)
 assert.equal(await page.locator('#station-object-gallery').isVisible(),false)
 await page.getByRole('button',{name:'Live dashboard'}).click()
 assert.equal(await page.locator('.body-grid').isVisible(),true)
 assert.deepEqual(errors,[])
 console.log('PASS Station 1920 × 1080: archived images, local search, interactive GLB, disposal, and all three views.')
}finally{await browser.close()}
