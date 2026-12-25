import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {relay} from './board-relay.mjs'
import {workspace} from '../control/board.mjs'
import {claimChange,unpackRows} from '../messages/public/board-data.mjs'
import {createContinuity} from '../control/continuity.mjs'
import {connector,pair} from '../messages/board-worker.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'

const r=await relay(),db=new DatabaseSync(':memory:'),id=()=>crypto.randomUUID()
db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY, modified INTEGER, data TEXT); CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT)')
const read=i=>JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(i).data)
const mobile={owns:()=>true},context={db,read,mobile,continuity:createContinuity({db,read,mobile,inspect:()=>({})})}
const put=command=>workspace(context,{command},{secret:r.secret,post:r.desk})
const save=(fields)=>put({op:'save',key:id(),...fields})
const actual=async id=>{const b=await unpackRows(r.secret,(await r.desk('board-read')).rows,{includeArchived:true});return [...b.cards,...b.plans].find(x=>x.id===id)}
try {
 const plan=id(),parent=id(),dep=id(),card=id(),msg=id()
 assert((await save({kind:'plan',id:plan,version:0,title:'Plan'})).verified)
 assert((await save({kind:'card',id:parent,version:0,title:'Parent'})).verified)
 assert((await save({kind:'card',id:dep,version:0,title:'Dependency'})).verified)
 const original={kind:'card',id:card,version:0,title:'Original',notes:'Preserve',owner:'Fixture',state:'review',plan,parent,waiting:[dep],message:msg,due:'2027-01-04',goal:{objective:'Goal',acceptance:['One']},priority:63}
 assert((await save(original)).verified)
 const patch={op:'save',id:card,version:1,key:id(),priority:0}
 const receipt=await put(patch); assert(receipt.verified); assert.equal(receipt.revision,2)
 const current=await actual(card)
 for(const [k,v] of Object.entries(original))if(!['version','priority'].includes(k))assert.deepEqual(current[k],v,k)
 assert.equal(current.priority,0)
 assert((await put(patch)).verified)
 await assert.rejects(put({...patch,priority:1}),/Retry key/)
 await assert.rejects(save({id:card,version:1,notes:'stale'}),/conflict/i)
 assert((await save({id:card,version:2,notes:'',owner:'',due:'',plan:'',parent:'',waiting:[],message:'',goal:null})).verified)
 const cleared=await actual(card)
 for(const k of ['notes','owner','due','plan','parent','message'])assert.equal(cleared[k],'')
 assert.deepEqual(cleared.waiting,[]);assert.equal(cleared.goal,undefined);assert.equal(cleared.state,'review')
 assert((await save({id:card,version:3,archived:true})).verified)
 assert((await actual(card)).archived)
 assert((await save({id:card,version:4,archived:false})).verified)
 const invite=await issueInvite(r.secret,'Fixture agent');await r.mobile('board-invite',invite.request)
 const agent=connector(await pair(invite.code,r.client),r.client,'fixture-agent')
 await agent.hold({id:card,version:5,epoch:0,key:id(),action:'claim',name:'Fixture agent'})
 await assert.rejects(save({id:card,version:5,epoch:0,priority:11}),/claim changed/i)
 await assert.rejects(save({id:card,version:5,priority:11}),/holds|conflict/i)
 assert((await agent.save({id:card,version:5,epoch:1,key:id(),priority:11})).verified)
 assert.equal((await actual(card)).title,'Original')
 await assert.rejects(save({id:id(),version:0,title:'Missing kind'}),/title and version/)
 console.log('PASS actual workspace + portable source connector, encrypted relay/store: field preservation, explicit clears, no-op retry, changed retry rejection, stale revision, claim fences, archive/restore, create validation.')
}finally{db.close();await r.close()}
