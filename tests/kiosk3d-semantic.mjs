import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openKiosk3DSemantic,semanticDocument,KIOSK3D_EMBEDDING_MODEL} from '../KioskArchive/kiosk3d-semantic.mjs';
const root=await mkdtemp(join(tmpdir(),'kiosk3d-semantic-'));
const records=[
 {id:'first-object',idea:'An oxidized bronze weather lantern',caption:'Light enclosed in translucent panels',prompt:'Tall lamp with amber seams.\n\nGrey background.',archive:{manifestSha256:'a'.repeat(64)},model:{sha256:'1'.repeat(64)}},
 {id:'run-11111111-1111-1111-1111-111111111111',idea:'Coelacanth, lobed fins',caption:'An ancient species of fish',prompt:'A blue fish',archive:{manifestSha256:'b'.repeat(64)},model:{sha256:'2'.repeat(64)}},
 {id:'run-22222222-2222-2222-2222-222222222222',idea:'A moth suspended in a seedling leaf lantern',caption:'Nocturnal insects attracted to light',prompt:'Green leaf with brass moth',archive:{manifestSha256:'c'.repeat(64)},model:{sha256:'3'.repeat(64)}}
];
let calls=0;
const archive={list:async()=>({items:records,invalid:[]}),read:async id=>records.find(r=>r.id===id)};
const embed=async text=>{calls++;const ix=/fish|coelacanth|aquatic/i.test(text)?1:/moth|insect/i.test(text)?2:0;return {model:KIOSK3D_EMBEDDING_MODEL,values:Array.from({length:384},(_,i)=>i===ix?1:0)}};
const service=openKiosk3DSemantic({root,archive,embed});
assert.equal((await service.search({query:'aquatic creature'})).unindexed,3);
assert.equal(calls,0);
const first=await service.index({limit:1});assert.equal(first.indexed,1);assert.equal(first.remaining,2);
const second=await service.index({limit:1});assert.equal(second.indexed,1);assert.equal(second.alreadyIndexed,1);assert.equal(second.remaining,1);
const final=await service.index();assert.equal(final.indexed,1);assert.equal(final.remaining,0);
assert.equal(calls,3);
const repeated=await service.index();assert.equal(repeated.indexed,0);assert.equal(repeated.alreadyIndexed,3);assert.equal(calls,3);
const result=await service.search({query:'aquatic creature',limit:2});assert.equal(result.matches[0].id,records[1].id);assert.equal(result.dimensions,384);assert.equal(result.unindexed,0);
assert.equal(calls,4);
const long=semanticDocument({...records[0],idea:'complete idea '.repeat(120)+'unique final subject'});assert(long.chunks.join(' ').includes('unique final subject'));assert(!long.chunks.join(' ').includes('Grey background'));
const path=join(root,'semantic-index-v1',records[0].id+'-'+records[0].archive.manifestSha256+'.json');const corrupted=JSON.parse(await readFile(path,'utf8'));corrupted.vectors[0]=[1];await writeFile(path,JSON.stringify(corrupted));
assert.equal((await service.search({query:'moth'})).unindexed,1);assert.equal((await service.index()).indexed,1);
const bad=openKiosk3DSemantic({root,archive,embed:async()=>({model:'other',values:Array(384).fill(0)})});await assert.rejects(()=>bad.search({query:'fish'}),/mismatch/);
console.log('PASS bounded incremental indexing, zero repeat embeddings, verified-model dimensions and corruption repair, semantic ordering, no generic prompt background, complete subject preservation');
if(process.argv.includes('--real')){
 const actual=openKiosk3DSemantic({root:'E:/turtle-hares/kiosk3d-archive'});
 const report=await actual.index({limit:3});
 console.log('Actual index',JSON.stringify(report));
 assert.equal(report.total,3);assert.equal(report.remaining,0);assert.equal(report.failed.length,0);
 const fish=await actual.search({query:'An ancient marine animal with lobed fins below the ocean',limit:3});
 console.log('Actual fish ranking',fish.matches.map(m=>({id:m.id,score:m.score})));
 assert.equal(fish.matches[0].id,'run-e77cbb45-da61-4e9f-bc0c-41568124f452');
 const moth=await actual.search({query:'A nocturnal winged insect inside a green leaf',limit:3});
 console.log('Actual insect ranking',moth.matches.map(m=>({id:m.id,score:m.score})));
 assert.equal(moth.matches[0].id,'run-49d919a1-8900-4e38-b71e-cf0e93b310ba');
 const repeat=await actual.index({limit:3});assert.equal(repeat.indexed,0);assert.equal(repeat.alreadyIndexed,3);
 console.log('PASS real E: archive semantic relevance and incremental reuse');
}
