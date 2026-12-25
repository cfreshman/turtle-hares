// Exercise the real Station layout and Three.js GLB viewer with a verified
// archive GLB. Fixture media state avoids starting music or the expensive music
// particle renderer; the adapter must hand its card back to the existing mode.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const repo=fileURLToPath(new URL('../',import.meta.url)),root=join(repo,'Station','experimental')
const use=createRequire(join(repo,'work','pwa-browser-check','package.json'))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
assert(executablePath)
// Public regression fixture contains no user model/artifact data. Use --live-current
// for the actual verified TV model on the owner's PC.
function fixtureGLB(){
 const positions=new Float32Array([-.7,-.6,-.4,.8,-.5,-.2,.1,.7,-.15,-.15,-.1,.65]),indices=new Uint16Array([0,2,1,0,1,3,1,2,3,2,0,3]);
 const bin=Buffer.concat([Buffer.from(positions.buffer),Buffer.from(indices.buffer)]),doc={asset:{version:'2.0'},buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength,target:34962},{buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength,target:34963}],accessors:[{bufferView:0,componentType:5126,count:4,type:'VEC3',min:[-.7,-.6,-.4],max:[.8,.7,.65]},{bufferView:1,componentType:5123,count:12,type:'SCALAR'}],materials:[{pbrMetallicRoughness:{baseColorFactor:[.8,.35,.15,1],metallicFactor:.1,roughnessFactor:.6},doubleSided:true}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],scene:0};
 const json=Buffer.from(JSON.stringify(doc)),padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]),buffer=Buffer.alloc(12+8+padded.length+8+bin.length);buffer.writeUInt32LE(0x46546c67,0);buffer.writeUInt32LE(2,4);buffer.writeUInt32LE(buffer.length,8);buffer.writeUInt32LE(padded.length,12);buffer.writeUInt32LE(0x4e4f534a,16);padded.copy(buffer,20);const offset=20+padded.length;buffer.writeUInt32LE(bin.length,offset);buffer.writeUInt32LE(0x004e4942,offset+4);bin.copy(buffer,offset+8);return buffer
}
let metadata,glb
if(process.argv.includes('--live-current')){
 const {makeStationKiosk3d}=await import('../Station/experimental/station-kiosk3d-read.mjs')
 const reader=makeStationKiosk3d()
 metadata=await reader.current()
 assert(metadata,'Verified current TV receipt and matching PC archive required')
 glb=await reader.model(metadata.id,metadata.sha256)
}else{
 glb=fixtureGLB()
 metadata={id:'first-object',sha256:createHash('sha256').update(glb).digest('hex'),bytes:glb.length}
}
assert.equal(glb.length,metadata.bytes)
assert.equal(createHash('sha256').update(glb).digest('hex'),metadata.sha256)
const browser=await chromium.launch({headless:true,executablePath,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
let playing=true,receipt=true,currentReads=0,modelReads=0,galleryReads=0
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'})
 const errors=[];page.on('pageerror',error=>errors.push(error.message))
 await page.addInitScript(()=>{
  window.kiosk3dDraws=0
  for(const name of ['drawElements','drawArrays']){
   const proto=WebGL2RenderingContext.prototype,original=proto[name]
   proto[name]=function(...args){if(this.canvas.id==='station-kiosk3d-canvas')window.kiosk3dDraws++;return original.apply(this,args)}
  }
 })
 const files=new Map([
  ['/',[join(root,'index.html'),'text/html']],
  ['/station.css',[join(root,'station.css'),'text/css']],
  ['/station.js',[join(root,'station.js'),'text/javascript']],
  ['/station-kiosk3d.mjs',[join(root,'station-kiosk3d.mjs'),'text/javascript']],
  ['/kiosk3d-viewer.mjs',[join(repo,'KioskArchive','kiosk3d-viewer.mjs'),'text/javascript']],
  ['/station-main-view.mjs',[join(root,'station-main-view.mjs'),'text/javascript']],
  ['/font-sans.woff2',[join(repo,'public','vendor','dm-sans.woff2'),'font/woff2']],
  ['/font-mono.ttf',[join(repo,'public','vendor','noto-sans-mono.ttf'),'font/ttf']]
 ])
 for(const file of ['table-pane.css','table-pane.mjs','table-data.mjs','deployment-profile.mjs'])files.set('/companion/'+file,[join(repo,'messages','site','public',file),file.endsWith('.css')?'text/css':'text/javascript'])
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname
  if(url.origin!=='https://station.test')return route.abort()
  if(p==='/api/kiosk3d/current'){currentReads++;return route.fulfill({json:receipt?metadata:null})}
  if(p==='/ambient.png'){galleryReads++;return route.abort()}
  if(p==='/api/kiosk3d/model'){modelReads++;await new Promise(r=>setTimeout(r,350));assert.equal(url.searchParams.get('id'),metadata.id);assert.equal(url.searchParams.get('sha'),metadata.sha256);return route.fulfill({contentType:'model/gltf-binary',body:glb})}
  if(p==='/api/main-table')return route.fulfill({json:{id:'table',items:[],tables:[]}})
  if(p==='/api/hibernate')return route.fulfill({json:{hibernate:{enabled:false,version:0}}})
  if(p==='/api/reload-generation')return route.fulfill({json:{generation:'0'}})
  if(p==='/api/status')return route.fulfill({json:{media:{value:{state:playing?'playing':'paused',source:'spotify',title:'fixture'},at:Date.now(),error:false},preview:{value:{id:'obsolete-gallery',observedAt:Date.now(),online:true}},archive:{value:{art:{id:'obsolete-archive'}}}}})
  if(p.startsWith('/api/'))return route.fulfill({json:{}})
  if(p==='/ambient-viz.js')return route.fulfill({contentType:'text/javascript',body:''})
  if(p.startsWith('/three/')){
   // Existing local Three.js installation. No new service, downloads or model.
   const response=await fetch('http://127.0.0.1:18773'+p)
   if(!response.ok)return route.abort()
   return route.fulfill({contentType:'text/javascript',body:Buffer.from(await response.arrayBuffer())})
  }
  const file=files.get(p);if(!file)return route.abort()
  return route.fulfill({body:readFileSync(file[0]),contentType:file[1],...(p==='/'?{headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self'; font-src 'self'; media-src 'self'; img-src 'self' data: blob: http: https:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"}}:{})})
 })
 await page.goto('https://station.test/')
 await page.locator('.output[data-playing=true]').waitFor()
 assert.equal(currentReads,0,'No GLB fetch while media starts playing');assert.equal(modelReads,0)
 const startingBox=await page.locator('#art-frame').boundingBox();
 assert.equal(await page.locator('#ambient-art,#art-empty').count(),0);
 await page.evaluate(()=>{window.transitionSamples=[];window.sampleTransitions=true;function sample(){const e=document.querySelector('#art-frame'),r=e.getBoundingClientRect();window.transitionSamples.push({w:r.width,h:r.height,old:e.querySelectorAll('img,#art-empty').length});if(window.sampleTransitions)requestAnimationFrame(sample)}sample()});
 await mode(false)
 await page.waitForTimeout(160);
 assert.equal(await page.locator('#station-kiosk3d-canvas').count(),0,'Loading must stay black');
 assert.equal(await page.locator('#ambient-canvas').isVisible(),false);
 await page.waitForFunction(()=>window.kiosk3dDraws>0,{timeout:30000})
 assert.equal(modelReads,1)
 const checkSquare=()=>page.locator('#art-frame').evaluate(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,mode:e.dataset.kiosk3d,canvas:e.querySelector('#station-kiosk3d-canvas')?.getBoundingClientRect().width}})
 let square=await checkSquare();const samples=await page.evaluate(()=>{window.sampleTransitions=false;return window.transitionSamples});assert(samples.length>4);assert(samples.every(s=>!s.old&&Math.abs(s.w-startingBox.width)<1&&Math.abs(s.h-startingBox.height)<1),JSON.stringify(samples));assert(Math.abs(square.width-square.height)<1&&square.mode==='true',JSON.stringify(square));assert.equal(square.canvas,square.width)
 const beforeFrame=await page.locator('#station-kiosk3d-canvas').screenshot();const frameCount=await page.evaluate(()=>window.kiosk3dDraws)
 await page.waitForTimeout(600)
 const afterFrame=await page.locator('#station-kiosk3d-canvas').screenshot();const elapsedDraws=(await page.evaluate(()=>window.kiosk3dDraws))-frameCount
 assert(!beforeFrame.equals(afterFrame),'Actual GLB frame should rotate')
 assert(elapsedDraws>0&&elapsedDraws<20,'Software test should not draw continually: '+elapsedDraws)
 console.log('PASS real rotating GLB at 1920×1080; square '+square.width+'×'+square.height+'; '+elapsedDraws+' draws during 600ms check')
 await page.setViewportSize({width:1280,height:900})
 await page.waitForTimeout(300)
 square=await checkSquare()
 assert(Math.abs(square.width-square.height)<1&&square.mode==='true',JSON.stringify(square))
 console.log('PASS responsive 1280×900 square '+square.width+'×'+square.height)
 await page.setViewportSize({width:1920,height:1080})
 function mode(on){playing=on;return page.evaluate(playing=>{const root=document.documentElement,tile=document.querySelector('#art-frame');root.dataset.mode=playing?'music':'idle';tile.dataset.music=String(playing);document.querySelector('.output').dataset.playing=String(playing);document.querySelector('#ambient-canvas').style.display=playing?'block':'none'},on)}
 await mode(true)
 await page.waitForFunction(()=>!document.querySelector('#station-kiosk3d-canvas'))
 assert(await page.locator('#ambient-canvas').isVisible())
 const draws=await page.evaluate(()=>window.kiosk3dDraws),reads=modelReads
 await page.waitForTimeout(350)
 assert.equal(await page.evaluate(()=>window.kiosk3dDraws),draws)
 assert.equal(modelReads,reads)
 console.log('PASS idle→playing: released GLB canvas, no draws/fetch, original music canvas visible')
 await mode(false)
 await page.waitForFunction(n=>window.kiosk3dDraws>n,draws)
 assert(modelReads>reads)
 assert(await page.locator('#station-kiosk3d-canvas').isVisible())
 const pausedDraws=await page.evaluate(()=>window.kiosk3dDraws)
 await page.getByRole('button',{name:'Main table'}).click()
 await page.waitForFunction(()=>!document.querySelector('#station-kiosk3d-canvas'))
 const hiddenDraws=await page.evaluate(()=>window.kiosk3dDraws)
 await page.waitForTimeout(250);assert.equal(await page.evaluate(()=>window.kiosk3dDraws),hiddenDraws)
 receipt=false;const oldModelReads=modelReads
 await page.getByRole('button',{name:'Live dashboard'}).click()
 await page.waitForTimeout(400)
 assert.equal(await page.locator('#station-kiosk3d-canvas').count(),0)
 assert.equal(modelReads,oldModelReads)
 console.log('PASS playing→idle, Map hides/releases renderer, absent display ACK does not load an older archive')
 assert.deepEqual(errors,[]);assert.equal(galleryReads,0,'No obsolete gallery network request even with supplied old frame metadata');assert.equal(await page.locator('#ambient-art,#art-empty').count(),0);console.log('PASS transition sampling: black on delayed GLB, stable square, no old 2D gallery DOM/network')
}finally{await browser.close()}
