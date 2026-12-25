export function encodeRecording(pcm,transcript,source,rate=16000){
 const samples=new Uint8Array(pcm)
 if(!samples.length||samples.length%2||!validRate(rate)||samples.length>rate*1200)throw Error('Invalid microphone recording.')
 const header=new TextEncoder().encode(JSON.stringify({transcript,source,rate}))
 if(header.length>180000)throw Error('Transcript too large.')
 const data=new Uint8Array(4+header.length+samples.length)
 new DataView(data.buffer).setUint32(0,header.length,true);data.set(header,4);data.set(samples,header.length+4)
 return data
}
export function readRecording(bytes){
 const data=new Uint8Array(bytes)
 const start=new DataView(data.buffer).getUint32(0,true)+4
 if(start>180004||start>=data.length||(data.length-start)%2)throw Error('Invalid recording header.')
 const meta=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(data.subarray(4,start)))
 if(!validRate(meta.rate)||data.length-start>meta.rate*1200||typeof meta.transcript!=='string'||!['browser','pc','enroll'].includes(meta.source))throw Error('Unsupported recording.')
 return {...meta,pcm:data.slice(start),seconds:(data.length-start)/(2*meta.rate)}
}
const validRate=rate=>Number.isInteger(rate)&&rate>=8000&&rate<=48000
export function wav(pcm,rate=16000){
 if(!validRate(rate))throw Error('Invalid sample rate.')
 const samples=new Uint8Array(pcm)
 const bytes=new Uint8Array(44+samples.length),v=new DataView(bytes.buffer)
 function tag(i,t){bytes.set(new TextEncoder().encode(t),i)}
 tag(0,'RIFF');v.setUint32(4,36+samples.length,true);tag(8,'WAVEfmt ');v.setUint32(16,16,true)
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true)
 v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,samples.length,true);bytes.set(samples,44)
 return bytes
}
