import assert from 'node:assert/strict'
import {checkSignOff} from '../messages/speech.mjs'
const pcm=Buffer.alloc(32*32000)
const spoken='Please let us know when you arrive.'
const long=spoken+' Thank you.'
const checks=[]
assert.equal(await checkSignOff(pcm,long,async data=>{
 checks.push(data.length/32000)
 return 'know when you arrive.'
}),spoken)
assert.deepEqual(checks,[6,11])
const once=[spoken,long]
assert.equal(await checkSignOff(pcm,long,async()=>once.shift()),long)
assert.equal(await checkSignOff(pcm,long,async()=>{throw Error('busy')}),long)
assert.equal(await checkSignOff(pcm,long,async()=>'I heard something else.'),long)
for(const message of ['Thank you.', 'I wanted to say thank you.', 'Thank you. Thank you.', spoken, 'We heard you say thank you. Thank you.']){
 assert.equal(await checkSignOff(pcm,message,async()=>assert.fail('No isolated suffix to check')),message)
}
assert.equal(await checkSignOff(pcm.subarray(0,32000),long,async()=>spoken),long)
console.log('PASS final sentence rechecked on two context windows, genuine sign-offs, mentions, repetition, short audio and inconclusive results preserved')
