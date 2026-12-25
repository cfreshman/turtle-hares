import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {preview} from '../control/activity-preview.mjs'
import {wakeMessage} from '../control/desktop.mjs'
import {requestPriority} from '../control/request-guidance.mjs'
import {instructions} from '../capabilities.mjs'
import {guide} from '../control/route.mjs'
for(const role of ['worker','orchestrator'])assert(wakeMessage(randomUUID(),undefined,role).includes(requestPriority))
assert(guide.includes(requestPriority))
assert(instructions({},{name:'test'}).includes(requestPriority))
const test=async withdraw=>{
 let n=0
 const seen=[]
 const done=await preview({active:()=>n<withdraw,now:()=>n,pause:async ms=>{assert(ms>0);n+=ms},labels:['Luna Medium'],ms:185000,
  send:async(label,phase,text)=>{assert.match(label,/UI test/);assert(text.length<50);seen.push([n,phase])}})
 assert.equal(done,withdraw>185000)
 assert.equal(n,Math.min(withdraw,185000))
 assert.equal(seen.at(-1)[1],'idle')
 assert(seen.slice(0,-1).every(([t,p],i)=>p==='checking'&&t===i*20000))
}
await test(Infinity)
await test(42000)
console.log('PASS phone guidance, labeled duration, withdrawal and idle cleanup')
