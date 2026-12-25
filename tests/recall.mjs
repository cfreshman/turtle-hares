import {strict as assert} from 'node:assert'
import {DatabaseSync} from 'node:sqlite'
import {createRecall} from '../control/recall.mjs'
import {recallChunks,recallDimensions} from '../control/recall-embedding.mjs'
import {createBridge} from '../bridge.mjs'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
const root=mkdtempSync('work/recall-')
const db=new DatabaseSync(join(root,'coordination.sqlite'))
const store=createRecall(db,{loadEmbedding:async()=>{throw Error('Unavailable')}})
const note={name:'colors',note:'Use amber before recording.',source:'test source',layer:'context'}
const core={...note,name:'priority',layer:'core',note:'Preserve exact instructions.'}
store.handle('memory_put',core)
store.handle('memory_put',note)
store.handle('memory_put',{...note,name:'other',note:'Blue water'})
assert.throws(()=>store.handle('memory_put',{...core,note:'token=unacceptable'}))
assert.equal((await store.handle('memory_search',{query:'amber'})).mode,'keyword')
const calls=[]
const vector=s=>Array.from({length:recallDimensions},(_,i)=>i===(s==='Blue water'?1:0)?1:0)
const options={loadEmbedding:async()=>({tag:'local-model-v1',encode:async text=>{calls.push(text);return [vector(text)]}})}
db.prepare("UPDATE th_memory SET model=?,embedding=? WHERE name=?").run('text-embedding-3-small:512',JSON.stringify(Array(512).fill(0)),'colors')
db.prepare("UPDATE th_memory SET model=?,embedding=? WHERE name=?").run('local-model-v1','invalid-json','other')
const allIds=Array.from({length:480},(_,i)=>i+1000)
const chunks=recallChunks(allIds,101,102)
assert(chunks.every(chunk=>chunk.length<=128&&chunk[0]===101&&chunk.at(-1)===102))
assert.deepEqual([...new Set(chunks.flatMap(c=>c.slice(1,-1)))],allIds)
const semantic=createRecall(db,options)
assert.deepEqual(semantic.core().map(m=>m.name),['priority'])
for(let i=0;i<2;i++){
 const r=await semantic.handle('memory_search',{query:'mic startup'})
 assert.equal(r.mode,'semantic')
 assert.equal(r.model,'local-model-v1')
 assert.equal(r.items[0].name,'colors')
}
assert(!calls.includes(core.note))
assert.equal(calls.filter(s=>s===note.note).length,1)
assert.equal(calls.filter(s=>s==='Blue water').length,1)
assert.equal(db.prepare("SELECT model FROM th_memory WHERE name='colors'").get().model,'local-model-v1')
const refreshed=createRecall(db,{loadEmbedding:async()=>({tag:'local-model-v2',encode:async text=>{calls.push(text);return [vector(text)]}})})
await refreshed.handle('memory_search',{query:'mic startup'})
assert.equal(calls.filter(s=>s===note.note).length,2)
semantic.handle('memory_put',{...note,note:'Yellow'})
await semantic.handle('memory_search',{query:'mic startup'})
assert(calls.includes('Yellow'))
assert.equal(semantic.handle('memory_forget',{name:'other'}).removed,true)
const down=createRecall(db,{loadEmbedding:async()=>{throw Error('hidden error')}})
const result=await down.handle('memory_search',{query:'yellow'})
assert.equal(result.mode,'keyword')
assert.equal(result.reason,'Local embedding model unavailable')
assert.equal(result.items[0].name,'colors')
assert(!JSON.stringify(result).includes('hidden error'))
db.close()
let received
const execute=async (body,signal,send)=>{received=body;send({done:true,text:'ok'})}
execute.ready=()=>true
const bridge=createBridge({root,models:()=>[{installed:true,id:'lead',windows:[32768]}],execute})
assert.equal((await bridge({op:'memory_core'})).items[0].note,core.note)
await bridge({op:'submit',prompt:'test',quiet:true})
await delay(1100)
assert.equal(received.coreMemory[0].note,core.note)
assert(!JSON.stringify(received).includes('Yellow'))
console.log('PASS restart persistence, injected core only, semantic ranking, cache refresh, forget, secret checks and offline fallback')
