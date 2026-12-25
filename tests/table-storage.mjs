import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {tableEndpoint} from '../messages/site/worker/table-records.js'
import {packTableRecord,unpackTableRecord,readTable,queryTable,readTableCatalog,tableView,saveTableMetadata} from '../messages/site/public/table-wire.mjs'
import {random,encode,decode} from '../messages/site/public/keys.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE table_items(id TEXT PRIMARY KEY,revision INTEGER,op TEXT,box TEXT,iv TEXT,updated INTEGER,writer TEXT);CREATE TABLE table_metadata(id TEXT PRIMARY KEY,revision INTEGER,op TEXT,box TEXT,iv TEXT,updated INTEGER,writer TEXT);CREATE TABLE authorized(actor TEXT PRIMARY KEY);INSERT INTO authorized VALUES (\'writer\'),(\'viewer\');')
const validId=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)
const validCipher=(iv,box,max)=>typeof iv==='string'&&iv.length===16&&typeof box==='string'&&box.length>=23&&box.length<=max
async function call(path,data,actor='writer',phone=false){
 return tableEndpoint({path:'/v1/'+path,data,actor,phone,current:'EXISTS(SELECT 1 FROM authorized WHERE actor=?)',auth:[actor],now:()=>100,
 sql:(s,...a)=>({all:async()=>({results:db.prepare(s).all(...a)})}),get:async(s,...a)=>db.prepare(s).get(...a),run:async(s,...a)=>({meta:{changes:db.prepare(s).run(...a).changes}}),reply:x=>x,check:(ok,status=400,msg)=>{if(!ok)throw Object.assign(Error(msg||String(status)),{status})},validId,validCipher})
}
const secret=random(32),id=randomUUID()
const item={id,kind:'note',title:'fixture',body:'A complete scratch note',author:'fixture',revision:1,x:-10,y:-10,z:1,width:100,height:100}
const oldOp=randomUUID(),iv=random(12),oldKey=await crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt'])
const oldBox=encode(await crypto.subtle.encrypt({name:'AES-GCM',iv:decode(iv),additionalData:new TextEncoder().encode('turtle-hares/table/v1/'+id+'/1/'+oldOp)},oldKey,new TextEncoder().encode(JSON.stringify(item))))
const first={id,op:oldOp,base:0,iv,box:oldBox}
assert.deepEqual(await call('board-table-write',first),{ok:true,revision:1})
assert.deepEqual(await call('board-table-write',first),{ok:true,revision:1})
await assert.rejects(call('board-table-write',await packTableRecord(secret,{...item,revision:2},1),'viewer',true),e=>e.status===403)
const snapshot=await readTable(secret,(op,args)=>call(op,args,'viewer',true))
assert.equal(snapshot.items[0].body,item.body)
assert.equal(queryTable(snapshot,{bounds:{x1:30,y1:30,x2:40,y2:40}}).total,1)
assert.equal(queryTable(snapshot,{id}).item.body,item.body)
const second=await packTableRecord(secret,{...item,revision:2,body:'Changed'},1)
assert.equal((await call('board-table-write',second)).revision,2)
await assert.rejects(call('board-table-write',await packTableRecord(secret,{...item,revision:2,body:'Stale'},1)),e=>e.status===409)
const other=randomUUID(),meta={id:other,name:'Project',description:'Project notes',importance:80,hue:270,revision:1}
await saveTableMetadata(secret,call,{base:0,key:randomUUID(),metadata:meta})
let catalog=await readTableCatalog(secret,call)
assert.equal(catalog.tables[1].id,other)
assert.equal(tableView(catalog,'table').items[0].id,id)
await call('board-table-write',await packTableRecord(secret,{...item,table:other,revision:3},2))
await saveTableMetadata(secret,call,{base:1,key:randomUUID(),metadata:{...meta,name:'Renamed',revision:2}})
catalog=await readTableCatalog(secret,call)
assert.equal(tableView(catalog,'table').items.length,0)
assert.equal(catalog.items.find(n=>n.id===id).table,other)
assert.equal(tableView(catalog,other).items[0].id,id)
assert.equal(tableView(catalog,other).metadata.name,'Renamed')
await assert.rejects(call('board-table-write',{...await packTableRecord(secret,{...meta,revision:3},2,randomUUID(),true),collection:'metadata'},'viewer',true),e=>e.status===403)
db.exec("DELETE FROM authorized WHERE actor='writer'")
await assert.rejects(call('board-table-write',await packTableRecord(secret,{...item,revision:4},3)),e=>e.status===409)
assert.equal((await call('board-table-read',{},'writer')).rows.length,0)
const actual=(await call('board-table-read',{},'viewer',true)).rows[0]
await assert.rejects(unpackTableRecord(secret,{...actual,revision:1}))
assert(!actual.box.includes('Changed'))
db.close()
console.log('PASS independent encrypted table records, read-only viewer, revision fence, retry, region lookup and revocation')
