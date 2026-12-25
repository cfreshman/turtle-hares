import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {linkedProgress} from '../control/worker-progress.mjs'
let now=5000
const events=[]
const progress=linkedProgress({publish:async(...args)=>events.push(args),beat:25,clock:()=>now})
const observe=(name,ok=true)=>progress.observe({workerEvent:{name,path:'private-file.txt',ok,thought:'unpublished text'}})
observe('read_chat')
observe('list_workspace')
assert.equal(events.length,1)
progress.observe({workerUsage:{steps:3}})
now+=5000
observe('read_file')
assert.match(events.at(-1)[0],/Read 1 section in 1 file · Turn 3/)
const n=events.length
await sleep(60)
assert(events.length>n)
assert.deepEqual(events.at(-1),events[n-1])
now+=5000
observe('write_candidate',false)
assert.equal(events.at(-1)[0],events[n-1][0])
progress.close()
const stopped=events.length
progress.close()
observe('run_checks')
await sleep(55)
assert.equal(stopped,events.length)
assert.deepEqual(events.at(-1),['','idle'])
assert(!JSON.stringify(events).includes('private-file'))
assert(!JSON.stringify(events).includes('unpublished'))
console.log('PASS working heartbeat, observed actions only, no source text or paths, independent idle and timer cleanup')
