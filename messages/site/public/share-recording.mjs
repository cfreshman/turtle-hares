// Preserve source PCM. A share copy uses 50ms window peaks, the Post Co
// 99.9th percentile target (-1 dBFS), and a 0.98 limiter. No lossy re-encode.
export function shareRecordingWav(pcm,rate){
 const bytes=new Uint8Array(pcm)
 if(!Number.isInteger(rate)||rate<8000||rate>48000||!bytes.length||bytes.length%2||bytes.length>rate*1200)throw Error('Invalid recording.')
 const input=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),count=bytes.length/2,window=Math.max(1,Math.round(rate*.05))
 const peaks=[]
 for(let start=0;start<count;start+=window){
  let peak=0
  for(let i=start;i<Math.min(count,start+window);i++)peak=Math.max(peak,Math.abs(input.getInt16(i*2,true)))
  peaks.push(peak)
 }
 const sorted=peaks.slice().sort((a,b)=>a-b),percentile=sorted[Math.floor((sorted.length-1)*.999)]
 const target=32767*10**(-1/20),limit=Math.floor(32767*.98)
 const gain=percentile>0?Math.max(1,target/percentile):1
 const ceilings=peaks.map(peak=>peak?Math.min(gain,limit/peak):gain)
 const result=new Uint8Array(44+count*4),view=new DataView(result.buffer)
 const tag=(i,t)=>result.set(new TextEncoder().encode(t),i)
 tag(0,'RIFF');view.setUint32(4,result.length-8,true);tag(8,'WAVEfmt ');view.setUint32(16,16,true)
 view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,count*4,true)
 let actual=gain
 for(let i=0;i<count;i++){
  const block=Math.floor(i/window),safe=Math.min(ceilings[block],ceilings[Math.min(block+1,ceilings.length-1)])
  actual=safe<actual?safe:actual+(safe-actual)/(rate*.05)
  const sample=Math.max(-limit,Math.min(limit,Math.round(input.getInt16(i*2,true)*actual)))
  view.setInt16(44+i*4,sample,true);view.setInt16(46+i*4,sample,true)
 }
 return result
}
