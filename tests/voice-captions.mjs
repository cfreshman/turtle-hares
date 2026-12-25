import assert from 'node:assert/strict'
import {leadCaptions,phraseCues,refineWordTimes,selectSpeechReadback,speechPauses,voiceFrameRate} from '../voice-notes/captions.mjs'
import {activeCue} from '../voice-notes/paint.mjs'

const script='Intro line. Yeah, I can hear it. Say it, say it again. Try saying it together.'
const original=[{text:script,start:0,end:7}]
const timed=['Yeah','I','can','hear','it','Say','it','say','it','again','Try','saying','it','together']
  .map((text,i)=>({text,start:.09+i*.47,end:.37+i*.47}))
const cues=phraseCues(original,timed)
assert.equal(cues.map(cue=>cue.text).join(' '),script)
assert.equal(activeCue(cues,.2)?.text,'Intro line. Yeah, I can hear it.')
assert.equal(activeCue(cues,3)?.text,'Say it, say it again.')
assert.equal(activeCue(cues,5.8)?.text,'Try saying it together.')
for(const [i,cue] of cues.entries()){
 assert(cue.start>=(cues[i-1]?.end??0)&&cue.end<=original[0].end&&cue.end>cue.start)
 assert(cue.end-cue.start<3)
}
assert.deepEqual(original,[{text:script,start:0,end:7}])
assert.throws(()=>phraseCues(original,timed.slice(0,2)),/Could not align/)
console.log('PASS short audio-timed phrases, ordered repetitions, original script and early playback')

const reading=text=>text.split(' ').map((text,i)=>({text,start:.1+i*.26,end:.3+i*.26}))
const intended='There are some high jinks, baby. Help me, help me. That is what happened.'
const complete=reading('There are some hijinks baby Help me help me That is what happened')
const variant=reading('There are some high jinks maybe Help me help me That is what happened')
assert.equal(selectSpeechReadback(intended,[variant,complete]),complete)
const aligned=phraseCues([{text:intended,start:0,end:4}],complete,{retime:true})
assert.equal(aligned.map(cue=>cue.text).join(' '),intended)
assert.throws(()=>selectSpeechReadback(intended,[reading('There are some hijinks baby Help help me That is what happened'),
 reading('There are some high jinks baby Help help me That is what happened')]),/Both local speech checks missed me/)
assert.throws(()=>selectSpeechReadback(intended,[reading('There are some high jinks baby Help me help me'),
 reading('There are some hijinks baby Help me help me')]),/Both local speech checks missed That is what happened/)
console.log('PASS readback accepts spelling variants, keeps repeats and blocks corroborated omissions')

const close=[
 {text:'The whole first phrase.',start:.068,end:.52},
 {text:'Then the second.',start:.59,end:.81},
 {text:'And the third.',start:.92,end:1.28}
]
const {cues:led,preRollMs}=leadCaptions(close,1.4,{fresh:true})
assert.equal(preRollMs,2)
assert.equal(activeCue(led,0)?.text,close[0].text)
for(const [i,cue] of led.entries()){
 assert.equal(cue.text,close[i].text)
 const lead=close[i].start+preRollMs/1000-cue.start
 assert(lead>=.07-1e-8&&lead<.07+1/voiceFrameRate)
 assert(cue.start>=(led[i-1]?.end??0)&&cue.end>cue.start)
 assert.equal(activeCue(led,Math.round(cue.start*voiceFrameRate)/voiceFrameRate)?.text,cue.text)
}
assert(led[0].end<close[0].end+preRollMs/1000)
assert.equal(leadCaptions(close,1.4).preRollMs,0)
const later=leadCaptions([{text:'Already enough space.',start:.32,end:.9}],1,{fresh:true})
assert.equal(later.preRollMs,0)
assert.equal(activeCue(later.cues,0),null)
assert.equal(later.cues[0].start,7/30)
const dry=leadCaptions([{text:'Already enough dry silence.',start:0,end:.9}],1,{fresh:true,leadingSilence:.32})
assert.equal(dry.preRollMs,0)
assert.equal(dry.cues[0].start,later.cues[0].start)
console.log('PASS later first cue, minimum fresh pre-roll and two to three frames of lead across close phrases')

const wave=Array.from({length:1400},(_,i)=>i>=840&&i<1014||i>=1150&&i<1290?180:8)
const earlyAnchor=[
 {text:'Including',start:8.4,end:8.9,anchor:8.56,lastAnchor:8.56},
 {text:'your',start:8.9,end:9.1,anchor:9,lastAnchor:9},
 {text:'sockets.',start:9.1,end:9.97,anchor:10.07,lastAnchor:10.07},
 {text:'Try',start:9.97,end:11.75,anchor:11.65,lastAnchor:11.65},
 {text:'it',start:11.75,end:12,anchor:11.93,lastAnchor:11.93},
 {text:'again.',start:12,end:12.9,anchor:12.22,lastAnchor:12.22}
]
const transcript='Including your sockets. Try it again.'
const before=leadCaptions(phraseCues([{text:transcript,start:0,end:14}],earlyAnchor,{retime:true}),14).cues
const corrected=refineWordTimes(earlyAnchor,speechPauses(wave,14),14)
const after=leadCaptions(phraseCues([{text:transcript,start:0,end:14}],corrected,{retime:true}),14).cues
assert.equal(activeCue(before,10)?.text,'Try it again.')
assert.equal(activeCue(after,10.13)?.text,'Including your sockets.')
assert.equal(activeCue(after,10.8),null)
assert.equal(corrected[3].start,11.5)
assert.equal(after[1].start,11.4)
assert.equal(activeCue(after,11.5)?.text,'Try it again.')
assert.equal(after.map(cue=>cue.text).join(' '),transcript)
console.log('PASS dry pause keeps the previous phrase through its end and corrects a 1.5-second early word anchor')

const numbered='Build one three two is live. The ink stays inside the rounded corners.'
const readAsNumber=reading('Build 132 is live. The ink stays inside the rounded corners.')
assert.equal(selectSpeechReadback(numbered,[readAsNumber]),readAsNumber)
const digitCues=phraseCues([{text:numbered,start:0,end:6}],readAsNumber,{retime:true})
assert.equal(digitCues.map(c=>c.text).join(' '),numbered)
for(const wrong of ['13','123','a',''])assert.throws(()=>selectSpeechReadback(numbered,[reading('Build '+wrong+' is live. The ink stays inside the rounded corners.')]),/verify/)
console.log('PASS spoken build number matches only the exact digit sequence and keeps all original captions')
