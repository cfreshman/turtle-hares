import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {createBridge} from '../bridge.mjs'
import {piAgentChat} from '../messages/pi-agent-chat.mjs'
import {automationSettlementError} from '../messages/pi-automation.mjs'
import {classifyPiFailure,automationFailureSummary} from '../control/chat-diagnostics.mjs'
import {createLocalAutomationRunner} from '../control/automation-local-runner.mjs'

// Exercise the exact bridge dispatcher, authorization and project store using
// a disposable fixture root. No production jobs, model calls, phone or network.
const root=mkdtempSync(resolve('work/automation-project-test-'))
const caller=randomUUID(),owner='fixture-owner',runId=randomUUID()
let active=true,paired=true
const mobile={setReceiver(){},connected:()=>false,currentDevice:()=>paired?owner:null,owns:id=>paired&&id===owner,
 piAutomationActive:(id,agent,device)=>active&&id===runId&&agent===caller&&device===owner}
const execute=()=>{throw Error('Fixture must not run a model')}
execute.ready=()=>false
const bridge=createBridge({execute,models:()=>[],root,mobile,notify:async()=>{throw Error('Fixture must not contact user')}})
const invoke=(op,args={})=>bridge({op,...args},new AbortController().signal)
const scoped={automationRun:runId,caller}
const project=(await invoke('project_create',{requestKey:randomUUID(),title:'Fixture project',files:[{path:'sample.txt',content:'fixture body'}]})).project
const db=new DatabaseSync(join(root,'coordination.sqlite'))
const job={id:runId,type:'pi-automation',status:'running',automation:{run:runId,agent:'pi/'+caller,actor:'Fixture',owner}}
db.prepare('INSERT INTO jobs VALUES(?,?,?)').run(runId,Date.now(),JSON.stringify(job))
db.prepare('INSERT INTO updates(id,kind,at) VALUES(?,?,?)').run(runId,'running',Date.now())
assert.equal((await invoke('automation_context',scoped)).active,true)
const fixtures=[
 ['queue_activity',{after:0,limit:20},r=>assert(r.events.some(e=>e.id===runId))],
 ['project_list',{limit:20},r=>assert.equal(r.total,1)],
 ['project_info',{project},r=>assert.equal(r.project,project)],
 ['project_files',{project},r=>assert.equal(r.total,1)],
 ['project_search',{project,query:'fixture'},r=>assert.equal(r.items.length,1)],
 ['project_read',{project,path:'sample.txt'},r=>assert.equal(r.content,'fixture body')],
 ['project_notes',{project},r=>assert.equal(r.items.length,0)],
]
for(const [op,args,verify] of fixtures){const normal=await invoke(op,args);const scheduled=await invoke(op,{...args,...scoped});assert.deepEqual(scheduled,normal);verify(scheduled)}
await assert.rejects(invoke('queue_activity',{...scoped,bogus:1}),/Invalid queue_activity argument/)
await assert.rejects(invoke('queue_activity',{caller}),/Invalid queue_activity argument/)
await assert.rejects(invoke('queue_activity',{...scoped,caller:randomUUID()}),/not active or is assigned/)
await assert.rejects(invoke('queue_activity',{...scoped,automationRun:randomUUID()}),/not active or is assigned/)
active=false;await assert.rejects(invoke('queue_activity',scoped),/not active or is assigned/)
active=true;paired=false;await assert.rejects(invoke('queue_activity',scoped),/not active or is assigned/)
paired=true;db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify({...job,status:'completed'}),runId)
await assert.rejects(invoke('queue_activity',scoped),/not active or is assigned/)
db.close()
console.log('PASS actual bridge and strict project dispatcher: seven scoped read operations match normal calls; unknown args and invalid/inactive/reassigned scope rejected.')

// Exercise allowed settlement diagnostics and the normal startAutomation catch.
const secret='PRIVATE_FIXTURE_PROVIDER_MESSAGE'
const settlement=automationSettlementError({status:'unanswered',type:'input',reason:'model_error',detail:'HTTP 500: '+secret})
const classified=classifyPiFailure(settlement,123,{stage:'start-turn'})
assert.equal(classified.status,500);assert.equal(classified.code,'provider-error')
assert.equal(classified.category,'provider');assert.equal(classified.stage,'start-turn')
assert.equal(automationSettlementError({reason:'no_model'}).piDiagnostic.code,'model-unavailable')
assert.equal(automationSettlementError({reason:'nothing_to_answer'}).piDiagnostic.code,'missing-reply')
assert.equal(classifyPiFailure({code:'EPIPE',message:secret},123,{stage:'start-turn'}).code,'connection-reset')
assert.ok(!JSON.stringify(classified).includes(secret))
assert.ok(!automationFailureSummary({stage:secret,category:secret,code:secret,status:999}).includes(secret))
const pdb=new DatabaseSync(':memory:')
const profile={id:caller,name:'Neutrino fixture',provider:'th-mac-neutrino',model:'neutrino-2',runtime:'durable',workspace:root,inputs:['text']}
const keys={seal:async value=>({value:structuredClone(value)}),open:async box=>structuredClone(box.value)}
let closed=false,disposed=false
const localRuntime={getModel:()=>({id:'neutrino-2'}),dispose:async()=>{disposed=true}}
const agent=piAgentChat({db:pdb,identity:()=>({device:owner,keys}),loadProfiles:async()=>[profile],
 leaseLocalPiModel:async()=>({close(){closed=true}}),loadLocalRuntime:async()=>({runtime:localRuntime,pi:{}}),
 runMaintenance:async()=>{throw settlement}})
const automation={id:randomUUID(),agent:'pi/'+caller,owner}
let terminal
await agent.startAutomation(automation,'Fixture only',{eligible:()=>true,onStart(){},onEnd:(...args)=>{terminal=args}})
for(let i=0;i<100&&(!closed||!terminal);i++)await pause(5)
assert(closed&&disposed)
assert.equal(terminal[0],'failed');assert.equal(terminal[2].status,500)
assert.equal(terminal[2].category,'provider');assert.equal(terminal[2].code,'provider-error')
const receipt=pdb.prepare('SELECT stage,status,category,code FROM pi_turn_failures WHERE request=?').get(automation.id)
assert.deepEqual({...receipt},{stage:'start-turn',status:500,category:'provider',code:'provider-error'})
assert.equal((await agent.rows())[0].busy,false)
assert.ok(!JSON.stringify(terminal).includes(secret))
const reports=[]
const runner=createLocalAutomationRunner({device:()=>owner,owns:d=>d===owner,open:async()=>{throw Error('No dispatch')},
 targetActivity:async()=>({}),findJob:id=>id===automation.id?{status:'failed',piFailure:terminal[2]}:null,createJob:async()=>{throw Error('No dispatch')},
 api:async(op,args)=>{if(op==='automation-reconcile')return {runs:[{id:automation.id,state:'accepted'}]};if(op==='automation-report'){reports.push(args);return{}};if(op==='automation-claim')return{};throw Error(op)}})
await runner.pump()
assert.equal(reports.length,1);assert.equal(reports[0].state,'failed')
assert.equal(reports[0].error,'Automation failed: start turn / provider error (HTTP 500)')
assert.ok(!JSON.stringify(reports).includes(secret))
pdb.close()
console.log('PASS actual scheduled-agent failure catch, persisted normalized receipt, independent lease disposal, sanitized hub history report; no private provider body, no model or network.')
