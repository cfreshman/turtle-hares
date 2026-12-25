import assert from 'node:assert/strict'
import {networkSummary} from '../control/network-summary.mjs'
const now=Date.UTC(2026,11,24,2,0,0),sample=15000
const rows=[
 {at:now-120000,state:'online',private:'must not appear'},
 {at:now-105000,state:'internet-unreachable'},
 {at:now-90000,state:'router-and-internet-unreachable'},
 {at:now-75000,state:'turtle-hares-probe-failed'},
 {at:now-15000,state:'internet-unreachable-router-unmeasured'},
 {at:now,state:'independent-probe-failed'},
 {at:now-200000000,state:'online'},
 {at:now+1000,state:'online'},
 {at:now,state:'invalid'}
]
const dates=[]
const summary=await networkSummary(now,async date=>{
 dates.push(date)
 if(date!=='2026-12-24'&&date!=='2026-12-21')return ''
 return rows.filter(r=>new Date(r.at).toISOString().slice(0,10)===date).map(r=>JSON.stringify(r)).join('\n')+'\n{broken'
})
assert(dates.length<=8)
assert.equal(summary.latest.state,'independent-probe-failed')
assert(!JSON.stringify(summary).includes('private'))
const totals=r=>r.bins.reduce((a,b)=>a.map((x,i)=>x+b[i]),[0,0,0])
assert.deepEqual(totals(summary.ranges[24]),[6,3,1])
assert.equal(summary.ranges[24].outages,2)
assert.deepEqual(totals(summary.ranges[168]),[7,3,1])
assert.equal(summary.ranges[24].bins.length,96)
assert.equal(summary.ranges[168].bins.length,168)
assert.equal(await networkSummary(now,async()=>''),null)
assert.equal(await networkSummary(now,async()=>{throw Error('missing')}),null)
console.log('PASS actual sampled uptime, outage groups, missing data, date window and sanitized summaries')
