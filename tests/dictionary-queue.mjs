import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {jobCards,workspace} from '../control/board.mjs'
import {routineDictionary,ordinaryTask} from '../control/dictionary-queue.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY,modified INTEGER,data TEXT);CREATE TABLE command_receipts(k TEXT PRIMARY KEY,kind TEXT,outcome TEXT); CREATE TABLE board_jobs(id TEXT PRIMARY KEY,title TEXT,created INTEGER)')
const add=db.prepare('INSERT INTO jobs VALUES(?,?,?)'),receipt=db.prepare('INSERT INTO command_receipts VALUES(?,?,?)')
const track=db.prepare('INSERT INTO board_jobs VALUES(?,?,?)')
const base={title:'101GB · Spark dictionary · headline',type:'local',status:'completed',model:'spark4',quiet:true,isolatedContext:true,body:{wordbaseSlots:[{}]}}
function issue(k,n,legacy=false){
 const id=randomUUID()
 add.run(id,n,JSON.stringify({...base,id,status:legacy?'completed':'running'}))
 receipt.run(k,'submit',JSON.stringify({id}))
 if(legacy)track.run(id,base.title,n)
 return {id,title:base.title}
}
const keep=issue('101.compare.manual',1,true)
for(let i=0;i<194;i++)issue('101.wordbase.spark3.v2.fixture.'+i+'.draft',i+2,true)
issue('101.wordbase.v6.fixture.draft',220,true)
const keys=['101.wordbase.spark3.v2.fixture.301.draft','101.wordbase.spark3.v2.fixture.301.draft.repair','101.quality.123abcd']
const active=keys.map((k,i)=>issue(k,i+300))
for(const requestKey of keys)assert(routineDictionary({...base,wordbaseSlots:[{}],requestKey}))
assert(!routineDictionary({...base,wordbaseSlots:[{}],requestKey:'101.compare.manual'}))
const ordinary=issue('user-request',330)
const read=id=>JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(id).data)
const context={db,read,continuity:{snapshot:()=>({active:[...active,ordinary],attention:[]}),owns:()=>true}}
const rows=jobCards(context)
assert.deepEqual(rows.map(r=>r.id),[ordinary.id,keep.id])
for(const j of active){
 assert(!db.prepare('SELECT 1 FROM board_jobs WHERE id=?').get(j.id))
 await assert.rejects(workspace(context,{command:{op:'track',id:j.id}}),/Dictionary/)
}
assert.equal(db.prepare('SELECT count(*) n FROM jobs WHERE '+ordinaryTask(db)).get().n,2)
assert.equal(db.prepare('SELECT count(*) n FROM command_receipts').get().n,200)
assert.equal(db.prepare('SELECT count(*) n FROM jobs').get().n,200)
console.log('PASS Dictionary queue and history intact, 195 old cards excluded before limit, draft, repair and quality stay internal, ordinary assignment with identical title retained')
db.close()
