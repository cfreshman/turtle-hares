import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {photoRelay} from './image-relay.mjs'
import {channel} from '../messages/public/keys.mjs'
import {render} from '../control/render.mjs'
import {imageOrder} from '../messages/public/render-codec.mjs'
import {dreamPacket,pairedDream} from '../control/dream-channel.mjs'
const env=await photoRelay(process.argv.includes('--d1'))
try{
 const {pc,phone,device,desk,mobile,station}=env
 const peer=await pairedDream(env),keys=await channel(phone,pc.pk,'phone',device)
 const a=await peer.publish({idea:'A new idea',at:Date.now()-45000,expiresInMinutes:14})
 const get=async cursor=>mobile('messages',{after:0,recent:true,dreamAfter:cursor||''})
 const first=await get()
 assert.equal(first.items.length,0)
 assert.equal((await keys.open(first.dream)).body,'A new idea')
 assert(!(await get(first.dream.id)).dream)
 const b=await peer.publish({...a,idea:'A new idea',expiresInMinutes:14,image:'base64'})
 const item=await keys.open((await get(first.dream.id)).dream)
 assert.equal(item.receipt,a.id);assert.equal(item.expiresAt,a.expiresAt);assert.equal(item.image,'base64')
 const ack=await keys.seal({kind:'dreamVisible',reply:a.id,body:'Displayed',image:true})
 await mobile('live',{...ack,dreamVisible:{id:b.id,image:true,release:'fixture'}})
 assert((await peer.status()).current.visible)
 await peer.publish({idea:'Another distinct idea'})
 await assert.rejects(peer.publish({...a,idea:'A new idea',expiresInMinutes:14,image:'late'}))
 await assert.rejects(peer.publish({idea:'expired',expiresInMinutes:1,at:Date.now()-80000}))
 await assert.rejects(mobile('live',await dreamPacket(keys,{idea:'no phone publication'})))
 await assert.rejects(mobile('dream-status'))
 const start=async()=>render('start',{computer:'Test Mac',body:'A visual analogy',shape:'16:9',id:randomUUID(),background:true},env)
 const test=await start()
 assert.equal((await env.handle()).state,'answered')
 assert((await render('open',test,env)).bytes.length>0)
 assert.equal((await mobile('board-image-list')).rows.length,0)
 assert.equal((await desk('board-image-library')).rows.length,0)
 console.log('PASS encrypted text before art, resume, unchanged expiry, stale rejection, display proof and no chat/gallery entries')
 const background=await start()
 env.mode('blocked')
 const latch=env.started(),rendering=env.handle()
 await latch
 const {machines}=await mobile('board-image-sources')
 assert(!machines[0].busy)
 const request=await imageOrder(phone,'phone',machines[0],device,'A foreground request')
 await assert.rejects(mobile('board-image-start',{...request,background:true}))
 assert.equal((await mobile('board-image-start',request)).status,'offered')
 assert.equal((await rendering).state,'cancelled')
 assert.equal((await render('status',background,env)).status,'cancelled')
 assert.equal((await station.poll()).offer.id,request.id)
 env.mode('ok')
 assert.equal((await env.handle()).state,'answered')
 assert.equal((await mobile('board-image-list')).rows.length,1)
 assert.equal(env.counts().modelCalls,0)
 console.log('PASS real image takes priority over in-progress Dream, never hands a Dream to Codex')
}finally{await env.close()}
