import {strict as assert} from 'node:assert'
import {DatabaseSync} from 'node:sqlite'
import {createRecall} from '../control/recall.mjs'
import {loadRecallEmbedding} from '../control/recall-embedding.mjs'

// Run only where the existing local model/runtime is installed. No remote calls.
globalThis.fetch=()=>{throw Error('Network must not be called by contextual search')}
const model=await loadRecallEmbedding(process.argv[2]?{localAppData:process.argv[2]}:{})
const db=new DatabaseSync(':memory:')
const store=createRecall(db,{loadEmbedding:async()=>model})
const put=(name,note)=>store.handle('memory_put',{name,layer:'context',note,source:'synthetic'})
put('transport','Automobiles require gasoline or batteries; refuel at a filling station.')
put('orchards','Peaches and apricots grow in orchards and ripen in summer.')
const prefix='Blue bricks form a masonry wall. '.repeat(30)
const long=prefix+' A veterinarian provides medical treatment to ill cats and dogs.'
assert(long.length<=1200)
put('long',long)
const keyword=await store.handle('memory_search',{query:'physician for sick pets',semantic:false})
assert.equal(keyword.items.length,0)
const result=await store.handle('memory_search',{query:'physician for sick pets'})
assert.equal(result.mode,'semantic')
assert.equal(result.items[0].name,'long')
const cached=db.prepare("SELECT embedding,model FROM th_memory WHERE name='long'").get()
assert.equal(cached.model,model.tag)
assert(JSON.parse(cached.embedding).length>1,'Long note must use all chunks')
const second=await store.handle('memory_search',{query:'car fuel'})
assert.equal(second.items[0].name,'transport')
assert.equal(db.prepare("SELECT embedding FROM th_memory WHERE name='long'").get().embedding,cached.embedding)
console.log('PASS real offline MiniLM semantic paraphrases, late-note retrieval, full chunk coverage, stable cache')
db.close()
