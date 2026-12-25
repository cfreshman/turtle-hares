import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {puliImage} from '../control/puli-image.mjs'

const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
const bytes=await sharp({create:{width:1024,height:1024,channels:3,background:'#ABCDEF'}}).png().toBuffer()
const job={id:randomUUID(),phone:{device:'paired fixture'},expires:Date.now()+5000}
const scopes=[]
let polling=0,opens=0
const result=await puliImage(job,{body:'a blue teapot',shape:'1:1'},()=>true,()=>{}, {
 pause:async()=>{},
 picture:async(op,args)=>{
   scopes.push([op,args.id])
   if(op==='status'){
     polling++
     if(polling===1)throw new DOMException('timeout','TimeoutError')
     if(polling===2)throw Object.assign(Error('missing'),{status:404})
     return {status:'answered',render:{model:'ming-image-0.2-design'}}
   }
   if(op==='start'){
     assert.equal(args.device,job.phone.device)
     assert.equal(args.computer,'macbroke')
     throw new DOMException('uncertain submission','TimeoutError')
   }
   if(op==='open'){
     if(++opens===1)throw Object.assign(Error('copy pending'),{status:409})
     return {bytes,info:{width:1024,height:1024}}
   }
   assert.fail('Unexpected render operation '+op)
 }
})
assert.equal(scopes.filter(([op])=>op==='start').length,1)
assert.equal(new Set(scopes.map(([,id])=>id)).size,1)
assert.equal(result.photo.width,1024)
assert.equal((await sharp(result.jpeg).metadata()).format,'jpeg')
console.log('PASS retry-safe local image start, status and attachment transfer')
