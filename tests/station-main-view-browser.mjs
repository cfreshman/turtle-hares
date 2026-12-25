// Isolated actual Station page, reusing exact Companion shared assets. No receiver restart/model calls.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readStationMain} from '../Station/experimental/station-main-read.mjs'
const repo=fileURLToPath(new URL('../',import.meta.url)),root=join(repo,'Station','experimental')
const use=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
assert(executablePath)
const make=(id,title,x,y,w,h,kind='note')=>({id,table:'table',kind,revision:1,title,body:'Sample readable content for '+id,author:'fixture',x,y,width:w,height:h,z:1})
const sample={id:'table',metadata:{id:'table',name:'Main',hue:42,description:'Fixture',importance:100,revision:1},items:[make('a','First',-720,-250,400,220),make('b','Second',100,-360,420,240),make('c','Landmark',-230,240,460,65,'landmark')],tables:[]}
let operation
const verified=await readStationMain('test',{deskRead:async()=>({token:'fixture-secret'}),connect:()=>async(n,args,token)=>{operation=n;assert.equal(token,'fixture-secret');return {rows:[]}},keyFor:async()=> 'fixture-key',tableRead:async(key,post,id)=>{assert.equal(key,'fixture-key');assert.equal(id,'table');await post('board-table-read',{});return {...sample,items:[...sample.items,{...sample.items[0],id:'archived',archived:true},{...sample.items[0],id:'other',table:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}],tables:[{id:'other'}]}}})
assert.equal(operation,'board-table-read');assert.equal(verified.items.length,sample.items.length);assert.equal(verified.tables.length,0);assert(!JSON.stringify(verified).includes('fixture-secret'))
const snapshot=process.argv.includes('--live-main')?await readStationMain(join(process.env.LOCALAPPDATA,'OrbitLocal')):sample
assert(snapshot.items.length)
const item=snapshot.items.find(n=>n.kind==='note'&&n.body.trim())||snapshot.items[0]
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'})
 const errors=[];page.on('pageerror',e=>errors.push(e.message));let reads=0
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname
  if(url.origin!=='https://station.test')return route.abort()
  if(p==='/api/main-table'){reads++;return route.fulfill({json:snapshot})}
  if(p==='/api/hibernate')return route.fulfill({json:{hibernate:{enabled:false,version:0}}})
  if(p==='/api/reload-generation')return route.fulfill({json:{generation:'0'}})
  if(p.startsWith('/api/'))return route.fulfill({json:{}})
  if(p==='/ambient-viz.js')return route.fulfill({contentType:'text/javascript',body:''})
  const files=new Map([['/',[join(root,'index.html'),'text/html']],['/station.css',[join(root,'station.css'),'text/css']],['/station.js',[join(root,'station.js'),'text/javascript']],['/station-main-view.mjs',[join(root,'station-main-view.mjs'),'text/javascript']],['/font-sans.woff2',[join(repo,'public','vendor','dm-sans.woff2'),'font/woff2']],['/font-mono.ttf',[join(repo,'public','vendor','noto-sans-mono.ttf'),'font/ttf']]])
  for(const file of ['table-pane.css','table-pane.mjs','table-data.mjs','deployment-profile.mjs'])files.set('/companion/'+file,[join(repo,'messages','site','public',file),file.endsWith('.css')?'text/css':'text/javascript'])
  const file=files.get(p);if(!file)return route.abort()
  return route.fulfill({body:readFileSync(file[0]),contentType:file[1]})
 })
 await page.goto('https://station.test/')
 assert.equal(reads,0,'Map is lazy')
 async function checkIcons(active){const states=await page.evaluate(()=>[...document.querySelectorAll('.station-view-switch button')].map(b=>({id:b.id,selected:b.getAttribute('aria-pressed')==='true',fill:getComputedStyle(b.querySelector('.station-icon-filled')).display,outline:getComputedStyle(b.querySelector('.station-icon-outline')).display,background:getComputedStyle(b).backgroundColor})));for(const b of states){assert.equal(b.selected,b.id===active);assert.equal(b.fill!=='none',b.selected);assert.equal(b.outline!=='none',!b.selected);assert.equal(b.background,'rgba(0, 0, 0, 0)')}}
 await checkIcons('station-eye')
 await page.getByRole('button',{name:'Main table'}).click()
 await page.waitForFunction(n=>document.querySelectorAll('.tableObject').length===n,snapshot.items.length)
 assert.equal(reads,1);await checkIcons('station-map');assert(await page.locator('.station-main-view').isVisible());assert(!(await page.locator('.body-grid').isVisible()))
 let geometry=await page.evaluate(()=>{
  const bounds=n=>({x:n.x,y:n.y,w:n.width,h:n.height})
  const viewport=document.querySelector('.tableViewport').getBoundingClientRect()
  const cards=[...document.querySelectorAll('.tableObject')].map(e=>{const r=e.getBoundingClientRect(),t=e.querySelector('b');return {r:bounds(r),clippedTitle:t.scrollWidth>t.clientWidth+2||t.scrollHeight>t.clientHeight+2,clippedVert:t.getBoundingClientRect().bottom>r.bottom+1}})
  return {panel:bounds(document.querySelector('.station-main-view').getBoundingClientRect()),viewport:bounds(viewport),cards,outside:cards.filter(({r})=>r.x<viewport.x-1||r.y<viewport.y-1||r.x+r.w>viewport.right+1||r.y+r.h>viewport.bottom+1).length,zoom:document.querySelector('.tableZoom span').textContent}
 })
 assert.equal(geometry.outside,0,JSON.stringify(geometry))
 assert(!geometry.cards.some(c=>c.clippedVert||c.clippedTitle),JSON.stringify(geometry))
 assert(geometry.viewport.h>600)
 assert.equal(await page.getByRole('button',{name:'Select region'}).count(),0)
 const before=await page.locator('.tableWorld').evaluate(e=>e.style.transform)
 await page.locator('.tableZoom button').last().click()
 assert.notEqual(await page.locator('.tableWorld').evaluate(e=>e.style.transform),before)
 await page.getByRole('button',{name:'Return home'}).click()
 await page.getByRole('button',{name:'Search table'}).click()
 const field=page.getByRole('searchbox',{name:'Search table'})
 await field.fill(item.title)
 await page.locator('.tableResult').first().click()
 await page.locator('[data-item="'+item.id+'"]').click()
 assert(await page.locator('.tableDisplay').isVisible())
 const closeGeometry=await page.locator('.station-main-view [aria-label="Close item"]').evaluate(b=>{const svg=b.querySelector('svg'),path=svg.querySelector('path'),r=b.getBoundingClientRect(),v=svg.getBoundingClientRect(),box=path.getBBox(),point=new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(path.getScreenCTM()),css=getComputedStyle(b);return {button:[r.width,r.height],svg:[v.width,v.height],svgDelta:[v.x+v.width/2-r.x-r.width/2,v.y+v.height/2-r.y-r.height/2],glyphDelta:[point.x-r.x-r.width/2,point.y-r.y-r.height/2],padding:css.padding}});assert.deepEqual(closeGeometry.button,[38,38]);assert.deepEqual(closeGeometry.svg,[24,24]);assert.equal(closeGeometry.padding,'0px');assert(closeGeometry.svgDelta.every(v=>Math.abs(v)<.1),JSON.stringify(closeGeometry));assert(closeGeometry.glyphDelta.every(v=>Math.abs(v)<.1),JSON.stringify(closeGeometry));console.log('PASS actual centered X geometry',JSON.stringify(closeGeometry))
 const detail=await page.evaluate(()=>{const p=document.querySelector('.tableDisplay').getBoundingClientRect(),h=document.querySelector('#station-main-host').getBoundingClientRect(),x=document.querySelector('.tableDisplayActions .tableRound').getBoundingClientRect(),paper=document.querySelector('.tablePaper');return{width:p.width,height:p.height,centered:Math.abs((p.left+p.right)-(h.left+h.right))<2&&Math.abs((p.top+p.bottom)-(h.top+h.bottom))<2,closeRight:p.right-x.right,closeTop:x.top-p.top,closeWidth:x.width,scroll:getComputedStyle(paper).overflowY,surround:getComputedStyle(document.querySelector('.workTable')).backgroundColor}});assert(detail.width<=820&&detail.width>=700,JSON.stringify(detail));assert(detail.centered,JSON.stringify(detail));assert(detail.closeRight>=8&&detail.closeRight<=20&&detail.closeTop>=8&&detail.closeTop<=20,JSON.stringify(detail));assert.equal(detail.scroll,'auto');assert.equal(detail.surround,'rgb(0, 0, 0)');console.log('PASS desktop item reading panel: '+Math.round(detail.width)+' × '+Math.round(detail.height)+', centered, close top-right')
 assert.equal(await page.locator('.tableFullText').textContent(),item.body)
 assert.equal(await page.getByRole('button',{name:'Attach to chat'}).count(),0)
 await page.locator('.tableFullText').click()
 assert(await page.locator('.tableDisplay').isVisible(),'Click within body must stay open')
 const surround=await page.locator('.workTable').boundingBox()
 await page.mouse.click(surround.x+20,surround.y+surround.height/2)
 assert(!(await page.locator('.tableDisplay').isVisible()),'Outside click dismisses')
 await page.locator('[data-item="'+item.id+'"]').click()
 assert(await page.locator('.tableDisplay').isVisible(),'Map click must reopen without instant dismiss')
 await page.getByRole('button',{name:'Close item'}).click()
 assert(!(await page.locator('.tableDisplay').isVisible()))
 console.log('PASS inside click retained item, outside closed, reopen and X close work')
 await page.getByRole('button',{name:'Live dashboard'}).click()
 await checkIcons('station-eye');assert(await page.locator('.body-grid').isVisible())
 assert(!(await page.locator('.station-main-view').isVisible()))
 assert.deepEqual(errors,[])
 console.log('PASS desktop actual Station source; '+snapshot.items.length+' map objects, '+geometry.zoom+' initial zoom, all within viewport, no clipped titles; lazy fetch, search/open/zoom, return to dashboard')
 // Check genuine Companion renderer as a 393px phone using the same data & assets.
 await page.setViewportSize({width:393,height:793})
 await page.evaluate(async snapshot=>{
  document.body.replaceChildren()
  const h=document.createElement('div');h.style.cssText='display:flex;height:100dvh;width:100vw;';document.body.append(h)
  const {createTablePane}=await import('/companion/table-pane.mjs')
  const pane=createTablePane({host:h,readSnapshot:async()=>snapshot,loadCamera:async()=>({x:0,y:0,scale:.72}),onAttach:async()=>{}})
  await pane.refresh()
 },snapshot)
 assert.equal(await page.locator('.tableObject').count(),snapshot.items.length)
 assert(await page.getByRole('button',{name:'Select region'}).isVisible())
 const zoom=await page.locator('.tableZoom span').textContent()
 await page.getByRole('button',{name:'Search table'}).click()
 await page.getByRole('searchbox',{name:'Search table'}).fill(item.title)
 await page.locator('.tableResult').first().click()
 const target=page.locator('[data-item="'+item.id+'"]')
 await target.click()
 assert.equal(await page.locator('.tableFullText').textContent(),item.body)
 assert(await page.getByRole('button',{name:'Attach to chat'}).isVisible())
 console.log('PASS 393px native Companion renderer: '+snapshot.items.length+' objects, '+zoom+' default camera, search and readable item details, attachment controls retained')
}finally{await browser.close()}
