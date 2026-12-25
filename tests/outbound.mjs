import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {identity,channel,hash,fingerprint} from '../messages/public/keys.mjs'
import {prepareImage,uploadImage} from '../messages/outbound.mjs'
const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
const use=createRequire(new URL('../messages/site/package.json',import.meta.url))
const pc=await identity(),phone=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
const desktop=await channel(pc,phone.pk,'pc',code),mobile=await channel(phone,pc.pk,'phone',code)
const result=await use('esbuild').build({entryPoints:['messages/site/worker/chat.js'],bundle:true,write:false,format:'esm',
 plugins:[{name:'isolated',setup(b){b.onLoad({filter:/desktop\.json$/},async()=>({contents:JSON.stringify({hash:await hash(pc.token)}),loader:'json'}))}}]})
const {chat}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const path=resolve(mkdtempSync('work/outbound-'),'sample.png')
await sharp({create:{width:320,height:280,channels:3,background:'red'}}).png().toFile(path)
const {jpeg,width,height}=await prepareImage(path)
await assert.rejects(prepareImage('https://example.com/image.png'))
await assert.rejects(prepareImage(resolve('.env.local')))
const env=await desktop.seal({body:'Sample',author:'astra',photo:{width,height,count:1}})
const image=Buffer.from(jpeg,'base64')
const encrypted=await desktop.photoSeal(image,env.id)
const bucket=new Map()
const peer={hash:await hash(phone.token),code}
const fake={BUCKET:{head:k=>bucket.get(k),get:k=>bucket.get(k),put:(k,body,meta)=>bucket.set(k,{body,...meta})},
 DB:{prepare(q){return {first:()=>peer,bind:(id,from,device)=>({first:()=>id===env.id&&from==='pc'&&device===code?{device:code}:null})}}}}
const address='https://phone.test'
globalThis.fetch=(url,opts)=>{
 const headers=new Headers(opts.headers)
 headers.set('content-length',String(opts.body.byteLength||opts.body.length))
 return chat(new Request(url,{...opts,headers}),fake,new URL(url).pathname)
}
await assert.rejects(uploadImage(address,phone.pk,env,encrypted))
await assert.rejects(uploadImage(address,pc.token,{...env,device:'wrong'},encrypted))
await uploadImage(address,pc.token,env,encrypted)
await uploadImage(address,pc.token,env,encrypted)
await assert.rejects(uploadImage(address,pc.token,env,await desktop.photoSeal(image,env.id)))
assert.equal(bucket.size,1)
const read=from=>fetch(address+'/v1/photo',{method:'POST',headers:{'x-th-key':phone.token,'content-type':'application/json'},body:JSON.stringify({id:env.id,from,device:code})})
assert.equal((await read('phone')).status,404)
const response=await read('pc')
assert(response.ok)
const bytes=await response.arrayBuffer()
assert.deepEqual(Buffer.from(await mobile.photoOpen(bytes,env.id,'pc')),image)
await assert.rejects(mobile.photoOpen(bytes,env.id,'phone'))
console.log('PASS real relay handler, PC-signed photo upload, paired fetch, wrong sender/device and idempotent retry')
