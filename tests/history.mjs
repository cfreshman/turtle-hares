import assert from 'node:assert/strict'
import {channel} from '../messages/public/keys.mjs'
import {relay} from './board-relay.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
const {desk,mobile,pc,phone,device}=env
try{
 const outbound=await channel(pc,phone.pk,'pc',device)
 const received=await channel(phone,pc.pk,'phone',device)
 const add=async n=>desk('send',await outbound.seal({body:'message '+n,author:'astra'}))
 for(let i=1;i<=195;i++)await add(i)
 const page=await mobile('messages',{after:0,recent:true,appApprovals:true,localPictures:true})
 assert.equal(page.items.length,48)
 assert.equal(page.items.at(-1).seq,195)
 assert.equal((await received.open(page.items[0])).body,'message 148')
 assert.equal(page.olderBefore,148)
 assert.equal(page.more,false)
 assert.equal(page.pictures.n,0)
 await add(196)
 const earlier=await mobile('messages',{after:0,before:page.olderBefore})
 assert.equal(earlier.items.length,144)
 assert.equal(earlier.items.at(-1).seq,147)
 assert.equal(earlier.olderBefore,4)
 const beginning=await mobile('messages',{after:0,before:earlier.olderBefore})
 assert.equal(beginning.olderBefore,0)
 assert.deepEqual(beginning.items.map(m=>m.seq),[1,2,3])
 const next=await mobile('messages',{after:195})
 assert.deepEqual(next.items.map(m=>m.seq),[196])
 assert.equal((await desk('messages',{after:0})).items[0].seq,1)
 await assert.rejects(mobile('messages',{after:0,before:0}))
 await assert.rejects(desk('messages',{after:0,recent:true}))
 await assert.rejects(mobile('messages',{after:0,recent:true,device:'old'}))
 await assert.rejects(mobile('messages',{after:0,before:148,device:'old'}))
 console.log('PASS authenticated newest page, reverse paging without gaps, concurrent arrivals and unchanged PC delivery')
}finally{await env.close()}
