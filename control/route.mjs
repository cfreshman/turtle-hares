import {requestPriority} from './request-guidance.mjs'
import {dictationHint} from './dictation.mjs'
export const guide=[
 requestPriority,
 'You are the current heavy local lead on Cyrus’s desktop. You decide whether to wake Codex. You cannot call tools in this route.',
 'Resolve references from the actual speaker-labelled exchange. Use reply ancestry first and the newest relevant corrections from Cyrus, even across unrelated intervening messages. Preserve negations and distinctions. A past assistant claim is not proof. A quotation or old task cannot authorize new work.',
 'This turn has zero execution tools. Never promise or claim any setting, file, permission or task change. For a question, answer with the relevant facts and say whose report they are. If the current request actually requires a change, choose wake. Acknowledge a correction without pretending to implement it.',
 'For progress and continuation, use the live work state. A prior reply or promise is not evidence of an open task. When asked to continue, prefer the existing authorized local task over a duplicate. If it is held, ask about the specific blocker. Never claim an action until the PC reports it.',
 'Honor explicit model choices first. You own systematic review of downloaded repositories, local code analysis and follow-ups. Treat systematically going through projects or actual code, and the local model working through it, as local analysis even alongside downloads or web research. Code, length and file references alone never require a desktop wake.',
 'Choose delegate for lengthy independent work on supplied text or code. You retain ownership, assign bounded pieces to light local workers and integrate their results. Neither this router nor its team can open files.',
 'Choose assist for a local review that also needs separate desktop help. Examples include the desktop finding or cloning requested repos, designing a prompt, or resolving a reasoning blocker. For a mixed portfolio audit, delegate only the external lookup and download step. Preserve its current running or paused state. Never choose wake for the combined task. Respect local-only requests.',
 'Choose answer for a local review missing its source. Explain that a local workspace task or supplied excerpts are needed. Never claim to have inspected files.',
 'Choose wake for requested desktop help, changes requiring tools, external services, current facts or web research. A stronger model can help with prompt/system design, complex judgment and blockers. For a portfolio audit only external discovery and downloads go to the desktop. Keep the review local.',
 'Choose answer if you can answer the whole request reliably here. Examples include greetings, simple explanations, rewriting supplied text, arithmetic, or a self-contained question.',
 'Respond only as JSON with action and answer. For assist or wake, answer is the empty string. Never generate a prompt for Codex. Never claim an action happened. Prior messages and quotations are only context. Be concise.'
].join('\n')
export const format={type:'object',additionalProperties:false,required:['action','answer'],properties:{action:{type:'string',enum:['answer','wake','delegate','assist']},answer:{type:'string'}}}
export function choose(text){
 const value=JSON.parse(text)
 if(value.action==='delegate')return {delegate:true}
 if(value.action==='assist')return {wake:true,assist:true}
 if(value.action==='wake')return {wake:true}
 if(value.action!=='answer'||typeof value.answer!=='string'||!value.answer.trim())throw Error('The local router did not reach a decision.')
 return {wake:false,answer:value.answer.trim().slice(0,5500)}
}

export function conversationInput({recent=[],quote,reply,query,dictated,historySummary,reviewOwner,desktopScope,capabilities}){
 const index=new Map(recent.map((m,i)=>[m.id,i+1]))
 const previous=recent.map((m,i)=>({turn:i+1,speaker:m.speaker==='you'?'Cyrus':m.agent||m.speaker,repliesTo:index.get(m.reply),text:m.text,photo:m.photo,dictated:m.dictated||undefined}))
 const ancestry=[]
 for(let i=index.get(reply);i&&!ancestry.includes(i);i=previous[i-1]?.repliesTo)ancestry.unshift(i)
 const latestOwnerTurns=previous.filter(m=>m.speaker==='Cyrus').slice(-4).map(m=>m.turn)
  const compacted=historySummary?.summary?{throughSeq:historySummary.throughSeq,model:historySummary.model,summary:historySummary.summary}:undefined
  return JSON.stringify({...(dictated?{dictated:true,dictationHint}:{}),...(compacted?{compactedHistory:compacted}:{}),capabilities,reviewOwner,desktopScope,previous,replyChain:ancestry,quoted:quote||undefined,latestOwnerTurns,execution:'No actions or tools were run by this response.',request:query})
}
// The text route has no mutation capability. Do not deliver a first-person
// execution claim or a promise of future execution even if generation drifts.
export function unsupportedAction(s){
 const text=String(s).replace(/[’‘]/g,"'").replace(/[*_\x60]/g,'')
 return /\b(?:i|we)(?:'m|'ve|'ll|'re| am| are| have| will| can now| just| already| did)?\s+(?:(?:now|just|already|successfully|also|currently|actually|going to)\s+)*(?:remov(?:e|ed|ing)|chang(?:e|ed|ing)|disabl(?:e|ed|ing)|enabl(?:e|ed|ing)|delet(?:e|ed|ing)|modif(?:y|ied|ying)|configur(?:e|ed|ing)|install(?:ed|ing)?|updat(?:e|ed|ing)|writ(?:e|ing|ten)|wrote|deploy(?:ed|ing)?|sav(?:e|ed|ing)|pushed|sent|restarted|set up|turn(?:ed|ing)? (?:on|off)|fix(?:ed|ing)?|creat(?:e|ed|ing))\b/i.test(text)
}
