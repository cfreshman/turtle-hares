import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../bridge.mjs',import.meta.url),'utf8')
const start=source.indexOf('  function queueRecipient(j,target){')
const end=source.indexOf("    if(kind==='local'){",start)
assert(start>=0&&end>start)
const route=runInNewContext('('+source.slice(start,end)+'\n})',{randomUUID:()=> 'turn'})
const job={id:'job',phone:{device:'paired',message:'message',recent:[],jev:true},query:'Leaf. Can you hear me'}
const r=route(job,{kind:'pi',key:'pi/leaf-id',row:{name:'Leaf',model:'fixture',thinking:'medium'}})
assert.equal(r.phone.agentKey,'pi/leaf-id');assert.equal(r.phone.device,'paired');assert.equal(r.phone.message,'message')
assert.equal(r.desktop.worker.threadId,'leaf-id');assert.equal(r.desktop.apiAgent,true)
console.log('PASS auto-routed Pi job retains the selected agent key for native run admission')
