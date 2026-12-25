import assert from 'node:assert/strict'
import {readChatDelta} from '../messages/chat-page.mjs'
const source=[{seq:10,id:'a',body:'first full body'},{seq:15,id:'b',body:'second'},{seq:20,id:'c',body:'third'}]
const readPage=async(after,limit)=>source.filter(row=>row.seq>after).slice(0,limit)
const a=await readChatDelta({afterSequence:0,limit:2,readPage})
assert.deepEqual(a.messages,source.slice(0,2))
assert.equal(a.nextAfterSequence,15);assert.equal(a.hasMore,true)
const b=await readChatDelta({afterSequence:a.nextAfterSequence,limit:2,readPage})
assert.deepEqual(b.messages,[source[2]])
assert.equal(b.nextAfterSequence,20);assert.equal(b.hasMore,false)
assert.deepEqual(await readChatDelta({afterSequence:20,limit:2,readPage}),{messages:[],nextAfterSequence:20,hasMore:false})
await assert.rejects(readChatDelta({afterSequence:0,limit:41,readPage}),/Invalid chat cursor/)
await assert.rejects(readChatDelta({afterSequence:0,before:'a',readPage}),/not both/)
await assert.rejects(readChatDelta({afterSequence:0,readPage:async()=>[source[1],source[0]]}),/sequence order/)
console.log('PASS bounded forward chat cursor across gaps, no skipped/duplicated messages')
