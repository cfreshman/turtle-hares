import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {meterFixture} from './meter-fixture.mjs'
import {agentProfiles} from '../messages/agent-profiles.mjs'
import {identity,channel,agreement,encode,pastChannels} from '../messages/public/keys.mjs'
const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
const env=await meterFixture()
try{
 let active=env.device,phase='running',starts=0,busy=false
 const renderer=async (op,args)=>{
   if(op==='start'){
     assert.equal(args.computer,'macbroke');assert.equal(args.background,true);assert.equal(args.device,env.device)
     if(busy)throw Object.assign(Error('drawing'),{code:'busy'})
     starts++;return {id:args.id}
   }
   if(op==='status')return {status:phase,step:3}
   if(op==='open')return {bytes:await sharp({create:{width:512,height:512,channels:3,background:'#182eb2'}}).png().toBuffer()}
   throw Error()
 }
 const profiles=agentProfiles({db:env.db,keys:()=>env.sender,device:()=>active,owns:d=>d===env.device,renderer})
 await assert.rejects(profiles.edit('astra',{color:'red'}))
 const id=randomUUID(),agent='worker/astra/default'
 const args={id,prompt:'A blue rabbit',color:'#1422be'}
 await profiles.edit(agent,args);await profiles.edit(agent,args)
 assert.equal(starts,1)
 const rows=[{key:agent},{key:'other',color:'#ffcc00'}]
 const a=await profiles.snapshot(rows)
 assert.equal(a.members[0].color,args.color)
 assert.match(a.members[0].phase,/3 of 12/)
 phase='answered'
 const b=await profiles.snapshot(rows)
 assert(b.photos[0].image.startsWith('/9j/'))
 assert.equal(b.photos[0].hash,b.members[0].hash)
 await profiles.edit(agent,{aliases:['Blue Rabbit']})
 assert.deepEqual((await profiles.aliases(active))[agent],['Blue Rabbit'])
 assert.equal((await profiles.snapshot(rows)).members[0].hash,b.photos[0].hash)
 assert.equal(b.members[1].hash,undefined)
 assert.equal((await profiles.snapshot(rows,{[agent]:b.photos[0].hash})).photos.length,0)
 assert(!env.db.prepare('SELECT data FROM agent_styles').get().data.includes(args.color))
 // Companion appearance recovery uses the same authenticated archive readers
 // already used for history. Verify no migration without that context.
 const nextPhone=await identity(true),nextDevice=randomUUID()
 const nextKeys=await channel(env.pc,nextPhone.pk,'pc',nextDevice)
 const archive=await nextKeys.seal({body:JSON.stringify([[env.device,encode(await agreement(env.pc,env.phone.pk))]])},'backlog')
 const readers=await pastChannels(nextKeys,JSON.stringify(archive))
 const migrated=agentProfiles({db:env.db,keys:()=>nextKeys,device:()=>nextDevice,owns:d=>d===nextDevice,renderer:async()=>assert.fail('Migration must not render')})
 const previous={code:env.device,reader:readers.get(env.device)}
 assert.equal((await migrated.snapshot(rows)).photos.length,0)
 assert.equal((await migrated.snapshot(rows,{}, {code:env.device,reader:nextKeys})).photos.length,0)
 const inherited=await migrated.snapshot(rows,{},previous)
 assert.deepEqual(inherited.photos,b.photos)
 assert.equal(inherited.members[0].color,args.color)
 assert.deepEqual(await migrated.aliases(nextDevice),{})
 assert.equal(env.db.prepare('SELECT count(*) AS count FROM agent_styles WHERE device=?').get(nextDevice).count,1)
 await migrated.edit(agent,{removePortrait:true,color:'#050505'})
 const preserved=await migrated.snapshot(rows,{},previous)
 assert.equal(preserved.photos.length,0)
 assert.equal(preserved.members[0].color,'#050505')
 assert.equal((await profiles.snapshot(rows)).members[0].hash,b.photos[0].hash)
 console.log('PASS authorized paired appearance recovery, wrong-key rejection, idempotent preservation, no job or alias transfer')

 await profiles.edit(agent,{removePortrait:true})
 assert.equal((await profiles.snapshot(rows)).photos.length,0)
 busy=true
 const later={id:randomUUID(),prompt:'Teal turtle'}
 const saved=await profiles.edit(agent,later)
 assert.equal(saved.pending,later.id);assert.equal(starts,1)
 await assert.rejects(profiles.edit(agent,args))
 assert(!env.db.prepare('SELECT data FROM agent_styles').get().data.includes(later.prompt))
 busy=false
 const resumed=agentProfiles({db:env.db,keys:()=>env.sender,device:()=>active,owns:d=>d===env.device,renderer})
 await resumed.tick();await resumed.tick()
 assert.equal(starts,2);assert.equal((await resumed.edit(agent)).portrait,later.id)
 active='new-device'
 await assert.rejects(profiles.edit(agent,args))
 console.log('PASS encrypted per-agent choices, one request, real image conversion, status, removal and pairing checks')
}finally{await env.close()}
