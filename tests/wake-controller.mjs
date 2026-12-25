import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {randomUUID} from 'node:crypto'
import {wakeController} from '../messages/wake-controller.mjs'
const sent=[],other=[]
let child,live=true,calls=0,spawned=0
const capture=()=>{
 spawned++;child=new EventEmitter();child.stdout=new PassThrough()
 child.kill=()=>{child.killed=true;child.emit('exit',0)}
 return child
}
const state=wakeController({capture,recognize:async (pcm,active)=>{
 calls++;assert.equal(pcm.length,7680);assert(active());return 'Leaf, mute Spotify'
},ttl:1000})
const lease=randomUUID(),session=randomUUID(),context={active:()=>live,send:value=>sent.push(value)}
const say=value=>child.stdout.write(JSON.stringify(value)+'\n')
const tick=()=>new Promise(resolve=>setTimeout(resolve,10))
state.control({lease,enabled:true},context)
say({kind:'ready'});await tick()
assert.equal(state.phase(),'ready')
state.control({lease:randomUUID(),enabled:true},{active:()=>true,send:v=>other.push(v)})
assert.equal(other[0].phase,'busy');assert.equal(spawned,1)
say({kind:'chunk',session,part:0,samples:Buffer.alloc(2560).toString('base64')})
await tick();assert.equal(calls,0)
say({kind:'wake',session})
for(let part=0;part<3;part++)say({kind:'chunk',session,part,samples:Buffer.alloc(2560).toString('base64')})
say({kind:'end',session,part:3,bytes:7680})
await tick()
assert.equal(calls,1)
assert.equal(sent.find(v=>v.kind==='wakeTranscript').body,'Leaf, mute Spotify')
assert.equal(sent.find(v=>v.kind==='wakeTranscript').request,session)
state.control({lease,enabled:false},context)
assert(child.killed);assert.equal(state.phase(),'off')
assert.equal(spawned,1)
console.log('Wake relay tests passed: owner lease, frame validation, one transcript, stop')
