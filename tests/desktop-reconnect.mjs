import {resumeOnce} from '../control/native-chat.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {announceLink,registerLink,linkTag,desktopAddress} from '../control/desktop-link.mjs'
import {desktopQueue} from '../control/desktop.mjs'

const pipe=()=>String.raw`\\.\pipe\turtle-hares-test-${randomUUID()}`
const key=randomUUID(),newPipe=pipe(),original=desktopAddress()
let submissions=0,lastEnvelope
const hello=async (address,opts)=>{
  if(address.endsWith('/ping'))return Response.json({app:'orbit-local-v1',key,desktopTag:linkTag(key)})
  assert.equal(opts.headers['X-Orbit-Key'],key)
  assert(!opts.body.includes(newPipe)&&!opts.body.includes(key))
  const {packet}=JSON.parse(opts.body)
  lastEnvelope=packet;submissions++
  return Response.json(await registerLink(packet,key,async value=>({live:value===newPipe})))
}

{
 let connects=0,uses=0
 const transient=Object.assign(Error('thread/resume failed.'),{stage:'resume'})
 const connect=async use=>{if(!connects++)throw transient;return use({})}
 await resumeOnce(connect,()=>uses++)
 assert.equal(connects,2);assert.equal(uses,1)
 await assert.rejects(resumeOnce(connect,()=>{uses++;throw transient}),e=>e===transient)
 assert.equal(connects,3);assert.equal(uses,2)
 console.log('PASS one recovery before first send and no retries once the destination is in use')
}
assert.equal((await announceLink({pipe:'not-a-local-pipe',request:hello})).available,false)
assert.equal(submissions,0)
assert.equal((await announceLink({pipe:newPipe,request:hello})).changed,true)
assert(desktopAddress()===newPipe)
assert.equal((await announceLink({pipe:newPipe,request:hello})).changed,false)
assert.equal(submissions,1)
await assert.rejects(registerLink(lastEnvelope,'another-service',async()=>({live:true})),/invalid/)
await assert.rejects(registerLink(lastEnvelope,key,async()=>({live:true}),()=>Date.now()+90000),/invalid/)
await assert.rejects(announceLink({pipe:pipe(),request:hello}),/unavailable/)
assert(desktopAddress()===newPipe)
assert.notEqual(original,newPipe)
const nextPipe=pipe()
let probes=0
const warming=async(address,opts)=>{
 if(address.endsWith('/ping'))return Response.json({app:'orbit-local-v1',key,desktopTag:linkTag(key)})
 const {packet}=JSON.parse(opts.body)
 return Response.json(await registerLink(packet,key,async value=>({live:value===nextPipe&&++probes===2})))
}
assert((await announceLink({pipe:nextPipe,request:warming})).changed)
assert.equal(probes,2)
assert.equal(desktopAddress(),nextPipe)
console.log('PASS transient startup probe recovered without sending a wake')
console.log('PASS protected per-user refresh, same channel reuse, stale/replayed/foreign registrations refused without replacing the existing link')
if(process.argv.includes('--live')&&original){
  const register=async(address,opts)=>{
   if(address.endsWith('/ping'))return Response.json({app:'orbit-local-v1',key,desktopTag:linkTag(key)})
   const {packet}=JSON.parse(opts.body)
   return Response.json(await registerLink(packet,key,desktopQueue().diagnose))
  }
  const restored=await announceLink({pipe:original,request:register})
  assert.equal(restored.changed,true)
  assert((await desktopQueue().diagnose()).live)
  console.log('PASS the refreshed connection reaches the configured native chat without issuing a message')
}
