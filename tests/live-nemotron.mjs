import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {liveSpeech} from '../messages/live.mjs'
const previews=[],streams=[]
const service={warm:async()=>true,close(){},open:id=>{
 let bytes=0,cancelled=false
 const s={id,push:async pcm=>{bytes+=pcm.length;return {text:'heard'}},finish:async n=>{assert.equal(bytes,n);assert(!cancelled);return 'complete transcript'},cancel:async()=>{cancelled=true}}
 streams.push(s);return s
}}
const live=liveSpeech(async m=>previews.push(m),{service})
const session=randomUUID(),samples=Buffer.alloc(4000).toString('base64url')
live.receive({kind:'mic',session,part:0,samples})
live.receive({kind:'mic',session,part:1,samples})
live.receive({kind:'mic',session,part:2,done:true})
assert.equal(await live.final(session,8000),'complete transcript')
await new Promise(resolve=>setTimeout(resolve,1))
assert(previews.some(p=>p.final&&p.complete===true&&p.bytes===8000&&p.part===2))
live.clear(session)
const gap=randomUUID();live.receive({kind:'mic',session:gap,part:0,samples})
live.receive({kind:'mic',session:gap,part:2,samples})
assert.equal(await live.final(gap,12000),null)
live.clear(gap)
const mismatch=randomUUID();live.receive({kind:'mic',session:mismatch,part:0,samples})
assert.equal(await live.final(mismatch,8000),null)
live.clear(mismatch);live.close()
console.log('Phone Nemotron stream final reuse and missing-frame fallback fixtures passed')
