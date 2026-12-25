import assert from 'node:assert/strict'
import {browserSpeech,pcSpeech} from '../messages/site/public/speech.mjs'
import {setTimeout as delay} from 'node:timers/promises'
let rec
class Recognizer{
  constructor(){rec=this}
  start(){}
  stop(){this.onend()}
  abort(){}
  text(value,final=false){this.onresult({results:[Object.assign([{transcript:value}],{isFinal:final})]})}
}
const delivered=[]
const make=()=>browserSpeech(Recognizer,{grace:60,finalDelay:15,deadline:320,phase:()=>{},publish:s=>{},finished:(s,err)=>delivered.push({s,err})})
let a=make();a.start();rec.text('please do');a.stop();await delay(20)
assert.equal(delivered.length,0)
rec.text('please do this');await delay(35);assert.equal(delivered.length,0)
rec.text('please do this tomorrow',true);await delay(24)
assert.equal(delivered[0].s,'please do this tomorrow');assert.equal(delivered.length,1)
a=make();a.start();rec.text('cancelled');a.cancel();await delay(80);assert.equal(delivered.length,1)
a=make();a.start();rec.text('automatic end');rec.onend();await delay(70);assert.equal(delivered[1].s,'automatic end')
console.log('PASS late interim and final updates after Stop, cancellation, and automatic end.')

const phases=[]
class AudioRecognizer extends Recognizer{onaudiostart=null}
const browser=browserSpeech(AudioRecognizer,{phase:p=>phases.push(p)})
browser.start();rec.onstart?.()
assert.deepEqual(phases,['Opening mic…'])
rec.onaudiostart();rec.onaudiostart();browser.cancel()
assert.deepEqual(phases,['Opening mic…','Listening…'])
let processor
const node={connect(){},disconnect(){}}
globalThis.window={AudioContext:class {
 state='running';sampleRate=16000
 resume(){return Promise.resolve()}
 close(){return Promise.resolve()}
 createMediaStreamSource(){return node}
 createGain(){return {...node,gain:{}}}
 createScriptProcessor(){return processor={...node}}
}}
Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getAudioTracks:()=>[{}],getTracks:()=>[]})}})
phases.length=0
const pc=pcSpeech({phase:p=>phases.push(p),finished:(_,e)=>assert.fail(e)})
await pc.start()
assert.deepEqual(phases,['Opening mic…'])
for(let i=0;i<2;i++)processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(128)}})
pc.cancel()
assert.deepEqual(phases,['Opening mic…','Listening · PC'])
console.log('PASS browser audio-start and PC first-frame readiness exactly once')
