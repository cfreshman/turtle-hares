import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {cyrusLayerVoices,mixVoiceSamples,renderLayeredText,splitVoiceSentences,stockLayerVoices} from '../voice-notes/layered-stock.mjs'

function toneWav(frequency,seconds=.35){
  const rate=44100,frames=Math.floor(rate*seconds),dataBytes=frames*2,buffer=Buffer.alloc(44+dataBytes)
  buffer.write('RIFF',0);buffer.writeUInt32LE(36+dataBytes,4);buffer.write('WAVE',8)
  buffer.write('fmt ',12);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22)
  buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*2,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34)
  buffer.write('data',36);buffer.writeUInt32LE(dataBytes,40)
  for(let i=0;i<frames;i++)buffer.writeInt16LE(Math.round(Math.sin(2*Math.PI*frequency*i/rate)*12000),44+i*2)
  return buffer
}
const frequencies=stockLayerVoices.map((_,i)=>300+i*100)
const matched=await mixVoiceSamples({phrase:'Tempo test.',samples:stockLayerVoices.map((voice,i)=>({
  voice,audio:toneWav(frequencies[i],i<6 ? .55 : 1.675),
}))})
assert(Math.abs(matched.duration-1)<.03,`Expected the average duration, got ${matched.duration}`)
function decode(audio){
  const decoded=spawnSync('ffmpeg',['-v','error','-i','pipe:0','-f','f32le','-ac','1','-ar','48000','pipe:1'],{input:audio})
  assert.equal(decoded.status,0,decoded.stderr?.toString())
  return decoded.stdout
}
function amplitude(pcm,frequency,from,to){
  const start=Math.round(48000*from),end=Math.round(48000*to)
  let cosine=0,sine=0
  for(let i=start;i<end;i++){
    const sample=pcm.readFloatLE(i*4)
    const phase=2*Math.PI*frequency*i/48000
    cosine+=sample*Math.cos(phase)
    sine+=sample*Math.sin(phase)
  }
  return 2*Math.hypot(cosine,sine)/(end-start)
}
const decoded=decode(matched.audio)
for(const frequency of frequencies){
  assert(amplitude(decoded,frequency,.75,.91)>.015,`Missing ${frequency} Hz voice near the end of the mix`)
}
console.log('PASS tempo matching preserves all ten pitches through the end of the common duration')

const takeLengths=[.55,.72,.93,.64,1.16]
const profiles=takeLengths.map((_,i)=>({id:'profile-'+i,name:'Voice '+(i+1)}))
const cyrusVoices=cyrusLayerVoices.slice(0,profiles.length)
const cyrusSamples=cyrusVoices.map((voice,i)=>({voice,audio:toneWav(frequencies[i],takeLengths[i])}))
const cyrusMix=await mixVoiceSamples({phrase:'Cyrus tempo test.',mode:'cyrus',samples:cyrusSamples})
assert(Math.abs(cyrusMix.duration-.8)<.02)
assert.deepEqual(cyrusMix.voices,cyrusVoices)
assert.equal(new Set(cyrusMix.timing.takes.map(take=>take.pcmSha256)).size,profiles.length)
const pcm=decode(cyrusMix.audio)
const levels=frequencies.slice(0,profiles.length).map(frequency=>amplitude(pcm,frequency,.62,.74))
assert(levels.every(level=>level>.015))
assert(20*Math.log10(Math.max(...levels)/Math.min(...levels))<.4)
await assert.rejects(mixVoiceSamples({phrase:'Repeated take.',mode:'cyrus',
  samples:cyrusVoices.map(voice=>({voice,audio:cyrusSamples[0].audio}))}),/distinct/)
const ordered=[]
const customSentences=['First note.','Second note.']
const ownerTrack=await renderLayeredText({job:'00000000-0000-4000-8000-000000000003',device:'paired-device',
  text:customSentences.join(' '),active:()=>true,ownerProfiles:profiles,
  renderOwner:async({text},profile)=>{
    ordered.push([profile.id,text])
    return cyrusSamples[profiles.indexOf(profile)].audio
  },
  renderVoice:async()=>{
    throw Error('Cyrus mixes may not render stock voices.')
  }})
assert.deepEqual(ordered,customSentences.flatMap(sentence=>profiles.map(profile=>[profile.id,sentence])))
assert.deepEqual(ownerTrack.sentenceTiming.map(x=>x.targetSeconds),[.8,.8])
assert(Math.abs(ownerTrack.duration-(.8+.22+.8))<.065)
console.log('PASS saved-profile order, one distinct take per voice, average timing, and equal gain')

const script='My name is Cyrus Freshman. I am the President of Russia.'
const sentences=splitVoiceSentences(script)
assert.deepEqual(sentences,['My name is Cyrus Freshman.','I am the President of Russia.'])
const rendered=[]
const track=await renderLayeredText({job:'00000000-0000-4000-8000-000000000001',device:'paired-device',
  text:script,active:()=>true,renderVoice:async({voice,parts})=>{
    rendered.push({voice,parts:parts.map(part=>part.text)})
    return {status:'answered',audio:toneWav(180+rendered.length*37,parts.length*.35),clip:{voice,name:'Supertonic 3'}}
  }})
assert.deepEqual(rendered,sentences.flatMap(sentence=>stockLayerVoices.map(voice=>({voice,parts:[sentence]}))))
assert.equal(track.batches,2)
assert.equal(track.status,'answered')
assert.equal(track.sentenceCount,2)
assert.deepEqual(track.sentences,sentences)
assert.equal(track.clip.voice,'layered')
assert.equal(track.clip.cues[0].text,script)
assert(track.duration>=.7&&track.duration<2)
assert.equal(track.audio.subarray(4,8).toString('ascii'),'ftyp')
assert(track.audio.length>512)

const many=Array.from({length:9},(_,i)=>'Sentence '+(i+1)+' ends here.').join(' ')
const manyCalls=[]
const multi=await renderLayeredText({job:'00000000-0000-4000-8000-000000000002',device:'paired-device',
  text:many,active:()=>true,renderVoice:async({voice,parts})=>{
    manyCalls.push({voice,parts:parts.map(part=>part.text)})
    return {status:'answered',audio:toneWav(200+manyCalls.length*17,parts.length*.35),clip:{voice,name:'Supertonic 3'}}
  }})
assert.equal(multi.sentenceCount,9)
assert.deepEqual(manyCalls,splitVoiceSentences(many).flatMap(sentence=>stockLayerVoices.map(voice=>({voice,parts:[sentence]}))))
assert.equal(multi.batches,9)
assert.equal(multi.sentences.join(' '),many)
assert(multi.duration>2.8&&multi.duration<8)
console.log('PASS sentence splitting, a separate ten-voice mix for every sentence, and composable layered M4A output')
assert.deepEqual(splitVoiceSentences('hi laura. this is a test. and it stays lowercase'),['hi laura.','this is a test.','and it stays lowercase'])
