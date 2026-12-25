import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {fleet} from '../control/fleet.mjs'
import {transcribe} from '../messages/speech.mjs'
import {readFileSync} from 'node:fs'
const env=await relay({d1:process.argv.includes('--d1')})
const {mobile,client,pc,secret,device}=env
const sample=readFileSync('work/phone-sample.wav'),pcm=sample.subarray(sample.indexOf('data')+8)
try{
 const invite=await issueInvite(secret,'macbroke')
 await mobile('board-invite',invite.request)
 const login=await pair(invite.code,client)
 let cleared=false,encrypted=false,n=0
 const worker=await receiver(login,{version:'2026.12.20.118',mode:'codex',model:'test',chat:{link:id(),access:'full'}},{},{
   publicKey:pc.pk,client:async(url,init)=>{
     const r=await client(url,init)
     if(url.endsWith('speech-source')&&r.ok)encrypted=!Buffer.from(await r.clone().arrayBuffer()).includes(pcm.subarray(110,2110))
     if(url.endsWith('speech-source-clear')&&r.ok)cleared=true
     return r
   },
   recognize:async audio=>{
     if(!audio)return 'ready'
     assert(cleared&&encrypted);assert.deepEqual(audio,pcm);n++
     return 'A local test.'
   },generate:()=>assert.fail('Unexpected chat turn')
 })
 await worker.open()
 const dispatch=(op,args)=>fleet(op,args,env)
 const handle=async work=>{
   const result=Promise.resolve(work)
   for(let i=0;i<30;i++){
     await wait(80)
     const {offer,now}=await worker.poll()
     if(!offer)continue
     assert.equal((await worker.handle(offer,now)).state,'answered')
     return result
   }
   assert.fail('No offer')
 }
 assert.equal((await handle(dispatch('dictation',{device,computer:'macbroke',warm:true,id:id()}))).text,'ready')
 const {text}=await handle(dispatch('dictation',{device,computer:'macbroke',id:id(),pcm}))
 assert.equal(text,'A local test.');assert.equal(n,1)
 for(const args of [{computer:'macold'},{device:'wrong'},{pcm:Buffer.alloc(100)}]){
   await assert.rejects(dispatch('dictation',{device,computer:'macbroke',id:id(),pcm,...args}))
 }
 assert.equal((await env.desk('messages',{after:0})).items.length,0)
 let route
 const local=await transcribe(pcm,null,{device,report:value=>route=value})
 assert.match(local,/lazy dog/i)
 assert.equal(route.computer,'pc')
 assert.equal(route.model,'Whisper CPU')
 assert.equal(n,1)
 await assert.rejects(transcribe(pcm,null,{device,active:()=>false}),/Pairing changed/)
 console.log('PASS separate Mac worker, bound encrypted audio and PC-only phone dictation')
}finally{await env.close()}
