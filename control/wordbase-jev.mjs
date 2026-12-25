// One blind judgment for an entire spelling. Neither writer identity nor any
// earlier grade belongs in this payload. Keep the project key inside judgeState.
import {judgeState,jevModel} from './jev.mjs'
import {fingerprint} from './wordbase-index.mjs'
const question={type:'score',instructions:'How good is this whole American English dictionary entry? Penalize false senses, missing common meanings and repetition.',
 criteria:['Wrong or unusable','Major error or omission','Partly useful, needs edits','Good with minor flaws','Accurate, clear, distinct and complete']}
export const rubric=fingerprint([jevModel,question])
const privateText=/[\u0000-\u001f]|https?:\/\/|[^\s@]+@[^\s@]+|(?:\bBearer\s+\S{10}|sk-[\w-]{14}|gh[pousr]_\w{18}|github_pat_|BEGIN [A-Z ]*PRIVATE KEY)|[A-Za-z]:\\|[a-zA-Z0-9_-]{43,}/i
export function payloadFor(word,senses){
 if(!/^[a-z]{1,32}$/.test(word)||!Array.isArray(senses)||!senses.length||
    senses.some(s=>typeof s!=='string'||!s.trim()||privateText.test(s)))throw Error('No shareable definitions.')
 const state=word+'\n'+senses.join('\n')
 if(Buffer.byteLength(state)>16000)throw Error('Entry exceeds whole-entry budget.')
 return {model:jevModel,state,questions:{entry:question}}
}
export const priceAt=at=>at>=Date.UTC(2026,11,16)&&at<Date.UTC(2027,0,1)?21:42 // USD billionths per input token
export function scoreService(store,{judge=judgeState,now=Date.now}={}){
 const {db,transaction}=store
 db.exec("CREATE TABLE IF NOT EXISTS jev_calls(id INTEGER PRIMARY KEY,hash TEXT,rubric TEXT,started INTEGER,finished INTEGER,state TEXT,reason TEXT,tokens INTEGER,ms INTEGER,cost INTEGER,distribution TEXT);"+
 "CREATE INDEX IF NOT EXISTS jev_call_revision ON jev_calls(hash,rubric,id);"+
 "CREATE UNIQUE INDEX IF NOT EXISTS jev_inflight ON jev_calls(hash,rubric) WHERE state='pending';"+
 "CREATE INDEX IF NOT EXISTS score_rank ON scores(rubric,score);")
 const scoreRow=db.prepare("SELECT * FROM scores WHERE hash=? AND rubric=?")
 const last=db.prepare("SELECT * FROM jev_calls WHERE hash=? AND rubric=? ORDER BY id DESC LIMIT 1")
 // Accounting updates happen in the same transaction as the call receipt.
 // Reserve a maximum-length question until measured usage replaces the hold.
 db.exec("CREATE TABLE IF NOT EXISTS jev_ledger(k INTEGER PRIMARY KEY,calls INTEGER,nanos INTEGER);"+
   "INSERT OR IGNORE INTO jev_ledger SELECT 1,COUNT(*),COALESCE(SUM(COALESCE(cost,CASE WHEN state IN ('pending','uncertain') THEN 32768*42 ELSE 0 END)),0) FROM jev_calls;"+
   "CREATE TRIGGER IF NOT EXISTS jev_charge AFTER INSERT ON jev_calls BEGIN UPDATE jev_ledger SET calls=calls+1,nanos=nanos+coalesce(NEW.cost,1376256) WHERE k=1; END;"+
   "CREATE TRIGGER IF NOT EXISTS jev_reconcile AFTER UPDATE ON jev_calls BEGIN UPDATE jev_ledger SET nanos=nanos-coalesce(OLD.cost,CASE WHEN OLD.state IN ('pending','uncertain') THEN 1376256 ELSE 0 END)+coalesce(NEW.cost,CASE WHEN NEW.state IN ('pending','uncertain') THEN 1376256 ELSE 0 END) WHERE k=1; END;")
 const existing=key=>scoreRow.get(key,rubric)
 function stats(){
   const calls=db.prepare('SELECT count(*) attempts,count(tokens) measured,coalesce(sum(tokens),0) tokens,coalesce(sum(cost),0) nanos,sum(state=\'pending\') pending,sum(state=\'uncertain\') uncertain FROM jev_calls WHERE rubric=?').get(rubric)
   const counts=db.prepare('SELECT count(*) processed,sum(e.readable) readable,count(s.score) rated,round(avg(s.score),2) average,round(min(s.score),2) minimum FROM entries e LEFT JOIN scores s ON s.hash=e.current AND s.rubric=?').get(rubric)
   return {...calls,estimatedUSD:calls.nanos/1e9,...counts}
 }
 // A timed-out request might already have been billed. Keep that receipt
 // visible instead of automatically purchasing a duplicate on restart.
 function recover(){
   db.prepare("UPDATE jev_calls SET state='uncertain',reason='interrupted',finished=? WHERE state='pending' AND started<?").run(now(),now()-120000)
 }
 async function rate(key,{limit,ceiling,signal=AbortSignal.timeout(15000)}={}){
   if(existing(key))return {...existing(key),cached:true}
   const row=db.prepare('SELECT word,senses FROM revisions WHERE hash=?').get(key)
   if(!row)throw Error('Unknown revision.')
   const payload=payloadFor(row.word,JSON.parse(row.senses))
   const at=now(),price=priceAt(at)
   const lease=transaction(()=>{
     if(existing(key))return {cached:true}
     const prior=last.get(key,rubric)
     if(prior&&['pending','uncertain','blocked'].includes(prior.state))return {waiting:prior.state}
     if(prior?.state==='retry'&&at<prior.finished+15000)return {waiting:'backoff'}
     if(!Number.isInteger(limit)||!Number.isFinite(ceiling)||ceiling<=0)throw Error('Specify a paid call and dollar limit.')
     const spent=db.prepare('SELECT calls AS n,nanos AS billed FROM jev_ledger WHERE k=1').get()
     if(spent.n>=limit||spent.billed+32768*42>ceiling*1e9)return {waiting:'budget'}
     return {id:db.prepare("INSERT INTO jev_calls(hash,rubric,started,state) VALUES(?,?,?,'pending')").run(key,rubric,at).lastInsertRowid}
   })
   if(lease.cached)return {...existing(key),cached:true}
   if(lease.waiting)return lease
   let response
   try{response=await judge(payload,signal,{timeout:12000})}catch{response={ok:false,reason:'interrupted'}}
   const a=response.answers?.entry
   const valid=response.ok&&response.model===jevModel&&a?.type==='score'&&Number.isFinite(a.score)&&a.score>=0&&a.score<=4
   const tokens=Number.isSafeInteger(response.inputTokens)&&response.inputTokens>0?response.inputTokens:null
   const ms=response.ms??now()-at
   return transaction(()=>{
     const state=valid?'done':response.status===429?'retry':response.ok||response.status>=400&&response.status<500||response.reason==='not configured'?'blocked':'uncertain'
     const reason=valid?null:response.ok?'malformed answer':String(response.status||response.reason||'no answer')
     const cost=tokens?tokens*price:response.ok?32768*price:null
     db.prepare('UPDATE jev_calls SET finished=?,state=?,reason=?,tokens=?,cost=?,ms=?,distribution=? WHERE id=?')
       .run(now(),state,reason,tokens,cost,ms,JSON.stringify(a?.probabilities||null),lease.id)
     if(!valid)return {waiting:state,reason}
     db.prepare('INSERT OR IGNORE INTO scores(hash,rubric,score,model,tokens,ms,at) VALUES (?,?,?,?,?,?,?)')
       .run(key,rubric,Math.round(a.score*2500)/100,jevModel,tokens,ms,now())
     return existing(key)
   })
 }
 return {rate,stats,recover,existing}
}
