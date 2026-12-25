// Archive duration metadata only. No export, playback, transcript output or access expansion.
const validSeconds=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=86400
export const archiveSeconds=v=>validSeconds(v)?v:null
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
const ascii=(b,p,n)=>String.fromCharCode(...b.subarray(p,p+n))
export function dictationSeconds(raw){
 const b=new Uint8Array(raw.buffer??raw,raw.byteOffset??0,raw.byteLength??raw.length),v=view(b)
 if(b.length<5)return null
 const start=4+v.getUint32(0,true)
 if(start>180004||start>=b.length||(b.length-start)%2)return null
 try{const {rate,source,transcript}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(4,start)))
  if(!Number.isInteger(rate)||rate<8000||rate>48000||b.length-start>rate*1200||typeof transcript!=='string'||!['browser','pc'].includes(source))return null
  return archiveSeconds((b.length-start)/(2*rate))
 }catch{return null}
}
function waveSeconds(b){
 const v=view(b);if(b.length<12||ascii(b,0,4)!=='RIFF'||ascii(b,8,4)!=='WAVE')return null
 const end=8+v.getUint32(4,true);if(end>b.length||end<12)return null
 let rate=0,align=0,pcm=0,format=0
 for(let i=12;i+8<=end;){const type=ascii(b,i,4),n=v.getUint32(i+4,true),p=i+8;if(p+n>end)return null
  if(type==='fmt '&&n>=16){format=v.getUint16(p,true);rate=v.getUint32(p+4,true);align=v.getUint16(p+12,true);if(format===65534){if(n<40)return null;format=v.getUint16(p+24,true)}}
  if(type==='data')pcm+=n
  const next=p+n+(n%2);if(next<=i)return null;i=next
 }
 return [1,3].includes(format)&&rate>0&&rate<=384000&&align>0&&pcm%align===0?archiveSeconds(pcm/(rate*align)):null
}
function mp4Seconds(b){
 const v=view(b)
 function boxes(start,end,fn){for(let i=start;i+8<=end;){let n=v.getUint32(i),head=8;const type=ascii(b,i+4,4);if(n===1){if(i+16>end)return null;const z=v.getBigUint64(i+8);if(z>BigInt(Number.MAX_SAFE_INTEGER))return null;n=Number(z);head=16}else if(n===0)n=end-i;if(n<head||i+n>end)return null;const r=fn(type,i+head,i+n);if(r!==null)return r;i+=n}return null}
 return boxes(0,b.length,(type,p,end)=>type==='moov'?boxes(p,end,(t,q,e)=>{if(t!=='mvhd'||q+20>e)return null;let scale,duration;if(b[q]===0){scale=v.getUint32(q+12);duration=v.getUint32(q+16);if(duration===0xffffffff)return null}else if(b[q]===1&&q+32<=e){scale=v.getUint32(q+20);const d=v.getBigUint64(q+24);if(d>BigInt(Number.MAX_SAFE_INTEGER))return null;duration=Number(d)}else return null;return scale?archiveSeconds(duration/scale):null}):null)
}
function thvnSeconds(b,projectBytes){
 const v=view(b),magic=[84,72,86,78,1,13,10,26];if(b.length<12||!magic.every((n,i)=>b[i]===n)||!Number.isSafeInteger(projectBytes)||projectBytes<13||projectBytes>b.length)return null
 const n=v.getUint32(8,true),end=12+n;if(n<1||n>2000000||end>=projectBytes)return null
 try{const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(12,end)));if(!Number.isSafeInteger(m.audio?.bytes)||m.audio.bytes<=0||!Number.isSafeInteger(m.visual?.bytes??0)||(m.visual?.bytes??0)<0||end+m.audio.bytes+(m.visual?.bytes??0)!==projectBytes)return null;return m.seconds>=.05&&m.seconds<=3600?archiveSeconds(m.seconds):null}catch{return null}
}
function parseNoteSeconds(raw,note){
 const b=new Uint8Array(raw.buffer??raw,raw.byteOffset??0,raw.byteLength??raw.length)
 if(!note||b.length<12||note.size!==b.length)return null
 if(note.engine==='THVN')return thvnSeconds(b,note.projectBytes)
 if(ascii(b,0,4)==='RIFF')return waveSeconds(b)
 if(ascii(b,4,4)==='ftyp')return mp4Seconds(b)
 return null
}

export function noteSeconds(raw,note){try{return parseNoteSeconds(raw,note)}catch{return null}}

