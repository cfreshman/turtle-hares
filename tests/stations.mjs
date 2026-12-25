// Two independent board credentials, a PC identity and an isolated Worker.
// No physical Mac, online model, command or production task is touched.
import assert from 'node:assert/strict'
import {relay} from './board-relay.mjs'
import {issueInvite,packRow,unpackRows,claimChange} from '../messages/public/board-data.mjs'
import {pair,connector} from '../messages/board-worker.mjs'
import {fleet} from '../control/fleet.mjs'
import {receiver,chooseRuntime,runLocal,codexOptions} from '../messages/station.mjs'
const localInfo={system:'macOS',os:'13.6',arch:'x64',ramGiB:16,codex:'0.177.0',local:[{model:'local-test:4b',runtime:'ollama',MiB:2850}]}
const runtime=chooseRuntime('local',null,localInfo)
assert.equal(runtime.model,'local-test:4b')
assert.throws(()=>chooseRuntime('local',null,{ramGiB:8,local:[]}),/No matching/)
assert.throws(()=>chooseRuntime('codex',undefined,{...localInfo,codex:null}),/CLI/)
const opts=codexOptions(chooseRuntime('codex-local','local-test:4b',localInfo))
assert(opts.includes('--oss')&&opts.includes('ollama')&&opts.includes('workspace-write'))
assert(!opts.includes('--disable')&&!opts.includes('--ignore-user-config'))
assert(!opts.some(x=>x.includes('danger')||x.includes('approve-for-me')))
assert.throws(()=>codexOptions({mode:'codex',model:'--untrusted'}))
let calls=0
const fake=async (url,req)=>{
 assert.equal(req.redirect,'error');calls++
 if(url==='http://127.0.0.1:11434/api/tags')return Response.json({models:[{name:'local-test:4b',size:2500000000}]})
 assert.equal(url,'http://127.0.0.1:11434/api/chat')
 const p=JSON.parse(req.body);assert.equal(p.model,'local-test:4b');assert.equal(p.messages.at(-1).content,'Count 2 and 3');assert.equal(p.tools,undefined)
 return Response.json({message:{content:'Five'}})
}
assert.equal(await runLocal(runtime,'Count 2 and 3',undefined,fake),'Five')
assert.equal(calls,2)
await assert.rejects(runLocal({...runtime,model:'unknown:cloud'},'No',undefined,fake))
assert.equal(calls,2)
console.log('PASS installed local model selection, fixed loopback target, provider boundaries and sandboxed Codex options')
const d1=process.argv.includes('--d1')
const env=await relay({d1}),{desk,mobile,secret,pc,client}=env
const send=(op,args={})=>fleet(op,args,env)
const getHosts=async()=>(await send('computers')).computers
const id=()=>crypto.randomUUID()
const make=async label=>{
 const invite=await issueInvite(secret,label)
 await mobile('board-invite',invite.request)
 return pair(invite.code,client)
}
const add=async title=>{
 const task={id:id(),kind:'card',title,notes:'A board edit alone must never run.',version:0,state:'todo'}
 await desk('board-write',await packRow(secret,task))
 return task.id
}
const read=async task=>(await unpackRows(secret,(await desk('board-read')).rows)).cards.find(c=>c.id===task)
try{
 const a=await make('Laptop A'),b=await make('Laptop B')
 const agent=env.post(a.token)
 const task=await add('Worker round trip')
 const order={computer:'Laptop A',id:id(),task,mode:'local',objective:'Count 2 and 3'}
 await assert.rejects(send('send_to_computer',order),/offline/)
 await assert.rejects(mobile('board-order',order),e=>e.status===403)
 await assert.rejects(agent('board-order',order),e=>e.status===403)
 let count=0
 const makeReceiver=(owner,generate)=>receiver(owner,runtime,localInfo,{publicKey:pc.pk,client,generate,interval:60})
 const worker=await makeReceiver(a,async(profile,body,signal)=>{
   count++;assert.equal(body,order.objective)
   assert.equal((await read(task)).state,'doing')
   assert.equal((await read(task)).claimedBy,'Laptop A')
   assert.equal((await send('computer_result',{id:order.id})).status,'running')
   return runLocal(profile,body,signal,fake)
 })
 const second=await makeReceiver(b,()=>assert.fail('Wrong destination'))
 await worker.open();await second.open()
 await assert.rejects((await makeReceiver(a)).open(),/receiver changed/)
 assert.equal((await worker.poll()).offer,null)
 const host=(await getHosts()).find(h=>h.id===a.id)
 assert(host.online);assert.equal(host.capabilities.codex,localInfo.codex);assert.equal(host.mode,'local')
 assert(!JSON.stringify(host).includes(a.token))
 await assert.rejects(send('send_to_computer',{...order,mode:'codex'}),/mode/)
 const offered=await send('send_to_computer',order)
 assert.equal(offered.status,'offered')
 assert.equal((await send('send_to_computer',order)).id,order.id)
 await assert.rejects(send('send_to_computer',{...order,id:id()}),/already handling/)
 await assert.rejects(send('send_to_computer',{...order,id:id(),computer:'Laptop B'}))
 assert.equal((await second.poll()).offer,null)
 const {offer,now}=await worker.poll()
 assert(!JSON.stringify(offer).includes(order.objective))
 await assert.rejects(agent('board-order-status',{id:order.id}),e=>e.status===403)
 await assert.rejects(connector(b,client).hold({id:task,key:id(),epoch:0,version:1,action:'claim'}),/conflict/)
 assert.equal((await worker.handle(offer,now)).state,'review')
 assert.equal(count,1)
 const result=await send('computer_result',{id:order.id})
 assert.equal(result.output,'Five');assert.equal(result.status,'review')
 assert.equal((await read(task)).state,'review');assert.equal((await read(task)).claimedBy,undefined)
 assert(!JSON.stringify((await desk('board-order-status',{id:order.id}))).includes('Five'))
 assert.equal((await worker.poll()).offer,null)
 await assert.rejects(worker.handle(offer,now).then(v=>{if(!v)throw Error('retired')}))
 assert.equal(count,1)
 console.log('PASS live receiver registration, desktop-only dispatch, encrypted targeted offer, atomic exclusive claim, one model call, encrypted result and review transition')
 const check={...order,task:await add('Capability test'),id:id(),kind:'check'}
 await send('send_to_computer',check)
 const probe=await worker.poll()
 await worker.handle(probe.offer,probe.now)
 assert.match((await send('computer_result',check)).output,/macOS.*13\.6.*Codex/)
 assert.equal(count,1)
 const stop={...order,id:id(),task:await add('Stop before claim')}
 await send('send_to_computer',stop)
 assert.equal((await send('cancel_computer_task',stop)).status,'cancelled')
 assert.equal((await worker.poll()).offer,null)
 const modified={...order,id:id(),task:await add('Changed before pickup')}
 await send('send_to_computer',modified)
 await desk('board-write',await packRow(secret,{...await read(modified.task),title:'New version'}))
 const stale=await worker.poll()
 await worker.handle(stale.offer,stale.now)
 assert.equal((await send('computer_result',modified)).status,'declined')
 assert.equal(count,1)
 await worker.close()
 assert.equal((await getHosts()).find(h=>h.id===a.id).online,false)
 const held=await makeReceiver(a,async(_profile,_body,signal)=>{
   await send('cancel_computer_task',cancel)
   return await new Promise((_,bad)=>signal.addEventListener('abort',()=>bad(Error('cancelled')),{once:true}))
 })
 const cancel={...order,id:id(),task:await add('Stop while running')}
 await held.open();await send('send_to_computer',cancel)
 const live=await held.poll()
 await held.handle(live.offer,live.now)
 assert.equal((await send('computer_result',cancel)).status,'cancelled')
 assert.equal((await read(cancel.task)).claimedBy,undefined)
 await held.close()
 const blocked=await makeReceiver(a,async()=>{
   const c=await read(release.task)
   await mobile('board-hold',await claimChange(secret,c,'release'))
   return 'Must not be published'
 })
 const release={...order,id:id(),task:await add('Release during run')}
 await blocked.open();await send('send_to_computer',release)
 const req=await blocked.poll()
 await assert.rejects(blocked.handle(req.offer,req.now),/claim/)
 await mobile('board-revoke',{id:a.id})
 await assert.rejects(blocked.poll(),/revoked/)
 assert.equal((await send('computer_result',release)).status,'cancelled')
 assert.equal((await getHosts()).some(c=>c.id===a.id),false)
 await second.close()
 console.log('PASS non-model check, cancellation before and during execution, changed task rejection, stale return blocked, device revocation with '+(d1?'Worker/D1':'SQLite'))
}finally{await env.close()}
