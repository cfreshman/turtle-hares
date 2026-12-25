import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID as id} from 'node:crypto'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {channel,identity} from '../messages/public/keys.mjs'
import {digest} from '../messages/local-speech.mjs'
import {dreamState} from '../control/dream-state.mjs'
import {dreaming} from '../control/mac-dream.mjs'
import {fleet} from '../control/fleet.mjs'
import {canPaint,canSpeak,pictureKey,pictureModel,standby} from '../control/windows-standby.mjs'
import {agentRoster} from '../control/agent-panel.mjs'
import {agentMessages} from '../control/agent-messages.mjs'
import {relay} from './board-relay.mjs'
const live=process.argv.includes('--cpu')
const env=await relay()
const {client,pc,device,secret,mobile}=env
const bin=Buffer.alloc(2048,33);bin.write('RIFF');bin.write('WAVE',8)
const song={voice:'M3',parts:[{text:'In a blizzard, the brass section lent their scarves to the frozen tubas. The first warm note brought down the snow.',speed:1,pauseMs:0}]}
const plan={kind:'compose',title:'A warm note',idea:'The entire concert hall gives its scarves to the instruments.',scene:'A brass tuba in the snow wearing scarves under frozen chandeliers.',...song,music:'quiet'}
const speak=async p=>({status:'answered',computer:'Windows',audio:bin,clip:{name:'Supertonic 3',sha256:digest(bin),voice:p.voice,size:bin.length}})
const backup={ready:async()=>({writer:'qwen3.5:9b-q4_K_M',speech:true,image:true}),
 speech:speak,write:async({job,target})=>({job,worker:target,status:'answered',output:JSON.stringify(plan)}),
 paint:async()=>({bytes:bin,info:{model:pictureModel,sha256:digest(bin)}}),
 picture:async()=>({jpeg:bin,photo:{width:1024,height:1024}})}
const old={id:id(),chat:{link:'speech'},online:false,mode:'codex',computer:'macold',lastContact:Date.now()-80000,speech:'Supertonic 3',dreamTools:'voice'}
const broke={...old,id:id(),chat:{link:'art'},computer:'macbroke',renderer:'ming-image-0.2-design',dreamTools:'idea',speech:undefined}
for(const change of [{lastContact:0},{problem:'invalid'},{running:{id:id()}},{online:true},{dreaming:true},{mode:'check'},{rendering:{}}]){
 assert(!canSpeak({...old,...change}));assert(!canPaint({...broke,...change}))
}
assert(canSpeak(old)&&canPaint(broke))
try{
 const ticket=await issueInvite(secret,'macold')
 await mobile('board-invite',ticket.request)
 const login=await pair(ticket.code,client)
 const worker=await receiver(login,{mode:'codex',version:'2026.12.20.128',model:'test',chat:{link:id(),access:'full'}},{},
 {publicKey:pc.pk,client,interval:50,speechEngine:async()=>bin,direct:async()=>{throw Error('No paid calls')}})
 await worker.open()
 let pcVoices=0
 const test={...env,standby:{speech:async spec=>{pcVoices++;return live?standby.speech(spec):speak(spec)}}}
 const call=a=>fleet('worker_voice',{device,id:id(),job:id(),computer:'macold',waitSeconds:0,performance:song,...a},test)
 const age=()=>env.db.prepare('UPDATE stations SET seen=?').run(Date.now()-120000)
 age()
 const r=await call()
 assert.equal(r.computer,'Windows');assert.equal(r.clip.sha256,digest(r.audio));assert(r.audio.length>1000)
 await assert.rejects(call({device:'foreign'}))
 await assert.rejects(call({performance:{voice:'owner'}}))
 await assert.rejects(call({performance:{voice:'X1'}}))
 await worker.open()
 const current=await call()
 assert.equal(current.status,'offered')
 const {offer,now}=await worker.poll();await worker.handle(offer,now)
 assert.equal(pcVoices,1)
 console.log('PASS signed macold outage, stock voice, invalid profile and pairing refused, Mac recovered',r.audio.length)
}finally{await env.close()}
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE jobs(id TEXT,modified INTEGER,data TEXT); CREATE TABLE phone_receipts(device,message,job); CREATE TABLE outgoing(k TEXT PRIMARY KEY,device TEXT,id TEXT,seq INTEGER,at INTEGER)')
const hosts=[broke,old],inventory=async()=>({computers:hosts})
const roster=()=>agentRoster({db,device,models:()=>[],pool:{primary:()=>id(),profiles:()=>[]},inventory,backup})
assert((await roster()).some(m=>m.key===pictureKey&&!m.disabled))
assert((await roster()).some(m=>m.name===old.speech&&m.host==='PC'))
let assigned
const job={type:'agent',id:id(),phone:{device,message:id()},status:'agent_pending',query:'A watch',expectedModel:pictureModel,destination:pictureKey,link:broke.id,expires:Date.now()+90000}
db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(device,job.phone.message,job.id)
const queue=agentMessages({db,invoke:inventory,mobile:{owns:d=>d===device,activity:async()=>{},send:async (msg,key,d,bytes)=>{assigned={msg,bytes};return {stored:true,id:id()}}},read:()=>job,write:()=>{},backup})
await queue.run(job.id)
assert.equal(assigned.msg.agentKey,pictureKey);assert.equal(assigned.bytes,bin)
const savedId=job.phone.sent
delete job.phone.sent;job.status='agent_pending'
await agentMessages({db,read:()=>job,write:()=>{},mobile:{owns:()=>true,activity:async()=>{},outgoingReceipt:()=>({stored:true,id:savedId})},
 invoke:async()=>{throw Error('Unexpected retry after receipt')}}).run(job.id)
assert.equal(job.phone.sent,savedId);assert.equal(job.status,'answered')
const peer=await identity(),keys=await channel(pc,peer.pk,'pc',device)
const store=dreamState(db,()=>({device,keys}))
db.prepare('INSERT INTO dream_worker VALUES(1,?,NULL)').run(device)
const at=Date.now()
await store.save(device,{writer:'qwen3.5:9b-q4_K_M',pending:{job:id(),writer:'qwen3.5:9b-q4_K_M',turns:[{text:'The brass tuba was frozen under scarves at the concert.'}],fingerprint:id(),started:at,interruptions:0}})
let delivered=0
const tick=async phase=>{
 const clock=()=>at+5000
 await dreaming({dreams:store,currentDevice:()=>device,owns:d=>d===device,
   send:async m=>{delivered++;assert.equal(m.note.voiceComputer,'Windows');assert.equal(m.note.imageModel,pictureModel);return {stored:true,id:id(),seq:1,at}}},
   {call:async op=>{assert.equal(op,'computers');return inventory()},draw:async()=>{throw Error('Unexpected Ming request')},backup,clock,
   inspect:async b=>assert.equal(b,bin),compose:async(p,a,b)=>{assert.deepEqual(a,bin);assert.deepEqual(b,bin);return {attachment:bin,note:{engine:'THVN',projectBytes:2,sha256:digest(bin)}}}}).tick()
 const state=await store.load(device)
 assert.equal(state.phase,phase,JSON.stringify(state))
}
await tick('ready');await tick('illustrated')
const enc=db.prepare('SELECT payload FROM dream_windows_art').get()
assert(enc&&!Buffer.from(enc.payload).includes(bin))
await tick('delivered');await tick('delivered')
assert.equal(delivered,1);assert.equal(db.prepare('SELECT count(*) n FROM dream_windows_art').get().n,0)
for(const h of hosts)h.online=true
assert(!(await roster()).some(m=>m.key===pictureKey||m.name===old.speech&&m.host==='PC'))
db.close()
console.log('PASS PC fallback roster and picture delivery, encrypted Dreaming checkpoints, restart, cleanup, single delivery, primary restoration')
