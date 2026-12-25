import assert from 'node:assert/strict'
import {relay} from './board-relay.mjs'
import {identity,hash,fingerprint,channel,agreement,encode,pastChannels,companionOffer,importCompanion} from '../messages/public/keys.mjs'

for(const d1 of [false,true]){
 const env=await relay({d1})
 try{
  const desktop=await identity(true),desktopPost=token=>async(name,data={})=>{
   const response=await env.client('https://test.invalid/v1/'+name,{method:'POST',headers:{'Content-Type':'application/json','x-th-key':token},body:JSON.stringify({device:env.device,...data})})
   const value=await response.json();if(!response.ok)throw Object.assign(Error(value.error),{status:response.status});return value
  }
  const request=desktopPost(desktop.token)
  const joined=await request('join',{pk:desktop.pk,hash:await hash(desktop.token)})
  assert.equal(joined.code,await fingerprint(env.pc.pk,desktop.pk,await hash(desktop.token)))
  const offer=await companionOffer({...desktop,desk:env.pc.pk},joined.code)
  const next=await importCompanion(offer)
  assert.equal(next.pk,desktop.pk)
  assert.equal(next.code,joined.code)
  const prior=await channel(env.phone,env.pc.pk,'phone',env.device)
  const initial=await prior.seal({body:'Synchronized before linking'})
  await env.mobile('send',initial)
  const nextKeys=await channel(next,env.pc.pk,'pc',next.code)
  const archive=await nextKeys.seal({body:JSON.stringify([[env.device,encode(await agreement(env.phone,env.pc.pk))]])},'backlog')
  await assert.rejects(request('replace',{...next,previous:env.device,archive,companion:true}),/[Dd]evice changed|different pairing/)
  await env.db.prepare("UPDATE peer SET subscription='fixture-subscription',seen=7 WHERE id=1").run()
  await env.mobile('replace',{...next,previous:env.device,archive,companion:true})
  const status=await request('status')
  assert(status.paired&&status.code===next.code&&status.companion!==false)
  const phone=desktopPost(next.token)
  const state=await phone('status')
  assert.equal(state.pk,env.pc.pk)
  if(d1)assert.equal(env.db.prepare('SELECT seen FROM peer WHERE id=1').get().seen,7)
  else assert.equal(state.readThrough,7,'companion migration preserves the read cursor')
  assert.equal(env.db.prepare('SELECT subscription FROM peer WHERE id=1').get().subscription,'fixture-subscription')
  const phoneKeys=await channel(next,env.pc.pk,'phone',next.code)
  const desktopKeys=await channel(desktop,env.pc.pk,'phone',next.code)
  const outgoing=await phoneKeys.seal({body:'Sent on phone, readable on desktop'})
  await phone('send',outgoing)
  const desktopInbox=await request('messages',{after:0,device:next.code})
  assert.equal((await desktopKeys.open(desktopInbox.items.at(-1))).body,'Sent on phone, readable on desktop')
  const pcKeys=await channel(env.pc,next.pk,'pc',next.code)
  const reply=await pcKeys.seal({body:'Shared agent response',author:'sol'})
  await env.desk('send',reply)
  const phoneInbox=await phone('messages',{after:0,device:next.code})
  assert.equal((await phoneKeys.open(phoneInbox.items.at(-1))).body,'Shared agent response')
  const past=await pastChannels(desktopKeys,JSON.stringify(archive))
  assert.equal((await past.get(env.device).open(desktopInbox.items[0])).body,'Synchronized before linking')
  await assert.rejects(env.mobile('messages',{after:0,device:next.code}),/Device changed|Device disconnected/)
  console.log('PASS companion QR identity, phone authorization, synchronized history, preserved notifications and two-client encryption',d1?'Worker/D1':'SQLite')
 }finally{await env.close()}
}
