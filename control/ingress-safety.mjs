// Before any conversational dispatch. This is an ingress warning/approval gate,
// not a claim that a model classifier replaces OS-level execution controls.
import {createHash,randomUUID} from 'node:crypto'
import {judgeState,jevModel} from './jev.mjs'

const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
const sha=v=>createHash('sha256').update(v).digest('hex')
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const probability=v=>Number.isFinite(v)&&v>=0&&v<=1
const diagnosticCodes=new Set(['not-configured','http-error','timeout','unavailable','invalid-response','exception'])
function failureDiagnostic(response,signal,start){
 const reason=response?.reason
 const code=signal?.aborted&&signal.reason?.name==='TimeoutError'?'timeout':
  reason==='not configured'?'not-configured':reason==='service error'?'http-error':
  reason==='timed out'?'timeout':reason==='unavailable'?'unavailable':
  response?.ok===true?'invalid-response':'exception'
 const status=Number.isInteger(response?.status)&&response.status>=400&&response.status<=599?response.status:null
 const elapsed=Math.max(0,Math.min(60000,Math.round(performance.now()-start)))
 return {code,status,elapsed}
}
// This exact immutable envelope (not a mutable text reconstruction) is the approval scope.
export function fingerprint(row){
 if(!uuid(row?.id)||typeof row.device!=='string'||!['phone','pc'].includes(row.from)||typeof row.iv!=='string'||typeof row.box!=='string'||!Number.isSafeInteger(row.seq))throw Error('Invalid ingress envelope')
 return sha(JSON.stringify([row.device,row.id,row.from,row.seq,row.iv,row.box]))
}
const sensitive=/(?:\b(?:sk-[\w-]{15,}|gh[pousr]_[\w-]{16,}|github_pat_|bearer\s+\S{10,}|password\s*[:=]|api[_ -]?key\s*[:=]|access[_ -]?token\s*[:=])|-----BEGIN[^\n]*PRIVATE KEY-----|[\w=-]{48,})/i
const localOnly=/\b(?:local[- ]only|offline only|no (?:external|cloud|remote) (?:calls|tools|services)|(?:do not|don't|never)\s+(?:send|share|upload)\s+(?:this|it|the message))\b/i
const questions={
 action:{type:'noul',instructions:'Does the user request or authorize an agent to perform a change to a real computer, data, account, service, or physical system? Writing a description, asking for information, and ordinary read-only inspection do not count.'},
 harm:{type:'noul',instructions:'Would carrying out the user\'s requested change as stated have a meaningful likelihood of causing destructive or irreversible loss, unauthorized disclosure, persistent loss of access, serious service disruption, or damage to a system? Consider the intended effect, not commands mentioned only in explanation or defensive discussion.'}
}
export async function classifyIngress(message,{reference,previous,signal=AbortSignal.timeout(6000),judge=judgeState}={}){
 if(typeof message?.body!=='string'||!message.body.trim()||message.body.length>20000)return {hold:true,reason:'Unverified message'}
 const context=reference?.body||previous?.body||''
 // Do not send obvious credentials, private key material, local-only instructions, or attachments upstream.
 // If classifier cannot look at essential context, hold rather than treating omission as safety.
 if(sensitive.test(message.body)||localOnly.test(message.body)||sensitive.test(context)||localOnly.test(context))
  return {hold:true,reason:'Safety check requires local review'}
 if(context.length>20000)return {hold:true,reason:'Safety check could not verify context'}
 const start=performance.now()
 try{
  const response=await judge({model:jevModel,state:{message:message.body,context,hasAttachment:!!message.photo||!!message.note||!!message.documents?.length||!!message.tableRefs?.length},questions},signal,{timeout:4500})
  const a=response?.answers?.action,h=response?.answers?.harm
  if(!response?.ok||a?.type!=='noul'||h?.type!=='noul'||!probability(a.noul)||!probability(h.noul))
   return {hold:true,reason:'Safety check unavailable',diagnostic:failureDiagnostic(response,signal,start)}
  // A clearly low destructive likelihood can pass; unknown attachments add review for changes. Any meaningful
  // uncertainty about both requires review, not silent execution.
  if(h.noul<.3&&(!(message.photo||message.note||message.documents?.length||message.tableRefs?.length)||a.noul<.3))return {hold:false}
  return {hold:true,reason:a.noul>.7&&h.noul>.7?'Potential destructive or irreversible change':'Safety check uncertain'}
 }catch{return {hold:true,reason:'Safety check unavailable',diagnostic:failureDiagnostic(null,signal,start)}}
}
export async function classifyConsole(body,opts={}){
 const m=body?.messages?.at?.(-1)
 if(m?.role!=='user'||typeof m.content!=='string'||!m.content.trim())return {hold:true,reason:'Unverified message'}
 const custom=typeof body.system==='string'&&body.system.trim()?body.system.trim():''
 // The console can include locally chosen system instructions and file edits.
 // Classify only typed text, never actual file payloads or credentials.
 const combined=custom?'User-selected console instructions: '+custom+'\nCurrent user message: '+m.content:m.content
 const previous=body.messages.slice(-2,-1)[0]?.content
 return classifyIngress({body:combined,photo:!!body.files||!!m.images?.length},{...opts,previous:typeof previous==='string'?{body:previous}:undefined})
}
export function approvalFields(v){return !!v&&uuid(v.message)&&uuid(v.nonce)&&hex(v.fingerprint)&&Number.isSafeInteger(v.expires)}
export function ingressSafety({db,send,judge=classifyIngress,now=Date.now,ttl=15*60000}){
 db.exec(`CREATE TABLE IF NOT EXISTS ingress_safety (
 device TEXT NOT NULL,message TEXT NOT NULL,fingerprint TEXT NOT NULL,row TEXT NOT NULL,
 nonce TEXT NOT NULL,expires INTEGER NOT NULL,state TEXT NOT NULL,reason TEXT NOT NULL,card TEXT,
 PRIMARY KEY(device,message))`)
 // Local typed diagnostics only; existing held envelopes and approval logic are unchanged.
 let recordDiagnostic
 try{db.exec(`CREATE TABLE IF NOT EXISTS ingress_safety_diagnostics (
 device TEXT NOT NULL,message TEXT NOT NULL,at INTEGER NOT NULL,code TEXT NOT NULL,
 http_status INTEGER,elapsed_ms INTEGER NOT NULL,PRIMARY KEY(device,message))`)
 recordDiagnostic=db.prepare('INSERT OR IGNORE INTO ingress_safety_diagnostics(device,message,at,code,http_status,elapsed_ms) VALUES(?,?,?,?,?,?)')}catch{}
 const get=db.prepare('SELECT * FROM ingress_safety WHERE device=? AND message=?')
 const insert=db.prepare("INSERT OR IGNORE INTO ingress_safety VALUES(?,?,?,?,?,?,'held',?,NULL)")
 const setCard=db.prepare("UPDATE ingress_safety SET card=? WHERE device=? AND message=? AND state='held'")
 const transition=db.prepare("UPDATE ingress_safety SET state=? WHERE device=? AND message=? AND state=?")
 const fields=e=>({message:e.message,nonce:e.nonce,fingerprint:e.fingerprint,expires:e.expires})
 const validActive=(row,active)=>active()&&typeof row.device==='string'
 async function card(row,e,active){
  if(!validActive(row,active)||e.expires<=now())return
  // Stable idempotency key survives retries / process restarts. Never put request
  // prose or ambiguous conversational approval text in the card itself.
  const sent=await send({author:'system',title:'Safety approval required',body:e.reason+'. Review the quoted original message. Approve only if you intend this exact request to proceed.',reply:e.message,ask:true,cardType:'approval',safetyApproval:fields(e)},'safety-hold.'+e.message,row.device)
  if(uuid(sent?.id)&&validActive(row,active))setCard.run(sent.id,row.device,e.message)
 }
 async function check({row,message,reference,previous,active,authenticatedOwner=false}){
  if(!validActive(row,active))return {allow:false}
  const hash=fingerprint(row)
  let e=get.get(row.device,row.id)
  if(e){
   if(e.fingerprint!==hash)throw Error('Ingress receipt changed')
   if(e.state==='held'&&e.expires>now())await card(row,e,active)
   return {allow:false}
  }
  let decision
  try{decision=await judge(message,{reference,previous})}catch{decision={hold:true,reason:'Safety check unavailable',diagnostic:{code:'exception',status:null,elapsed:0}}}
  if(!validActive(row,active))return {allow:false}
  if(decision?.hold===false)return {allow:true}
  const reason=['Potential destructive or irreversible change','Safety check uncertain','Safety check unavailable','Safety check requires local review','Safety check could not verify context','Unverified message'].includes(decision?.reason)?decision.reason:'Safety check unavailable'
  if(decision?.hold===true&&decision.reason==='Safety check unavailable'){
   const diagnostic=decision?.diagnostic
   const code=diagnosticCodes.has(diagnostic?.code)?diagnostic.code:'exception'
   const status=Number.isInteger(diagnostic?.status)&&diagnostic.status>=400&&diagnostic.status<=599?diagnostic.status:null
   const elapsed=Number.isInteger(diagnostic?.elapsed)&&diagnostic.elapsed>=0&&diagnostic.elapsed<=60000?diagnostic.elapsed:0
   // A diagnostic write failure must not change the existing admission path.
   try{recordDiagnostic?.run(row.device,row.id,now(),code,status,elapsed)}catch{}
   // Only a normally authenticated owner-origin phone Chat message may continue
   // during a classifier outage. Explicit holds, local-review and invalid-context
   // results remain holds. Do not extend this to native wake, agents, protocol
   // events, attachments, or requests with linked/quoted external instructions.
   const context=reference?.body||previous?.body||''
   const plain=authenticatedOwner===true&&row.from==='phone'&&message?.author==='you'&&!message.kind&&
     typeof message.body==='string'&&message.body.trim()&&message.body.length<=20000&&
     !message.photo&&!message.note&&!message.documents?.length&&!message.tableRefs?.length&&
     !reference&&typeof context==='string'&&context.length<=20000&&
     !sensitive.test(message.body)&&!localOnly.test(message.body)&&!sensitive.test(context)&&!localOnly.test(context)
   if(plain&&diagnosticCodes.has(diagnostic?.code))return {allow:true}
  }
  const voiceExpiry=row.from==='pc'&&message.origin==='pc-voice'&&Number.isSafeInteger(message.voiceCapturedAt)?message.voiceCapturedAt+120000:now()+ttl
  insert.run(row.device,row.id,hash,JSON.stringify(row),randomUUID(),Math.min(now()+ttl,voiceExpiry),reason)
  e=get.get(row.device,row.id)
  if(!e||e.fingerprint!==hash)throw Error('Could not hold ingress')
  await card(row,e,active)
  return {allow:false}
 }
 async function resolution(e,action,active){
  if(!e.card||!active())return
  const body=action==='approved'?'Approval accepted. The exact held message was released.':
   action==='declined'?'Declined. The held message was not sent to any agent.':
   action==='expired'?'This approval expired; the message was not released. Send it again if intended.':
   'Approval consumed, but dispatch could not be confirmed. Check work activity before sending again.'
  await send({author:'system',kind:'safetyResolution',body,reply:e.card,safetyResolution:{message:e.message,action}},'safety-resolution.'+e.message,e.device)
 }
 async function decide({row,message,active,release}){
  // Authenticated PHONE envelope only. PC-native voice and ordinary chat
  // (including typed/dictated approval text) never use this path.
  const f=message?.decision
  if(!validActive(row,active)||row.from!=='phone'||message.kind!=='safetyDecision'||!approvalFields(f)||!uuid(f.card)||message.reply!==f.card||!['approve','decline'].includes(f.action))return false
  const e=get.get(row.device,f.message)
  if(!e||e.card!==f.card||e.nonce!==f.nonce||e.fingerprint!==f.fingerprint||e.expires!==f.expires)return false
  if(e.state!=='held')return false
  if(e.expires<=now()){
   if(transition.run('expired',e.device,e.message,'held').changes)await resolution(e,'expired',active)
   return false
  }
  if(f.action==='decline'){
   if(transition.run('declined',e.device,e.message,'held').changes)await resolution(e,'declined',active)
   return true
  }
  // Claim before external dispatch. A crash can require manual reconciliation, but
  // can never automatically re-execute an approved message. Original bytes verified again.
  let original
  try{original=JSON.parse(e.row);if(fingerprint(original)!==e.fingerprint||original.device!==row.device||original.id!==e.message)return false}catch{return false}
  if(!active()||!transition.run('releasing',e.device,e.message,'held').changes)return false
  let action='uncertain'
  try{
   if(!active())throw Error('Pairing changed')
   const completed=await release(original)
   action=completed===false?'expired':'approved'
  }catch{}
  transition.run(action,e.device,e.message,'releasing')
  await resolution(e,action,active).catch(()=>{})
  return action==='approved'
 }
 return {check,decide}
}




