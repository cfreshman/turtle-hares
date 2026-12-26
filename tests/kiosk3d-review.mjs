import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Readable} from 'node:stream'
import {createRequire} from 'node:module'
import {makeKiosk3DReview,normalizeKiosk3DImage} from '../KioskArchive/kiosk3d-review.mjs'
const require=createRequire(new URL('../messages/package.json',import.meta.url)),sharp=require('sharp')
const png=await sharp({create:{width:1300,height:900,channels:3,background:'orange'}}).png().toBuffer()
const alt=await sharp({create:{width:900,height:1300,channels:3,background:'blue'}}).png().toBuffer()
const primary={name:'Fixture object',stage:'primary',image:png.toString('base64')}
const opposite={name:'Fixture object',stage:'opposite',image:alt.toString('base64'),primaryImage:png.toString('base64')}
let calls=[]
let answer={ok:true,answers:{malformed:{type:'noul',noul:.81},sameImage:{type:'noul',noul:.18}},model:'jev-1.16.0',ms:123,inputTokens:3335}
const handler=makeKiosk3DReview({normalize:p=>normalizeKiosk3DImage(p,sharp),judge:async (payload,signal)=>{calls.push(payload);assert(signal instanceof AbortSignal);return answer}})
async function call(payload=primary,{url='/kiosk3d_review',method='POST',content='application/json',length}={}){
 const bytes=Buffer.from(JSON.stringify(payload));const req=Readable.from([bytes]);req.url=url;req.method=method;req.headers={'content-type':content,'content-length':String(length??bytes.length)}
 let status,out;const handled=await handler(req,(s,o)=>{status=s;out=o});return {handled,status,out}
}
const expected={ok:true,probability:.81,model:'jev-1.16.0',ms:123,inputTokens:3335}
const q=field=>({type:'noul',instructions:'Does the Fixture object in `'+field+'` have any grossly malformed or fused major part?',criteria:{true:'At least one conspicuous major part is duplicated, fused, disconnected impossibly, or deformed enough to make the object physically implausible.',false:'The major parts form one plausible physical object; minor distortion or stylization is acceptable.'}})
function asset(p,key){const id=p.state[key];assert.match(id,/^[a-f\d-]{36}$/);assert.equal(p.assets[id].format,'jpg');return Buffer.from(p.assets[id].data_base64,'base64')}
let r=await call();assert.deepEqual(r,{handled:true,status:200,out:expected})
let p=calls.at(-1);assert.equal(p.model,'jev-1.16.0');assert.deepEqual(Object.keys(p.state),['front_view']);assert.equal(Object.keys(p.assets).length,1)
let front=asset(p,'front_view');let m=await sharp(front).metadata();assert.equal(m.width,1024);assert.equal(m.height,709);assert.equal(m.format,'jpeg');assert(!m.exif&&!m.icc);assert.deepEqual(p.questions,{malformed:q('front_view')})
r=await call(opposite);assert.deepEqual(r,{handled:true,status:200,out:{...expected,sameImageProbability:.18}})
p=calls.at(-1);assert.equal(p.model,'jev-1.16.0');assert.deepEqual(Object.keys(p.state),['front_view','rear_view']);assert.notEqual(p.state.front_view,p.state.rear_view);assert.equal(Object.keys(p.assets).length,2)
assert.deepEqual(asset(p,'front_view'),front)
let rear=asset(p,'rear_view');m=await sharp(rear).metadata();assert.equal(m.width,709);assert.equal(m.height,1024);assert.equal(m.format,'jpeg');assert(!m.exif&&!m.icc);assert.notDeepEqual(rear,front)
assert.deepEqual(p.questions,{malformed:q('rear_view'),sameImage:{type:'noul',instructions:'Are these basically the same image?',criteria:{true:'The two images are effectively the same view or a near-duplicate; minor lighting, color or detail edits do not make a new viewpoint.',false:'The images show genuinely different, opposing visible surfaces of the same subject, even if the object is nearly symmetric.'}}})
const count=calls.length
for(const p of [{...primary,stage:'final'},{...primary,other:'no'},{...primary,image:'bad'},{...primary,name:''},{...primary,name:'x\nsecret'},{...primary,image:png.toString('base64').slice(0,-8)},{...primary,image:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')},{...primary,primaryImage:opposite.primaryImage},{...primary,stage:'opposite'},{...opposite,primaryImage:'bad'},{...opposite,other:'unexpected'}]){
 const r=await call(p);assert.equal(r.status,422)
}
assert.equal((await call(primary,{length:0})).status,413)
assert.equal((await call(primary,{length:9*1024*1024+1})).status,413)
assert.equal((await call(primary,{method:'GET'})).status,404)
assert.equal((await call(primary,{url:'/somewhere'})).handled,false)
assert.equal(calls.length,count)
answer={ok:true,answers:{malformed:{type:'noul',noul:1.5}},model:'jev-1.16.0'}
assert.equal((await call()).status,503)
answer={ok:false,reason:'unavailable'};assert.equal((await call()).status,503)
answer={ok:true,answers:{malformed:{type:'noul',noul:.81}},model:'different'};assert.equal((await call()).status,503)
answer={ok:true,answers:{malformed:{type:'noul',noul:.81}},model:'jev-1.16.0'};assert.equal((await call(opposite)).status,503)
answer={ok:true,answers:{malformed:{type:'noul',noul:.81},sameImage:{type:'noul',noul:1.5}},model:'jev-1.16.0'};assert.equal((await call(opposite)).status,503)
const s=readFileSync(new URL('../KioskArchive/kiosk-archive-server.mjs',import.meta.url),'utf8')
assert(s.indexOf('if(!req.socket.authorized||req.socket.getPeerCertificate()?.fingerprint256!==pin)')<s.indexOf("if(req.url==='/kiosk3d_review')"))
assert(s.includes('requestCert:true,rejectUnauthorized:true,minVersion'))
console.log('PASS: primary unchanged, paired rear distinct named images and exact third question, real JPEG preprocessing, errors and pin preserved; no live calls')
