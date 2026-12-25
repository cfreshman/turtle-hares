import assert from 'node:assert/strict'
import {deferBatch,idleDeadline,low,ready} from '../control/chat-headroom.mjs'
assert(deferBatch(false,low-1))
assert(!deferBatch(false,low))
assert(deferBatch(true,ready-1))
assert(!deferBatch(true,ready))
assert.equal(idleDeadline('qwen4',1048576,low-1),1000)
assert.equal(idleDeadline('qwen4',1048576,low),3600000)
assert.equal(idleDeadline('other',32768,low-1),300000)
console.log('PASS defer background work at low RAM, wait for recovery, preserve active turns and ordinary idle window')
