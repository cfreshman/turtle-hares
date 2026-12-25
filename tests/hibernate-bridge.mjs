import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
globalThis.fetch=async()=>{throw Error('No network in fixture')}
const {createBridge}=await import('../bridge.mjs')
const {createDesk}=await import('../control/dispatch.mjs')
const root=mkdtempSync(join(tmpdir(),'th-hibernate-bridge-fixture-'))
let blocked=false,admission='active',receive,desk,launches=0,sent=[],assessEntered,assessRelease
const entered=new Promise(resolve=>assessEntered=resolve)
const assess=async()=>{assessEntered();return await new Promise(resolve=>assessRelease=resolve)}
const owner='fixture'
const mobile={connected:()=>true,owns:d=>d===owner,currentDevice:()=>owner,setReceiver:f=>receive=f,activity:async()=>{},send:async(m,k,d)=>{sent.push({m,k,d});return {id:randomUUID()}},recent:async()=>[]}
const execute=()=>{launches++;throw Error('Unexpected inference')};execute.ready=()=>false;
const model={id:'qwen4',name:'Qwen4',installed:true,windows:[8192]}
const enqueue=async()=>{launches++;throw Error('Unexpected dispatch')};enqueue.pool={primary:()=>randomUUID(),profiles:()=>[],registered:()=>false,coordinatorName:()=> 'Fixture coordinator'};enqueue.hasPreflight=false;
const bridge=createBridge({root,mobile,execute,models:()=>[model],notify:async()=>{},hibernateBlocked:()=>blocked,hibernateAdmission:()=>admission,makeDesk:args=>desk=createDesk({...args,handlerEnabled:true,assess,inventory:async()=>({computers:[]}),route:async()=>{launches++;throw Error('Unexpected route')},enqueue})})
const call=(op,args={})=>bridge({op,...args},new AbortController().signal)
const message=()=>({author:'you',id:randomUUID(),body:'Fixture safe request',to:'auto'})
try {
 const queued=await call('submit',{model:'qwen4',prompt:'Synthetic local task',title:'Fixture'})
 assert.equal(queued.status,'queued')
 blocked=true;admission='checking'
 const waiting=message();await assert.rejects(receive({message:waiting,device:owner}),/verified system mode/)
 admission='hibernating';await receive({message:waiting,device:owner});assert(sent.some(s=>s.m.reply===waiting.id&&/hibernating/i.test(s.m.body)))
 await assert.rejects(call('submit',{model:'qwen4',prompt:'Must not launch'}),/hibernating/i)
 assert.equal((await desk.wake())?.launched,false)
 await bridge.hibernateDrain({stillCurrent:()=>true})
 const paused=await call('read',{id:queued.id});assert.equal(paused.status,'paused')
 blocked=false;admission='active'
 assert.equal((await call('read',{id:queued.id})).status,'paused')
 assert.equal(launches,0)
 const racing={...message(),jev:true,body:'Please consider the synthetic fixture question.'}
 await receive({message:racing,device:owner,prior:[]})
 const reached=await Promise.race([entered.then(()=>true),delay(1500).then(()=>false)])
 assert(reached,'Expected synthetic Jev assessment before toggling')
 blocked=true;admission='hibernating';assessRelease({ok:false,reason:'unavailable'})
 await delay(20)
 assert.equal(launches,0,'A classification in flight must not launch after mode changes')
 blocked=false;admission='active'
 console.log('PASS actual staged bridge: unknown-mode deferral, explicit hibernated receipt, no local/route launch, queued task held across wake.')
}finally{}
