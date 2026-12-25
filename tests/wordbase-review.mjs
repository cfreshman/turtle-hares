import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {wordIndex} from '../control/wordbase-index.mjs'
import {reviewer,rewritePrompt} from '../control/wordbase-review.mjs'
import {rubric,payloadFor} from '../control/wordbase-jev.mjs'
import {jevModel} from '../control/jev.mjs'
const tmp=()=>mkdtempSync(resolve('work/word-review-'))
function source(dir,names,total=names.length){
 mkdirSync(join(dir,'drafts'),{recursive:true})
 const data={index:1,processed:names.length,total}
 writeFileSync(join(dir,'progress.json'),JSON.stringify(data))
 const entries=names.map(word=>({word,senses:word==='empty'?[]:[word+' first sense',word+' second sense'],status:word==='cafe'?'unresolved':'draft'}))
 writeFileSync(join(dir,'drafts/00001.json'),JSON.stringify({batch:1,model:'spark4',entries}))
}
const dir=tmp()
source(dir,['tree','batch','cafe','king','one'],6)
let now=1800000000000,n=0
const paid={ceiling:.5,limit:180}
const grade=(score,tokens=324)=>({model:jevModel,ok:true,answers:{entry:{type:'score',score:score/25}},ms:80,inputTokens:tokens})
const base={tree:92,batch:67,cafe:10,king:41,one:40}
const judge=async payload=>{
 const {model,state,questions}=payload
 assert.equal(model,jevModel);assert.deepEqual(Object.keys(questions),['entry'])
 assert.deepEqual(Object.keys(payload).sort(),['model','questions','state'])
 assert(!/job|score was|previous|%|spark|revision/i.test(state))
 const [word,...senses]=state.split('\n')
 if(!state.includes('updated'))assert.deepEqual(senses,[word+' first sense',word+' second sense'])
 n++;return grade(state.includes('updated')?(word==='cafe'?95:1):base[word]||66)
}
let store=wordIndex(dir)
assert.equal(store.refresh().readable,5)
assert.equal(store.browse().counts.flagged,1)
const engine=()=>reviewer(store,{judge,now:()=>++now})
let r=engine()
for(let i=0;i<5;i++)await r.step(paid)
assert.equal(n,5);assert.equal(r.summarize().minimum,10)
assert.equal((await r.step(paid)).waiting,'writer')
assert.equal(r.pick().length,0)
writeFileSync(join(dir,'drafts/00002.json'),JSON.stringify({model:'spark4',batch:2,entries:[{word:'word',senses:['word first sense','word second sense'],status:'draft'}]}))
writeFileSync(join(dir,'progress.json'),JSON.stringify({index:2,processed:6,total:6}))
store.refresh()
assert.equal(r.pick().length,0)
await r.step(paid)
const picked=r.pick()
assert.deepEqual(picked.map(v=>v.word),['cafe','one','king'])
store.close();store=wordIndex(dir);r=engine()
assert.deepEqual(r.pick(),picked)
const maker=async rows=>rows.map(row=>{
 assert(rewritePrompt(row,{}).includes(row.old+' out of 100'))
 assert(rewritePrompt(row,{}).includes(row.senses[1]))
 return {word:row.word,senses:row.word==='king'?row.senses:['updated entry'],flags:[],job:'local-fixture'}
})
await r.step(paid,maker)
assert.equal(n,6)
store.close();store=wordIndex(dir);r=engine()
await r.step(paid,maker)
assert.equal(n,8)
assert.equal(store.entry('cafe').score,95)
assert.equal(store.entry('one').score,40)
assert.equal(store.entry('king').score,41)
assert.equal(r.summarize().last.improved,1)
assert.equal(store.db.prepare("SELECT count(*) n FROM revisions WHERE word='one'").get().n,2)
assert.equal((await r.api.rate(picked[0].prior,paid)).cached,true)
assert.equal(n,8)
store.close()

// The lowest word can improve and still need more attention than the rest.
const again=tmp()
source(again,['one','tree','batch','cafe','king'])
store=wordIndex(again);store.refresh()
const recheck=reviewer(store,{judge:async p=>grade(p.state.includes('updated')?15:base[p.state.split('\n')[0]])})
for(let i=0;i<5;i++)await recheck.step(paid)
await recheck.step(paid,maker)
await recheck.step(paid,maker)
assert.equal(recheck.pick()[0].word,'cafe')
assert.equal(recheck.pick()[0].old,15)
assert(!recheck.pick().some(r=>r.word==='king'||r.word==='one'))
store.close()
const remote=tmp()
source(remote,['one','king','batch'])
store=wordIndex(remote);store.refresh()
const key=word=>store.db.prepare('SELECT current FROM entries WHERE word=?').get(word).current
let success=false,attempts=0
const pending=reviewer(store,{now:()=>now,judge:async()=>{
 attempts++;return success?grade(80):{ok:false,status:429}
}})
assert.equal((await pending.api.rate(key('one'),paid)).waiting,'retry')
assert.equal((await pending.api.rate(key('one'),paid)).waiting,'backoff')
success=true;now+=16000
const results=await Promise.all([pending.api.rate(key('one'),paid),pending.api.rate(key('one'),paid)])
assert(results.some(x=>x.score===80));assert.equal(attempts,2)
assert.equal((await pending.api.rate(key('king'),{ceiling:.5,limit:2})).waiting,'budget')
const interrupted=reviewer(store,{now:()=>now,judge:async()=>{throw Error('ambiguous')}})
assert.equal((await interrupted.api.rate(key('king'),paid)).waiting,'uncertain')
assert.equal((await pending.api.rate(key('king'),paid)).waiting,'uncertain')
assert.equal(store.entry('king').score,null)
store.db.prepare("INSERT INTO jev_calls(hash,rubric,state,started) VALUES(?,?,'pending',?)").run(key('batch'),rubric,now-130000)
pending.api.recover();assert.equal((await pending.api.rate(key('batch'),paid)).waiting,'uncertain')
assert.equal(attempts,2)
assert.throws(()=>payloadFor('word',['person@example.org']))
assert.throws(()=>payloadFor('word',[]))
assert.throws(()=>payloadFor('word',['x'.repeat(18000)]))
store.close()
console.log('PASS blind whole-entry review, gap-free first pass, lowest first, restart, retry, better revision, regression, duplicate, payment limit and uncertain delivery')
