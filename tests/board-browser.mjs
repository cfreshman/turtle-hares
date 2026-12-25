import {machine as thMachineConfig} from "../config/machines.mjs"
// Real PWA, ephemeral identities, local D1-compatible relay. --live only gets
// public app files. Every board write, message and pairing stays in memory.
import {strict as assert} from 'node:assert'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {relay} from './board-relay.mjs'
import {channel} from '../messages/public/keys.mjs'
import {packRow,unpackRows,taskNotes,libraryPlan} from '../messages/public/board-data.mjs'
import {pair,connector} from '../messages/site/public/turtle-hares-worker.mjs'
const require=createRequire(new URL('../work/pwa-browser-check/package.json',import.meta.url))
const useWebKit=process.argv.includes('--webkit')
if(useWebKit)process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../work/pwa-browser-check/browsers/',import.meta.url))
const {chromium,webkit}=require('playwright-core')
const root=fileURLToPath(new URL('../messages/site/',import.meta.url))
const state=join(process.env.LOCALAPPDATA,'ms-playwright')
const exe=readdirSync(state).filter(n=>/^chromium_headless_shell-\d+$/.test(n)).sort().reverse().map(n=>join(state,n,'chrome-headless-shell-win64','chrome-headless-shell.exe')).find(p=>existsSync(p))
const live=process.argv.includes('--live'),origin=(thMachineConfig.hubOrigin)
const {pc,phone,device,db,secret,desk,client}=await relay()
const keys=await channel(pc,phone.pk,'pc',device)
const jobs=[
 {state:'doing',title:'Review the sync changes',notes:'Reading the selected files',owner:'qwen4',status:'running',plan:'reviews',progress:[18000,24000]},
 {state:'doing',title:'Remote task board',notes:'Check the phone layout and verify edits from both machines.',owner:'astra',status:'needs_controller',plan:'desk'},
 {state:'todo',title:'Check mobile layouts',notes:'Queue position 1',owner:'qwen4',status:'queued',plan:'reviews'},
 {state:'review',title:'Review the desktop client',notes:'Report ready for review.',owner:'qwen4',status:'awaiting_review',plan:'reviews'},
 {state:'done',title:'Test offline changes',notes:'Completed',owner:'qwen4',status:'completed',plan:'reviews'}
].map((v,i)=>({...v,id:crypto.randomUUID(),linked:true,updated:Date.now()-i*3500,kind:'card',version:0}))
await desk('board-write',await packRow(secret,{id:'jobs',version:0,rows:jobs}))
const browser=useWebKit?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
const errors=[],assets=new Map(),sent=[],streams=[],incoming=[]
let sequence=0,requests=0,noServer=false,denyRead=false
// Bound concurrent connections to the deployed host on mobile smoke runs.
const slots=[Promise.resolve(),Promise.resolve(),Promise.resolve()]
let slot=0
function liveFile(path){
 const i=slot++%slots.length
 return slots[i]=slots[i].catch(()=>{}).then(async()=>{
   for(let n=0;;n++)try{
     const response=await fetch(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
     if(response.ok)return {body:Buffer.from(await response.arrayBuffer()),contentType:response.headers.get('content-type')||'application/octet-stream'}
     throw Error('HTTP '+response.status)
   }catch(e){if(n===2)throw e}
 })
}
const seed=async data=>incoming.push({...await keys.seal(data),seq:++sequence,at:Date.now()})
await seed({body:'A regular status update',author:'astra'})
await seed({body:'Approve publication of the selected changes?',author:'astra',ask:true,cardType:'approval',title:'Publish the release'})
await seed({body:'Which machine should take this task?',author:'luna',ask:true,cardType:'decision'})
const page=await browser.newPage({viewport:{width:393,height:793},deviceScaleFactor:3,hasTouch:true,isMobile:true,serviceWorkers:'block',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'})
page.setDefaultTimeout(live?85000:18500)
page.on('pageerror',e=>errors.push(e.message))
const $=s=>page.locator(s)
const click=async s=>$(s).first().click()
const check=async (s,txt)=>page.waitForFunction(([s,txt])=>document.querySelector(s)?.textContent.includes(txt),[s,txt])
const pic=async name=>{if(process.argv.includes('--screens'))await page.screenshot({path:'work/th-'+(useWebKit?'webkit-':'')+name+'.png'})}
const read=async()=>unpackRows(secret,(await desk('board-read')).rows)
try{
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname
   if(u.origin!=='https://test.invalid')return route.abort()
   if(path==='/init')return route.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'})
   if(path.startsWith('/v1/')){
     if(path.startsWith('/v1/board-')){
       if(denyRead&&path==='/v1/board-read')return route.abort()
       const r=await client(req.url(),{method:'POST',body:req.postData(),headers:req.headers()})
       return route.fulfill({status:r.status,contentType:'application/json',body:await r.text()})
     }
     if(path==='/v1/live'){
       const m=await keys.open(req.postDataJSON())
       if(m.kind==='workspaceRequest'){
         requests++
         if(!noServer){
           const current=await read()
           streams.push({...await keys.seal({body:'Workspace',kind:'workspace',reply:m.id,refreshed:true,boardKey:m.link?secret:undefined,revision:current.revision}),at:Date.now(),seq:requests})
         }
       }
     }
     if(path==='/v1/send')sent.push(await keys.open(req.postDataJSON()))
     const data=path==='/v1/messages'?{items:incoming.filter(m=>m.seq>(req.postDataJSON().after||0)),streams:streams.filter(m=>m.seq>(req.postDataJSON().liveAfter||0))}:path==='/v1/send'?{seq:++sequence,at:Date.now()}:{ok:true}
     return route.fulfill({json:data})
   }
   if(path!=='/'&&!/^\/[\w.-]+$/.test(path))return route.abort()
   const local=path==='/'?join(root,'shell.html'):join(root,'public',path.slice(1))
   if(!existsSync(local))return route.abort()
   if(live&&!assets.has(path)){
     const result=await liveFile(path).catch(e=>{errors.push('Asset GET '+path+' '+e.message)})
     if(!result)return route.abort()
     const bytes=result.body
     if(path==='/'?!bytes.toString().includes('id="tasksTab"'):!bytes.equals(readFileSync(local)))errors.push('Deployed asset mismatch '+path)
     assets.set(path,result)
   }
   return route.fulfill(live?assets.get(path):{path:local,...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
 })
 await page.goto('https://test.invalid/init')
 const jwk=await crypto.subtle.exportKey('jwk',phone.privateKey)
 await page.evaluate(async({jwk,token,pk,desk,device})=>{
   const {put}=await import('/store.mjs')
   const privateKey=await crypto.subtle.importKey('jwk',jwk,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits'])
   await put('device',{token,pk,privateKey,desk,code:device,paired:true,archive:null})
 },{jwk,token:phone.token,pk:phone.pk,desk:pc.pk,device})
 const open=async()=>{
   await page.goto('https://test.invalid/')
   await $('#starting').waitFor({state:'hidden'})
   await $('#thread').waitFor()
   await page.evaluate(()=>document.fonts.ready)
 }
 await open()
 assert.deepEqual((await $('#tabs button:not(.icon)').allTextContents()).map(s=>s.split(' ')[0]),['Chat','Cards','Tasks','101'])
 assert.equal(await $('#decodeProgress').count(),0)
 await $('#conversation article .bubble').first().press('Space');await click('#laterMessage')
 await click('#attention');assert.equal(await $('#count').textContent(),'2')
 assert.equal(await $('#conversation article').count(),2)
 assert(!(await $('#conversation').textContent()).includes('regular status'))
 await pic('inbox')
 await page.getByRole('button',{name:'Approve…',exact:true}).click()
 assert.equal(sent.length,0)
 assert.match(await $('#text').inputValue(),/approve/)
 assert.match(await $('#replyBody').textContent(),/Approve publication/)
 await $('#text').fill('');await click('#cancelReply')
 await page.locator('.decision').last().getByText('Dismiss',{exact:true}).click()
 await check('#count','1')
 await click('#all');await click('#tasksTab')
 await check('#lane-doing','Review the sync changes')
 // Tasks restores the actual sub-tab even after leaving Chat or a hard reload.
 await click('#tableTab');await $('#tableTab[aria-pressed=true]').waitFor()
 await click('#all');await click('#tasksTab');await $('#tableTab[aria-pressed=true]').waitFor()
 await open();await click('#tasksTab');await $('#tableTab[aria-pressed=true]').waitFor()
 await click('#plansTab');await click('#all');await click('#tasksTab');await $('#plansTab[aria-pressed=true]').waitFor()
 await open();await click('#tasksTab');await $('#plansTab[aria-pressed=true]').waitFor()
 await click('#cardsTab');await check('#lane-doing','Review the sync changes')
 assert(requests>0)
 assert(await $('#composer').isHidden())
 assert.equal(await $('#workSummary [aria-pressed=true]').getAttribute('data-state'),'doing')
 await pic('board')
 const note=async(id,text,author)=>taskNotes(secret,desk,{action:'add',id,key:crypto.randomUUID(),text},await read(),author)
 const old=await note(jobs[0].id,'A long note stays readable.\n'+'withoutanyspaces'.repeat(64),'Test MacBook')
 await note(jobs[0].id,'The original draft survived a dropped connection.','Astra')
 const linked='#lane-doing [data-id="'+jobs[0].id+'"] .taskCard'
 await $(linked).tap()
 await check('.taskNotes','Astra')
 assert.equal(await $('.taskNote').count(),2)
 assert((await $('#jobDetails').textContent()).includes(jobs[0].notes))
 await pic('notes')
 await page.setViewportSize({width:393,height:793})
 await page.waitForTimeout(180)
 assert(await $('#workEdit').evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight>n.clientHeight))
 await $('.taskNote').last().scrollIntoViewIfNeeded()
 assert(await $('#workEdit').evaluate(n=>n.scrollTop>0))
 await click('#workClose')
 await page.setViewportSize({width:393,height:793})
 await open();await click('#tasksTab');await check('#lane-doing',jobs[0].title)
 await $(linked).tap()
 await check('.taskNotes','dropped connection')
 assert.equal(await $('.taskNote').count(),2)
 await taskNotes(secret,desk,{action:'delete',id:jobs[0].id,noteId:old.noteId},await read())
 await click('#workClose')
 await $(linked).tap()
 await check('.taskNotes','dropped connection')
 assert.equal(await $('.taskNote').count(),1)
 console.log('PASS a linked task retains its description and two agent notes through reload, long text wraps at 393px, one note can be removed')
 assert(await $('#workSave').isHidden())
 assert(await $('#workLane').isDisabled())
 await click('#workClose')
 await click('#plansTab');await check('.planCard','Local reviews')
 assert.equal(await $('.planCard').first().locator('[role=progressbar]').getAttribute('aria-valuenow'),'25')
 await pic('plans')
 await click('#workAdd');await $('#workName').fill('Make the app easier to use')
 await $('#workNote').fill('Improve the first visit on a small phone.')
 await click('#workSave');await check('#workBody','Make the app easier to use')
 const plan=(await read()).plans.find(p=>p.title.includes('easier'))
 assert(plan)
 await click('.planCard .planAdd')
 assert.equal(await $('#workPlan').inputValue(),plan.id)
 await $('#workName').fill('Review the first screen')
 await $('#workOwner').fill('Cyrus');await $('#workDue').fill('2030-01-05')
 await pic('new-task')
 await click('#workSave');await check('#lane-todo','Review the first screen')
 const task=(await read()).cards.find(c=>c.owner==='Cyrus')
 assert(task&&task.due==='2030-01-05')
 await $('#lane-todo .quickMove').selectOption('doing')
 await check('#lane-doing','Review the first screen')
 assert.equal((await read()).cards.find(c=>c.id===task.id).state,'doing')
 await $('#lane-doing .quickMove').selectOption('done')
 await check('#lane-done','Review the first screen')
 await click('#plansTab')
 await check('.planCard','100%')
 await click('.planCard .planView')
 assert.equal(await $('#planFilter').inputValue(),plan.id)
 await $('#planFilter').selectOption('')
 await $('#workFind').fill('Cyrus')
 assert.equal(await $('.taskCard').count(),1)
 await $('#workFind').fill('')
 assert.equal(await $('.taskCard').count(),6)
 for(const width of [393]){
   await page.setViewportSize({width,height:793})
   await page.waitForTimeout(85)
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('#tabs,.workTop,#workSummary,#workFilters,.taskCard,.workBar,.workLane')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className))
   assert.deepEqual(overflow,[],'width '+width+' overflow '+overflow.join(','))
   if(width===393)await pic('board-'+width)
 }
 await page.setViewportSize({width:393,height:793})
 await click('#workComputers');await $('#computerName').fill('Test MacBook');await click('#inviteComputer')
 await $('#codeText').waitFor()
 const code=await $('#codeText').textContent()
 const other=await pair(code,client)
 const api=connector(other,client)
 assert((await api.list()).cards.find(c=>c.title==='Review the first screen'))
 await click('#computers .close')
 await click('#workSummary [data-state=done]');await page.waitForTimeout(430)
 await note(task.id,'The first screen fits on a small phone.','Test MacBook')
 await click('[data-id="'+task.id+'"] .taskCard')
 await check('.taskNotes','The first screen fits')
 assert(!(await $('.taskNotes').textContent()).includes('dropped connection'))
 await pic('notes-card')
 await click('.editTask');await $('#workName').fill('Unsaved phone change')
 const shared=(await api.list()).cards.find(c=>c.id===task.id)
 await desk('board-write',await packRow(secret,{...shared,title:'Edited on another computer'}))
 await click('#workSave');await check('#workHint','elsewhere')
 assert.equal(await $('#workName').inputValue(),'Unsaved phone change')
 await click('#workClose');await check('#workBody','Edited on another computer')
 // The phone and a second client share parentage, but their claims are separate.
 await click('#workAdd');await $('#workName').fill('Offline experience')
 await $('#workPlan').selectOption(plan.id);await click('#workSave');await check('#lane-todo','Offline experience')
 const group=(await read()).cards.find(c=>c.title==='Offline experience')
 const findTask=id=>'#workBody [data-id="'+id+'"] .taskCard'
 await click(findTask(group.id));await click('.subtask')
 assert.equal(await $('#parentTask').inputValue(),group.id)
 assert.equal(await $('#workPlan').inputValue(),plan.id)
 await $('#workName').fill('Reproduce a dropped connection');await $('#claimNew').check()
 await click('#workSave');await check('#lane-todo','Claimed by Cyrus')
 const child=(await read()).cards.find(c=>c.parent===group.id)
 assert.equal(child.claimedBy,'Cyrus')
 await click(findTask(group.id));await check('#jobDetails','Unclaimed')
 await pic('group')
 await click('.relatedTask');await check('#jobDetails','Claimed by Cyrus')
 await click('#workBack');await check('#jobDetails h3','Offline experience')
 await click('.subtask');await $('#workName').fill('Check the retry on the phone')
 await $('#waitingOn').selectOption(child.id)
 assert(await $('#claimNew').isDisabled())
 await click('#workSave');await check('#lane-todo','Waiting for Reproduce')
 const depends=(await read()).cards.find(c=>c.waiting?.includes(child.id))
 await click(findTask(depends.id));await check('#workEdit[open] #jobDetails h3','Check the retry on the phone')
 assert.equal(await $('#workEdit[open] .claimButton').count(),0)
 await pic('dependency');await click('#workClose')
 await $('#taskScope').selectOption('waiting')
 assert.equal(await $('.taskCard').count(),1);await click('#scopeClear')
 await click(findTask(child.id));await click('.claimButton')
 await check('.taskClaim','Unclaimed')
 await click('#workClose')
 const take=async id=>{
   const {task}=await api.list({op:'get',id})
   return api.hold({action:'claim',key:crypto.randomUUID(),name:'Astra on Mac',...task})
 }
 await take(child.id)
 const workerTask=(await api.list({op:'get',id:child.id})).task
 await api.save({...workerTask,key:crypto.randomUUID(),state:'done'})
 await take(depends.id)
 await click('#workRefresh');await check('#lane-todo','Claimed by Astra on Mac')
 await click(findTask(depends.id));assert.equal(await $('.editTask').count(),0)
 await click('.claimButton');await check('.claimButton','Confirm release')
 assert.equal((await api.list({op:'get',id:depends.id})).task.claimedBy,'Astra on Mac')
 await click('.claimButton');await check('.taskClaim','Unclaimed')
 await click('.claimButton');await check('.taskClaim','Claimed by Cyrus')
 await click('#workClose');await click('#plansTab')
 const mine=$('.planCard').filter({hasText:'Make the app easier to use'})
 assert.equal(await mine.locator('[role=progressbar]').getAttribute('aria-valuenow'),'67')
 assert.match(await mine.textContent(),/2 of 3 complete/)
 await click('#cardsTab')
 await page.evaluate(id=>{location.hash='task/'+id},group.id)
 await check('#jobDetails h3','Offline experience')
 await click('#workClose')
 await click('#workSummary [data-state=todo]')
 await check('#lane-todo','Offline experience')
 await pic('subtasks')
 await click('#workComputers');await check('#computerList','Test MacBook');await click('.removeAgent');await click('.removeAgent')
 await check('#computerStatus','Access removed')
 await assert.rejects(api.list(),/denied/)
 await click('#computers .close')
 const libraryTask={kind:'card',id:crypto.randomUUID(),version:0,title:'Curate the 101GB reference',plan:libraryPlan,state:'todo'}
 await desk('board-write',await packRow(secret,{kind:'plan',id:libraryPlan,version:0,title:'101GB'}))
 await desk('board-write',await packRow(secret,libraryTask))
 const article={...jobs[0],id:crypto.randomUUID(),title:'101GB · 1 GB · Why does water boil?',plan:libraryPlan}
 const cachedArticle={...jobs[0],id:crypto.randomUUID(),title:'101GB · 1 GB · What is a melody?',plan:'reviews'}
 const current=await read()
 await desk('board-write',await packRow(secret,{id:'jobs',version:current.revision,rows:[...jobs,article,cachedArticle]}))
 await click('#workRefresh')
 await click('#plansTab')
 await page.getByRole('button',{name:'View tasks in 101GB',exact:true}).click()
 await check('#workBody',article.title)
 await check('#workBody',cachedArticle.title)
 await check('#workBody',libraryTask.title)
 assert(!((await $('#workBody').textContent()).includes(jobs[0].title)))
 await pic('101gb-board')
 await click('#cardsTab')
 await check('#workBody',jobs[0].title)
 assert(!((await $('#workBody').textContent()).includes('101GB')))
 await page.evaluate(id=>{location.hash='task/'+id},article.id)
 await check('#jobDetails h3',article.title)
 assert.equal(await $('#cardsTab').getAttribute('aria-pressed'),'true')
 await click('#workClose')
 await click('#cardsTab')
 assert.equal(sent.length,0)
 const state=await page.evaluate(async()=>{
   const {get}=await import('/store.mjs')
   return JSON.stringify([await get('workspaceKey'),await get('workspaceRows')])
 })
 assert(!state.includes(secret)&&!state.includes('Edited on')&&!state.includes(code))
 denyRead=true;noServer=true
 await open();await click('#tasksTab')
 await check('#workBody','Edited on another computer')
 await check('#workState','Saved view')
 assert.deepEqual(errors,[])
 console.log('PASS '+(live?'published':'local')+' Chat/Cards/Tasks, saved messages excluded, actionable approval draft and dismissal, read-only PC work, plans, progress, editing and moving tasks')
 console.log('PASS 393 px, connecting a second computer, preserving drafts on a write conflict, revoking access and encrypted offline reload')
 console.log('PASS parent and subtask navigation, private links, claim and release confirmation, blockers, worker handoff and grouping excluded from progress')
} catch(err) {
 await pic('problem').catch(()=>{})
 console.error(errors,await page.evaluate(()=>({tab:document.querySelector('#tabs [aria-pressed=true]')?.textContent,connection:document.getElementById('workState')?.textContent,editor:document.getElementById('workHint')?.textContent})).catch(()=>null))
 throw err
}finally{await browser.close();db.close()}
