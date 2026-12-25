import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const repo=fileURLToPath(new URL('../',import.meta.url))
const root=process.argv[2]?resolve(repo,process.argv[2]):join(repo,'Station','experimental')
const use=createRequire(join(repo,'work','pwa-browser-check','package.json'))
const {chromium}=use('playwright-core')
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const executablePath=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(existsSync)
assert(executablePath,'Existing test browser required')
const html=readFileSync(join(root,'index.html'),'utf8'),css=readFileSync(join(root,'station.css'),'utf8'),js=readFileSync(join(root,'station.js'),'utf8')
const start=html.indexOf('<section class="bento agents-panel">'),end=html.indexOf('</section>',start)+10
assert(start>=0&&end>start)
const card=html.slice(start,end)
assert(!card.includes('agent-summary'))
const functions=js.slice(js.indexOf('function fitAgentsLayout(){'),js.indexOf("addEventListener('resize',fitAgentsLayout"))
assert(functions.includes('function renderAgents(d)'))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080}})
 await page.setContent(`<style>${css}</style><div class="diagnostics" style="width:900px;height:750px;display:grid;gap:16px">${card}<section class="bento system-panel"></section><section class="bento audio-panel"></section></div>`)
 await page.addScriptTag({content:`let currentMessage=null,messageHeight=0,agentExpanded=false,agentSignature='',agentActive=0,agentRows=0,agentDataKnown=false;const $=id=>document.getElementById(id),fresh=(a)=>!!a&&!a.error,fitMessageText=()=>{};${functions};window.drawTest=renderAgents`})
 for(const n of [0,1,5,6,7,11]){
  const v=await page.evaluate(async n=>{window.drawTest({agents:{value:[...Array.from({length:n},(_,i)=>({name:'Agent '+(i+1),state:'active',status:'Working',host:'PC'})),{state:'idle',name:'Idle',status:'Ready'}]}});await new Promise(resolve=>setTimeout(resolve,500));const p=document.querySelector('.agents-panel'),g=document.getElementById('agent-roster'),items=[...g.children];return {hide:p.hidden,heading:p.querySelector('.agent-heading').textContent.trim(),names:[...g.querySelectorAll('.agent-row strong')].map(x=>x.textContent),more:g.querySelector('.agent-overflow')?.textContent??null,rects:items.map(x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}}),height:p.getBoundingClientRect().height,gridHeight:g.clientHeight,scrollHeight:g.scrollHeight}},n)
  assert.equal(v.heading,'Agents');assert.equal(v.hide,n===0);assert.equal(v.names.length,n>6?5:n);assert.equal(v.more,n>6?'+'+(n-5)+' more':null)
  if(n>=6){assert.equal(v.rects.length,6);assert.equal(v.rects[2].x,v.rects[5].x);assert.equal(v.rects[3].y,v.rects[5].y);assert.ok(v.rects[3].y>v.rects[0].y);assert.ok(v.scrollHeight<=v.gridHeight+2,JSON.stringify(v))}
  console.log('PASS',n,'active; visible',v.names.length,'overflow',v.more,'height',v.height)
 }
}finally{await browser.close()}
