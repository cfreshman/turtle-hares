import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {relay} from './board-relay.mjs'
import {random} from '../messages/public/keys.mjs'
import {boardKey,packRow,unpackRows,issueInvite,claimInvite,clean,libraryPlan} from '../messages/public/board-data.mjs'
import {pair,connector} from '../messages/site/public/turtle-hares-worker.mjs'
import {workspace,jobCards} from '../control/board.mjs'
import {createContinuity} from '../control/continuity.mjs'
const {db,post,client,secret,device,pc,desk,mobile}=await relay()
const id=()=>crypto.randomUUID(),fields={kind:'card',id:id(),version:0,title:'Keep this task private',owner:'Astra',state:'doing'}
const denied=async(promise,status=403)=>assert.rejects(promise,e=>e.status===status)
const packet=await packRow(secret,fields)
await denied(post(random(32))('board-read'))
await denied(mobile('board-read',{device:'replaced'}))
await denied(mobile('board-write',{...packet,id:'jobs'}))
assert.equal((await mobile('board-write',packet)).revision,1)
assert.equal((await mobile('board-write',packet)).revision,1)
await denied(mobile('board-write',await packRow(secret,fields)),409)
const original=(await desk('board-read')).rows
assert(!JSON.stringify(original).includes(fields.title))
assert.equal((await unpackRows(secret,original)).cards[0].title,fields.title)
await assert.rejects(unpackRows(secret,[{...original[0],id:id()}]))
await assert.rejects(unpackRows(secret,[{...original[0],revision:3}]))
await assert.rejects(unpackRows(await boardKey(random(32)),original))
assert.throws(()=>clean({...fields,due:'2030-02-30'}))
assert.throws(()=>clean({...fields,state:'__proto__'}))
const stale=await packRow(secret,{...fields,version:1,state:'done'})
const race=await Promise.allSettled([desk('board-write',stale),mobile('board-write',await packRow(secret,{...fields,version:1,state:'review'}))])
assert.equal(race.filter(e=>e.status==='fulfilled').length,1)
assert.equal(race.find(e=>e.status==='rejected').reason.status,409)
console.log('PASS production D1 migrations, phone/PC authorization, encrypted row integrity, duplicate delivery and conflicting saves')
const invite=await issueInvite(secret,'Test Mac')
assert(!JSON.stringify(invite.request).includes(invite.code))
assert(!JSON.stringify(invite.request).includes('Test Mac'))
await mobile('board-invite',invite.request)
const connection=await pair(invite.code,client)
assert.equal(connection.key,secret)
assert.equal(connection.label,'Test Mac')
await assert.rejects(pair(invite.code,client),/expired|used/)
const agent=post(connection.token)
await denied(agent('board-invite',invite.request))
await denied(agent('board-agents'))
await denied(agent('board-revoke',{id:connection.id}))
await denied(agent('board-write',{...packet,id:'jobs'}))
await denied(agent('messages',{after:0}),401)
await denied(agent('send',{}),401)
const api=connector(connection,client)
assert.equal((await api.list()).cards[0].version,2)
const rpc=(method,params)=>api.rpc({id:13,jsonrpc:'2.0',method,params})
assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18')
assert.deepEqual((await rpc('tools/list')).result.tools.map(t=>t.name),['board_ready','board_get','board_hold','board_list','board_notes','board_save'])
const plan={kind:'plan',id:id(),version:0,title:'Private goal',key:id()}
const created=await rpc('tools/call',{name:'board_save',arguments:plan})
assert.equal(JSON.parse(created.result.content[0].text).revision,1)
const task={...fields,key:id(),plan:plan.id,id:id()}
assert.equal((await api.save(task)).revision,1)
assert.equal((await api.save(task)).revision,1)
await assert.rejects(api.save({...plan,key:id(),archived:true,version:1}),/Move/)
assert(!JSON.stringify(await rpc('tools/call',{name:'board_list'})).includes(connection.token))
assert.equal((await mobile('board-agents')).agents.length,1)
await mobile('board-revoke',{id:connection.id})
await assert.rejects(api.list(),/denied/)
const expired=await issueInvite(secret,'Second Mac')
await desk('board-invite',expired.request)
db.prepare('UPDATE board_agents SET expires=1 WHERE id=?').run(expired.request.id)
await denied(claimInvite(expired.code,post(random(32))),410)
console.log('PASS portable connector, agent-only scope, invite expiry, one-use code, encrypted labels, MCP read/save and revocation')
const local=new DatabaseSync(':memory:')
local.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY, modified INTEGER, data TEXT); CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT)')
const write=j=>local.prepare('INSERT OR REPLACE INTO jobs VALUES (?,?,?)').run(j.id,Date.now(),JSON.stringify(j))
const read=job=>JSON.parse(local.prepare('SELECT data FROM jobs WHERE id=?').get(job).data)
let current=device
const phone={owns:d=>current===d}
const continuity=createContinuity({db:local,read,write,mobile:phone,inspect:()=>({})})
const context={db:local,read,mobile:phone,continuity},auth={secret,post:desk}
const request=async command=>workspace(context,{command},auth)
const base={type:'local',persistence:{named:true,version:1},body:{messages:[{content:'Private input must stay here'}]},id:id(),title:'Inspect project',status:'running',model:'qwen4',progress:{processed:20,total:100},stage:'Reading'}
const needs={...base,id:id(),title:'Audit',status:'awaiting_review'}
const queued={...base,id:id(),title:'Next',status:'queued'}
const libraryWork={...base,id:id(),title:'101GB · 1 GB · Why do two colors match?'}
const entry=()=>({type:'controller',id:id(),query:'Private phone text',phone:{device,message:id()},status:'needs_controller',work:{title:'Design task views',state:'checkpoint',next:'Check the layout'}})
const one=entry(),two=entry()
for(const j of [base,needs,queued,libraryWork,one,two]){
 write(j)
 if(j.phone)local.prepare('INSERT INTO phone_receipts VALUES (?,?,?)').run(device,j.phone.message,j.id)
}
await request({op:'track',id:one.id,related:[two.id],owner:'Astra',stage:'doing'})
assert.equal(read(two.id).status,'needs_controller')
const board=await request()
assert.equal(board.cards.filter(c=>c.linked).length,5)
assert.equal(board.cards.find(c=>c.id===libraryWork.id).plan,libraryPlan)
assert.equal(board.cards.find(c=>c.id===base.id).plan,'reviews')
assert.equal(board.cards.find(c=>c.id===one.id).owner,'Astra')
assert.equal(board.cards.find(c=>c.id===base.id).state,'doing')
assert.equal(board.cards.find(c=>c.id===queued.id).position,1)
assert.equal(board.cards.find(c=>c.id===needs.id).state,'review')
assert(!JSON.stringify(board).includes('Private phone text')&&!JSON.stringify(board).includes('Private input'))
await assert.rejects(request({...fields,op:'save',id:base.id,key:id()}),/linked/)
assert.equal((await request({op:'refresh'})).revision,board.revision)
write({...base,status:'completed'})
assert.equal(jobCards(context).find(c=>c.id===base.id).state,'done')
write({...one,status:'completed',desktop:{state:'withdrawn'},work:undefined})
assert(!jobCards(context).some(c=>c.id===one.id))
assert(jobCards(context).some(c=>c.id===two.id))
current='other'
assert(!jobCards(context).some(c=>c.message))
await assert.rejects(workspace(context,{device},auth),/paired/)
assert(!JSON.stringify((await desk('board-read')).rows).includes(pc.token))
console.log('PASS status, progress, completion, grouping, source protection, device replacement and withdrawals')
db.close();local.close()
