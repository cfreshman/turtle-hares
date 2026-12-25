// Real active library, no sends to the phone and no external requests.
import assert from 'node:assert/strict'
import {snapshot101,send101} from '../control/reader101.mjs'
import {navigate101,readMap} from '../control/navigate101.mjs'
import {channel,identity} from '../messages/public/keys.mjs'
import {randomUUID} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
const pc=await identity(),phone=await identity(),device='TESTPHONE101'
const sender=await channel(pc,phone.pk,'pc',device),owner=await channel(phone,pc.pk,'phone',device)
for(const edition of ['1gb','100gb']){
 const map=await readMap(edition),book=await snapshot101(edition)
 assert.equal(map.summary.nodes,Object.keys(map.nodes).length)
 const ids=new Set(),seen=new Set(),leaves=new Set(),titles=new Set()
 async function walk(key){
   assert(!seen.has(key));seen.add(key)
   const item=map.nodes[key]
   assert(!titles.has(item.name));titles.add(item.name)
   if(!item.kids.length)leaves.add(key)
   for(const n of item.next||[])assert(map.nodes[n].before.includes(key))
   if(item.doc){assert(!ids.has(item.doc));ids.add(item.doc)}
   for(const child of item.kids)await walk(child)
 }
 await walk('root')
 assert.equal(seen.size,map.summary.nodes);assert.equal(leaves.size,map.summary.topics)
 assert.deepEqual(ids,new Set(book.articles.map(a=>a.id)))
 const sourceIds=new Set(book.sources.map(r=>r[0]))
 for(const a of book.articles){
   for(const ref of a.sources)assert(sourceIds.has(ref))
   for(const rel of a.related)assert(ids.has(rel)||['elements','lines','air'].includes(rel))
   assert(!/voyager|alien|cyrus|grocery/i.test(JSON.stringify(a)))
 }
 const sum=map.resourcesGB?map.resourcesGB.reduce((t,[x])=>t+x,0)*1000:
   Object.values(map.nodes).reduce((t,n)=>t+(n.mb||0),map.overheadMB)
 assert.equal(sum,edition==='1gb'?1000:100000)
 if(edition==='100gb'){assert.equal(book.articles.length,0);assert.equal(book.files.length,0)}
 const packets=[],message={edition,id:randomUUID()}
 const wire={message,keys:sender,connected:()=>true,send:env=>packets.push(env)}
 await send101(wire)
 assert(packets.length>0)
 const data=await Promise.all(packets.reverse().map(packet=>owner.open(packet)))
 assert(data.every(p=>p.reply===message.id&&p.total===packets.length))
 const json=gunzipSync(Buffer.concat(data.sort((a,b)=>a.index-b.index).map(v=>Buffer.from(v.chunk,'base64url'))))
 assert.deepEqual(JSON.parse(json),book)
 packets.length=0
 await send101({...wire,message:{...message,digest:data[0].digest}})
 assert.equal(packets.length,1);assert.equal((await owner.open(packets[0])).same,true)
 packets.length=0
 await send101({...wire,connected:()=>false})
 assert.equal(packets.length,0)
 console.log('PASS',edition,'reachable nodes',seen.size,'topics',leaves.size,'previews',ids.size,'paths',map.paths.length,'readback and cache validation')
}
const ask=query=>navigate101({edition:'1gb',query})
const k=await ask('king')
assert(k.word.meanings.length>=3)
assert.equal((await ask('king - man + woman')).words[0],'queen')
assert((await ask('king + woman')).words.includes('queen'))
assert.match((await ask('king + history')).nearest[0].name,/kings.*history/i)
const fish=(await ask('smelly fish')).nearest[0]
assert.match(fish.name,/fish smell/i)
const node=await navigate101({edition:'1gb',node:fish.node})
assert(node.parent&&node.siblings.length>1&&node.before.length&&node.next.length)
assert.equal((await ask('xxnoentryxyzzy')).nearest.length,0)
await assert.rejects(navigate101({edition:'100gb',node:fish.node}))
await assert.rejects(navigate101({edition:'other'}))
console.log('PASS word pages, analogies, title and parent jumps, neighboring topics, unknown words, separate editions')
