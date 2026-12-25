import assert from 'node:assert/strict'
import {nightlyDate,nightlyFunctional,functionalCases} from '../control/nightly-functional.mjs'
const date=(d,h,m=0)=>new Date(2026,11,d,h,m)
assert.equal(nightlyDate(date(23,3,59)),null)
assert.equal(nightlyDate(date(23,4)),'2026-12-23')
assert.equal(nightlyDate(date(23,5,59)),'2026-12-23')
assert.equal(nightlyDate(date(23,6)),null)
assert(functionalCases(process.cwd()).every(a=>a[0].endsWith('-browser.mjs')&&!a.includes('--live')))
let now=date(23,4),saved=null,admit=false,runs=0,interrupt=false
const store={read:()=>saved,write:report=>{saved=structuredClone(report)}}
const cases=()=>[['fixture-browser.mjs'],['fixture-browser.mjs','--variant']]
const job=nightlyFunctional({folder:'.',root:'.',clock:()=>now,store,cases,
 whenIdle:async fn=>{if(!admit)return false;const ctl=new AbortController();await fn(ctl.signal);return true},
 runCase:async()=>{runs++;return{status:interrupt?'interrupted':runs===2?'failed':'passed',durationMs:1}}})
assert.equal(await job.tick(),false);assert.equal(saved,null)
admit=true
await job.tick();assert.equal(runs,2);assert.equal(saved.state,'failed');assert.equal(saved.cases.length,2)
assert.equal(await job.tick(),false);assert.equal(runs,2)
now=date(24,4);interrupt=true;await job.tick();assert.equal(saved.state,'interrupted');assert.equal(runs,3)
assert.equal(await job.tick(),false)
now=date(25,13);assert.equal(await job.tick(),false)
job.stop();now=date(26,4);assert.equal(await job.tick(),false)
console.log('PASS local nightly window, busy deferral, one attempt per day, failure reporting and interrupted fixture')
