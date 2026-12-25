import {rainTimers,localTimerId} from './rain-timers.mjs'
// Cue freshness follows existing native Jarvis request freshness, without
// modifying request acceptance, timeout, or dispatch.
const cueFreshMs=120000
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const namePattern=/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,47}$/u
export function jarvisRouteSpeaker({call=rainTimers,clock=Date.now}={}){
 const issued=new Set()
 const quiet=query=>typeof query==='string'&&/\b(?:silent(?:ly)?|quiet(?:ly)?|no (?:audio|speech|announcement|sound|routing feedback)|(?:do not|don['’]t|never)\s+(?:announce|say|speak|read|play|tell)\b)/i.test(query)
 return (job,actor,eligible)=>{
   const p=job?.phone,now=clock()
   const age=now-p?.jarvisAt
   if(quiet(job?.query)||!(p?.jev===true||p?.jevContext===true)||!uuid.test(p.message)||!Number.isSafeInteger(p.jarvisAt)||age<0||age>cueFreshMs||issued.has(p.message))return false
   if(typeof actor!=='string'||actor.length>220||!actor.split(' and ').every(name=>namePattern.test(name))||!eligible())return false
   // Only committed branch invokes this helper; the ordinary gate and
   // dispatch have already run. Stable ID dedups even after PC restart.
   issued.add(p.message);while(issued.size>1024)issued.delete(issued.values().next().value)
   const id=localTimerId(p.message,'jarvis-route',{})
   void Promise.resolve().then(()=>{
      if(!eligible()||clock()-p.jarvisAt>cueFreshMs)return
      return call({op:'speak',id,text:'Routing to '+actor,voice:'M5'})
   }).catch(()=>{})
   return true
 }
}
