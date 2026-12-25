import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {fleet} from '../control/fleet.mjs'
import {wav} from '../messages/public/recording-data.mjs'
import {performanceSpec,personalSpec,isContinuousLux,digest} from '../messages/local-speech.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
const {mobile,client,pc,secret,device,desk,post}=env
const call=(op,args)=>fleet(op,args,env)
const voice=(args)=>call('worker_voice',args)
const bytes=Buffer.alloc(1000,23);bytes.write('ftyp',4)
const performance={voice:'F3',parts:[{text:'A quieter line.',speed:.91,pauseMs:500},{text:'One more.'}]}
const order={computer:'macold',id:id(),job:id(),device,performance,waitSeconds:0}
try{
 let calls=0,turns=0,personal=0,storedSource,cleared=false
 const sample=Buffer.from(wav(Buffer.alloc(96000*30,23),48000))
 const invite=await issueInvite(secret,'macold')
 await mobile('board-invite',invite.request)
 const login=await pair(invite.code,client)
 const profile={version:'2026.12.20.111',mode:'codex',model:'test',chat:{link:id(),access:'full'}}
 const worker=await receiver(login,profile,{},{publicKey:pc.pk,client:async(url,init)=>{
    const response=await client(url,init)
    if(url.endsWith('speech-source')&&response.ok)storedSource=Buffer.from(await response.clone().arrayBuffer())
    if(url.endsWith('speech-source-clear')&&response.ok)cleared=true
    if(!response.ok)console.error(new URL(url).pathname,response.status,(await response.clone().text()).slice(0,120))
    return response
  },
    generate:async()=>{turns++;throw Error('No chat turn expected.')},
    personalRenderer:async(spec,ref)=>{
      assert(cleared);assert.deepEqual(ref,sample);assert.equal(spec.referenceHash,digest(sample))
      personal++
      return {audio:bytes,cues:spec.parts.map(({text},i)=>({start:i*2,end:i*2+1,text})),engineHash:digest('fixture')}
    },
    speechEngine:async data=>{calls++;assert.deepEqual(data,performanceSpec(performance));return bytes}})
 await worker.open()
 assert.equal((await call('computers')).computers[0].speech,'Supertonic 3')
 assert.throws(()=>performanceSpec({voice:'F2',sample:true}))
 assert.throws(()=>performanceSpec({voice:'wrong',parts:performance.parts}))
 assert.throws(()=>performanceSpec({voice:'M1',parts:[{text:'Invalid pause',pauseMs:80000}]}))
 await assert.rejects(voice({...order,device:'missing'}))
 assert.equal((await voice(order)).status,'offered')
 const {offer,now}=await worker.poll()
 assert(!offer.request.includes('A quieter line.'))
 assert.equal((await worker.handle(offer,now)).state,'answered')
 const result=await voice(order)
 assert.equal(result.clip.sha256,digest(bytes))
 assert.deepEqual(Buffer.from(result.audio),bytes)
 assert.equal((await voice(order)).clip.voice,'F3')
 await assert.rejects(voice({...order,performance:{...performance,voice:'M1'}}),/mismatch/)
 await assert.rejects(mobile('board-speech-get',{id:order.id}),e=>e.status===403)
 await assert.rejects(post(login.token)('board-speech-collected',{id:order.id}),e=>e.status===403)
 assert.equal((await call('worker_history',{computer:'macold'})).turns.length,0)
 await result.collected()
 await assert.rejects(voice(order),/No matching audio/)
 const longScript='I walked down the quiet road and watched the sun come out. '.repeat(7).trim()
 assert(longScript.length>360)
 const own={...order,id:id(),reference:sample,performance:{voice:'owner',profileId:id(),referenceHash:digest(sample),parts:[{text:longScript}]}}
 assert(isContinuousLux(personalSpec(own.performance)))
 assert.equal(personalSpec({...own.performance,parts:[{text:'a'.repeat(1000)}]}).parts[0].text.length,1000)
 assert.throws(()=>personalSpec({...own.performance,parts:[{text:'a'.repeat(1001)}]}),/1000 characters/)
 assert.throws(()=>performanceSpec({voice:'M1',parts:[{text:longScript}]}),/360 characters/)
 assert.throws(()=>personalSpec({...own.performance,parts:[{text:longScript},{text:'Another part.'}]}),/360 characters/)
 assert.throws(()=>personalSpec({...own.performance,voiceEngine:'qwen3-tts'}),/360 characters/)
 await assert.rejects(voice({...own,reference:Buffer.alloc(200)}),/reference/i)
 assert.equal((await voice(own)).status,'offered')
 const next=await worker.poll()
 assert(!next.offer.request.includes(own.performance.profileId))
 assert(!next.offer.request.includes(own.performance.referenceHash))
 await assert.rejects(mobile('board-speech-source',{agent:login.id,id:own.id}),e=>e.status===403)
 assert.equal((await worker.handle(next.offer,next.now)).state,'answered')
 assert(storedSource&&!storedSource.includes(sample.subarray(100,2100)))
 const rendered=await voice(own)
 assert.equal(rendered.clip.profileId,own.performance.profileId)
 assert.equal(rendered.clip.referenceHash,digest(sample))
 assert.deepEqual(rendered.clip.cues.map(cue=>cue.text),[longScript])
 assert.deepEqual(Buffer.from(rendered.audio),bytes)
 await assert.rejects(voice({...own,performance:{...own.performance,profileId:id()}}),/mismatch/)
 await rendered.collected()
 assert.equal(personal,1)
 const trial={...own,id:id(),performance:{...own.performance,voiceEngine:'qwen3-tts',parts:[{text:'First.'},{text:'Second.'},{text:'Third.'}]}}
 await assert.rejects(voice({...trial,performance:{...trial.performance,voiceEngine:'unknown'}}),/Unknown personal/)
 assert.equal((await voice(trial)).status,'offered')
 const q=await worker.poll()
 assert.equal((await worker.handle(q.offer,q.now)).state,'answered')
 const exact=await voice(trial)
 assert.equal(exact.clip.voiceEngine,'qwen3-tts')
 assert.deepEqual(exact.clip.cues.map(x=>x.text),['First.','Second.','Third.'])
 await assert.rejects(voice({...trial,performance:{...trial.performance,voiceEngine:undefined}}),/mismatch/)
 await exact.collected()
 assert.equal(personal,2)
 console.log('PASS explicit Qwen3-TTS request, no fallback, authenticated engine and three captions')
 assert.equal(calls,1);assert.equal(turns,0)
 console.log('PASS 30-second profile encrypted for macold only, checked before synthesis, temporary input removed and result bound to the selected profile')
 assert.equal((await desk('messages',{after:0})).items.length,0)
 console.log('PASS scoped voice job, encrypted audio validated and collected once, no text turns or history entries, stable retry and denied cross-device access')
}finally{await env.close()}
