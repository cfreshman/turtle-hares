import assert from 'node:assert/strict'
import {meterFixture} from './meter-fixture.mjs'
import {badges,highlights,axes} from '../control/character.mjs'
import {inspectMessage,partsOf} from '../control/handler-intelligence.mjs'
const env=await meterFixture(process.argv.includes('--d1'))
try{
 const {device,desk,mobile,user,meters,message}=env
 const a=await message(5)
 const b=await message(6,false,a.id)
 await meters.activity(a.id,'Astra','working','Checking a saved report',device)
 const r=await mobile('meter-read',{after:0})
 assert.equal(r.records.length,3)
 assert(!JSON.stringify(r).includes('night bus'))
 const decode=async r=>user.open(JSON.parse(r.packet))
 assert.equal((await decode(r.records[0])).content.ratings[0][0],80)
 assert.equal((await decode(r.records[1])).content.ratings[1][0],82)
 assert.equal((await decode(r.records[2])).content.phase,'working')
 await meters.activity(a.id,'Qwen4','checking','Checking a revision',device,true)
 const both=(await decode((await mobile('meter-read',{after:0})).records.at(-1))).content
 assert.equal(both.label,'Qwen4');assert.equal(both.others[0].label,'Astra')
 await meters.activity(a.id,'Qwen4','idle','',device,true)
 const one=(await decode((await mobile('meter-read',{after:0})).records.at(-1))).content
 assert.equal(one.phase,'idle');assert.equal(one.others.length,1);assert.equal(one.others[0].label,'Astra')
 await assert.rejects(mobile('meter-write',{...r.records[0]}))
 await assert.rejects(desk('meter-read',{after:0}))
 await meters.activity(a.id,'Astra','idle','',device)
 assert.equal((await decode((await mobile('meter-read',{after:0})).records.at(-1))).content.phase,'idle')
 const state=r.records[1]
 assert((await mobile('meter-seen',{seq:state.seq})).seen)
 assert((await desk('meter-state')).rows.some(s=>s.visible))
 await assert.rejects(desk('meter-write',{kind:'appearance',ref:'color'}))
 assert.deepEqual(partsOf('Why is it slow? How will you fix it? When should I check again?').length,3)
 for(const q of ['local only, tell me a joke','A password is here','contact me at name@example.com','a private key','do not share']){
   const decision=await inspectMessage(q,[],new AbortController().signal,()=>assert.fail('Unexpected remote call'))
   assert(!decision.ok)
 }

 const preference=async enabled=>mobile('meter-preference',{packet:await user.seal({kind:'ratingSetting',body:'Scores',enabled})})
 await preference(true)
 const alone=await message(11,false)
 const receipt=await meters.status()
 assert(receipt.rows.find(r=>r.ref===alone.id&&r.author==='astra'&&r.cool===1&&r.model==='jev-1.14.0'))
 assert(receipt.rows.find(r=>r.ref===b.id&&r.author==='astra'&&r.cool===75))
 await preference(false)
 const skipped=await message(11,false)
 assert(!(await meters.status()).rows.some(r=>r.ref===skipped.id))
 const rated=axes.map(()=>[92,95])
 assert.deepEqual(badges({ratings:rated,highlights:axes.map(()=>0)}),[])
 assert.deepEqual(badges({ratings:rated,highlights:[11,74,83,99,75,71,76,40]}),[3,2,6,4])
 assert.deepEqual(badges({ratings:rated,highlights:[43,80,72,41,10,0,0,0]}),[1,2])
 assert.deepEqual(highlights(Object.fromEntries(axes.map(k=>['show_'+k,{type:'noul',noul:.73}]))),axes.map(()=>73))
 const {coverageQuestions,questionFor}=await import('../control/handler-intelligence.mjs')
 for(const q of [undefined,'Yes','x'.repeat(430)]){
   const entry=coverageQuestions(q,'The test finished.')
   assert.equal(entry.body.model,'jev-1.16.0')
   assert.equal(entry.body.state.request,undefined)
 }
 assert.equal(coverageQuestions(undefined,'Bearer secret'),undefined)
 assert.equal(questionFor('Where should we start?').body.model,'jev-1.16.0')
 console.log('PASS standalone and linked replies, encrypted opt-out, independent traits and explicit model version')
 const older=await mobile('meter-read',{after:0,before:999999})
 assert(older.records.some(row=>row.ref===b.id)&&older.records.some(row=>row.ref===a.id)&&older.records.every(row=>row.kind==='reading'))
 await assert.rejects(desk('meter-read',{after:0,before:999999}))
 await assert.rejects(mobile('meter-read',{after:12,before:5}))
 console.log('PASS older history retains both speakers, excludes activity and respects pairing')
 console.log('PASS encrypted per-message readings, foreground status, pairing checks, retired theme control and no sensitive inputs')
}finally{await env.close()}
