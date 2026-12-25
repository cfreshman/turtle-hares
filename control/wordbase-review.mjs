import {readFileSync,existsSync,writeFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {activeWords,fingerprint,wordRoot} from './wordbase-index.mjs'
import {rubric,scoreService,payloadFor} from './wordbase-jev.mjs'
import {inspectMeanings,wordPrompt} from './wordbase-spark.mjs'

export function reviewer(store,{judge,now=Date.now}={}){
 const {db,transaction}=store,api=scoreService(store,{judge,now})
 const attempts="CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,rubric TEXT,pass INTEGER,word TEXT,prior TEXT,old REAL,job TEXT,candidate TEXT,score REAL,gain REAL,decision TEXT,started INTEGER,finished INTEGER,UNIQUE(rubric,pass,word,prior));"
 // A better revision may still be the worst entry. Let it compete immediately.
 // A failed revision has to wait until the next sweep, so it cannot monopolize the budget.
 const schema=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='attempts'")
 if(schema.get()?.sql.includes('UNIQUE(rubric,pass,word)'))transaction(()=>{
   if(!schema.get()?.sql.includes('UNIQUE(rubric,pass,word)'))return
   db.exec('ALTER TABLE attempts RENAME TO earlier_attempts;'+attempts+
     'INSERT INTO attempts SELECT * FROM earlier_attempts;DROP TABLE earlier_attempts;')
 })
 db.exec(attempts+
   "CREATE INDEX IF NOT EXISTS attempt_queue ON attempts(rubric,decision,id);"+
   "CREATE INDEX IF NOT EXISTS attempt_word ON attempts(rubric,word,pass);"+
   "CREATE TABLE IF NOT EXISTS review_state(rubric TEXT PRIMARY KEY,pass INTEGER,next INTEGER);")
 db.prepare('INSERT OR IGNORE INTO review_state VALUES(?,1,0)').run(rubric)
 const state=()=>db.prepare('SELECT * FROM review_state WHERE rubric=?').get(rubric)
 const inventory=()=>db.prepare('SELECT * FROM ingest').get()
 const current=word=>db.prepare('SELECT current FROM entries WHERE word=?').get(word)?.current
 const head=hash=>db.prepare('SELECT * FROM revisions WHERE hash=?').get(hash)
 const pending=()=>db.prepare("SELECT * FROM attempts WHERE rubric=? AND decision IN ('writing','rating') ORDER BY id LIMIT 3").all(rubric)
 const first=db.prepare("SELECT seq,current AS hash,word,readable FROM entries WHERE seq>? ORDER BY seq LIMIT 1")
 function summarize(){
   const {pass,next}=state()
   const stats=api.stats(),s=inventory()
   const window=Number(stats.rated||0)
   const percentiles=[.1,.5,.9].map(p=>window?db.prepare('SELECT s.score FROM scores s JOIN entries e ON e.current=s.hash WHERE s.rubric=? ORDER BY score LIMIT 1 OFFSET ?').get(rubric,Math.floor(p*window)).score:null)
   const recent=db.prepare("SELECT id,gain,decision FROM attempts WHERE rubric=? AND finished IS NOT NULL ORDER BY id DESC LIMIT 200").all(rubric)
   const group=rows=>({n:rows.length,improved:rows.filter(r=>r.gain>0).length,meanGain:rows.length?+(rows.reduce((n,r)=>n+r.gain,0)/rows.length).toFixed(3):null})
   const last=group(recent.slice(0,100)),previous=group(recent.slice(100))
   const trend=previous.n<100?'collecting data':last.meanGain<.25&&previous.meanGain<.25?'little change':last.meanGain<previous.meanGain?'slowing':'steady or rising'
   const recentRatings=db.prepare("SELECT COUNT(*) n,MIN(at) first,MAX(at) last FROM (SELECT at FROM scores WHERE rubric=? ORDER BY at DESC LIMIT 100)").get(rubric)
   const rate=recentRatings.n>1&&recentRatings.last>recentRatings.first?Math.round((recentRatings.n-1)*3600000/(recentRatings.last-recentRatings.first)):null
   const lowest=db.prepare("SELECT e.word,s.score FROM entries e JOIN scores s ON s.hash=e.current WHERE s.rubric=? ORDER BY s.score,e.seq LIMIT 8").all(rubric)
   const history=db.prepare("SELECT pass,COUNT(*) tried,SUM(CASE WHEN gain>0 THEN 1 ELSE 0 END) improved,ROUND(AVG(gain),3) meanGain FROM attempts WHERE rubric=? AND finished IS NOT NULL GROUP BY pass ORDER BY pass DESC LIMIT 20").all(rubric)
   const usage=db.prepare("SELECT SUM(state='retry') retries, SUM(state='blocked') blocked, ROUND(AVG(ms)) meanMs,ROUND(AVG(tokens),1) meanTokens FROM jev_calls WHERE rubric=?").get(rubric)
   return {...stats,...usage,rate,lowest,total:s.total,cursor:next,pass,percentiles,last,previous,trend,history}
 }
 function pick(){
   const active=pending()
   if(active.length)return active
   const s=inventory()
   if(s.processed<s.total)return []
   return transaction(()=>{
     if(pending().length)return pending()
     const phase=state()
     if(phase.next<s.processed)return []
     // A missing definition is never sent as a zero-quality answer. Ask the
     // local model to produce one first. Never silently skip a missing grade.
     const holes=db.prepare('SELECT word,current FROM entries WHERE readable=0 ORDER BY seq LIMIT 3').all()
     const unscored=db.prepare('SELECT 1 FROM entries e LEFT JOIN scores s ON s.hash=e.current AND s.rubric=? WHERE e.readable=1 AND s.hash IS NULL LIMIT 1').get(rubric)
     if(unscored)return []
     let rows
     if(holes.length){
       rows=db.prepare('SELECT e.word,e.current,NULL AS score FROM entries e WHERE e.readable=0 AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.word=e.word AND a.rubric=? AND a.pass=0) ORDER BY seq LIMIT 3').all(rubric)
     }else{
       rows=db.prepare('SELECT e.word,e.current,s.score FROM scores s JOIN entries e ON e.current=s.hash WHERE s.rubric=? AND s.score<100 AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.word=e.word AND a.rubric=? AND a.pass=? AND a.prior=e.current) ORDER BY s.score,e.seq LIMIT 3').all(rubric,rubric,phase.pass)
     }
     if(!rows.length)return []
     const add=db.prepare("INSERT INTO attempts(rubric,pass,word,prior,old,decision,started) VALUES(?,?,?,?,?,'writing',?)")
     for(const r of rows)add.run(rubric,holes.length?0:phase.pass,r.word,r.current,r.score,now())
     return pending()
   })
 }
 function finish(row,decision,score=null){
   const gain=decision==='accepted'&&row.old!=null?score-row.old:0
   db.prepare('UPDATE attempts SET decision=?,score=?,gain=?,finished=? WHERE id=? AND finished IS NULL').run(decision,score,gain,now(),row.id)
 }
 // Persist each proposed revision before asking Jev, including rejected alternatives.
 function record(row,senses,issues=[]){
   transaction(()=>{
     const stored=db.prepare("SELECT * FROM attempts WHERE id=? AND decision='writing'").get(row.id)
     if(!stored)return
     if(!senses.length)return finish(row,'missing')
     const hash=fingerprint([row.word,senses])
     db.prepare("INSERT OR IGNORE INTO revisions(hash,word,senses,author,flags,created,previous) VALUES(?,?,?,'spark4',?,?,?)")
       .run(hash,row.word,JSON.stringify(senses),JSON.stringify(issues),now(),row.prior)
     db.prepare('UPDATE attempts SET candidate=? WHERE id=?').run(hash,row.id)
     if(issues.length)return finish(row,'invalid')
     if(hash===row.prior)return finish(row,'unchanged',row.old)
     db.prepare("UPDATE attempts SET decision='rating' WHERE id=?").run(row.id)
   })
 }
 function resolve(row){
   return transaction(()=>{
     const fresh=db.prepare("SELECT * FROM attempts WHERE id=? AND decision='rating'").get(row.id)
     if(!fresh)return
     const candidate=api.existing(fresh.candidate)
     if(!candidate)throw Error('Cannot promote an unscored candidate.')
     const best=candidate.score
     if(current(fresh.word)!==fresh.prior)return finish(fresh,'superseded',best)
     if(fresh.old!=null&&best<=fresh.old)return finish(fresh,'kept',best)
     db.prepare('UPDATE entries SET current=?,readable=1,flagged=0 WHERE word=? AND current=?').run(fresh.candidate,fresh.word,fresh.prior)
     finish(fresh,'accepted',best)
   })
 }
 async function step(options,write){
   api.recover()
   const phase=state()
   const row=first.get(phase.next)
   if(row){
     let scored
     if(row.readable){
       scored=await api.rate(row.hash,options)
       if(scored.waiting)return scored
     }
     db.prepare('UPDATE review_state SET next=? WHERE rubric=? AND next=?').run(row.seq,rubric,phase.next)
     return {scored:row.readable?'original':'missing',word:row.word}
   }
   const inv=inventory()
   if(inv.processed<inv.total||!inv.total)return {waiting:'writer'}
   const rows=pick()
   if(!rows.length){
     if(db.prepare('SELECT 1 FROM entries WHERE readable=0 LIMIT 1').get())return {waiting:'missing definitions'}
     const metric=db.prepare('SELECT COUNT(*) n,SUM(gain) improved FROM attempts WHERE pass=? AND rubric=?').get(phase.pass,rubric)
     if(!metric.n||!metric.improved)return {waiting:'stable'}
     db.prepare('UPDATE review_state SET pass=pass+1 WHERE rubric=? AND pass=?').run(rubric,phase.pass)
     return {pass:phase.pass+1}
   }
   for(const candidate of rows.filter(r=>r.decision==='rating')){
     const checked=await api.rate(candidate.candidate,options)
     if(checked.waiting)return checked
     resolve(candidate)
   }
   const writing=rows.filter(r=>r.decision==='writing')
   if(writing.length){
     const list=writing.map(r=>({...r,senses:JSON.parse(head(r.prior).senses)}))
     const result=await write(list)
     if(!result||result.length!==writing.length)throw Error('Local revision not confirmed')
     for(const [i,r] of result.entries())if(r.word!==writing[i].word)throw Error('Wrong spelling')
     transaction(()=>{
       for(const [i,r] of result.entries()){
         db.prepare('UPDATE attempts SET job=? WHERE id=?').run(r.job||null,writing[i].id)
       }
     })
     for(const [i,r] of result.entries())record(writing[i],r.senses,r.flags)
   }
   return {reviewed:rows.length}
 }
 return {summarize,pick,step,record,resolve,api}
}

export function rewritePrompt(row,hints){
 const feedback=row.old==null?'No usable definition was returned.':
   'The full prior entry scored '+row.old+' out of 100. Improve accuracy, restore missing everyday meanings and merge repeated senses. Previous meanings: '+JSON.stringify(row.senses)
 return wordPrompt(row.word,hints,feedback)
}
let cues
async function spark(rows){
 const {withController,waitForTask}=await import('../controller.cjs')
 cues??=JSON.parse(readFileSync(join(wordRoot(),'wordnet-ordered-v1.json')))
 return withController(async call=>{
   const wordbaseSlots=rows.map(r=>({word:r.word,prompt:rewritePrompt(r,cues)}))
   const key=fingerprint(rows.map(r=>[r.id,r.prior,r.rubric]))
   const receipt=await call('submit_local_task',{model:'spark4',title:'101GB · Improve Wordbase entries',prompt:'Independent local improvements',requestKey:'101.quality.'+key.slice(0,32),wordbaseSlots,team:false,think:false,quiet:true,persistent:true,isolatedContext:true,allowResearch:false,allowJev:false})
   const job=await waitForTask(call,receipt.id,600)
   if(job.status!=='completed')throw Error('Local writer unavailable. Existing work retained.')
   const result=await call('read_local_task',{id:receipt.id})
   const values=JSON.parse(result.result)
   return values.map((r,i)=>{
     if(r.slot!==i||r.word!==rows[i].word)throw Error('Wrong local revision')
     return {...inspectMeanings(r.word,r,cues),job:receipt.id}
   })
 })
}

export async function runReview(store,options){
 const engine=reviewer(store)
 const root=wordRoot(),lock=join(root,'review.pid')
 if(existsSync(lock)){
   try{process.kill(+readFileSync(lock,'utf8'),0);return {waiting:'in progress'}}catch(e){if(e.code!=='ESRCH')throw e}
   unlinkSync(lock)
 }
 writeFileSync(lock,String(process.pid),{flag:'wx'})
 try{
   let last=0,round=0
   while(!existsSync(join(root,'PAUSE-REVIEWS'))){
     if(!round++||Date.now()-last>10000){store.refresh();last=Date.now()}
     const result=await engine.step(options,spark)
     if(result.waiting){
       if(result.waiting==='writer'){await wait(30000);continue}
       if(['retry','backoff'].includes(result.waiting)){await wait(16000);continue}
       return result
     }
     if(round%100===0)console.log(JSON.stringify(engine.summarize()))
     await wait(300)
   }
   return {waiting:'paused'}
 }finally{unlinkSync(lock)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const store=activeWords()
 try{
   store.refresh()
   if(process.argv.includes('--run')){
     const ceiling=Number(process.argv.find(v=>v.startsWith('--usd='))?.slice(6))
     if(!Number.isFinite(ceiling)||ceiling<=0)throw Error('Paid run needs an explicit total US-dollar ceiling.')
     console.log(await runReview(store,{limit:Number.MAX_SAFE_INTEGER,ceiling}))
   }
   console.log(JSON.stringify(reviewer(store).summarize()))
 }finally{store.close()}
}
