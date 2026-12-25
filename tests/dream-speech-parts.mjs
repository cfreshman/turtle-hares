import assert from 'node:assert/strict'
import {performanceSpec} from '../messages/local-speech.mjs'
import {speechPartsForDream} from '../control/mac-dream.mjs'
const voice='M2'
for(const n of [359,360,361,795,998,1000]){
 const text='The light draws a line along the nearest chair. '.repeat(25).slice(0,n).trim()
 const spec={voice,parts:[{text,speed:.95,pauseMs:400}]}
 const before=structuredClone(spec)
 const audio=performanceSpec(speechPartsForDream(spec))
 assert.equal(audio.parts.map(p=>p.text).join(' '),text)
 assert(audio.parts.every(p=>p.text.length<=360&&p.speed===.95))
 assert.equal(audio.parts.at(-1).pauseMs,400)
 assert.deepEqual(before,spec)
 if(n<=360)assert.deepEqual(audio,spec)
}
const wide='x'.repeat(359)+'🌞'+'z'.repeat(24)
const parts=speechPartsForDream({voice,parts:[{text:wide,pauseMs:150,speed:1}]})
assert.equal(parts.parts.map(t=>t.text).join(''),wide)
assert(parts.parts.every(t=>t.text.isWellFormed()))
console.log('PASS preserved script, timing and Unicode across 360-character speech boundaries including 795 characters')
