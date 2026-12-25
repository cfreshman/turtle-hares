import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {identity,channel} from '../messages/public/keys.mjs'
import {conversationSnapshot,addReading,material,exploreResult,browseAction} from '../control/dream-library.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE received(id TEXT PRIMARY KEY,device TEXT,seq INTEGER,box TEXT,at INTEGER)')
const insert=db.prepare('INSERT INTO received VALUES(?,?,?,?,?)')
const a=await identity(),b=await identity(),device='CURRENT'
const reader=await channel(a,b.pk,'pc',device),writer=await channel(b,a.pk,'phone',device)
const old=await channel(a,b.pk,'pc','OLDER')
const add=async(key,msg,n)=>{
 const packet={...await key.seal(msg),seq:n,at:100+n}
 insert.run(packet.id,packet.device,n,JSON.stringify(packet),packet.at)
 return packet.id
}
const origin=await add(old,{body:'Early discussion of amber glass and a red kite.',author:'astra'},1)
const reply=await add(writer,{body:'My favorite is the first tiny red kite from my childhood.',reply:origin},2)
await add(reader,{body:'That changes the story.',reply,author:'sol'},3)
await add(writer,{body:'ribbon '.repeat(2600)+'hidden-orchard'},4)
await add(writer,{body:'password: hidden789 another part survives'},5)
for(let i=6;i<140;i++)await add(reader,{body:'An independent project update in the middle of the archive '+i,author:'astra'},i)
await add(await channel(a,b.pk,'pc','OTHER'),{body:'No other user can read this sample'},140)
const library=await conversationSnapshot(db,device,reader,new Map([['OLDER',old]]),d=>d===device)
assert.equal(library.start().total,139)
assert.equal(library.lookup({action:'search',query:'hidden789'}).total,0)
assert.equal(library.lookup({action:'search',query:'orchard'}).items[0].ref,4)
assert.match(library.lookup({action:'search',query:'orchard'}).items[0].text,/hidden-orchard/)
assert.equal(library.lookup({action:'search',query:'kite'}).items[0].from,'Cyrus')
assert.deepEqual(library.lookup({action:'thread',ref:3}).items.map(t=>t.ref),[1,2,3])
assert(library.lookup({action:'around',ref:3}).items.some(m=>m.ref===2))
let text='',offset=0
do{
 const part=library.lookup({action:'read',ref:4,offset})
 text+=part.items[0].text;offset=part.nextOffset
}while(offset)
assert(text.endsWith('hidden-orchard'))
const seen=new Set()
offset=0
do{
 const page=library.lookup({action:'search',query:'',offset})
 for(const m of page.items)seen.add(m.ref)
 offset=page.nextOffset
}while(offset)
assert.equal(seen.size,139)
assert.throws(()=>browseAction({action:'delete',ref:1}))
await assert.rejects(conversationSnapshot(db,device,reader,new Map(),()=>false))
const p={browsing:true}
addReading(p,library)
exploreResult(p,library,{action:'search',query:'kite'})
exploreResult(p,library,{action:'thread',ref:3})
exploreResult(p,library,{action:'done'})
assert(!p.browsing)
assert(material(library,p).some(r=>r.ref===2&&r.from==='Cyrus'))
assert.equal(db.prepare('SELECT COUNT(*) n FROM received').get().n,140)
db.close()
console.log('PASS encrypted read-only history, earlier pairings, own words, paging to the last character, thread and neighbor reads, credential masking, access change, write rejection')
