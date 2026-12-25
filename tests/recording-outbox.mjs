import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(new URL('../work/pwa-test/package.json',import.meta.url))
globalThis.indexedDB=require('fake-indexeddb').indexedDB
const {get,put,commitSentRecording,removeRecordingUpload}=await import('../messages/site/public/store.mjs')
const item={owner:'owner-a',envelope:{id:'message-a'},parts:[{id:'clip-a',box:new Uint8Array([1,2,3])}]}
const other={owner:'owner-b',envelope:{id:'message-b'},parts:[{id:'clip-b',box:new Uint8Array([4,5])}]}
await put('out',[item,other])
await commitSentRecording([other],item)
assert.deepEqual(await get('out'),[other])
assert.deepEqual(await get('recordingOut'),[item])
// Replaying a send acknowledgement is idempotent.
await commitSentRecording([other],item)
assert.deepEqual(await get('recordingOut'),[item])
await commitSentRecording([],other)
assert.deepEqual(await get('out'),[])
await removeRecordingUpload('owner-b','message-a')
assert.deepEqual(await get('recordingOut'),[item,other])
await removeRecordingUpload('owner-a','message-a')
assert.deepEqual(await get('recordingOut'),[other])
console.log('PASS text acknowledgement durably transfers encrypted audio to independent retry queue; duplicate and device isolation')
