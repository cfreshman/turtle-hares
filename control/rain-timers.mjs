import {machine as thMachineConfig} from "../config/machines.mjs"
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const MAX=6_000_000
const options=['-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),(thMachineConfig.mediaPiSshTarget),("python3 -B "+thMachineConfig.unixOwnerHome+"/rain-timers/timers.py request")]
const id=v=>{if(typeof v!=='string'||!UUID.test(v))throw Error('Use the exact returned timer UUID.');return v}
const text=(v,n)=>{if(typeof v!=='string'||!v.trim()||v.length>n||/[\u0000-\u001f\u007f]/.test(v))throw Error('Use plain text, up to '+n+' characters.');return v.trim()}
const enums=['timer_create','alarm_create','timer_list','timer_cancel','timer_rename','timer_sound','talk']

// Fixed command, bounded stdin JSON, no remotely selected path, URL or shell.
export function rainTimers(message,{exec=execFile,signal}={}){
 const request=JSON.stringify(message)
 if(Buffer.byteLength(request)>8_100_000)throw Error('Audio exceeds the timer limit.')
 return new Promise((resolve,reject)=>{
   const child=exec('ssh',options,{windowsHide:true,timeout:17000,maxBuffer:256_000,signal,shell:false},(error,stdout)=>{
     if(error){reject(Error('Rain timer service is unavailable. List timers before retrying an uncertain request.'));return}
     try{
       const r=JSON.parse(stdout)
       if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Invalid timer response.')
       if(r.error)throw Error(String(r.error).slice(0,200))
       if(!Array.isArray(r.timers)&&!r.timer)throw Error('Invalid timer response.')
       resolve(r)
     }catch(e){reject(e)}
   })
   child.stdin.on('error',()=>{})
   child.stdin.end(request)
 })
}

function pcmWav(buf){
 const b=Buffer.from(buf)
 if(b.length<44||b.length>MAX||b.subarray(0,4).toString()!=='RIFF'||b.subarray(8,12).toString()!=='WAVE')throw Error('Audio must be a bounded PCM WAV.')
 let at=12,format=null,bytes=null
 const declared=b.readUInt32LE(4)
 if(declared+8>b.length||declared<36)throw Error('Invalid WAV length.')
 while(at+8<=declared+8){
   const tag=b.subarray(at,at+4).toString(),n=b.readUInt32LE(at+4),start=at+8
   if(start+n>declared+8)throw Error('Invalid WAV chunk.')
   if(tag==='fmt '){
     if(n<16)throw Error('Invalid WAV format.')
     format={pcm:b.readUInt16LE(start),channels:b.readUInt16LE(start+2),rate:b.readUInt32LE(start+4),bits:b.readUInt16LE(start+14)}
   }
   if(tag==='data'){if(bytes!==null)throw Error('Multiple audio data chunks.');bytes=n}
   at=start+n+(n%2)
 }
 if(!format||format.pcm!==1||format.bits!==16||![1,2].includes(format.channels)||format.rate<8000||format.rate>48000||
    !bytes||bytes%(format.channels*2)||bytes/(format.channels*format.rate*2)>30)throw Error('Use a mono or stereo PCM16 recording no longer than 30 seconds.')
 return b
}
export async function timerAudio(data,{exec=execFile,signal}={}){
 const b=Buffer.from(data)
 if(b.length<44||b.length>MAX)throw Error('Audio exceeds the timer limit.')
 if(b.subarray(0,4).toString()==='RIFF')return pcmWav(b)
 if(b.subarray(4,8).toString()!=='ftyp')throw Error('Use a quoted WAV or standalone archived speech note.')
 // Existing delivered speech notes may be AAC in an M4A container. Decode
 // only this selected, local archive payload to bounded PCM; never fetch a URL.
 const dir=await mkdtemp(join(tmpdir(),'th-timer-audio-'))
 const src=join(dir,'source.m4a'),dst=join(dir,'pcm.wav')
 try{
   await writeFile(src,b,{mode:0o600,flag:'wx'})
   await new Promise((resolve,reject)=>exec('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file,pipe','-f','mov','-i',src,'-vn','-ac','2','-ar','44100','-acodec','pcm_s16le','-t','31',dst],
      {windowsHide:true,timeout:20000,signal,shell:false,maxBuffer:100000},e=>e?reject(Error('The selected speech note could not be decoded.')):resolve()))
   if((await stat(dst)).size>MAX)throw Error('Audio exceeds limit.')
   return pcmWav(await readFile(dst))
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:2})}
}

// Marker from current owner request only, not old conversation text or agent output.
// No scheduled/ambient agent activity may silently create a timer or speak.
function talkDeclined(query){return typeof query==='string'&&/\b(?:do not|don['’]t|never|shouldn['’]t|must not)\s+(?:actually\s+)?(?:say|speak|talk|announce|read|tell|play)\b|\b(?:not|without)\s+(?:speaking|talking|saying|aloud|out loud|audio)\b/i.test(query)}
export function timerIntent(op,query){
 if(op==='timer_list')return true
 if(typeof query!=='string')return false
 if(op==='talk'){
   if(talkDeclined(query))return false
   if(/\b(?:how (?:do|does|can|could|would|should)|what (?:is|are)|explain how)\b.{0,80}\b(?:say|speak|talk|announce|read|tell|speaker|voice)\b/i.test(query))return false
   return /\b(?:say|speak|talk|announce|read|tell)\b.{0,100}\b(?:aloud|out loud|through (?:the )?(?:speaker|jbl|rain)|on (?:the )?(?:speaker|jbl|rain)|in (?:my|your|a|the) (?:own |standard )?voice|(?:using|with|in)\s+(?:the\s+)?(?:[FM][1-5]|builtin|built-in|espeak))\b|^\s*(?:please\s+)?(?:say|speak|announce)\s+\S/i.test(query)
 }

 return /\b(?:timer|alarm|countdown|remind|ringer|ring|wake me|wake up|sound|ding)\b/i.test(query)
}

// The originating owner's specific choice, not an agent argument, controls an
// alternate voice. Unrequested/ambiguous stock, builtin or cloned voices are
// never substitutions for M5. Explicit own-voice consent remains mandatory.
export function selectedTalkVoice(query){
 const q=String(query||'').replace(/"[^"\r\n]*"|“[^”\r\n]*”/g,' ')
 const found=[]
 const positive=m=>{const prefix=q.slice(Math.max(0,m.index-36),m.index);return !/\b(?:no|not|never|avoid|without|don['’]t|do not)\b[^.!?;,]{0,24}$/i.test(prefix)&&!/\b(?:say|speak|read|announce|tell)\s*[:]?\s*$/i.test(prefix)}
 const selector=/(?:\b(?:using|use|with|in|via|choose|select|switch to)\s+(?:the\s+)?|\bvoice(?: id)?\s*[:=]\s*)([FM][1-5]|builtin|built-in|espeak|my (?:own )?voice(?: model)?|(?:my )?voice clone|cyrus(?:['’]s)? (?:own )?voice)\b/gi
 for(const m of q.matchAll(selector))if(positive(m)){const v=m[1];found.push(/^[FM][1-5]$/i.test(v)?v.toUpperCase():/^(?:builtin|built-in|espeak)$/i.test(v)?'builtin':'owner')}
 const choices=[...new Set(found)];return choices.length===1?choices[0]:'M5'
}
export async function timerAction(op,args,{query,job,connected,standingTalk=false,ownerOperator=false,loadAudio,renderSpeech,call=rainTimers,signal,projectTalk}={}){
 if(!enums.includes(op)||!connected?.())throw Error('Use a current explicit owner timer/alarm/speaker request.')
 // Standing speech is a host policy only; all other operations retain current intent checks.
 const allowed=op==='talk'&&standingTalk===true&&typeof query==='string'&&!talkDeclined(query)
 if(!ownerOperator&&!allowed&&!timerIntent(op,query))throw Error('Use a current explicit owner timer/alarm/speaker request.')
 if(op==='timer_list')return call({op:'list'},{signal})
 const rid=id(args.id),target=['timer_cancel','timer_rename','timer_sound'].includes(op)?id(args.timerId):undefined
 let request
 if(op==='timer_create'){
   if(!Number.isSafeInteger(args.seconds)||args.seconds<1||args.seconds>604800)throw Error('Timer is 1 second to 7 days.')
   request={op:'timer',id:rid,name:text(args.name,100),seconds:args.seconds}
 }else if(op==='alarm_create'){
   if(typeof args.at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(args.at))throw Error('Specify the intended absolute time including its timezone offset.')
   const dueAt=Date.parse(args.at)
   if(!Number.isSafeInteger(dueAt))throw Error('Invalid alarm time.')
   request={op:'alarm',id:rid,name:text(args.name,100),dueAt}
 }else if(op==='talk'){
   const speech=text(args.text,220),voice=ownerOperator?(args.voice||'M5'):selectedTalkVoice(query)
   if(!/^(?:builtin|[FM][1-5]|owner)$/.test(voice))throw Error('Choose builtin, F1â€“F5, M1â€“M5, or owner.')
   // Unrequested alternate arguments and profiles cannot select a different voice.
   const observedAt=Date.now(),prior=await call({op:'list'},{signal})
   const existing=prior.timers?.find(r=>r.id===rid)
   if(existing){if(existing.kind!=='speak')throw Error('This request ID belongs to a different operation.');return {timer:existing,prior:true}}
   if(!connected())throw Error('Pairing or request changed.')
   const submitSpeech=async(request)=>{
     await projectTalk?.({id:rid,text:speech,phase:'begin',receiptList:prior.timers,observedAt}).catch(()=>{})
     if(!connected()){await projectTalk?.({id:rid,text:speech,phase:'failed'}).catch(()=>{});throw Error('Pairing or request changed.')}
     try{
       const result=await call(request,{signal})
       await projectTalk?.({id:rid,text:speech,phase:'accepted',result}).catch(()=>{})
       return result
     }catch(e){
       await projectTalk?.({id:rid,text:speech,phase:'failed'}).catch(()=>{})
       throw e
     }
   }
   if(voice==='builtin')return submitSpeech({op:'speak',id:rid,text:speech})
   else if(/^[FM][1-5]$/.test(voice)){
     const result=await submitSpeech({op:'speak',id:rid,text:speech,voice})
     return {...result,voice,provider:'Rain Supertonic 3'}
   }else{
     if(!renderSpeech)throw Error('Named voice provider unavailable; no substitute was played.')
     if(voice==='owner'&&!/\b(?:my (?:own )?voice|voice clone|my voice model|cyrus(?:â€™s|'s)? (?:own )?voice)\b/i.test(query))
       throw Error('Use the owner voice only on an explicit request for Cyrusâ€™s own voice.')
     const clip=await renderSpeech({id:rid,text:speech,voice,profile:args.profile===undefined?undefined:text(args.profile,40)})
     if(clip?.status!=='answered'||!clip.audio)return {id:rid,status:clip?.status||'unavailable',queued:false,voice}
     if(!connected())throw Error('Pairing or request changed before speech delivery.')
     const audio=await timerAudio(clip.audio,{signal})
     if(!connected())throw Error('Pairing or request changed before speech delivery.')
     const answer=await submitSpeech({op:'speak',id:rid,audio:audio.toString('base64')})
     await clip.collected?.().catch(()=>{})
     return {...answer,voice,provider:'My Voice'}
   }

 }else if(op==='timer_cancel'){
   request={op:'cancel',id:rid,timerId:target}
 }else if(op==='timer_rename'){
   request={op:'rename',id:rid,timerId:target,name:text(args.name,100)}
 }else{
   const mode=args.mode
   if(!['default','tts','audio'].includes(mode))throw Error('Choose default, tts or audio.')
   request={op:'sound',id:rid,timerId:target,mode}
   if(mode==='tts')request.text=text(args.text,220)
   if(mode==='audio'){
     if(!loadAudio||!['dictation','note'].includes(args.kind)||!Number.isInteger(args.index??0)||args.index<0||args.index>15)
       throw Error('Attach or quote the authorized archive recording; do not supply paths or URLs.')
     const source=await loadAudio({message:id(args.message),kind:args.kind,index:args.index??0})
     if(!connected())throw Error('Pairing or request changed.')
     request.audio=(await timerAudio(source,{signal})).toString('base64')
   }
 }
 if(!connected())throw Error('Pairing or request changed.')
 const result=await call(request,{signal})
 return result
}

const spec=(description,type='string',extra={})=>({description,type,...extra})
const defs=[
 ['talk','Speak through Rain at fixed 20% speech gain. Default M5 warm local Rain Supertonic 3. Choose another named stock voice F1-F5 or M1-M5, builtin eSpeak, or authorized My Voice only if Cyrus explicitly selected that specific voice in this request. Never choose another voice yourself. No soundtrack or fallback. Check timer_list for actual delivery.',{text:spec('Plain text, up to 220 characters'),voice:spec('Voice provider/ID; M5 unless the owner expressly specifies another','string',{enum:['builtin','F1','F2','F3','F4','F5','M1','M2','M3','M4','M5','owner'],default:'M5'}),profile:spec('Optional saved owner voice name or clip ID, only for an explicit own-voice request')},['text']],
 ['timer_create','Start a named timer immediately using the default Rain ding. You can attach a custom sound afterward, while it counts down. No paid work or agent required afterwards.',{name:spec('Name'),seconds:spec('Duration in seconds','integer',{minimum:1,maximum:604800})},['name','seconds']],
 ['alarm_create','Set a named one-time alarm at an absolute future time. Provide timezone offset in ISO-8601. It starts with a default ringer.',{name:spec('Name'),at:spec('ISO-8601 with an explicit numeric offset or Z')},['name','at']],
 ['timer_list','List Rain timers, alarms and speaker announcement status. Check exact timer UUID and outcome. No changes.',{},[]],
 ['timer_cancel','Cancel a named pending timer or alarm using its exact ID from timer_list.',{timerId:spec('Exact timer UUID')},['timerId']],
 ['timer_rename','Rename a pending timer or alarm using its exact ID. Does not alter due time or existing sound.',{timerId:spec('Exact timer UUID'),name:spec('New name')},['timerId','name']],
 ['timer_sound','Change sound on a pending timer: default, direct local TTS text, or an existing owner-authorized current/quoted archived dictation or delivered voice note. Keep default ringer if sound is not ready. A playful announcement of the timer name in Cyrusâ€™s existing My Voice model can work well where available; optionally make the voice note separately with existing voice tools, then attach its exact delivered message ID. Choose another sound if more appropriate.',{timerId:spec('Exact timer UUID'),mode:spec('Sound mode','string',{enum:['default','tts','audio']}),text:spec('Short text for direct local TTS'),message:spec('Authorized original archive message UUID'),kind:spec('Audio archive kind','string',{enum:['dictation','note']}),index:spec('Dictation index','integer',{minimum:0,maximum:15})},['timerId','mode']],
]
export const localTimerTools=defs.map(([name,description,properties,required])=>({type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}}))
export const isTimerTool=name=>enums.includes(name)
export function localTimerId(job,op,args){
 // Stable within a job across host/model retry; not supplied by a helper model.
 const h=createHash('sha256').update(JSON.stringify([job,op,Object.keys(args).sort().map(k=>[k,args[k]])])).digest('hex').slice(0,32)
 return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)
}

