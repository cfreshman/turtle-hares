import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {channel,identity} from '../messages/public/keys.mjs'
import {addRows,rank} from '../messages/utility-rank.mjs'
import {sha} from '../messages/utility-transfer.mjs'
import {recallService} from '../control/recall-service.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE received(id TEXT PRIMARY KEY,device TEXT,seq INTEGER,box TEXT,at INTEGER)')
const device='ABCDEFABCDEF',earlier='GHJKLMGHJKLM'
const desk=await identity(),phone=await identity()
const keys=await channel(desk,phone.pk,'pc',device)
const onPhone=await channel(phone,desk.pk,'phone',device)
const archived=await channel(desk,phone.pk,'pc',earlier)
let paired=true,offline=false,seq=0,cache=new Map(),clock=Date.now()
const write=async (fields,k=onPhone)=>{
 const pkt=await k.seal(fields);pkt.seq=++seq;pkt.at=clock+=1000
 db.prepare('INSERT INTO received VALUES(?,?,?,?,?)').run(pkt.id,pkt.device,seq,JSON.stringify(pkt),pkt.at)
 return pkt.id
}
const old=await write({body:'The brass metronome is in the west cabinet.',author:'astra'},archived)
const q=await write({body:'Put square oak blocks on the stage.'})
const answer=await write({author:'astra',reply:q,body:'A row of square blocks.'},keys)
await write({body:'Actually use six pieces.',reply:answer})
const latest=await write({body:'No, I meant the triangular pieces.',reply:q})
await write({body:'Actually I wanted more time to talk about desktop PC utilities.'})
for(let i=0;i<16;i++)await write({body:'Example '+i+' about a cabinet'})
const long=await write({body:'Long prompt. '.repeat(220)+'Tangerine fragment'})
const screenshot=await write({body:'A screenshot',photo:{width:1179,height:2556}})
const doc=await write({body:'Read this',author:'astra',detail:'th-documents/1\n'+JSON.stringify([{title:'Notes',id:'mock',sha256:'ok'}])},keys)
const encode=async s=>{
 const i=['metronome','oak blocks','tangerine','pastry','marigold','cabinet'].findIndex(x=>s.toLowerCase().includes(x))
 return Float32Array.from([0,1,2,3,4,5,6],x=>x===(i<0?6:i)?1:0)
}
const connection=()=>paired?{device,keys,desk,older:new Map([[earlier,archived]])}:null
const mock=async (op,args)=>{
 assert.equal(op,'local_utility')
 if(offline)throw Error('No connection')
 if(args.computer==='macbroke'){
   return {sha:sha(args.bytes),text:args.action==='ocr'?'A marigold flower':'Pastry with almonds'}
 }
 const p=JSON.parse(args.bytes)
 assert(!/cabinet|Tangerine|blocks|marigold|pastry/i.test(JSON.stringify(p)))
 if(args.action==='index')addRows(cache,p.rows)
 return {size:cache.size,...(args.action==='query'?rank(cache,p):{})}
}
function start(){return recallService({db,identity:connection,readAsset:async()=>[Buffer.from('source')],call:mock,encode})}
let service=start()
for(let i=0;i<8;i++){await service.tick();await wait(8)}
await service.sync()
assert.equal(service.stats().texts,seq)
assert.equal(service.stats().extracts,2)
const get=async text=>(await service.search(text)).items[0]
assert.equal((await get('a metronome')).source.id,old)
assert.equal((await get('Tangerine')).source.id,long)
assert.equal((await get('marigold')).source.id,screenshot)
assert.equal((await get('pastry')).source.id,doc)
const linked=await get('oak blocks')
assert.equal(linked.source.id,q);assert.equal(linked.newer.id,latest);assert(linked.newer.linked)
const sources=[]
await service.respond({id:randomUUID(),source:old},async env=>sources.push(await onPhone.open(env)))
assert.equal(sources[0].text,'The brass metronome is in the west cabinet.')
assert.equal(sources[0].originalDevice,earlier)
await assert.rejects(service.respond({id:randomUUID(),source:randomUUID()},async()=>assert.fail()))
const page=await service.search('cabinet')
assert.equal(page.host,'macold')
assert(page.next);const next=await service.search('cabinet',page.next)
assert(!page.items.some(a=>next.items.some(b=>a.source.id===b.source.id)))
let envelope
await service.respond({id:randomUUID(),query:'metronome'},async packet=>{envelope=packet})
assert(!JSON.stringify(envelope).includes('metronome'))
assert.equal((await onPhone.open(envelope)).items[0].source.id,old)
offline=true
assert.equal((await service.search('metronome')).host,'Windows')
assert(!db.prepare('SELECT box FROM recall_pages').all().some(row=>Buffer.from(row.box).includes('cabinet')))
service.stop();service=start()
assert.equal((await get('marigold')).source.id,screenshot)
paired=false;await assert.rejects(service.search('cabinet'))
service.stop();db.close()
console.log('PASS indexed all pages including archive, long tail, original + newest correction, image, document, sealed storage and live result, paging, PC fallback, restoration, pairing loss')
