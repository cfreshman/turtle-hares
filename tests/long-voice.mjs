import assert from 'node:assert/strict'
import {loadDesk} from '../messages/credentials.mjs'
import {createMobile} from '../messages/desktop.mjs'
import {link} from '../messages/link.mjs'
import {identity,hash,channel} from '../messages/public/keys.mjs'
import {readFileSync,mkdtempSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
const root=join(process.env.LOCALAPPDATA,'OrbitLocal')
const dir=mkdtempSync(resolve('work/long-voice-'))
const url='http://127.0.0.1:8789',post=link(url)
const desk=await loadDesk(root),phone=await identity()
const status=()=>post('status',{},desk.token)
assert(!(await status()).paired)
const {code}=await post('join',{pk:phone.pk,hash:await hash(phone.token)})
const session=await channel(phone,desk.pk,'phone',code)
const m=createMobile({root,stateRoot:dir,address:url})
const call=(name,s={})=>post(name,{...s,device:code},phone.token)
let chats=0
m.setReceiver(()=>{chats++})
const sample=i=>{const b=readFileSync('work/bench-rec'+i+'.wav');return b.subarray(b.indexOf('data')+8)}
try{
 await m.start();await m.pair(code)
 const pieces=[]
 for(let i=0;i<5;i++)for(const n of [3,2,1])pieces.push(sample(n))
 pieces.push(sample(0))
 const pcm=Buffer.concat(pieces)
 const seconds=pcm.length/32000
 assert(seconds>=300)
 const sid=crypto.randomUUID()
 const env=await session.seal({kind:'voice',body:'Dictation',session:sid})
 const encrypted=await session.photoSeal(pcm,env.id,'voice')
 console.log('one recording',seconds.toFixed(2),'seconds',encrypted.length,'ciphertext bytes')
 const begin=Date.now()
 const up=await fetch(url+'/v1/upload',{method:'POST',headers:{'content-type':'application/octet-stream','x-th-device':code,'x-th-key':phone.token,'x-th-id':env.id,'x-th-kind':'voice'},body:encrypted})
 assert(up.ok,'upload rejected '+up.status)
 const reply=await call('send',env)
 let seq=0,steps=[]
 while(Date.now()-begin<320000){
    const r=await call('messages',{after:reply.seq,wait:4,liveAfter:seq,quick:true})
    for(const x of r.streams){const item=await session.open(x);if(item.kind==='progress')steps.push(item.value);seq=x.seq}
    if(r.items.length){
     const result=await session.open(r.items[0])
     const stat=await m.status()
     console.log('reply',result.kind,'ms',Date.now()-begin,'chars',result.body.length,'last words',result.body.slice(-113),'progress',steps,'engine',stat.speech)
     assert(!result.failed&&result.kind==='draft'&&result.reply===env.id&&chats===0)
     assert.match(result.body,/lazy dog/i)
     console.log('PASS one encrypted upload and a single complete transcript with the final test phrase.')
     process.exitCode=0
     break
    }
 }
 if(Date.now()-begin>=320000)throw Error('Timeout')
}finally{
 await call('disconnect')
 m.stop()
}
