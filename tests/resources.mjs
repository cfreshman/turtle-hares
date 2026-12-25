import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {cpuMeter,resourceHistory,sendResourceReport,period} from '../control/resources.mjs'
import {identity,channel} from '../messages/public/keys.mjs'

let count=0
const meter=cpuMeter(()=>[{times:{idle:count*75,user:count*20,sys:count*5,nice:0,irq:0}}])
count++
assert.equal(meter(),25)
assert.equal(meter(),null)
count=0
assert.equal(meter(),null)
const file=join(mkdtempSync('work/usage-'),'usage.sqlite')
let at=1800000000000,cpu=10
const read=async()=>({cpu,ram:{used:8010,total:16000},gpu:null,private:'no',at})
const open=()=>resourceHistory(file,read,()=> 'Local engine idle',()=>at)
const history=open()
await history.sample()
cpu=20
await history.sample()
at+=period;cpu=40
await history.sample()
const r=await history.report()
assert.deepEqual(r.ranges[1].slice(-2),[[20,50,null,null],[40,50,null,null]])
assert.deepEqual(r.ranges[24].at(-1),[30,50,null,null])
assert(!('private' in r))
history.stop()
const restored=open()
assert.deepEqual((await restored.report()).ranges[1],r.ranges[1])
at+=period*3;cpu=90
await restored.sample()
assert.equal((await restored.report()).ranges[1].at(-2),null)
at+=7*86400000
await restored.sample()
const db=new DatabaseSync(file)
assert.equal(db.prepare('select count(*) as n from usage').get().n,1)
db.close()
const desk=await identity(),phone=await identity()
const pc=await channel(desk,phone.pk,'pc','test'),client=await channel(phone,desk.pk,'phone','test')
const request=await client.seal({kind:'pcUsageRequest',body:'PC usage'})
const {id}=await pc.open(request)
let connected=true,box
const network={latest:{at,state:'online'},intervalSeconds:15,ranges:{}}
const options={id,read:restored.report,readNetwork:async()=>network,keys:pc,connected:()=>connected,send:msg=>{box=msg}}
await sendResourceReport(options)
assert(!JSON.stringify(box).includes('Local engine'))
const decoded=await client.open(box)
assert.equal(decoded.reply,id);assert.equal(decoded.kind,'pcUsage')
assert.deepEqual(decoded.metrics.network,network)
assert.equal(decoded.metrics.ranges[168].length,120)
assert.equal(decoded.metrics.ranges[168].at(-1)[0],90)
box=null
await sendResourceReport({...options,read:async()=>{connected=false;return r}})
assert.equal(box,null)
restored.stop()
console.log('PASS CPU deltas, missing GPU, averages, gaps, local retention, restart, encrypted response and pairing change')
