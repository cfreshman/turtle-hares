import {lstatSync,readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'

const file=new URL('../.env.local',import.meta.url)
// TypeSafe currently maps jev-latest to 1.14.0. Record the returned model separately.
export const jevModel='jev-1.16.0'
function projectKey(){
  try{
    const s=lstatSync(file)
    if(!s.isFile()||s.nlink!==1||s.size>65536)return
    const key=parseEnv(readFileSync(file,'utf8')).TYPESAFE_API_KEY
    if(/^[\w.=-]{24,512}$/.test(key||''))return key
  }catch{}
}

// Server side only. The handler constructs the narrow typed questions.
// Never give the project credential to a browser, worker or a model.
export async function judgeState(payload,signal,{getKey=projectKey,request=fetch,timeout=2300}={}){
  const key=getKey()
  if(!key)return {ok:false,reason:'not configured'}
  const start=performance.now();let phase='fetch',headersAt
  const elapsed=()=>Math.round(performance.now()-start)
  const timing=()=>({milliseconds:elapsed(),phase,...(headersAt!==undefined?{headersMs:Math.round(headersAt-start),bodyMs:Math.round(performance.now()-headersAt)}:{})})
  const lease=AbortSignal.any([signal,AbortSignal.timeout(timeout)])
  try{
    const response=await request('https://api.typesafe.ai/v1/systemone',{
      method:'POST',signal:lease,redirect:'error',
      headers:{...(payload.assets?{'TypeSafe-Danger-Zone-Images':'true'}:{}),Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(payload)})
    headersAt=performance.now();phase='headers';if(!response.ok)return {ok:false,reason:'service error',status:response.status,timing:timing()}
    phase='body';const value=await response.json()
    lease.throwIfAborted()
    return {ok:true,answers:value.answers,model:String(value.model||'unreported').slice(0,40),ms:elapsed(),timing:timing(),
      ...(Number.isSafeInteger(value.usage?.input_tokens)?{inputTokens:value.usage.input_tokens}:{})}
  }catch{if(signal.aborted&&signal.reason?.name!=='TimeoutError')signal.throwIfAborted();return {ok:false,reason:lease.aborted?'timed out':'unavailable',timing:timing()}}
}
export const jevTool={type:'function',function:{
  name:'jev_decide',
  description:'Consult TypeSafe Jev externally for one focused, non-sensitive judgment. Never supply conversations, private notes, identifying information, code, credentials or files. You decide what to do with the result.',
  parameters:{type:'object',additionalProperties:false,required:['type','question','state'],properties:{
    type:{type:'string',enum:['predicate','choice','score']},
    question:{type:'string',maxLength:240,description:'One concise question.'},
    state:{type:'string',maxLength:800,description:'Only the anonymous facts needed for this decision.'},
    options:{type:'array',maxItems:8,items:{type:'string',maxLength:120},description:'Choice: 2–8 distinct alternatives. Score: 2–8 ordered levels, lowest first, indexed from 0. Predicate: omit.'}
  }}
}}

export function jevEnabled(body){
  if(body.files||body.preview||body.comparing||body.trial||body.allowJev===false)return false
  // Interactive requests can opt in by naming Jev. Other callers opt in explicitly.
  const query=body.messages?.at(-1)?.content||''
  if(body.allowJev!==true&&!(body.interactive&&/\b(?:ask|use|consult|call|with|via)\s+jev\b/i.test(query)))return false
  if(/\b(?:don't|do not|never|without|no)\s+(?:(?:use|consult|call|ask)\s+)?jev\b/i.test(query))return false
  if(body.messages?.some(m=>/Attached file \(|\blocal[- ]only\b|\boffline only\b|\bno (?:external|cloud|remote) (?:calls|tools|services)\b/i.test(m.content)))return false
  return !!projectKey()
}

const sensitive=/[\x00-\x1f]|(?:^|\s)(?:user|assistant|system|developer|Cyrus|tool)\s*:|(?:\b(?:sk-|gh[pousr]_|github_pat_|Bearer\s|private key|password|secret|api[_ -]?key|access[_ -]?token|coreMemory|private notes?)|[\w.-]+@[\w.-]+|https?:\/\/|[A-Za-z]:\\|[\w=-]{32,}|[{}])/i
// Block copied excerpts even when the model omits transcript labels.
export function copiesContext(args,body){
  const parts=[args?.question,args?.state,...(Array.isArray(args?.options)?args.options:[])]
  const tokens=s=>String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
  const excluded=[...(body.coreMemory||[]).map(m=>m.note),...(body.messages||[]).slice(0,-1).map(m=>m.content)]
  return excluded.some(s=>{
    const words=tokens(s)
    if(!words.length)return false
    const text=' '+words.join(' ')+' ',n=Math.min(6,words.length)
    return parts.some(part=>{
      const w=tokens(part)
      for(let i=0;i<=w.length-n;i++)if(text.includes(' '+w.slice(i,i+n).join(' ')+' '))return true
      return false
    })
  })
}
const valid=(s,max)=>typeof s==='string'&&s.length<=max&&s.trim()&&!sensitive.test(s)
// Only the trusted caller can supply image bytes, never model-generated arguments or a URL.
function attachImage(body,image){
  if(typeof image!=='string'||image.length>4_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(image))return false
  const format=image.startsWith('iVBORw0KGgo')?'png':image.startsWith('/9j/')?'jpg':null
  if(!format)return false
  const ref='th-image-'+crypto.randomUUID()
  body.assets={[ref]:{type:'image',format,data_base64:image}}
  body.state={facts:body.state,photo:ref}
  return true
}
function payload(args){
  if(!args||Object.keys(args).some(k=>!['type','question','state','options'].includes(k)))return
  const {type,question,state,options=[]}=args
  if(!valid(question,240)||!valid(state,800)||!Array.isArray(options)||!['predicate','choice','score'].includes(type))return
  if(type==='predicate'?options.length:options.length<2||options.length>8)return
  if(!options.every(o=>valid(o,120))||new Set(options.map(o=>o.trim().toLowerCase())).size!==options.length)return
  const query={type:type==='predicate'?'noul':type,instructions:question}
  if(type==='choice')query.criteria=Object.fromEntries(options.map((o,i)=>['option'+i,o]))
  if(type==='score')query.criteria=options
  return {model:jevModel,state,questions:{decision:query}}
}

const probability=x=>Number.isFinite(x)&&x>=0&&x<=1
function result({type,options},answer){
  if(type==='predicate'&&answer?.type==='noul'&&probability(answer.noul)){
    const p=answer.noul
    return {type,value:p>.7?true:p<.3?false:null,probabilityYes:p,confidence:Math.max(p,1-p)}
  }
  if(answer?.type!==type||!probability(answer.confidence))return
  const confidence=answer.confidence
  if(type==='choice'){
    const index=options.findIndex((_,i)=>answer.choice==='option'+i)
    if(index>=0)return {type,index,choice:options[index],confidence}
  }
  if(type==='score'&&Number.isFinite(answer.score)&&answer.score>=0&&answer.score<=options.length-1)
    return {type,score:answer.score,confidence}
}

// No implicit context. Only the validated fields above can enter the request.
// Discard raw responses, headers and errors. The caller receives data, never instructions.
export async function decide(args,signal,{getKey=projectKey,request=fetch,timeout=8000,image}={}){
  signal.throwIfAborted()
  const body=payload(args)
  if(!body)return {ok:false,error:'Invalid or sensitive input. Use a short anonymous decision.'}
  if(image!==undefined&&!attachImage(body,image))return {ok:false,error:'Invalid approved image.'}
  const key=getKey()
  if(!key)return {ok:false,error:'Jev is not configured.'}
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(timeout)])
  try{
    const response=await request('https://api.typesafe.ai/v1/systemone',{
      method:'POST',signal:deadline,redirect:'error',
      headers:{...(image?{'TypeSafe-Danger-Zone-Images':'true'}:{}),Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)
    })
    if(!response.ok)return {ok:false,error:'Jev unavailable',status:response.status}
    const answer=result(args,(await response.json())?.answers?.decision)
    deadline.throwIfAborted()
    return answer?{ok:true,...answer}:{ok:false,error:'Invalid Jev result.'}
  }catch{
    signal.throwIfAborted()
    return {ok:false,error:deadline.aborted?'Jev timed out.':'Jev unavailable.'}
  }
}
