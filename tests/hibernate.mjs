import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {randomUUID} from 'node:crypto'
import {pcNemotron} from '../messages/pc-nemotron.mjs'
import {wakeController} from '../messages/wake-controller.mjs'
import {createDedicatedSpeech} from '../messages/dedicated-speech-client.mjs'
import {createSpeechRuntime} from '../messages/dedicated-speech-runtime.mjs'
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let starts=0,kills=0,exits=0
function makeDecoder(){
 starts++;const c=new EventEmitter();c.stdout=new PassThrough();c.stdin=new EventEmitter();c.exitCode=null;c.killed=false
 c.stdin.write=(raw,cb)=>{const m=JSON.parse(raw);let r
 if(m.action==='start')r={session:m.session,started:true}
 else if(m.action==='cancel')r={session:m.session,cancelled:true}
 else throw Error('Unexpected fixture decoder operation')
 queueMicrotask(()=>{c.stdout.write(JSON.stringify(r)+'\n');cb?.()});return true}
 c.kill=()=>{if(c.killed)return;c.killed=true;kills++;setTimeout(()=>{c.exitCode=0;exits++;c.emit('exit',0)},10)}
 queueMicrotask(()=>c.stdout.write('{"ready":true}\n'));return c
}
const service=pcNemotron({launch:makeDecoder})
await service.warm();assert.equal(starts,1)
const active=service.open(randomUUID());assert.deepEqual(await service.park(),{state:'busy'});assert.equal(kills,0);await active.cancel()
assert.deepEqual(await service.park(),{state:'unloaded'});assert.equal(exits,1);await assert.rejects(service.warm(),/hibernating/)
assert.throws(()=>service.open(),/hibernating/)
assert.deepEqual(await service.resume(),{state:'ready'});assert.equal(starts,2)
await service.park();assert.equal(exits,2)
let wc
const wake=wakeController({capture:()=>{wc=new EventEmitter();wc.stdout=new PassThrough();wc.exitCode=null;wc.kill=()=>{wc.killed=true;setTimeout(()=>{wc.exitCode=0;wc.emit('exit',0)},5)};return wc},recognize:async()=>{throw Error('no recording')},ttl:1000})
wake.control({lease:randomUUID(),enabled:true},{active:()=>true,send:()=>{}})
const emit=x=>wc.stdout.write(JSON.stringify(x)+'\n')
emit({kind:'ready'});const session=randomUUID();emit({kind:'wake',session});await delay(1)
assert.deepEqual(await wake.park(),{state:'busy'});emit({kind:'cancel',session});await delay(1)
assert.deepEqual(await wake.park(),{state:'unloaded'});assert.equal(wc.exitCode,0);assert.equal(wake.phase(),'off')
let child,runtime,parked=false,heat=0,cool=0,opens=0
const shared={warm:async()=>{assert(!parked);heat++;return true},park:async()=>{parked=true;cool++;return {state:'unloaded'}},resume:async()=>{parked=false;heat++;return {state:'ready'}},open(){opens++;throw Error('No actual decode needed')},close(){}}
const device=randomUUID()
const client=createDedicatedSpeech({root:'fixture',launch:()=>{
 child=new EventEmitter();child.connected=true
 runtime=createSpeechRuntime({loadIdentity:async()=>({}),createChannel:async()=>({open:async p=>p.msg,seal:async m=>({from:'pc',device,m})}),makeTransport:()=>async()=>({}),makeSocket:()=>({ready:()=>true,start(){},stop(){},request:async()=>{}}),service:shared,home:'https://fixture.invalid',emit:m=>child.emit('message',m)})
 child.send=(m,cb)=>{queueMicrotask(()=>{runtime.message(m);cb?.()});return true}
 child.disconnect=()=>{child.connected=false;runtime.close();child.emit('exit',0)}
 return child
}})
client.configure({code:device,pk:'fixture'});for(let i=0;i<20&&!client.status().modelWarm;i++)await delay(1)
assert.equal(heat,1);assert.deepEqual(await client.park(),{state:'unloaded'});await delay(1)
assert(client.status().parked&&!client.status().modelWarm);assert.equal(cool,1);assert.equal(client.openLocal(randomUUID()),null)
assert.deepEqual(await client.resume(),{state:'ready'});await delay(1);assert(!client.status().parked&&client.status().modelWarm);assert.equal(heat,2);assert.equal(opens,0);client.close()
console.log('PASS actual owned model/wake exit awaited; active stream park blocked, no warm/start while parked; dedicated socket kept and explicit resume re-arms only model; no capture or inference')
