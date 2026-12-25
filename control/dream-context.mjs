// The source is what the shared workspace and earlier replies established.
// Never pass an inbound request, a quoted prompt or a file to the image model.
import {createHash} from 'node:crypto'
const privateText=/(?:\b(?:passwor[ds]|secrets?|credentials?|bearer|private key|api[_ -]?key|access code|token)\b|https?:|[\w.-]+@|\d{7}|[<>]|[A-F0-9-]{28,})/i
const lowSignal=/^(?:acknowledged|passed on|got it|okay|thanks|yes\b|no\b|checking|I.ll (?:send|check|look)|release \d+ is live)|\b(?:Dreaming|system prompt|image prompt|controller role|API key|approval request)\b/i
const inactive=/\b(?:stream|pico-?fi|wwl(?:\.js)?)\b/i
export function safeDreamText(v){
 return typeof v==='string'&&v.trim().length>3&&!privateText.test(v)
}
export function projectSignals(db){
 const byState=db.prepare("SELECT json_extract(data,'$.status') AS phase,count(*) AS n FROM jobs WHERE json_extract(data,'$.type')='local' AND json_extract(data,'$.phone') IS NULL AND json_extract(data,'$.persistence.named')=1 AND json_extract(data,'$.status') IN ('completed','awaiting_review','needs_input') GROUP BY phase").all()
 const n=byState.find(x=>x.phase==='awaiting_review')?.n||0
 return n?[{speaker:'workspace',text:n+' named local jobs have drafts waiting for review. A draft can still lack proof that its proposed change would help.'}]:[]
}
export function collectFocus(messages=[],signals=[]){
 const seen=new Set(),turns=[]
 for(const m of messages.slice(-35)){
   if(!m||m.kind||m.ask||m.ongoing||m.author==='you'||m.author==='system'||!m.author||!safeDreamText(m.body)||inactive.test(m.body)||lowSignal.test(m.body))continue
   // Use reported outcomes instead of questions and verbatim quotations.
   const text=m.body.replace(/[`“"][^`”"\n]*[`”"]/g,'').replace(/\s+/g,' ').trim().slice(0,400)
   if(text.length<35||text.endsWith('?')||seen.has(text)||!safeDreamText(text))continue
   seen.add(text)
   turns.push({speaker:'outcome',text})
 }
 const selected=[...signals.filter(t=>t.speaker==='workspace'&&safeDreamText(t.text)),...turns.slice(-7)]
 const fingerprint=createHash('sha256').update(JSON.stringify(selected)).digest('hex')
 return {turns:selected,fingerprint}
}
export function validIdea(idea,scene){
 if(!safeDreamText(idea)||!safeDreamText(scene)||idea.length>420||scene.length>500||idea.includes(scene))return false
 if(inactive.test(idea)||/\d\s*%|guaranteed|\b\d+(?:x|×) (?:faster|cheaper)|as an AI|^I(?:'ve| have)\b|\b(?:Dreaming|image prompt)\b/i.test(idea))return false
 return !/\b(?:portrait of|screenful|watermark|password)\b/i.test(scene)
}
