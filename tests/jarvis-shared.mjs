import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {createSpeechRuntime} from '../messages/dedicated-speech-runtime.mjs'
import {createDedicatedSpeech} from '../messages/dedicated-speech-client.mjs'
import {wakeController} from '../messages/wake-controller.mjs'
const device=randomUUID(),phone=randomUUID(),jarvis=randomUUID()
const active=new Set(),per=new Map(),posts=[],ipc=[],jarvisMetrics=[]
let warm=0,launches=0,maxConcurrent=0
const service={warm:async()=>{warm++;return true},close(){active.clear()},open:id=>{
 assert(!active.has(id));active.add(id);maxConcurrent=Math.max(maxConcurrent,active.size);assert(active.size<=2)
 let bytes=0,cancelled=false
 const stat={pushes:0,bytes:0};per.set(id,stat)
 return {push:async pcm=>{assert(!cancelled);stat.pushes++;bytes+=pcm.length;stat.bytes=bytes;await new Promise(r=>setTimeout(r,2));return {text:'fixture partial'}},
 finish:async(n,report)=>{assert.equal(n,bytes);assert(!cancelled);active.delete(id);report({queueMs:0,decoderMs:2});return id===phone?'Phone fixture':'Jarvis fixture'},
 cancel:async()=>{cancelled=true;active.delete(id)}}
}}
let runtime,child
const launch=()=>{launches++;child=new EventEmitter();child.connected=true;child.disconnect=()=>{child.connected=false;runtime.close();child.emit('exit',0)}
 runtime=createSpeechRuntime({
  loadIdentity:async()=>({token:'synthetic'}),createChannel:async()=>({open:async p=>p.msg,seal:async m=>({from:'pc',device,body:m})}),
  makeTransport:()=>async()=>({}),makeSocket:()=>({ready:()=>true,start(){},stop(){},request:async(name,env)=>{posts.push(env.body)}}),
  service,home:'https://fixture.invalid',emit:m=>child.emit('message',m)
 })
 child.send=(m,cb)=>{ipc.push({type:m.type,session:m.session,part:m.part});queueMicrotask(()=>{runtime.message(m);cb?.()});return true}
 return child
}
const client=createDedicatedSpeech({root:'fixture',launch,onJarvis:m=>jarvisMetrics.push(m)})
client.configure({code:device,pk:'fixture'})
const delay=ms=>new Promise(r=>setTimeout(r,ms))
for(let i=0;i<20&&!client.status().modelWarm;i++)await delay(1)
assert(client.status().configured&&client.status().modelWarm);assert.equal(warm,1)
let seq=1;const packet=(session,part,samples,done=false)=>{const id=randomUUID();return {from:'phone',device,seq:seq++,id,box:'fixture',msg:{kind:'mic',id,session,part,...(done?{done:true}:{samples})}}}
const frame=Buffer.alloc(10240).toString('base64url')
client.receivePacket(packet(phone,0,frame));await delay(5)
let wakeChild,fallback=0
const sent=[];const lease=randomUUID()
const wake=wakeController({capture:()=>{wakeChild=new EventEmitter();wakeChild.stdout=new PassThrough();wakeChild.kill=()=>{wakeChild.killed=true;wakeChild.emit('exit',0)};return wakeChild},stream:s=>client.openLocal(s),recognize:async()=>{fallback++;throw Error('No fallback expected')},ttl:1000})
wake.control({lease,enabled:true},{active:()=>true,send:m=>sent.push(m)})
const emit=m=>wakeChild.stdout.write(JSON.stringify(m)+'\n')
emit({kind:'ready'});emit({kind:'wake',session:jarvis})
const small=Buffer.alloc(2560).toString('base64')
for(let part=0;part<7;part++)emit({kind:'chunk',session:jarvis,part,samples:small})
await delay(5)
assert.equal(ipc.filter(x=>x.type==='localFrame').length,1,'partial batch must wait while recording')
client.receivePacket(packet(phone,1,frame));client.receivePacket(packet(phone,2,null,true))
const stop=performance.now();emit({kind:'end',session:jarvis,part:7,bytes:17920})
await delay(10) // durable phone final is later than authenticated packet ingress
const phoneText=await client.final(phone,20480)
for(let i=0;i<100&&!sent.some(x=>x.kind==='wakeTranscript');i++)await delay(2)
assert.equal(phoneText,'Phone fixture')
assert.equal(sent.find(x=>x.kind==='wakeTranscript')?.body,'Jarvis fixture')
assert.equal(fallback,0);assert.equal(launches,1);assert.equal(maxConcurrent,2)
assert.equal(per.get(jarvis).bytes,17920);assert.equal(per.get(phone).bytes,20480)
assert.deepEqual(ipc.filter(x=>x.type==='localFrame').map(x=>x.part),[0,1])
assert(ipc.some(x=>x.type==='localFinish'&&x.part===2))
assert(posts.length>0);assert(posts.every(m=>m.session===phone),'local speech must never enter phone preview relay')
assert.equal(jarvisMetrics.length,1);assert(jarvisMetrics[0].metrics.complete);assert(jarvisMetrics[0].metrics.stopToFinalMs>=0)
const cancelId=randomUUID(),cancelled=client.openLocal(cancelId)
await cancelled.push(Buffer.alloc(2560));await cancelled.cancel()
assert(!ipc.some(x=>x.type==='localFrame'&&x.session===cancelId),'cancel before flush must drop local buffer, never relay')
console.log(JSON.stringify({pass:true,warm,launches,maxConcurrent,localBytes:per.get(jarvis).bytes,phoneBytes:per.get(phone).bytes,localFrames:ipc.filter(x=>x.type==='localFrame').length,localRelayPosts:0,fallback,fixtureStopToVisibleMs:Math.round(performance.now()-stop),localStopToFinalMs:jarvisMetrics[0].metrics.stopToFinalMs}))
wake.stop();client.close()

