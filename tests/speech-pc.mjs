import {pcSpeech} from '../messages/site/public/speech.mjs'
import {transcribe} from '../messages/speech.mjs'
import {parkSpeech} from '../messages/gpu-speech.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const wav=fs.readFileSync('work/phone-sample.wav')
const s=wav.subarray(wav.indexOf('data')+8)
const data=new Float32Array(s.length/2*3)
for(let i=0;i<s.length/2;i++)for(let j=0;j<3;j++)data[i*3+j]=s.readInt16LE(i*2)/32768
let Processor,node,shutdown=0
globalThis.AudioWorkletProcessor=class {constructor(){this.port={postMessage:v=>node.port.onmessage({data:v})}}}
globalThis.registerProcessor=(_,type)=>Processor=type
await import('../messages/site/public/pcm.js')
globalThis.AudioWorkletNode=class {
 constructor(){
   node=this
   this.handler=new Processor()
   this.port={postMessage:v=>this.handler.port.onmessage({data:v})}
 }
 connect(){}
 disconnect(){}
}
const AudioContext=class{
 sampleRate=48000
 state='running'
 audioWorklet={addModule:async()=>{}}
 resume(){return Promise.resolve()}
 createGain(){return {gain:{},connect(){}}}
 createMediaStreamSource(){return {connect(){}}}
 close(){this.state='closed';return Promise.resolve()}
}
globalThis.window={AudioContext,AudioWorkletNode}
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:async()=>({getAudioTracks:()=>[{}],getTracks:()=>[{stop(){shutdown++}}]})}}})
for(let n=0;n<3;n++){
 const state={levels:0,live:false,previewBytes:0,last:false}
 let end
 const done=new Promise(ok=>end=ok)
 const mic=pcSpeech({chunk:(bytes,tail)=>{state.previewBytes+=bytes.byteLength;state.last=tail},level:v=>{if(v>0)state.levels++},phase:v=>{if(v.startsWith('Listening'))state.live=true},
  finished:(s,issue)=>end({s,issue}),upload:async pcm=>{
   assert.equal(pcm.byteLength,s.length)
   if(n===0)return transcribe(pcm)
   return 'expected'
  }})
 await mic.start()
 for(let i=0;i<data.length;i+=128)node.handler.process([[data.subarray(i,i+128)]])
 mic.stop()
 const result=await done
 assert(!result.issue,result.issue)
 if(!n)assert.match(result.s,/lazy dog/i)
 assert(state.live)
 assert(state.last,'The last incomplete preview packet was dropped.')
 assert.equal(state.previewBytes,s.length)
}
await parkSpeech()
assert.equal(shutdown,3)
console.log('PASS three consecutive simulated 48 kHz microphone streams, waveform drain, PCM conversion, actual Whisper transcript and track cleanup.')
