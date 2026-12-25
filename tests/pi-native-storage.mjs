import assert from 'node:assert/strict'
import {channel,identity} from '../messages/public/keys.mjs'
import {sealPiTranscript,openPiTranscript} from '../messages/pi-native-storage.mjs'
const pc=await identity(),phone=await identity()
const keys=await channel(pc,phone.pk,'pc','fixture')
const small={kind:'piSession',body:'Native Pi conversation',entries:[{text:'small'}]}
const large={kind:'piSession',body:'Native Pi conversation',entries:[{text:'🪲'.repeat(30000)}]}
const conversation='fixture-profile'
const old=await keys.seal(small)
assert.deepEqual((await openPiTranscript(keys,old,conversation)).entries,small.entries)
await assert.rejects(keys.seal(large),/Message is too long/)
const encrypted=await sealPiTranscript(keys,large,conversation)
assert.equal(encrypted.kind,'piSessionChunks')
assert.deepEqual(await openPiTranscript(keys,encrypted,conversation),large)
await assert.rejects(openPiTranscript(keys,{...encrypted,chunks:[...encrypted.chunks].reverse()},conversation),/chunks do not match/)
await assert.rejects(openPiTranscript(keys,encrypted,'another-profile'),/chunks do not match/)
await assert.rejects(openPiTranscript(keys,{...encrypted,chunks:encrypted.chunks.slice(0,-1)},conversation),/chunks do not match/)
const other=await channel(pc,phone.pk,'pc','another-pairing')
await assert.rejects(openPiTranscript(other,encrypted,conversation))
console.log('PASS large encrypted local native transcript, legacy compatibility, ordering and pairing isolation')
