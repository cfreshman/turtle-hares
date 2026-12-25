import assert from 'node:assert/strict'
import {shareRecordingWav} from '../messages/site/public/share-recording.mjs'
const rate=48000,raw=new Int16Array(rate).fill(1000)
raw[0]=32767
const prior=Buffer.from(raw.buffer).toString('hex')
const wave=shareRecordingWav(new Uint8Array(raw.buffer),rate),v=new DataView(wave.buffer)
assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),rate)
assert.equal(wave.length,44+rate*4)
assert.equal(Buffer.from(raw.buffer).toString('hex'),prior)
let peak=0
for(let i=44;i<wave.length;i+=4){const l=v.getInt16(i,true),r=v.getInt16(i+2,true);assert.equal(l,r);peak=Math.max(peak,Math.abs(l))}
assert(peak<=32767*.98)
assert(v.getInt16(wave.length-4,true)>20000)
const silent=shareRecordingWav(new Uint8Array(1000),rate);assert(silent.slice(44).every(v=>v===0))
console.log('PASS native-rate lossless stereo share copy, percentile gain, limiter, original unchanged')
