import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import * as sdk from '../work/dot-pi-durable/node_modules/@earendil-works/pi-durable/dist/index.js'
import {BACKGROUND_CONTEXT as context} from '../work/dot-pi-durable/node_modules/@earendil-works/chord/dist/context/index.js'
import {createCompaction} from '../work/dot-pi-durable/node_modules/@earendil-works/pi-durable/dist/harness/compaction.js'
import {identity,channel} from '../messages/public/keys.mjs'
import {encryptedStorageClass} from '../messages/pi-durable-adapter.mjs'
import {inspectPairedRecovery,abortOrphanCompactions} from '../messages/pi-durable-recovery.mjs'
import {scheduledAdmissions} from '../messages/pi-scheduled-admission.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE pi_turns(device TEXT,request TEXT,conversation TEXT,seq INTEGER,state TEXT,box TEXT,PRIMARY KEY(device,request))')
const pc=await identity(),phone=await identity(),keys=await channel(pc,phone.pk,'pc','fixture')
const owner={device:'fixture',keys},profile={id:randomUUID(),model:'fixture'},conversation='fixture-conversation'
const options={owner,profile,conversation,context,db,isCurrent:()=>true,eligible:async()=>false,lookupJob:async()=>null}
const nativeTask={id:7,kind:'pi.compaction',version:1,conversationId:1,background:true,input:{reason:'threshold'},state:{status:'terminal',outcome:{status:'completed',result:{submissionId:8}}}}
const nativeWrite={id:8,type:'write',status:'done',requestId:'compaction:7',conversationId:1,entry:9}
const entry={id:9,kind:'pi.compaction',conversationId:1,data:{reason:'threshold'}}
const mocked=(task=nativeTask,record=nativeWrite,placed=entry)=>({scanTasks:async()=>({items:[task]}),scanSubmissions:async()=>({items:[record]}),entry:async()=>({entry:placed})})
assert((await inspectPairedRecovery({...options,storage:mocked()})).verified)
for(const bad of [mocked({...nativeTask,state:{status:'terminal',outcome:{status:'aborted'}}}),mocked(nativeTask,{...nativeWrite,requestId:'compaction:6'}),mocked(nativeTask,nativeWrite,{...entry,kind:'pi.reset'})])assert(!(await inspectPairedRecovery({...options,storage:bad})).verified)
const run=randomUUID();scheduledAdmissions(db).reserve(owner.device,conversation,run,profile.id,run,'schedule');scheduledAdmissions(db).state(owner.device,conversation,run,'admitted')
const gen={id:10,kind:'pi.generation',version:3,conversationId:1,background:false,state:{status:'running'}}
const pending={type:'input',id:11,requestId:run,status:'placed',conversationId:1}
const activeJob={id:run,type:'pi-automation',model:profile.model,status:'running',automation:{owner:owner.device,agent:'pi/'+profile.id,run}}
const active=await inspectPairedRecovery({...options,storage:mocked(gen,pending),lookupJob:async()=>activeJob})
assert(!active.verified&&!active.orphanCompactions.length)
const closed=await inspectPairedRecovery({...options,storage:mocked(gen,pending),lookupJob:async()=>({...activeJob,status:'failed'})})
assert.deepEqual(closed.orphanCompactions,[10]);assert.equal(closed.orphanSchedules.length,1)
console.log('PASS completed native compaction write exact task/entry proof; unknown write rejected; active schedule rejected; exact terminal schedule eligible')
const Storage=encryptedStorageClass(sdk.MemoryStorage),reopen=()=>Storage.open({db,device:owner.device,conversation,keys,isCurrent:()=>true})
let storage=await reopen()
const refuse=()=>{throw Error('inference forbidden')}
const models=new Proxy({getModel:()=>undefined,getAuth:()=>undefined,getProviders:()=>[],getModels:()=>[]},{get:(t,k)=>t[k]??refuse})
const harness=await sdk.Harness.open(storage,{models,registry:sdk.createRegistry()},context)
const root=await harness.root(context,{agent:{cwd:'.',instructions:'Offline fixture'}})
const task=await root.commit(tx=>createCompaction(tx,root.id,{reason:'threshold'}),context)
assert.equal((await harness.inspect(context)).scheduling,'paused')
await harness.close(context)
storage=await reopen()
let plan=await inspectPairedRecovery({...options,storage})
assert.deepEqual(plan.orphanCompactions,[task]);assert(!plan.verified)
const repaired=await abortOrphanCompactions({sdk,storage,context,plan,isCurrent:()=>true,reopen})
assert(repaired.repaired)
plan=await inspectPairedRecovery({...options,storage:repaired.storage})
assert(plan.verified);assert.equal(plan.activeTasks,0)
const final=await repaired.storage.task(task,context);assert.equal(final.state.outcome.status,'aborted')
await repaired.storage.close(context);db.close()
console.log('PASS native SDK orphan background compaction aborted while paused, encrypted journal reopened cleanly, no inference')
