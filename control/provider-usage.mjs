import {access} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
const repo=fileURLToPath(new URL('..',import.meta.url))
const amount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<1e9?v:null
const subtract=(a,b)=>amount(a)!==null&&amount(b)!==null?Math.max(0,a-b):null
const reported=(a,b)=>a!==null&&b!==null?a+b:null
export function openRouterSnapshot(credit,key){
 const purchased=subtract(credit?.total_credits,credit?.total_usage),grants=subtract(credit?.grant_credits,credit?.grant_usage)
 // Omitted optional grants fields are unknown, never a claim of zero grant balance.
 return {available:reported(purchased,grants),purchased,grants,keyRemaining:amount(key?.limit_remaining),keyLimit:amount(key?.limit),
  keyReset:['daily','weekly','monthly'].includes(key?.limit_reset)?key.limit_reset:null,
  byokIncluded:typeof key?.include_byok_in_limit==='boolean'?key.include_byok_in_limit:null,
  platformMonth:amount(key?.usage_monthly),byokMonth:amount(key?.byok_usage_monthly)}
}
export function budgetSnapshot(or){
 // This proxy counts BYOK list-price usage for all providers, NOT the OpenAI bill.
 // Direct OpenAI calls and historic spend are missing. Never enforce this budget.
 const spend=amount(or?.byokMonth)
 return {monthly:100,estimatedRemaining:spend===null?null:Math.max(0,100-spend),estimatedSpend:spend,
  basis:'All BYOK estimate; direct OpenAI usage not included'}
}
const safe=fn=>Promise.resolve().then(fn).catch(()=>null)
async function routerKey(){
 // Read-only installed Pi SDK; no profile creation, refresh, token output or arbitrary auth command.
 for(const base of ['messages/node_modules','work/puli-pi-sdk-check/node_modules']){
  const p=join(repo,base,'@earendil-works/pi-coding-agent/dist/core/auth-storage.js')
  if(!await safe(async()=>{await access(p);return true}))continue
  const {ReadOnlyAuthStorage}=await import(pathToFileURL(p).href)
  const c=await new ReadOnlyAuthStorage().read('openrouter')
  if(c?.type==='api_key'&&/^sk-or-v1-[a-f0-9]{64}$/i.test(c.key||''))return c.key
 }
}
async function routerEndpoint(endpoint,key,fetcher){
 if(!key||!['credits','key'].includes(endpoint))return null
 try{const r=await fetcher('https://openrouter.ai/api/v1/'+endpoint,{headers:{Authorization:'Bearer '+key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)})
 if(!r.ok)return null
 return (await r.json()).data??null}catch{return null}
}
export async function readRouter({getKey=routerKey,fetcher=globalThis.fetch}={}){
 const key=await safe(getKey)
 if(!key)return null
 const [credits,meta]=await Promise.all(['credits','key'].map(e=>routerEndpoint(e,key,fetcher)))
 if(!credits&&!meta)return null
 return openRouterSnapshot(credits,meta)
}
function windowOf(w){
 if(!w||!Number.isFinite(w.usedPercent)||w.usedPercent<0||w.usedPercent>100||!Number.isSafeInteger(w.windowDurationMins)||w.windowDurationMins<=0||w.windowDurationMins>525600)return null
 return {remaining:Math.max(0,100-w.usedPercent),minutes:w.windowDurationMins,resetsAt:Number.isSafeInteger(w.resetsAt)&&w.resetsAt>0?w.resetsAt*1000:null}
}
export function codexSnapshot(result){
 const r=result?.rateLimitsByLimitId?.codex??result?.rateLimits
 if(!r)return null
 const windows=[windowOf(r.primary),windowOf(r.secondary)].filter(Boolean)
 const credit=r.credits?.balance
 const credits=typeof credit==='string'&&/^\d+(?:\.\d{1,12})?$/.test(credit)?amount(Number(credit)):null
 return windows.length||credits!==null?{windows,credits,unlimited:r.credits?.unlimited===true}:null
}
async function localCodex(){
 if(process.platform!=='win32'||!process.env.APPDATA)return null
 const path=join(process.env.APPDATA,'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
 try{await access(path);return path}catch{return null}
}
export async function readCodex({getExe=localCodex,spawnProcess=spawn}={}){
 const path=await safe(getExe);if(!path)return null
 return new Promise(resolve=>{
  let settled=false,p,rl,t
  function done(result){if(settled)return;settled=true;clearTimeout(t);rl?.close();p?.kill();resolve(result)}
  try{
   p=spawnProcess(path,['app-server','--listen','stdio://'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
   p.once('error',()=>done(null));p.once('exit',()=>done(null));p.stdin.on('error',()=>done(null))
   const send=row=>p.stdin.write(JSON.stringify(row)+'\n')
   rl=createInterface({input:p.stdout})
   rl.on('line',line=>{if(line.length>200000){done(null);return}let m;try{m=JSON.parse(line)}catch{return}
    if(m.id===1){if(m.error)return done(null);send({method:'initialized'});send({id:2,method:'account/rateLimits/read'})}
    if(m.id===2)done(m.error?null:codexSnapshot(m.result))
   })
   t=setTimeout(()=>done(null),8000);t.unref?.()
   send({id:1,method:'initialize',params:{clientInfo:{name:'TH-provider-usage',version:'1.0'}}})
  }catch{done(null)}
 })
}
export function makeProviderUsageReader({router=readRouter,codex=readCodex,clock=Date.now,ttl=120000}={}){
 let cache=null,inFlight=null,lastAttempt=0
 return async()=>{
  if(cache&&clock()-lastAttempt<ttl)return cache
  if(inFlight)return inFlight
  lastAttempt=clock()
  inFlight=Promise.all([safe(router),safe(codex)]).then(([or,cx])=>{
   const now=clock(),previous=cache
   cache={at:now,openrouter:or?{at:now,value:or}:previous?.openrouter??null,codex:cx?{at:now,value:cx}:previous?.codex??null,
    openai:or?{at:now,value:budgetSnapshot(or)}:previous?.openai??null}
   return cache
  }).finally(()=>{inFlight=null})
  return inFlight
 }
}
export const readProviderUsage=makeProviderUsageReader()
