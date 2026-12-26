import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Readable} from 'node:stream'
import {createRequire} from 'node:module'
import {makeKiosk3DReview,normalizeKiosk3DImage} from '../KioskArchive/kiosk3d-review.mjs'
const require=createRequire(new URL('../messages/package.json',import.meta.url)),sharp=require('sharp')
const png=await sharp({create:{width:1300,height:900,channels:3,background:'orange'}}).png().toBuffer()
const good={name:'Fixture object',stage:'primary',image:png.toString('base64')}
let calls=[]
let answer={ok:true,answers:{malformed:{type:'noul',noul:.81}},model:'jev-1.16.0',ms:123,inputTokens:3335}
const handler=makeKiosk3DReview({normalize:p=>normalizeKiosk3DImage(p,sharp),judge:async (payload,signal)=>{calls.push(payload);assert(signal instanceof AbortSignal);return answer}})
async function call(payload=good,{url='/kiosk3d_review',method='POST',content='application/json',length}={}){
 const bytes=Buffer.from(JSON.stringify(payload));const req=Readable.from([bytes]);req.url=url;req.method=method;req.headers={'content-type':content,'content-length':String(length??bytes.length)}
 let status,out;const handled=await handler(req,(s,o)=>{status=s;out=o})
 return {handled,status,out}
}
const expected={ok:true,probability:.81,model:'jev-1.16.0',ms:123,inputTokens:3335}
for(const [stage,field] of [['primary','front_view'],['opposite','rear_view']]){
 const r=await call({...good,stage});assert.deepEqual(r,{handled:true,status:200,out:expected})
 const p=calls.at(-1);assert.equal(p.model,'jev-1.16.0');assert.deepEqual(Object.keys(p.state),[field]);assert.equal(Object.keys(p.assets).length,1);const id=p.state[field];assert.match(id,/^[a-f\d-]{36}$/);assert.equal(p.assets[id].format,'jpg')
 const m=await sharp(Buffer.from(p.assets[id].data_base64,'base64')).metadata();assert.equal(m.width,1024);assert.equal(m.height,709);assert.equal(m.format,'jpeg');assert(!m.exif&&!m.icc)
 assert.deepEqual(p.questions,{malformed:{type:'noul',instructions:'Does the Fixture object in `'+field+'` have any grossly malformed or fused major part?',criteria:{true:'At least one conspicuous major part is duplicated, fused, disconnected impossibly, or deformed enough to make the object physically implausible.',false:'The major parts form one plausible physical object; minor distortion or stylization is acceptable.'}}})
}
const count=calls.length
for(const p of [{...good,stage:'final'},{...good,other:'no'},{...good,image:'bad'},{...good,name:''},{...good,name:'x\nsecret'},{...good,image:png.toString('base64').slice(0,-8)},{...good,image:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}]){
 const r=await call(p);assert.equal(r.status,422)
}
assert.equal((await call(good,{length:0})).status,413)
assert.equal((await call(good,{length:9*1024*1024+1})).status,413)
assert.equal((await call(good,{method:'GET'})).status,404)
assert.equal((await call(good,{url:'/somewhere'})).handled,false)
assert.equal(calls.length,count)
answer={ok:true,answers:{malformed:{type:'noul',noul:1.5}},model:'jev-1.16.0'}
assert.equal((await call()).status,503)
answer={ok:false,reason:'unavailable'};assert.equal((await call()).status,503)
answer={ok:true,answers:{malformed:{type:'noul',noul:.81}},model:'different'};assert.equal((await call()).status,503)
for(const p of ['../KioskArchive/kiosk-archive-server.mjs']){
 const s=readFileSync(new URL(p,import.meta.url),'utf8')
 assert(s.indexOf('if(!req.socket.authorized||req.socket.getPeerCertificate()?.fingerprint256!==pin)')<s.indexOf("if(req.url==='/kiosk3d_review')"))
 assert(s.includes('requestCert:true,rejectUnauthorized:true,minVersion'))
}
console.log('PASS actual PNG→metadata-free JPEG, exact independent front/rear typed payload, strict fixed route/schema, errors sanitized, prior mTLS pin; no credential/network/model calls')
