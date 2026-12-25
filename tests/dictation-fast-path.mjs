import assert from 'node:assert/strict'
import {fastFinal,verifiedFinal} from '../messages/site/public/fast-final.mjs'
const packet={id:'recording',ended:true,missing:false,sequence:4}
const preview={kind:'preview',session:'recording',part:3,final:true,complete:true,bytes:10000,body:'the whole utterance'}
const row={from:'pc'}
const accepted=fastFinal(packet,preview,row)
assert.equal(verifiedFinal(accepted,10000).body,preview.body)
assert.equal(verifiedFinal(accepted,9998),null)
for(const value of [{...preview,complete:false},{...preview,part:2},{...preview,session:'other'},{...preview,body:''},{...preview,bytes:10}])assert.equal(fastFinal(packet,value,row),null)
assert.equal(fastFinal({...packet,missing:true},preview,row),null)
assert.equal(fastFinal({...packet,ended:false},preview,row),null)
assert.equal(fastFinal(packet,preview,{from:'phone'}),null)
console.log('PASS authenticated complete stream, byte count and fallback checks')
