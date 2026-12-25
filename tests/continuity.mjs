import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {createBridge} from '../bridge.mjs'
import {createDesk} from '../control/dispatch.mjs'
import {teamRun} from '../team.mjs'
import {formatStatus,projectFacts,statusIntent} from '../control/continuity.mjs'

globalThis.fetch=async()=>{throw Error('No network expected')}
const temp=()=>mkdtempSync(resolve('work/continuity-test-'))
const models=()=>[{id:'lead',name:'Local lead',installed:true,windows:[4096]}]
const inspect=()=>({repository:'initialized',commit:'1234567',hasRemote:false,phoneCheckout:'2026.12.19.67'})
const start=(root,execute,overrides={})=>{
 const handler=createBridge({execute,root,models,inspect,notify:async()=>{},...overrides})
 return (op,args={})=>handler({op,...args},new AbortController().signal)
}
const inert=async()=>{throw Error('Unexpected inference')}
inert.ready=()=>false
const open=root=>new DatabaseSync(join(root,'coordination.sqlite'))
// Real task board and scheduler, deterministic inference. Crash between the
// workers returning their evidence and the lead integrating those results.
async function runTeam(body,signal,send){
 const roster=[{id:'lead',name:'Lead',ctx:8192},{id:'worker',name:'Worker',ctx:8192,worker:true}]
 return teamRun({body,signal,send,roster,model:roster[0],messages:body.messages,
   state:{id:'lead',slots:1,ctx:8192},remaining:async()=>6900,
   switchTo:async(id,slots,ctx)=>({id,slots,ctx}),
   infer:async({model,send,schema,messages})=>{
     if(body.resume){
       assert.equal(model.id,'lead','A completed worker ran twice')
       assert.match(JSON.stringify(messages),/saved worker result/)
     }
     const delegate=!body.resume&&model.id==='lead'
     const choice=delegate?{action:'delegate',note:'separate',assignments:['A','B'].map(title=>({title,model:'worker',brief:'Read '+title}))}
       :{action:'solve',note:'finish',assignments:[]}
     send({text:schema?JSON.stringify(choice):model.id==='lead'?'Finished after restart':'saved worker result'})
     send({done:true,rate:10})
   }
 })
}
const now=()=>Date.now()
const job=(db,id)=>JSON.parse(db.prepare('select data from jobs where id=?').get(id).data)
const save=(db,j)=>db.prepare('insert or replace into jobs values(?,?,?)').run(j.id,j.updated||now(),JSON.stringify(j))
const until=async(fn)=>{
 for(let i=0;i<80;i++){if(await fn())return;await wait(60)}
 throw Error('Timed out waiting for queue')
}
if(process.argv[2]==='--crash'){
 const fail=async(body,signal,send)=>{
   await runTeam(body,signal,event=>{
     send(event)
     if(event.checkpoint?.step===3){send({stage:'interrupted during a later step'});process.exit(37)}
   })
 }
 fail.ready=()=>true
 const op=start(process.argv[3],fail)
 await op('submit',{title:'active project',prompt:'Continue the analysis',quiet:true})
 await wait(5000);throw Error('Worker never started')
}
const root=temp()
const crashed=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--crash',root],{windowsHide:true,timeout:8000})
assert.equal(crashed.status,37,crashed.stderr?.toString())
const db=open(root),first=db.prepare('select id from jobs').get().id
assert.equal(job(db,first).status,'running')
const board=job(db,first).body.resume
assert.equal(board.step,3)
assert.deepEqual(board.tasks[0].results,[1,2])
let count=0
const execute=async(body,signal,send)=>{
 count++
 assert.deepEqual(body.resume,board)
 assert.equal(body.currentWork.facts.commit,'1234567')
 await runTeam(body,signal,send)
}
execute.ready=()=>true
const resumed=start(root,execute)
assert.equal((await resumed('read',{id:first})).status,'queued')
await until(()=>job(db,first).status==='completed')
assert.equal(job(db,first).stats.steps,4)
assert.equal(count,1)
assert.equal(job(db,first).result,'Finished after restart')
execute.ready=()=>false
const reopened=start(root,inert)
assert.equal((await reopened('read',{id:first})).status,'completed')
assert.equal((await reopened('work_status')).active.length,0)
console.log('PASS real process loss, saved steps, one continuation and terminal state on second restart')

const branchRoot=temp(),git=(...args)=>execFileSync('git',['-C',branchRoot,...args],{encoding:'utf8',windowsHide:true}).trim()
assert.equal(projectFacts(branchRoot).repository,'missing')
git('init','-q')
assert.equal(projectFacts(branchRoot).repository,'initialized')
writeFileSync(join(branchRoot,'seed.txt'),'fixture')
git('add','seed.txt')
git('-c','user.name=Test','-c','user.email=test@localhost','-c','commit.gpgSign=false','commit','-qm','Fixture')
assert.equal(projectFacts(branchRoot).commit,git('rev-parse','HEAD').slice(0,7))
assert.equal(projectFacts(branchRoot).hasRemote,false)
git('remote','add','origin','https://example.invalid/never-contact')
assert.equal(projectFacts(branchRoot).hasRemote,true)
assert(!JSON.stringify(projectFacts(branchRoot)).includes('example.invalid'))
assert.equal(statusIntent('Uh, what is it being worked on?'),'work')
assert.equal(statusIntent('Okay, what can we work on?'),'work')
assert.equal(statusIntent('Did we run git init?'),'repository')
assert.equal(statusIntent('Run git init please'),null)
assert.equal(statusIntent('What is running, then edit my file'),null)
console.log('PASS root repository detected independently of parent, HEAD and remote tracked locally')

// Regression: a review began before the controller resumed another 15 jobs.
// A new phone status request must not see a page of queued jobs and miss it.
const queueRoot=temp(),qc=start(queueRoot,inert),qdb=open(queueRoot)
const qids=[]
for(let n=0;n<16;n++){
 const {id}=await qc('submit',{title:'Review '+n,prompt:'private input '+n,quiet:true})
 const j=job(qdb,id)
 j.persistence.named=false // legacy resume lost the explicit-name flag
 j.updated=Date.now()+n
 if(n===0)Object.assign(j,{status:'running',stage:'Planning · Reading 128 / 960 tokens',startedAt:Date.now()-240000,progress:{processed:128,total:960}})
 save(qdb,j);qids.push(id)
}
const qs=await qc('work_status')
assert.equal(qs.counts.running,1)
assert.equal(qs.counts.queued,15)
assert.deepEqual(qs.active.map(j=>j.id),qids)
assert.equal(qs.active[0].title,'Review 0')
assert.equal(qs.active[0].progress.processed,128)
assert.equal(qs.active[1].position,1)
assert.equal(qs.active.at(-1).position,15)
assert.equal(qs.moreActive,0)
assert.match(formatStatus(qs),/1 running · 15 queued[\s\S]*Running · Review 0 · Planning/)
assert.deepEqual((await qc('status')).jobs.map(j=>j.id),qids)
const compact=await qc('work_context')
assert.equal(compact.active.length,8)
assert.equal(compact.active[0].status,'running')
assert.equal(compact.counts.queued,15)
assert.equal(compact.moreActive,8)
assert(!JSON.stringify(qs).includes('private input'))
const reviewed=job(qdb,qids[0])
reviewed.status='awaiting_review';save(qdb,reviewed)
const afterReview=await qc('work_status')
assert.equal(afterReview.attention[0].title,'Review 0')
assert.equal(afterReview.counts.awaiting_review,1)
assert.equal(afterReview.active[0].id,qids[1])
assert.equal(afterReview.counts.running,0)
const unnamed=await qc('submit',{prompt:'sensitive unlabelled text'})
await qc('pause',{id:unnamed.id})
assert.equal((await qc('work_status')).userPaused,0)
assert(!formatStatus(await qc('work_status')).includes('intentionally'))
await qc('resume',{id:unnamed.id})
assert(!JSON.stringify(await qc('work_status')).includes('sensitive unlabelled text'))
await qc('pause',{id:unnamed.id,pauseSource:'user'})
assert.equal((await qc('work_status')).userPaused,1)
console.log('PASS running first, 15 in FIFO order, exact counts, restored titles, protected prompt and explicit pause source')

const holds=temp(),seed=start(holds,inert),hdb=open(holds)
const held={}
for(const state of ['paused','edit','network','off','repeat','review','input','research','failed']){
 const id=(await seed('submit',{title:state,prompt:'a private prompt',persistent:state!=='off'})).id
 held[state]=id
 if(state==='paused'){await seed('pause',{id});continue}
 const j=job(hdb,id)
 j.status=({input:'needs_input',research:'waiting_for_research',review:'awaiting_review',failed:'failed'})[state]||'running'
 if(state==='edit')j.persistence.effect=true
 if(state==='network')j.body.allowJev=true
 if(state==='repeat')j.persistence.attempts=2
 save(hdb,j)
}
const restored=start(holds,inert)
for(const k of ['paused','edit','network','off','repeat'])assert.equal(job(hdb,held[k]).status,'paused')
assert.equal((await restored('work_status')).paused,1)
assert.equal((await restored('work_status')).active.length,0)
assert.equal(job(hdb,held.review).status,'awaiting_review')
assert.equal(job(hdb,held.research).status,'waiting_for_research')
assert.equal(job(hdb,held.input).status,'needs_input')
assert.equal(job(hdb,held.failed).status,'failed')
assert(!JSON.stringify(await restored('work_context')).includes('a private prompt'))
await restored('set_persistence',{enabled:false})
const holdID=(await restored('submit',{prompt:'do not auto resume'})).id
save(hdb,{...job(hdb,holdID),status:'running'})
const disabled=start(holds,inert)
assert.equal(job(hdb,holdID).status,'paused')
assert.equal((await disabled('work_status')).enabled,false)
await disabled('set_persistence',{enabled:true})
assert.equal(job(hdb,held.paused).status,'paused')
console.log('PASS pause, opt-out, loop limit, possible writes, external calls, review, failure and input boundaries')

const phoneRoot=temp()
const calls=[],answers=[],handoffs=[],notes=[]
let paired='owner',input,desk,lastSnapshot
const mobile={
 connected:()=>!!paired,owns:x=>x===paired,currentDevice:()=>paired,
 setReceiver:fn=>{input=fn},activity:async(...args)=>{notes.push(args)},
 send:async(msg,key,owner)=>{assert.equal(owner,paired);const r={id:randomUUID()};answers.push({msg,key,owner,r});return r}
}
const startPhone=(options={})=>start(phoneRoot,inert,{mobile,makeDesk:deps=>desk=createDesk({...deps,
 enqueue:async id=>{handoffs.push(id);return {mode:'delivered',threadId:randomUUID()}},
 route:async data=>{
   lastSnapshot=data.currentWork
   calls.push(data.query)
   if(data.query==='local with checkpoint')assert.deepEqual(data.resume,board)
   if(data.query==='needs a handoff')return {wake:true}
   return {wake:false,answer:'Local result'}
 },...options})})
let local=startPhone()
const pdb=open(phoneRoot)
const post=async(to,body,prior=[])=>{
 const message={author:'you',id:randomUUID(),body,to}
 await input({message,device:paired,prior})
 await wait(0);await desk.wake()
 return pdb.prepare('select job from phone_receipts where message=?').get(message.id).job
}
const old=[{id:'old',author:'lead',body:'Git init is still untouched. Restart Settings.'}]
await post('local','Uh, what is it being worked on?',old)
assert.match(answers.at(-1).msg.body,/1234567/)
assert.doesNotMatch(answers.at(-1).msg.body,/untouched|Settings/)
assert.equal(calls.length,0)
const openReq=await post('cloud','Do local analysis')
const ack={id:openReq,answer:'I am checking it',model:'luna',work:{title:'Scoped analysis',next:'Read the existing candidate'}}
await local('controller_reply',ack);await local('controller_reply',ack)
assert.equal(answers.filter(a=>a.key==='ack.'+openReq).length,1)
assert.equal((await local('read',{id:openReq})).pairedRequest,true)
await post('local','A normal follow-up',old)
assert.equal(lastSnapshot.attention[0].next,ack.work.next)
assert.equal(lastSnapshot.facts.commit,'1234567')
const owned=(await local('submit',{sourceRequest:openReq,prompt:'Scoped work',title:'Scoped work'})).id
assert.equal(job(pdb,owned).status,'queued')
const ignored=await post('cloud','Withdraw me')
await local('work_checkpoint',{id:ignored,work:{title:'Temporary',next:'Do not resurrect'}})
await local('dismiss_phone',{id:ignored})
const closed=await post('cloud','Settings')
await local('controller_reply',{id:closed,answer:'Finished'})
const stale=await post('cloud','Unrelated earlier request')
const oldCount=handoffs.length
local=startPhone();await desk.restore()
assert.equal(handoffs.length,oldCount)
await local('controller_reply',ack)
assert.equal(answers.filter(a=>a.key==='ack.'+openReq).length,1)
await local('work_checkpoint',{id:openReq,work:{...ack.work,state:'blocked',next:'Check test data'}})
assert.equal((await local('work_status')).attention[0].status,'blocked')
await local('work_checkpoint',{id:openReq,work:ack.work})
assert.equal(job(pdb,closed).status,'answered')
assert.equal(job(pdb,ignored).status,'completed')
assert.equal(job(pdb,stale).status,'needs_controller')
const status=await local('work_status')
assert(!/Settings|Unrelated earlier|Temporary/.test(JSON.stringify(status)))
assert.match(formatStatus(status),/Read the existing candidate/)
await local('controller_reply',{id:openReq,answer:'Analysis finished'})
assert.equal(job(pdb,owned).status,'cancelled')
assert.equal((await local('work_status')).attention.length,0)
await assert.rejects(local('work_checkpoint',{id:closed,work:ack.work}))
console.log('PASS work acknowledgment survives restart, final reply closes it, no stale inbox or old conversation replay')

function interrupted(text,extra={},device=paired){
 const source=randomUUID(),id=randomUUID()
 save(pdb,{id,query:text,type:'cloud',title:'Pending phone job',status:'running',phone:{device,message:source},persistence:{version:1,localRoute:true},...extra})
 pdb.prepare('insert into phone_receipts values(?,?,?)').run(device,source,id)
 pdb.prepare("insert into cloud_tickets values(?,?,?,'auto',?,'working','[]')").run(id,source,device,now())
 return id
}
const active=interrupted('local with checkpoint',{persistence:{localRoute:true,board}})
const heavy=interrupted('needs a handoff')
const repeated=interrupted('paused for inspection',{persistence:{localRoute:true,attempts:2}})
const wrong=interrupted('no valid receipt')
pdb.prepare('delete from phone_receipts where job=?').run(wrong)
interrupted('old phone',{},'replaced')
interrupted('already sent',{desktop:{state:'sending'}})
interrupted('already answered',{status:'answered',answer:'done'})
interrupted('user stopped',{status:'completed'})
const before=calls.length
local=startPhone()
await Promise.all([desk.restore(),desk.restore()])
assert.deepEqual(calls.slice(before),['local with checkpoint','needs a handoff'])
assert.equal(job(pdb,active).status,'answered')
assert.equal(job(pdb,heavy).status,'answered')
assert.equal(answers.filter(a=>a.key==='session.'+active).length,1)
assert.equal(handoffs.length,oldCount)
assert.equal(job(pdb,repeated).status,'paused')
assert.equal((await local('work_status')).attention[0].status,'interrupted')
await local('resume',{id:repeated,requestKey:'explicit.resume.once'})
await desk.wake()
assert.equal(job(pdb,repeated).status,'answered')
await local('resume',{id:repeated,requestKey:'explicit.resume.once'})
assert.equal(answers.filter(a=>a.key==='session.'+repeated).length,1)
const deviceJob=await post('cloud','Another task')
await local('work_checkpoint',{id:deviceJob,work:ack.work})
const pending=(await local('submit',{sourceRequest:deviceJob,prompt:'Bound task'})).id
paired='replacement'
local=startPhone()
await desk.restore()
assert.equal(job(pdb,pending).status,'cancelled')
assert.equal((await local('work_status')).attention.length,0)
assert.equal((await local('read',{id:deviceJob})).pairedRequest,false)
console.log('PASS same-device phone recovery, idempotent dispatch, no paid fallback, device replacement and invalid receipts')
