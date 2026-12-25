// THVN v1: magic and version, little-endian manifest length, JSON, then
// the recording and optional visual in that order. No paths or executable code.
const magic=[84,72,86,78,1,13,10,26]
const dataStart=12
export const maxBytes=256*1024*1024
const types=['audio/wav','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/flac']
const art=['image/jpeg','image/png','image/webp','video/mp4','video/webm']
const check=(ok,why)=>{if(!ok)throw Error(why)}
export function dimensions(w,h){
 check([w,h].every(x=>Number.isInteger(x)&&x>0&&x<=8192)&&w/h>=.25&&w/h<=4,'Use a ratio from 1:4 to 4:1.')
 const k=Math.min(1080/Math.min(w,h),2160/Math.max(w,h))
 return [w,h].map(x=>2*Math.round(x*k/2))
}
function verify(m){
 check(m&&typeof m.title==='string'&&m.title.length<=140,'The title can contain up to 140 characters.')
 check(Number.isFinite(m.seconds)&&m.seconds>=.05&&m.seconds<=3600,'Choose a recording between 0.05 seconds and an hour.')
 check(Array.isArray(m.aspect)&&m.aspect.length===2,'Missing aspect ratio.')
 dimensions(...m.aspect)
 check(types.includes(m.audio?.type)&&Number.isSafeInteger(m.audio.bytes)&&m.audio.bytes>0,'Unsupported voice recording.')
 check(m.visual===null||art.includes(m.visual?.type)&&Number.isSafeInteger(m.visual.bytes)&&m.visual.bytes>0,'Unsupported background.')
 check(Array.isArray(m.wave)&&m.wave.length>=16&&m.wave.length<=8192&&m.wave.every(n=>Number.isInteger(n)&&n>=0&&n<=255),'Missing or invalid waveform.')
 check(Array.isArray(m.cues)&&m.cues.length<=10000,'Invalid caption track.')
 let end=0
 for(const q of m.cues){
   check(typeof q?.text==='string'&&q.text.trim()&&q.text.length<=480&&Number.isFinite(q.start)&&Number.isFinite(q.end)&&q.start>=end&&q.end>q.start&&q.end<=m.seconds+.005,'Check caption order, length and end times.')
   end=q.end
 }
}
export function pack(m,audio,visual=null){
 const header={...m,audio:{bytes:audio.size,type:audio.type},visual:visual?{bytes:visual.size,type:visual.type}:null}
 verify(header)
 const bytes=new TextEncoder().encode(JSON.stringify(header))
 check(bytes.length<=2000000,'Caption data is too large.')
 const lead=new Uint8Array(dataStart)
 lead.set(magic);new DataView(lead.buffer).setUint32(8,bytes.length,true)
 const file=new Blob([lead,bytes,audio,...visual?[visual]:[]],{type:'application/x-thvn'})
 check(file.size<=maxBytes,'The complete note must fit within 256 MiB.')
 return file
}
export async function unpack(file){
 check(file.size<=maxBytes&&file.size>=dataStart,'Choose a complete .thvn file up to 256 MiB.')
 const lead=new Uint8Array(await file.slice(0,dataStart).arrayBuffer())
 check(magic.every((n,i)=>lead[i]===n),'Unsupported voice-note version.')
 const len=new DataView(lead.buffer).getUint32(8,true)
 check(len>0&&len<=2000000&&len+dataStart<file.size,'Invalid manifest length.')
 const raw=await file.slice(dataStart,dataStart+len).arrayBuffer()
 const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))
 verify(m)
 const start=dataStart+len,end=start+m.audio.bytes
 check(end+(m.visual?.bytes||0)===file.size,'Voice-note data is incomplete.')
 return {m,audio:file.slice(start,end,m.audio.type),visual:m.visual?file.slice(end,file.size,m.visual.type):null}
}
export function clockText(v){
 const ms=Math.max(0,Math.round(v*1000))
 return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0')
}
function time(s){
 const values=s.replace(',','.').split(':')
 if(!values.every(x=>/^\d+(?:\.\d+)?$/.test(x)))throw Error('Use a time like 00:02.500.')
 return values.reduce((sum,x)=>sum*60+Number(x),0)
}
export function parseCues(value,seconds){
 if(!value.trim())return []
 const lines=value.replace(/\r/g,'').trim().split('\n'),rows=[]
 for(let i=0;i<lines.length;i++){
   const line=lines[i].trim()
   if(!line||line==='WEBVTT'||/^\d+$/.test(line)&&lines[i+1]?.includes('-->'))continue
   const timed=line.match(/^([\d:.,]+)\s*-->\s*([\d:.,]+)(?:\s.*)?$/)
   if(timed){
     const parts=[]
     while(lines[i+1]?.trim()&&!lines[i+1].includes('-->'))parts.push(lines[++i].trim())
     rows.push({start:time(timed[1]),end:time(timed[2]),text:parts.join(' ')})
   }else{
     const pair=line.match(/^([\d:.,]+)\s+(.+)$/)
     if(!pair)throw Error('Start each caption with a time, or paste SRT or WebVTT.')
     rows.push({start:time(pair[1]),text:pair[2]})
   }
 }
 return rows.map((q,i)=>({...q,end:q.end??rows[i+1]?.start??seconds}))
}
export function cueText(cues){return cues.map(q=>clockText(q.start)+' --> '+clockText(q.end)+'\n'+q.text).join('\n\n')}
export function peaks(data,n=720){
 n=Math.min(n,Math.max(16,data.length))
 const values=[]
 for(let i=0;i<n;i++){
   let peak=0
   for(let j=Math.floor(i*data.length/n),end=Math.floor((i+1)*data.length/n);j<end;j++)peak=Math.max(peak,Math.abs(data[j]))
   values.push(Math.sqrt(peak))
 }
 const max=Math.max(.001,...values)
 return values.map(v=>Math.round(255*v/max))
}
