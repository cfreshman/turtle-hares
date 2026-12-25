import {judgeState,jevModel} from './jev.mjs'
import {quickQuestions,quickDecision} from './quick-media.mjs'
import {scoreQuestions,ratings,highlightQuestions,highlights} from './character.mjs'
const blocked=/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|\b(?:api[ _-]?key|security code|password|private key|secret|credentials?|bearer|do not share|local[- ]only|offline only|no cloud|no external|don.t use jev|without jev|confidential|ssh-rsa|gh[pousr]_|github_pat_|sk-[\w-]+)|[\w.-]+@[\w.-]+|https?:\/\/|[A-Za-z]:[\\/]|[\w=-]{32,}|\d{7}|\x60\x60\x60/i
const clean=(text,n)=>typeof text==='string'&&text.trim()&&text.length<=n&&!blocked.test(text)&&!/\b(?:do not|don’t|don't|never) (?:use|send (?:it )?to|share with) (?:the )?(?:cloud|codex|desktop|jev|typesafe)\b/i.test(text)?text.replace(/\s+/g,' ').trim():null
const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1
const prob=a=>a?.type==='noul'&&valid(a.noul)?a.noul:undefined
const choice=(a,criteria)=>{
 if(a?.type!=='choice'||!Object.hasOwn(criteria,a.choice)||!valid(a.confidence))return
 const p=a.probabilities?.[a.choice]
 if(!valid(p))return
 return {key:a.choice,p,confidence:a.confidence}
}
const purpose={
 build:'Make, change or fix something.',
 research:'Investigate, look up facts or compare evidence.',
 discuss:'Brainstorm possibilities or talk through a decision.',
 status:'Get progress, status, or find an existing result.',
 steer:'Correct or clarify what was meant in ongoing work.',
 answer:'Answer a question or explain something directly.'
}
const dimension={
 action:'Does the person want a concrete change made?',
 evidence:'Does fulfilling the message require inspecting or checking evidence?',
 discussion:'Does the person invite open-ended exploration of ideas?',
 specific:'Is the desired outcome stated clearly enough to tell when it is met?'
}
const noul=instructions=>({type:'noul',instructions})
export const thresholds={match:.84,preferred:.8,separation:.36,covered:.74,missing:.27}
// The local handler verifies participants and maps opaque turn references
// back to receipts. Only the small, allowlisted representation leaves here.
const messageLimit=5000
const dump=/(?:^|\n)(?:diff --git |@@ -\d+|--- [ab]\/|Traceback \(most recent call last\)|-----BEGIN [^-\n]+-----)|(?:^\s*[\[{].*?["']\w+["']\s*:)|(?:\n\s*(?:at \S+ \(|[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:).*){3}/im
export function routingText(text){
 // Inspect the untouched input, including any part that would be left out.
 if(!clean(text,Number.MAX_SAFE_INTEGER)||dump.test(text))return null
 if(text.length<=messageLimit)return text
 const chars=Array.from(text)
 if(chars.length<=messageLimit)return text
 const cut=Math.floor(messageLimit/2)
 return chars.slice(0,cut).join('')+'…'+chars.slice(cut+1-messageLimit).join('')
}
// Accept only public roster labels and opaque short references. The PC keeps
// the full routing record, including paths, conversation IDs and capabilities.
function recipients(entries){
 const agents={}
 for(const item of entries){
   if(!/^a_[0-9a-f]{12}$/.test(item.ref))continue
   const name=clean(item.name,60),host=clean(item.host,60),role=clean(item.role,60)
   if(!name||!host||!role)continue
   const monikers=(Array.isArray(item.monikers)?item.monikers:[]).slice(0,20).map(m=>clean(m,50)).filter(Boolean)
   agents[item.ref]={name,host,role,available:item.enabled===true,chat:item.chat!==false,...(monikers.length?{monikers}:{}),...(item.preferred?{preferred:true}:{})}
 }
 return agents
}
function dialogue(rows,agents){
 const recent={},threads={}
 for(const row of rows.slice(-5)){
   const {turn,speaker,profile,request}=row
   if(!/^t[1-5]$/.test(turn))continue
   const text=routingText(row.text)
   if(!text)continue
   if(!request&&['You','Assistant'].includes(speaker)){
     recent[turn]={speaker,text}
     continue
   }
   if(!/^r[1-5]$/.test(request)||!Object.hasOwn(agents,profile)||agents[profile].name!==row.owner||![row.owner,'You'].includes(speaker))continue
   // routingText already checked the entire turn. The identifying words may be at the end.
   const update=routingText(row.update)
   recent[turn]={speaker,profile:speaker==='You'?'you':profile,request,text,...(update?{update:{speaker:row.owner,profile,text:update}}:{})}
   threads[request]=row.owner+' ('+profile+'), turns '+Object.keys(recent).filter(k=>recent[k].request===request).join(', ')
 }
 return {recent,threads}
}
export function questionFor(text,candidates=[],history=[],roster=[],dictated=false){
 const message=routingText(text)
 if(!message)return
 const topics=[]
 for(const [index,c] of candidates.slice(0,7).entries()){
   const topic=clean(c.topic,190)
   if(topic&&!topics.some(t=>t.topic===topic))topics.push({key:'task_'+(index+1),topic,index})
 }
 const tasks=Object.fromEntries(topics.map(t=>[t.key,t.topic]))
 const quick=quickQuestions(message)
 const questions={intent:{type:'choice',instructions:'What is the main purpose of the new message?',criteria:purpose},...quick.questions}
 for(const [k,q] of Object.entries(dimension))questions[k]=noul(q+' Judge the new message.')
 Object.assign(questions,scoreQuestions)
 if(topics.length)questions.follow=noul('Is the person talking about a specific issue already being worked on in tasks? This includes reporting that a fix still fails, asking for a change to it, or continuing a thought about it.')
 if(topics.length>1)questions.subject={type:'choice',instructions:'Which open task is the new message continuing?',criteria:tasks}
 const agents=recipients(roster),rosterPresent=Object.keys(agents).length>0
 if(rosterPresent){
   const options=Object.fromEntries(Object.entries(agents).filter(([,r])=>r.available).map(([ref,r])=>[ref,[r.name,r.role,r.host].join(' · ')]))
   const eligible=Object.entries(agents).filter(([,r])=>r.available&&r.chat)
   if(eligible.length){
     questions.responseExpected=noul('The user speaks either to a chat participant or to Jev/Jarvis, the interface used to express the intended audience of a chat message. The interface is not itself a participant. Does the person expect any agent response at all? Ordinary remarks, acknowledgements and conversation that needs no answer are not contact requests.')
     questions.specificRecipient=noul('Is this message intended for one or more specific agents, rather than a general request to the coordinator? Jev/Jarvis is only the interface, not an addressee. Include indirect requests such as “tell Leaf”, “ask Dumbo to reply”, and phonetic misspellings. References to an agent as a topic are not addressees, and explicitly excluded agents are not recipients. Judge audience intent only, never which agent could perform the task.')
     questions.contactAny=noul('Does the new message ask for at least one chat agent to receive it and answer, investigate, or carry out the request? A general question may intend an agent even without a name. A message explicitly requesting no reply or no agent contact does not intend contact.')
     questions.noContact=noul('Does the new message explicitly ask that no agent receive or respond to this message? A request directed to an agent that tells it not to contact someone else is not a request to suppress delivery to that agent.')
     for(const [ref,agent] of eligible){
       const label=[agent.name,agent.role,agent.host].join(' / ')
       questions['select_'+ref]=noul('The user speaks either to a chat participant or to Jev/Jarvis, the interface used to express the intended audience of a chat message. The interface is not itself a participant. Is chat agent '+label+' an intended addressee of this new message? Include indirect requests such as “tell Leaf” and “ask Dumbo to reply”, allowing likely transcription errors. A reference to this agent as a topic is not an addressee, and an explicitly excluded agent is not a recipient. Judge intended audience only, not whether this agent could perform or coordinate the work. Multiple agents can each be intended recipients. For duplicate names use the requested role or computer, or the preferred profile if unqualified. Use recent context only to resolve an intended addressee.'+(dictated?' This is a speech transcription; allow a clear phonetic name or vocative, not ordinary filler.':''))
     }
   }
   if(Object.keys(options).length)questions.recipient={type:'choice',instructions:'Who is the new message addressed to in this group conversation? Use the agents list, role and computer, and the meaning of the recent turns. A name mentioned as the topic of a question does not identify its addressee. Sol handles voice-note production and Webcast changes. Distinguish a question about the app interface from an edit to a recording. Use the preferred profile for an unqualified duplicate name. A correction or short answer may continue an earlier exchange even if someone else spoke last. Do not choose a specialist merely because its subject is mentioned.'+(dictated?' This message was transcribed from speech. Spelling may be inaccurate. Names may sound like common words and pauses, punctuation, or capitalization may be missing. Listen for the agent the speaker is calling to before or after the request, even after a false start or a repeated name. Horse can sound like course or of course before a direct request. In a request to check what Luna said, Luna is the speaker being discussed unless she is separately called on. Compare the sound of possible names with the agents list. Use the surrounding words and recent conversations to distinguish an intended addressee from a mention or conversational filler. If those clues do not identify one agent, choose ambiguous or unaddressed.':''),criteria:{...options,unaddressed:'No particular addressee or a new general request.',ambiguous:'Multiple possible recipients or unclear intended speaker.'}}
 }
 if(dictated&&questions.recipient)questions.directAddress=noul('Does the wording of the new message itself clearly call out the agent chosen in recipient, allowing for transcription errors in the name? Judge the new message alone for a direct address. A name used as a topic or inferred from earlier discussion is not a direct address. Mark unclear if the actual addressee is uncertain.')
 const {recent,threads}=dialogue(history,agents)
 const context=Object.keys(threads).length>0
 if(context){
   questions.continuation=noul('In this group chat, does the new message continue one identifiable earlier exchange? Consider short replies, corrections and implicit answers. Recent turns run oldest to newest, and topics can interleave. A shared word or the last speaker alone is insufficient.')
   questions.exchange={type:'choice',instructions:'Which prior exchange does the new message answer or continue? Use the speaker and meaning of each turn, including wording repeated from the end of an earlier answer or a visible progress update. An update belongs to the speaker shown in the update. Choose unclear for competing interpretations, or new_topic for a new subject. No explicit reply or name is required.',criteria:{...threads,unclear:'More than one plausible exchange or too little context.',new_topic:'An independent new subject.'}}
 }
 return {topics,body:{model:jevModel,state:{message,...(Object.keys(quick.levels).length?{quickLevels:quick.levels}:{}),...(Object.keys(quick.parts).length?{quickParts:quick.parts}:{}),...(dictated?{transcribed:true}:{}),...(rosterPresent?{agents}:{}),...(Object.keys(recent).length?{recent}:{}),...(context?{threads}:{}),...(topics.length?{tasks}:{})},questions}}
}
// Independent 0–100 relevance votes. The 70 cutoff is a calibrated
// candidate threshold, not a cap or a forced selection.
export function recipientIntent(answers,agents,questions){
 if(!questions.contactAny||!questions.noContact)return undefined
 const refs=Object.keys(agents).filter(ref=>questions['select_'+ref])
 const contact=prob(answers.contactAny),noContact=prob(answers.noContact),response=prob(answers.responseExpected),specific=prob(answers.specificRecipient)
 const votes=Object.fromEntries(refs.flatMap(ref=>prob(answers['select_'+ref])===undefined?[]:[[ref,prob(answers['select_'+ref])]]))
 const chosen=refs.filter(ref=>votes[ref]>=.7)
 if(contact===undefined&&noContact===undefined&&response===undefined&&specific===undefined&&!Object.keys(votes).length)return undefined
 const data={contact,noContact,response,specific,votes,chosen}
 if(response!==undefined&&response<.3)return {...data,kind:'none'}
 if(noContact>=.7){
   if(contact>=.7||chosen.length)return {...data,kind:'conflict'}
   return {...data,kind:'none'}
 }
 if(contact===undefined||noContact===undefined||response===undefined||specific===undefined||Object.keys(votes).length!==refs.length)return {...data,kind:'unclear'}
 if(contact<.3&&chosen.length||noContact>=.3&&chosen.length)return {...data,kind:'conflict'}
 if(specific<.7&&chosen.length)return {...data,kind:'conflict'}
 if(chosen.length>1)return {...data,kind:'multiple'}
 if(chosen.length===1&&contact>=.7&&response>=.7&&specific>=.7)return {...data,kind:'single',address:chosen[0]}
 if(chosen.length===1)return {...data,kind:'unclear'}
 if(contact>=.7&&noContact<.3&&response>=.7)return {...data,kind:'fallback'}
 return {...data,kind:'unclear'}
}
// Routing has a separate bounded deadline; the provider publishes no two-second SLA.
export const ROUTING_DEADLINE_MS=6500;
const routingJudge=(body,signal)=>judgeState(body,signal,{timeout:6000});
export async function inspectMessage(text,candidates=[],signal=AbortSignal.timeout(ROUTING_DEADLINE_MS),ask=routingJudge,history=[],roster=[],dictated=false){
 const start=performance.now();const item=questionFor(text,candidates,history,roster,dictated)
 if(!item)return {ok:false,reason:'private or out of bounds'}
 const built=Math.round(performance.now()-start),r=await ask(item.body,signal);
 const routingTiming={buildMs:built,questions:Object.keys(item.body.questions).length,agentCount:Object.keys(item.body.state.agents||{}).length,contextTurns:Object.keys(item.body.state.recent||{}).length,service:r.timing,...(Number.isInteger(r.status)?{httpStatus:r.status}:{})};
 if(!r.ok)return {...r,routingTiming};
 const a=r.answers||{},intent=choice(a.intent,purpose)
 const quickMedia=quickDecision(a,item.body.questions,item.body.state.quickLevels,item.body.state.quickParts)
 const recipient=choice(a.recipient,item.body.questions.recipient?.criteria||{})
 const route=recipientIntent(a,item.body.state.agents||{},item.body.questions)
 const legacyAddress=recipient&&recipient.p>=thresholds.preferred&&recipient.confidence>=thresholds.separation&&Object.hasOwn(item.body.state.agents||{},recipient.key)?recipient.key:undefined
 const address=route?.kind==='single'?route.address:!route||route.kind==='fallback'?legacyAddress:undefined
 const continuation=prob(a.continuation),exchange=choice(a.exchange,item.body.questions.exchange?.criteria||{})
 const match=prob(a.follow),subject=choice(a.subject,item.body.state.tasks||{})
 const topic=item.topics.length===1?item.topics[0]:item.topics.find(t=>t.key===subject?.key)
 const scores=Object.fromEntries(Object.keys(dimension).flatMap(k=>prob(a[k])===undefined?[]:[[k,prob(a[k])]]))
 if(!intent&&!Object.keys(scores).length&&!valid(match)&&!valid(continuation)&&!recipient&&!route&&!quickMedia)return {ok:false,reason:'invalid result'}
 const sufficientlyClear=item.topics.length===1||subject&&subject.p>=thresholds.preferred&&subject.confidence>=thresholds.separation
 const index=topic&&match>=thresholds.match&&sufficientlyClear?topic.index:undefined
 const hasContext=!!item.body.questions.exchange
 const distinct=exchange&&exchange.p>=thresholds.preferred&&exchange.confidence>=thresholds.separation
 const reference=distinct&&continuation>=thresholds.match&&Object.hasOwn(item.body.state.threads||{},exchange.key)?exchange.key:undefined
 const unclear=hasContext&&!reference&&!(distinct&&exchange.key==='new_topic'&&continuation<.28)
 return {ok:true,model:r.model,ms:r.ms,routingTiming,...(quickMedia?{quickMedia}:{}),intent,match,subject,scores,index,ratings:ratings(a),recipient,address,...(route?{recipientIntent:route}:{}),directAddress:address===legacyAddress?prob(a.directAddress):undefined,agentCount:Object.keys(item.body.state.agents||{}).length,...(hasContext?{reference,unclear,continuation,exchange,contextTurns:Object.keys(item.body.state.recent).length}:{})}
}
export function partsOf(text){
 if(!routingText(text))return []
 const pieces=text.replace(/^(?:[-*]|\d+[.)])\s+/,'').split(/\n+|(?<=[?!;])\s+|[.]\s+(?=[A-Z])|,?\s+(?:and then|and also|also please|as well as)\s+/i).map(x=>x.replace(/^(?:[-*]|\d+[.)]|and |also )\s*/i,'').trim()).filter(x=>x.length>=5)
 const parts=[...new Set(pieces)]
 return parts.length>0&&parts.length<=8&&parts.every(x=>x.length<=360)?parts:[]
}
export function coverageQuestions(text,answer){
 const prose=typeof answer==='string'?answer.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi,'$1').replace(/https?:\/\/[^\s]+/gi,''):''
 const parts=partsOf(text),response=routingText(prose)
 if(!response)return
 if(!parts.length)return {parts:[],body:{model:jevModel,state:{message:response},questions:{...scoreQuestions,...highlightQuestions}}}
 const request=Object.fromEntries(parts.map((p,i)=>['part_'+(i+1),p]))
 const questions={...scoreQuestions,...highlightQuestions,...Object.fromEntries(Object.keys(request).map(k=>[k,noul('Does the message address request.'+k+' with a meaningful answer, a concrete result or an explicit blocker? A partial answer to some other part alone does not count.')]))}
 return {parts,body:{model:jevModel,state:{request,message:response},questions}}
}
export async function coverage(text,answer,signal=AbortSignal.timeout(4200),ask=judgeState){
 const item=coverageQuestions(text,answer)
 if(!item)return {ok:false,reason:'private or out of bounds'}
 const r=await ask(item.body,signal)
 if(!r.ok)return r
 const values=Object.keys(item.body.state.request||{}).map(k=>prob(r.answers?.[k]))
 if(!values.length||values.some(x=>!valid(x)))return {ok:true,model:r.model,ms:r.ms,highlights:highlights(r.answers),ratings:ratings(r.answers)}
 const covered=values.filter(x=>x>=thresholds.covered).length
 const missing=values.map((x,i)=>x<=thresholds.missing?i:-1).filter(i=>i!==-1)
 return {ok:true,values,covered,total:values.length,missing,model:r.model,ms:r.ms,highlights:highlights(r.answers),ratings:ratings(r.answers)}
}
