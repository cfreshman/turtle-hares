import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {createRainMediaLane} from '../hub/rain-media-lane.mjs'
const owner='fixture',token=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(token).digest('hex')
let mode={version:0,enabled:false},registry={owner,hash},events=[],reports=[]
const sock=()=>({readyState:1,close(){this.readyState=3}})
const old=sock(),rain=sock(),foreign=sock()
const lane=createRainMediaLane({paired:async()=>({role:'phone'}),currentOwner:async()=>owner,load:async()=>registry,save:async v=>registry=v,emit:(s,m)=>events.push({s,m}),hibernateMode:async o=>o===owner?mode:null,hibernateStatus:async(o,x)=>{if(o!==owner||x.version!==mode.version)return false;reports.push(x);return true}})
assert(await lane.fromRain(old,{type:'rainMediaAuth',token}));await delay(5)
assert(!events.some(x=>x.s===old&&x.m.type==='rainLifecycleDesired'));assert.equal(reports.at(-1).state,'unsupported')
assert(await lane.fromRain(rain,{type:'rainMediaAuth',token,hibernateLifecycle:true}));await delay(5)
assert.deepEqual(events.at(-1).m,{type:'rainLifecycleDesired',enabled:false,version:0})
assert.equal(await lane.fromRain(foreign,{type:'rainLifecycleState',component:'supertonic',version:0,state:'ready'}),false)
assert(await lane.fromRain(rain,{type:'rainLifecycleState',component:'supertonic',version:0,state:'ready'}))
mode={version:1,enabled:true};await lane.syncHibernate()
assert.deepEqual(events.at(-1).m,{type:'rainLifecycleDesired',enabled:true,version:1})
assert(await lane.fromRain(rain,{type:'rainLifecycleState',component:'supertonic',version:1,state:'unloaded'}));assert.equal(reports.at(-1).state,'unloaded')
mode={version:2,enabled:false};await lane.syncHibernate()
assert(await lane.fromRain(rain,{type:'rainLifecycleState',component:'supertonic',version:1,state:'unloaded'}));assert.equal(reports.at(-1).version,1)
assert(await lane.fromRain(rain,{type:'rainLifecycleState',component:'supertonic',version:2,state:'ready'}));assert.equal(reports.at(-1).version,2)
assert.equal(await lane.fromRain(rain,{type:'rainLifecycleState',component:'other',version:2,state:'ready'}),false)
console.log('PASS enrolled Rain capability only, backward-compatible old client, current socket/owner and exact component, stale generation ignored, typed desired and report.')
