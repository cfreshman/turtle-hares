// Isolated local metadata, controlled probe failures and a CLI smoke test.
// No inference, phone deliveries, repository reads or task mutations.
import {strict as assert} from 'node:assert'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID as id} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmdirSync,unlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {health,healthBridge,ledger,summary} from '../control/health.mjs'

const now=Date.now(),ago=seconds=>now-seconds*1000
const parent=realpathSync(resolve('work'))
const temp=mkdtempSync(join(parent,'health-')),root=join(temp,'OrbitLocal')
mkdirSync(root)
const filenames=['coordination.sqlite','phone-messages.sqlite']
const SECRET=('sk-'+'synthetic-redaction-fixture-'.repeat(2))
const device='CURRENT-DEVICE',pk='PAIRING-PUBLIC-KEY'
const relay={paired:true,code:device,pk,sub:SECRET,lastPush:'accepted'}
const running=id(),limited=id(),missed=id(),blocked=id(),waiting=id()
const setup=()=>{
 const phone=new DatabaseSync(join(root,filenames[1]))
 phone.exec("CREATE TABLE pairing(id INTEGER PRIMARY KEY,code TEXT,pk TEXT,state TEXT);CREATE TABLE outgoing(device TEXT,seq INTEGER)")
 phone.prepare("INSERT INTO pairing VALUES(1,?,?,'active')").run(device,pk)
 phone.prepare("INSERT INTO outgoing VALUES(?,2),('old',NULL)").run(device)
 phone.close()
 const db=new DatabaseSync(join(root,filenames[0]))
 db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY,modified INT,data TEXT);CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT);CREATE TABLE cloud_tickets(job TEXT PRIMARY KEY,device TEXT,source TEXT,created INT,phase TEXT);CREATE TABLE board_links(id TEXT PRIMARY KEY,parent TEXT)')
 const save=j=>db.prepare('INSERT INTO jobs VALUES(?,?,?)').run(j.id,ago(1),JSON.stringify({...j,body:{messages:[{content:SECRET}]},title:SECRET,result:SECRET}))
 const local=(status,attrs={})=>save({id:id(),type:'local',persistence:{version:1},status,...attrs})
 local('running',{id:running});local('queued',{id:waiting});local('awaiting_review')
 local('completed',{id:limited,stats:{limited:true}})
 local('completed',{stats:{limited:false}})
 local('completed',{stats:{limited:true},phone:{device:'other'}})
 local('completed',{stats:{limited:true},sourceRequest:'other'})
 local('needs_input',{persistence:{}})
 const put=({job=id(),d=device,age=20,worker,delivery='steered',phase='needs_controller',work,receipt=true,sent,parent})=>{
   const message=id()
   save({id:job,type:'controller',phone:{device:d,message,sent},status:phase,work:work&&{state:work,title:SECRET,next:SECRET},
     desktop:{state:delivery,worker:worker&&{state:worker,startedAt:ago(age),note:SECRET,threadId:SECRET}}})
   if(receipt)db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(d,message,job)
   db.prepare('INSERT INTO cloud_tickets VALUES(?,?,?,?,?)').run(job,d,message,ago(age),phase)
   if(parent)db.prepare('INSERT INTO board_links VALUES(?,?)').run(job,parent)
 }
 put({job:missed,age:121})
 put({age:5000});put({age:20000,delivery:'queued'})
 put({age:3});put({age:60,worker:'sent'});put({age:140,worker:'sent'})
 put({age:610,delivery:'unconfirmed'});put({worker:'unavailable'})
 put({age:20,phase:'failed',delivery:'offline'});put({age:8000,phase:'failed',delivery:'offline'})
 put({job:blocked,worker:'acknowledged',work:'blocked'})
 put({parent:blocked,worker:'acknowledged',work:'blocked'})
 put({work:'checkpoint'})
 put({d:'replaced',worker:'sent'});put({receipt:false,worker:'sent'})
 put({delivery:'withdrawn',worker:'sent'});put({delivery:'cancelled',worker:'sent'})
 put({phase:'answered',worker:'sent'});put({worker:'sent',sent:id()})
 db.close()
}
const fingerprints=()=>filenames.map(f=>createHash('sha256').update(readFileSync(join(root,f))).digest('hex'))
const checkPrivate=value=>{
 const output=JSON.stringify(value)
 for(const text of [SECRET,pk,device,'raw phone request','C:\\private','private host key','fixture failure'])assert(!output.includes(text))
}
const fixture=()=>{
 const work={enabled:true,counts:{running:1,queued:1,awaiting_review:5,blocked:2},untrackedBlockers:1,
   active:[{id:waiting,status:'queued',title:SECRET},{id:running,status:'running',model:'qwen4',title:SECRET,stage:'Reading C:\\private',startedAt:ago(1492),updated:ago(4),progress:{processed:384,total:1900,at:ago(7)}}],attention:[{next:'raw phone request'}]}
 const pool={default:{model:'gpt-6.3-astra',thinking:'xhigh',slot:'default'},workers:[{threadId:SECRET},{}]}
 const desktop={live:true,actor:'Sol',status:'idle',model:'gpt-6.2-sol',thinking:'xhigh',threadId:SECRET}
 const hosts={computers:[
   {computer:'active',online:true,lastContact:ago(5),mode:'codex',renderer:'ming-image-0.2-design',chat:{link:SECRET,access:'full'},model:'gpt-6.3-astra',version:'2026.12.19.76',running:{status:'offered',task:SECRET,updated:ago(1)}},
   {computer:'stopped',online:false,lastContact:0,mode:'codex',version:'2026.12.19.75'},
   {computer:'sleeping',online:false,lastContact:ago(150),mode:'codex',version:'2026.12.19.76',running:{status:'running',updated:ago(180)}},
   {computer:'board',online:false,boardLastSeen:ago(1)},
   {computer:'stage',online:true,lastContact:ago(8),mode:'local',stagedDigest:SECRET,stagedAt:ago(80)},
   {computer:'legacy',online:true,lastContact:ago(18),mode:'codex'},
   {computer:SECRET,online:false,problem:'private host key'}]}
 return {work,pool,desktop,hosts}
}
try{
 setup()
 const before=fingerprints()
 const {work,pool,desktop,hosts}=fixture()
 const evidence=ledger(root,relay,now)
 assert.equal(evidence.truncated.length,1)
 assert.equal(evidence.truncated[0].id,limited)
 assert.equal(evidence.phone.state,'paired')
 assert.equal(evidence.phone.outbox,0)
 for(const bad of [{...relay,code:'other'},{...relay,pk:'other'},{paired:false},null]){
   const state=ledger(root,bad,now)
   assert(!state.receipts)
   assert.equal(state.phone.state,bad?'mismatch':'unverified')
 }
 checkPrivate(evidence)
 const called=[]
 const options={dataRoot:root,now:()=>now,
   access:async()=>({pc:{token:SECRET},desk:async(op)=>{assert.equal(op,'status');return relay}}),
   bridge:async(name,args)=>{called.push(name);if(name==='work_status')assert.equal(args.compact,true);return ({work_status:work,desktop_link_status:desktop,worker_chats:pool})[name]},
   fleet:async op=>{assert.equal(op,'computers');return hosts},
   latest:async()=>'2026.12.19.76'}
 const report=await health(options)
 assert.deepEqual(called.sort(),['desktop_link_status','work_status','worker_chats'])
 assert.equal(report.state,'attention');assert.equal(report.coordinator.actor,'Sol')
 assert.equal(report.coordinator.thinking,'xhigh');assert.equal(report.worker.registered,2)
 assert.equal(report.queue.current.id,running)
 assert.deepEqual(report.queue.current.input,{processed:384,total:1900,ageSeconds:7})
 assert.equal(report.queue.current.heartbeatSeconds,4);assert.equal(report.queue.current.elapsedSeconds,1492)
 assert.equal(report.queue.current.phase,'reading')
 assert.equal(report.queue.truncated,1);assert.equal(report.queue.queued,1);assert.equal(report.queue.awaitingReview,5)
 assert.equal(report.handoffs.blockedGroups,1)
 assert.equal(report.handoffs.olderUnassigned,1)
 assert.equal(report.handoffs.olderQueued,1)
 assert.equal(report.handoffs.unassigned2m,1)
 assert.equal(report.handoffs.unconfirmed2m,1)
 assert.equal(report.handoffs.uncertain,1)
 assert.equal(report.handoffs.deliveryFailed1h,1)
 assert.equal(report.handoffs.acknowledged,2)
 assert.equal(report.handoffs.sending,1)
 assert.equal(report.handoffs.unavailable,1)
 assert.equal(report.handoffs.received,1)
 assert(report.next.some(n=>n.id===missed))
 assert(report.next.some(n=>n.id===limited))
 assert.equal(report.receivers[0].update,'current')
 assert.equal(report.receivers[0].assignment,'offered')
 assert.equal(report.receivers[0].imageRenderer,'ming-image-0.2-design')
 assert.equal(report.receivers[1].state,'offline')
 assert.equal(report.receivers[1].update,'behind')
 assert.equal(report.receivers[2].state,'stale')
 assert.equal(report.receivers[3].state,'board-only')
 assert.equal(report.receivers[4].update,'staged')
 assert.equal(report.receivers[5].update,'unreported')
 assert.equal(report.receivers[6].state,'unverified')
 checkPrivate(report)
 console.log('PASS compact queue, verified phone scope, blocked groups, handoff stages, receiver versions and privacy')
 const good={now,work:{counts:{running:0,queued:0},active:[]},desktop,pool,hosts:{computers:[]},store:{phone:{state:'paired',outbox:0},truncated:[],receipts:[]}}
 const aged=summary({...good,store:{...good.store,receipts:[
   {id:running,phase:'needs_controller',worker:'acknowledged',created:ago(7200)},
   {id:waiting,phase:'needs_controller',worker:'acknowledged',created:ago(12)}
 ]}})
 assert.equal(aged.handoffs.acknowledged,2)
 assert.equal(aged.handoffs.olderAcknowledged,1)
 assert.equal(aged.queue.running,0,'old acknowledged requests are not active inference')
 assert.equal(summary(good).state,'online')
 const quiet=summary({...good,work:{counts:{running:1},active:[{id:running,status:'running',updated:ago(180),stage:'Answer · Thinking…'}]}})
 assert.equal(quiet.queue.current.phase,'thinking')
 assert(quiet.next.some(n=>n.id===running))
 const backlog=summary({...good,work:{counts:{queued:5,failed:1},active:[]}})
 assert.equal(backlog.queue.queued,5)
 assert(backlog.next.some(n=>n.action.includes('scheduler')))
 assert(backlog.next.some(n=>n.action.includes('failed')))
 const fail=async()=>{throw Error('fixture failure '+SECRET)}
 const fallback=await health({...options,bridge:fail,access:fail,fleet:fail,latest:fail})
 assert.equal(fallback.state,'degraded')
 assert.equal(fallback.queue.source,'saved')
 assert.equal(fallback.queue.running,1)
 assert.equal(fallback.queue.needsInput,0)
 assert.equal(fallback.handoffs,undefined)
 assert.equal(fallback.phone.state,'unverified')
 assert.equal(fallback.queue.current,undefined)
 checkPrivate(fallback)
 const unknown=await health({...options,read:fail,bridge:fail})
 assert.equal(unknown.queue.source,'unknown')
 assert.equal(unknown.queue.running,undefined)
 checkPrivate(unknown)
 let pingCount=0
 const probe=healthBridge(async (url,init)=>{
   assert.equal(init.redirect,'error')
   if(url.endsWith('/ping')){pingCount++;return Response.json({app:'orbit-local-v1',key:SECRET})}
   assert.equal(init.headers['X-Orbit-Key'],SECRET)
   const op=JSON.parse(init.body).op
   return Response.json({op})
 })
 await Promise.all(['work_status','desktop_link_status','worker_chats'].map(async op=>assert.equal((await probe(op)).op,op)))
 assert.equal(pingCount,1)
 await assert.rejects(probe('read'))
 await assert.rejects(probe('resume'))
 const wrong=healthBridge(async()=>Response.json({app:'foreign'}))
 await assert.rejects(wrong('work_status'))
 const stored=JSON.parse(execFileSync(process.execPath,['control/health.mjs','--stored'],{encoding:'utf8',windowsHide:true,env:{...process.env,LOCALAPPDATA:temp},timeout:15000}))
 assert.equal(stored.state,'snapshot')
 assert.equal(stored.queue.source,'saved')
 assert.equal(stored.phone.state,'unverified')
 assert.equal(stored.queue.truncated,1)
 assert.equal(stored.handoffs,undefined)
 checkPrivate(stored)
 assert.deepEqual(fingerprints(),before)
 console.log('PASS CLI launch, offline fallback, quiet heartbeat vs backlog, authenticated probes and unchanged database files')
 if(process.argv.includes('--live')){
   const live=JSON.parse(execFileSync(process.execPath,['controller.cjs','system_health'],{encoding:'utf8',windowsHide:true,timeout:35000}))
   assert.equal(live.queue.source,'live')
   assert(!('prompt' in (live.queue.current||{})))
   assert(!('query' in (live.queue.current||{})))
   assert(!JSON.stringify(live).includes('desktopTag'))
   console.log('PASS controller.cjs system_health returned a live read-only snapshot')
 }
}finally{
 if(temp.startsWith(parent+'\\health-')||temp.startsWith(parent+'/health-')){
   for(const file of filenames){try{unlinkSync(join(root,file))}catch{}}
   try{rmdirSync(root);rmdirSync(temp)}catch{}
 }
}
