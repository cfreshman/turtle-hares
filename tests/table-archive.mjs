import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {workspace} from '../control/board.mjs'
import {tableEndpoint} from '../messages/site/worker/table-records.js'
import {readTableCatalog,tableView,packTableRecord} from '../messages/site/public/table-wire.mjs'
import {tableDirectory,tableMetadata} from '../messages/site/public/table-data.mjs'
import {random,encode,decode} from '../messages/site/public/keys.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE table_items(id TEXT PRIMARY KEY,revision INTEGER,op TEXT,box TEXT,iv TEXT,updated INTEGER,writer TEXT);CREATE TABLE table_metadata(id TEXT PRIMARY KEY,revision INTEGER,op TEXT,box TEXT,iv TEXT,updated INTEGER,writer TEXT);CREATE TABLE authorized(actor TEXT PRIMARY KEY);INSERT INTO authorized VALUES (\'writer\');')
let writes=0
const post=async(path,data)=>{if(path==='board-table-write')writes++;return tableEndpoint({path:'/v1/'+path,data,actor:'writer',phone:false,current:'EXISTS(SELECT 1 FROM authorized WHERE actor=?)',auth:['writer'],now:()=>100,sql:(s,...a)=>({all:async()=>({results:db.prepare(s).all(...a)})}),get:async(s,...a)=>db.prepare(s).get(...a),run:async(s,...a)=>({meta:{changes:db.prepare(s).run(...a).changes}}),reply:x=>x,check:(ok,status=400,msg)=>{if(!ok)throw Object.assign(Error(msg||String(status)),{status})},validId:v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v),validCipher:(iv,box,max)=>typeof iv==='string'&&iv.length===16&&typeof box==='string'&&box.length>=23&&box.length<=max})}
const secret=random(32),table=randomUUID(),other=randomUUID(),item=randomUUID(),context={db,mobile:{owns:()=>true}},connection={secret,post}
const call=(command,args={})=>workspace(context,{command,...args},connection)
const archive=(base,archived,id=table,args={})=>call({op:'table-archive',id,base,key:randomUUID(),archived},args)
const metadata={id:table,name:'Fixture',description:'Archive fixture',importance:70,hue:42,revision:1}
try{
 // Create old format directly: prior encrypted metadata lacks archive state.
 const op=randomUUID(),iv=random(12),key=await crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt'])
 const box=encode(await crypto.subtle.encrypt({name:'AES-GCM',iv:decode(iv),additionalData:new TextEncoder().encode('turtle-hares/table-metadata/v1/'+table+'/1/'+op)},key,new TextEncoder().encode(JSON.stringify(metadata))))
 await post('board-table-write',{id:table,op,base:0,iv,box,collection:'metadata'})
 await call({op:'table-metadata-save',base:0,key:randomUUID(),metadata:{id:other,name:'Active',description:'Keep',importance:40,hue:120}})
 await post('board-table-write',await packTableRecord(secret,{id:item,table,kind:'note',revision:1,title:'Keep',body:'Preserved fixture',author:'Fixture',x:0,y:0,width:30,height:40,z:1},0))
 const beforeItem=db.prepare('SELECT * FROM table_items WHERE id=?').get(item)
 assert.deepEqual(tableMetadata(metadata),metadata)
 assert.equal((await call({op:'table-list'})).total,3)
 const old=new Set((await call({op:'table-list'})).tables.map(t=>t.id));assert(old.has(table)&&old.has(other)&&old.has('table'))
 const count=writes
 await assert.rejects(archive(1,true,'table'),/non-Main/);await assert.rejects(archive(1,true,randomUUID()),/not found/);await assert.rejects(archive(1,true,table,{device:'viewer'}),/read-only/);assert.equal(writes,count)
 const r=await archive(1,true);assert(r.verified&&r.metadata.archived&&r.revision===2)
 assert.equal((await call({op:'table-list'})).total,2)
 const all=await call({op:'table-list',includeArchived:true});assert.equal(all.total,3);assert(all.tables.find(t=>t.id===table).archived)
 assert.equal((await call({op:'table-list',offset:1,limit:1})).tables[0].id,other)
 const catalog=await readTableCatalog(secret,post)
 assert(!tableDirectory(catalog.tables).some(t=>t.id===table))
 assert(!tableView(catalog,other).tables.some(t=>t.id===table))
 assert.equal(tableView(catalog,table).items[0].body,'Preserved fixture')
 assert.equal((await call({op:'table-read',id:item})).item.body,'Preserved fixture')
 assert.equal((await call({op:'table-survey',table})).count,1)
 assert.deepEqual(db.prepare('SELECT * FROM table_items WHERE id=?').get(item),beforeItem)
 await assert.rejects(archive(1,false),/Refresh/)
 const partial=await call({op:'table-metadata-save',base:2,key:randomUUID(),metadata:{id:table,hue:120}});assert(partial.verified&&partial.metadata.archived)
 const restore=await archive(3,false);assert(restore.verified&&!restore.metadata.archived&&restore.revision===4)
 assert.equal((await call({op:'table-list'})).total,3)
 assert.equal((await readTableCatalog(secret,post)).tables.find(t=>t.id===table).hue,120)
 assert.deepEqual(db.prepare('SELECT * FROM table_items WHERE id=?').get(item),beforeItem)
 assert.throws(()=>tableMetadata({...metadata,id:'table',archived:true}),/Main/)
 console.log('PASS legacy encrypted metadata, explicit archive/restore, Main/viewer protection, revision and readback, active directory/navigation, direct refs, unchanged table data')
}finally{db.close()}
