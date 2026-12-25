import assert from 'node:assert/strict'
import {startWorkerRun,recordWorkerUsage,showWorkerUsage} from '../control/worker-usage.mjs'
const job={body:{toolWorker:true},status:'running'}
recordWorkerUsage(job,{workerUsage:{tokens:18,inputTokens:611,steps:1,seconds:3}})
assert.equal(showWorkerUsage(job).localUsage.input,611)
startWorkerRun(job)
assert.equal(showWorkerUsage(job).localUsage,undefined)
assert.deepEqual(showWorkerUsage(job).earlierLocalUsage,{attempts:1,input:611,output:18,turns:1,seconds:3,partial:true})
recordWorkerUsage(job,{done:true,tokens:12,inputTokens:300,seconds:1,steps:1})
assert.equal(showWorkerUsage(job).localUsage.output,12)
job.stats={done:true}
startWorkerRun(job)
assert.equal(showWorkerUsage(job).earlierLocalUsage.output,30)
recordWorkerUsage(job,{workerUsage:{steps:1,seconds:1}})
assert.equal(showWorkerUsage(job).localUsage.output,undefined)
startWorkerRun(job)
assert.equal(showWorkerUsage(job).earlierLocalUsage.output,undefined)
assert.equal(showWorkerUsage(job).earlierLocalUsage.attempts,3)
console.log('PASS separate active and earlier attempts, partial work and unreported counters')
