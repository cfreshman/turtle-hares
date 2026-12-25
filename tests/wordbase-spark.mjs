import assert from 'node:assert/strict'
import {isolatedInventory} from '../control/wordbase-dictionary.mjs'
import {sparkWave,inspectMeanings,wordPrompt} from '../control/wordbase-spark.mjs'
const inv={edition:'fixture',words:6,hash:'abcdef0123456789',batches:[['old','older'],['oak','elm','pine','ash']]}
const state={index:1,originalGroups:1,status:'running',processed:2,drafts:2,senses:3,unresolved:0,job:null}
isolatedInventory(inv,state)
const memory=new Map(),jobs=new Map(),issued=[]
const save=(k,x)=>memory.set(k,structuredClone(x))
const json=k=>structuredClone(memory.get(k))
const call=async(name,p)=>{
 if(name==='submit_local_task'){
   const id=p.requestKey
   assert.equal(p.model,'spark4');assert(p.isolatedContext&&!p.team&&!p.think&&!p.allowResearch)
   const words=p.wordbaseSlots.map(x=>x.word)
   for(const {word,prompt} of p.wordbaseSlots)assert(!words.some(w=>w!==word&&prompt.includes('"'+w+'"')))
   assert(!jobs.has(id));issued.push(words)
   const reply=p.wordbaseSlots.map(({word},slot)=>({word,slot,answer:JSON.stringify({meanings:[word==='elm'&&!id.endsWith('.repair')?'?':'a kind of tree']})}))
   jobs.set(id,{model:p.model,status:'completed',result:JSON.stringify(reply)})
   return {id}
 }
 return jobs.get(p.id)
}
const step=state=>sparkWave({call,inv,hints:{},state,save,json,exists:k=>memory.has(k),overlaps:async()=>[]})
await step(state)
await step(state)
assert.deepEqual(issued,[['oak','elm','pine'],['elm']])
const resume=json('progress.json')
await step(resume)
assert.equal(resume.index,4)
assert.equal(resume.processed,5)
await step(resume)
assert.equal(await step(resume),false)
assert.equal(resume.status,'review')
assert.deepEqual(issued.at(-1),['ash'])
assert.deepEqual([2,3,4,5].map(n=>json('drafts/0000'+n+'.json').entries[0].word),['oak','elm','pine','ash'])
assert.equal(json('drafts/00003.json').entries[0].repaired,true)
assert.equal(resume.spark.retries,1)
assert.equal(resume.unresolved,0)
assert.throws(()=>wordPrompt('two words',{}))
const wrong=inspectMeanings('decaliter',{answer:JSON.stringify({meanings:['100 liters']})},{decaliter:['noun: volume of 10 liters']})
assert(wrong.flags.includes('number mismatch'))
console.log('PASS separate Spark contexts, previous work intact, resumable retry for one spelling, final partial group and number checks')

memory.clear()
jobs.clear()
const stopped={index:1,processed:2,drafts:2,senses:3,unresolved:0,status:'running'}
await step(stopped)
await step(stopped)
jobs.set(stopped.repair,{model:'spark4',status:'failed',stage:'read ECONNRESET'})
assert.equal(await step(stopped),true)
assert.equal(stopped.index,4)
assert.equal(stopped.processed,5)
assert.equal(stopped.unresolved,1)
const unresolved=json('drafts/00003.json')
assert.equal(unresolved.entries[0].status,'unresolved')
assert.equal(unresolved.repair.stage,'read ECONNRESET')
assert.equal(unresolved.repair.status,'failed')
console.log('PASS failed repair preserves its receipt and original unresolved entry, then advances')
