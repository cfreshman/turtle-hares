import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {hibernateController} from '../control/hibernate-controller.mjs'
const root=mkdtempSync(join(tmpdir(),'th-local-latch-')),owner='synthetic',file=join(root,'hibernate-controller.json')
let mode={enabled:false,version:0,changedAt:null,hosts:[]},reports=[],calls=[],fail=false,releaseDrain
const api=async(route,data)=>{
 if(fail)throw Error('Offline')
 if(route==='hibernate-state')return {hibernate:structuredClone(mode)}
 if(route==='hibernate-report'){assert.equal(data.version,mode.version);reports.push(data);return {hibernate:mode}}
 throw Error('Unknown route')
}
const apply=async m=>{
 calls.push(m)
 if(m.enabled)await new Promise(resolve=>releaseDrain=resolve)
 return [{id:'pc',label:'PC',state:m.enabled?'hibernated':'active'}]
}
const make=()=>hibernateController({root,device:()=>owner,api,apply,reportMs:1})
let c=make()
try{
 assert(c.blocked());await c.tick();await delay(10);assert(!c.blocked())
 mode={enabled:true,version:1,changedAt:1,hosts:[]};await c.tick();await delay(5)
 assert(c.blocked());assert.equal(JSON.parse(readFileSync(file)).enabled,true)
 const old=calls.at(-1);assert(old.enabled)
 mode={enabled:false,version:2,changedAt:2,hosts:[]};await c.tick();assert(c.blocked());assert(old.signal.aborted);releaseDrain();await delay(10)
 assert(!reports.some(r=>r.version===1))
 await c.tick();await delay(10);assert(!c.blocked());assert.equal(reports.at(-1).version,2)
 mode={enabled:true,version:3,changedAt:3,hosts:[]};await c.tick();await delay(5);assert(c.blocked());c.close();releaseDrain();await delay(5)
 fail=true;c=make();assert(c.blocked());await c.tick();assert(c.blocked())
 fail=false;mode={enabled:false,version:4,changedAt:4,hosts:[]};await c.tick();await delay(10);assert(!c.blocked());assert.equal(JSON.parse(readFileSync(file)).version,4)
 console.log('PASS local durable latch, startup admission fence, exact version changes, mid-drain toggle aborts old callback and prevents stale ack, hibernated reboot offline holds, verified wake reopens.')
}finally{c.close();try{unlinkSync(file)}catch{};rmdirSync(root)}
