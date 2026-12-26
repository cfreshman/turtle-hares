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
 const sources=[];page.on('request',request=>{if(request.url().includes('/api/objects/media'))sources.push(new URL(request.url()).searchParams.get('name'))})
 await page.route('**/solar-granulation.mp4',route=>route.abort())
 await page.goto(origin,{waitUntil:'domcontentloaded'})
 assert.deepEqual(await page.locator('.station-view-switch button').evaluateAll(buttons=>buttons.map(button=>button.id)),['station-eye','station-map','station-objects'])
 await page.getByRole('button',{name:'Object archive'}).click()
 await page.waitForFunction(()=>{
  const images=[...document.querySelectorAll('.object-card img')]
  return images.length>0&&images.every(image=>image.complete&&image.naturalWidth)
 })
 await page.waitForFunction(()=>document.querySelectorAll('.object-card img').length===document.querySelectorAll('.object-card').length&&document.querySelectorAll('.object-card').length>0,{},{timeout:90000})
 const covers=await page.locator('.object-card img').evaluateAll(images=>images.map(img=>{
  const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
  const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);const p=ctx.getImageData(0,0,canvas.width,canvas.height).data
  let colored=0,lit=0;for(let i=0;i<p.length;i+=4){if(Math.max(p[i],p[i+1],p[i+2])>18)lit++;if(Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2])>8)colored++}
  return {src:img.src.slice(0,22),size:[img.naturalWidth,img.naturalHeight],lit,colored}
 }))
 assert(covers.every(x=>x.src==='data:image/png;base64,'&&x.size.every(n=>n===384)&&x.lit>500),'Every actual model rendered into a nonblank thumbnail: '+JSON.stringify(covers))
 assert(sources.every(x=>x==='sculpture.glb'),'No source pictures requested for archive cards')
 console.log(JSON.stringify({covers,requestedModels:sources}))
 assert.equal(await page.locator('.body-grid').isVisible(),false)
 if(process.argv[3])await page.screenshot({path:resolve(process.argv[3]+'-gallery.png')})
 const search=page.getByRole('searchbox',{name:'Search objects'})
 const existingTitle=await page.locator('.object-card strong').first().textContent()
 await search.fill(existingTitle)
 await search.press('Enter')
 await page.waitForFunction(title=>document.querySelector('.object-card strong')?.textContent===title,existingTitle)
 await page.locator('.object-card').first().click()
 await page.getByRole('link',{name:'Download GLB'}).waitFor()
 await page.getByText('Generation prompt',{exact:true}).click()
 assert.equal(await page.getByRole('button',{name:'3D model',exact:true}).getAttribute('aria-pressed'),'true')
 assert.deepEqual(await page.locator('#object-views button').allTextContents(),['3D model','Front image','Back image'])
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
 assert.equal(await page.locator('#object-detail').isVisible(),true)
 const modal=await page.locator('#object-detail').boundingBox()
 await page.mouse.click(modal.x+6,modal.y+6)
 assert.equal(await page.locator('#object-detail').isVisible(),true,'Inside padding must not dismiss')
 await page.mouse.click(12,12)
 assert.equal(await page.locator('#object-detail').isVisible(),false,'Backdrop dismisses modal')
 await canvas.waitFor({state:'detached'})
 await page.locator('.object-card').first().click()
 await page.getByRole('link',{name:'Download GLB'}).waitFor()
 await page.locator('.object-detail-bar button').click()
 assert.equal(await page.locator('#object-detail').isVisible(),false,'Close button dismisses modal')
 await canvas.waitFor({state:'detached'})
 await page.getByRole('button',{name:'Main table'}).click()
 assert.equal(await page.locator('.station-main-view').isVisible(),true)
 assert.equal(await page.locator('#station-object-gallery').isVisible(),false)
 await page.getByRole('button',{name:'Live dashboard'}).click()
 assert.equal(await page.locator('.body-grid').isVisible(),true)
 assert.deepEqual(errors,[])
 console.log('PASS Station 1920 × 1080: archived images, local search, interactive GLB, disposal, and all three views.')
}finally{await browser.close()}
