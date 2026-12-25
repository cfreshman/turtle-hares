import {runIsolated} from '../sandbox.mjs'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {toPCM} from '../messages/site/public/speech.mjs'
const program=readFileSync(new URL('./mic-chunks.js',import.meta.url),'utf8')
const files={'test.js':program,'source.js':'module.exports='+toPCM.toString(),
 'run.js':'const check=require("./test.js"),convert=require("./source.js");check(convert);let detected=false;try{check((frames,rate)=>convert(frames.length>1?frames.slice(0,-1):frames,rate))}catch{detected=true}if(!detected)throw Error("Missed a dropped frame");console.log("OK")'}
const proof=await runIsolated('run.js',files,new AbortController().signal)
assert(proof.ok&&proof.output.includes('OK'),proof.output)
console.log('PASS Qwen4 test against current production converter, deliberate tail loss detected.')
for(const rate of [44100,48000,32000,16000]){
 const input=Float32Array.from({length:rate*2+217},(_,i)=>i%13===0?-.9:(i%101)/111)
 const whole=Buffer.from(toPCM([input],rate))
 const progress={},parts=[]
 for(let i=0;i<input.length;i+=16384){
   const slice=input.slice(i,i+16384)
   parts.push(Buffer.from(toPCM(progress.rest?[progress.rest,slice]:[slice],rate,progress)))
 }
 const stream=Buffer.concat(parts)
 assert(stream.equals(whole),'Variable-sized block mismatch at '+rate)
}
console.log('PASS exact same converted samples across live packet boundaries at 16, 32, 44.1 and 48 kHz.')
