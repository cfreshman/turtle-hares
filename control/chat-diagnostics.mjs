// Read-only projection for a message in the currently paired conversation.
// This must never call the ordinary job-read handler (it acknowledges handoffs).
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const safeWord=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,63}$/i.test(v)?v:undefined
const time=v=>Number.isSafeInteger(v)&&v>=0?v:undefined
const stages=new Set(['handoff','workspace','restore-session','provider-availability','read-attachments','resume-turn','start-turn','save-and-deliver','save-transcript','deliver-reply'])
const categories=new Set(['provider','session','transport','unknown'])
const codes=new Set(['authentication','permission','rate-limit','quota','bad-request','model-unavailable','context-limit','provider-error','timeout','connection-reset','connection-refused','dns','network','tls','session-setup','session-error','missing-reply','durable-recovery'])
const httpStatus=v=>Number.isInteger(v)&&v>=400&&v<=599?v:undefined
const transportMap=new Map([
 ['ETIMEDOUT','timeout'],['UND_ERR_CONNECT_TIMEOUT','timeout'],['UND_ERR_HEADERS_TIMEOUT','timeout'],['UND_ERR_BODY_TIMEOUT','timeout'],
 ['ECONNRESET','connection-reset'],['EPIPE','connection-reset'],['UND_ERR_SOCKET','connection-reset'],['ECONNREFUSED','connection-refused'],
 ['ENOTFOUND','dns'],['EAI_AGAIN','dns'],['ENETUNREACH','network'],['EHOSTUNREACH','network'],
 ['CERT_HAS_EXPIRED','tls'],['UNABLE_TO_VERIFY_LEAF_SIGNATURE','tls'],['DEPTH_ZERO_SELF_SIGNED_CERT','tls']
])
const providerMap=new Map([
 ['invalid_api_key','authentication'],['authentication_error','authentication'],['permission_denied','permission'],
 ['rate_limit_exceeded','rate-limit'],['insufficient_quota','quota'],['context_length_exceeded','context-limit'],['model_not_found','model-unavailable']
])
function statusCode(status){
 return status===401?'authentication':status===403?'permission':status===429?'rate-limit':status===402?'quota':
   status===404?'model-unavailable':status===400?'bad-request':status>=500?'provider-error':undefined
}
// Only enum values and numeric HTTP status may leave the receiver.
export function safePiFailure(stage,status,at,details){
 const category=categories.has(details?.category)?details.category:undefined
 const code=codes.has(details?.code)?details.code:undefined
 return {kind:'piFailure',stage:stages.has(stage)?stage:'unknown',status:httpStatus(status),at:time(at),
   ...(category?{category}:{}),...(code?{code}:{})}
}
export function classifyPiFailure(error,at,{stage='unknown',hint,assistant=false}={}){
 const known=error?.piDiagnostic
 if(known)return safePiFailure(stage,known.status,at,known)
 let status=httpStatus(error?.status??error?.statusCode)
 // Some SDK errors only retain a formatted string. Extract a status only
 // from a known prefix and discard the string; never log the provider body.
 if(assistant&&!status&&typeof error?.errorMessage==='string'){
   const prefix=error.errorMessage.slice(0,128)
   const match=/^(?:HTTP(?: error)?\s+|(?:API|OpenRouter|Provider) error[: (]+)?([45]\d\d)(?=\s|:|\)|$)/i.exec(prefix)
   if(match)status=httpStatus(Number(match[1]))
 }
 const direct=error?.code,cause=error?.cause?.code
 let code=transportMap.get(direct)||transportMap.get(cause)
 if(!code&&(error?.name==='TimeoutError'||error?.cause?.name==='TimeoutError'))code='timeout'
 if(code)return safePiFailure(stage,status,at,{category:'transport',code})
 code=providerMap.get(direct)||providerMap.get(error?.error?.code)||statusCode(status)
 if(status||code)return safePiFailure(stage,status,at,{category:'provider',code:code||'provider-error'})
 if(assistant)return safePiFailure(stage,status,at,{category:'provider',code:'provider-error'})
 if(['session-setup','session-error','missing-reply','durable-recovery'].includes(hint))return safePiFailure(stage,status,at,{category:'session',code:hint})
 if(stage==='provider-availability')return safePiFailure(stage,status,at,{category:'provider',code:'provider-error'})
 if(['workspace','restore-session','save-transcript'].includes(stage))return safePiFailure(stage,status,at,{category:'session',code:'session-error'})
 return safePiFailure(stage,status,at,{category:'unknown'})
}
// Only a normalized failure may become an automation history label.
export function automationFailureSummary(failure){
 const safe=safePiFailure(failure?.stage,failure?.status,failure?.at,failure);
 const readable=value=>value.replaceAll('-',' ');
 return 'Automation failed: '+readable(safe.stage)+' / '+readable(safe.code||safe.category||'unknown')+(safe.status?' (HTTP '+safe.status+')':'');
}
export function piDiagnosticError(message,error,options){
 const result=new Error(message)
 result.piDiagnostic=classifyPiFailure(error,undefined,options)
 return result
}
export async function chatDiagnostics({db,mobile},message){
 if(typeof message!=='string'||!idPattern.test(message))throw Error('Select a paired Chat message.')
 const device=mobile?.currentDevice?.()
 if(!device||!mobile.owns(device))throw Error('No active pairing.')
 const ref=db.prepare('SELECT job FROM phone_receipts WHERE device=? AND message=?').get(device,message)
 if(!ref)return {message,state:'no-recorded-job'}
 if(ref.job==='status')return {message,state:'status-shortcut'}
 const data=db.prepare('SELECT data FROM jobs WHERE id=?').get(ref.job)
 if(!data)return {message,state:'job-unavailable'}
 const j=JSON.parse(data.data)
 if(j.phone?.device!==device||j.phone?.message!==message)throw Error('No current paired request.')
 const w=j.desktop?.worker
 const events=db.prepare('SELECT seq,kind,at FROM updates WHERE id=? ORDER BY seq DESC LIMIT 101').all(j.id)
 const truncated=events.length>100
 const timeline=events.slice(0,100).reverse().map(e=>({seq:time(e.seq),state:safeWord(e.kind),at:time(e.at)}))
 const pi=w?.kind==='pi'?await mobile.piDiagnostic?.(j.id,device):undefined
 if(!mobile.owns(device)||mobile.currentDevice()!==device)throw Error('Pairing changed.')
 // Delivery and local Pi bookkeeping are independent observations.
 // An answered message must not be reported as an undelivered model failure.
 const replyRecorded=!!j.phone.sent
 const outcome=replyRecorded?(pi?.failure||pi?.state==='failed'?'reply-recorded-with-pi-error':'reply-recorded'):
   pi?.failure||pi?.state==='failed'?'pi-failed-before-recorded-reply':
   j.status==='answered'?'answer-without-recorded-reply':'no-recorded-reply'
 return {message,job:j.id,state:safeWord(j.status),outcome,type:safeWord(j.type),updated:time(j.updated),
   route:{delivery:safeWord(j.desktop?.state),workerState:safeWord(w?.state),workerKind:safeWord(w?.kind),
     sentAt:time(w?.sentAt),startedAt:time(w?.startedAt),acknowledgedAt:time(w?.acknowledgedAt)},
   acknowledged:!!j.phone.ack,replyRecorded,checkpointState:safeWord(j.work?.state),
   timeline,truncated,...(pi?{pi}:{})}
}
