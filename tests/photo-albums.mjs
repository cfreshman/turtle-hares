import assert from 'node:assert/strict'
import {identity,fingerprint,hash,channel,packPhotos,unpackPhotos} from '../messages/public/keys.mjs'
import {readFileSync} from 'node:fs'
const phone=await identity(),pc=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
const sender=await channel(phone,pc.pk,'phone',code),receiver=await channel(pc,phone.pk,'pc',code)
const photo=readFileSync('work/phone-photo-sample.jpg')
for(const count of [1,3,8]){
 const raw=Array.from({length:count},(_,i)=>Buffer.concat([photo.subarray(0,-2),Buffer.alloc(410000,i),photo.subarray(-2)]))
 const album=await packPhotos(raw.map(b=>new Blob([b])))
 const kind=count>1?'album':'photo'
 const env=await sender.seal({body:'caption',photo:{count}})
 const box=await sender.photoSeal(album,env.id,kind)
 const msg=await receiver.open(env)
 const bytes=await receiver.photoOpen(box,env.id,'phone',kind)
 const images=unpackPhotos(bytes,msg.photo.count)
 assert.equal(images.length,count)
 assert.deepEqual(images.map(b=>Buffer.from(b)),raw)
 if(count>1)assert.throws(()=>unpackPhotos(bytes,count-1))
 await assert.rejects(receiver.photoOpen(box,crypto.randomUUID(),'phone',kind))
 box[30]^=1
 await assert.rejects(receiver.photoOpen(box,env.id,'phone',kind))
}
console.log('PASS ordered authenticated photo albums, old single images, large payload, tampering and wrong-message rejection')
