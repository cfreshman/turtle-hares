import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {dreamLoop,repetitive,relatedScene} from '../control/dream.mjs'
import {similarity} from '../control/novelty.mjs'
import {inspire,illustrate,artDirection,readableBackdrop,readDream,dreamTool,dreamGuide} from '../control/dream-runner.mjs'
import {idleRuntime} from '../engine.mjs'
import {createBridge} from '../bridge.mjs'
import {mkdtempSync} from 'node:fs'
import {retryDream,frameSummary} from '../messages/desktop.mjs'
import {dreamExpiry,dreamTiming} from '../messages/public/dream-time.mjs'
{
 const old={id:'image1',at:0,last:0,env:{body:'Idea',image:'jpg'}}
 const copies=[],keys={open:async env=>env,seal:async body=>body}
 let waiting=true
 const retry=at=>retryDream(old,keys,()=>waiting,env=>copies.push(env),at)
 await retry(1000);await Promise.all([retry(23000),retry(23000)])
 assert.equal(copies.length,1);assert.equal(copies[0].receipt,old.id);assert.equal(copies[0].image,'jpg')
 assert.equal(copies[0].expiresAt,3600000)
 waiting=false;await retry(51000);waiting=true;await retry(181000)
 assert.equal(copies.length,1)
 console.log('PASS missed image retry, original receipt, duplicate, acknowledgement and expiry guards')
}
{
 const at=Date.now()-60000,expiresAt=dreamExpiry(at,1)
 const original={id:'brief',at,last:at,expiresAt,env:{body:'Short idea',image:'jpg',expiresAt}}
 const sent=[],keys={open:async packet=>packet,seal:async packet=>packet}
 const retry=time=>retryDream(original,keys,()=>true,env=>sent.push(env),time)
 await retry(at+23000)
 assert.equal(sent.length,1)
 assert.equal(sent[0].observedAt,at)
 assert.equal(sent[0].expiresAt,expiresAt)
 const times=[at+46000,expiresAt]
 await retry(()=>times.shift())
 await retry(expiresAt);await retry(expiresAt+1000)
 assert.equal(sent.length,1)
 assert.equal(dreamTiming({},at,true).expiresAt,0)
 assert.equal(dreamTiming({receipt:'late',at},at).expiresAt,0)
 assert.equal(dreamTiming({observedAt:at},at).expiresAt,at+3600000)
 assert.equal(dreamTiming({observedAt:at,expiresAt:at+999999999},at).expiresAt,0)
 assert.equal(dreamTiming(sent[0],expiresAt+5000).expiresAt,expiresAt)
 console.log('PASS no deadline extension or revival during encryption, retry or migration')
}
assert.equal(frameSummary([30,500,0,17]).fps,60)
assert.equal(frameSummary([2,40,5,22]),undefined)
assert.equal(frameSummary([1,20,0,'hello']),undefined)
let now=1000000,free=false,session,device='one',calls=0
const output=[]
const options={free:()=>free,session:()=>device,now:()=>now,memory:()=>9e9,runtime:()=>({}),
 recent:async()=>[{author:'you',body:'Latest desktop request must stay out',at:now},
 {author:'astra',body:'A bright voice recorder captured the unfinished note.',at:now-7200000},{author:'astra',body:'private key',at:now}],
 publish:async (device,idea,image,signal,minutes)=>output.push({device,idea,image,minutes}),
 text:async (runtime,turns,prior,signal)=>{
   calls++;assert.equal(turns.length,1);assert.match(turns[0].text,/voice recorder/)
   await delay(30000,null,{signal})
   return {idea:'Show the sound level '+calls,scene:'bright river'}
 },paint:async({signal})=>{await delay(30000,null,{signal});return 'late'}}
const loop=dreamLoop(options)
now+=15000;await loop.tick();assert.equal(calls,0)
free=true;const first=loop.tick();await delay(10);assert.equal(calls,1);assert.equal(output.length,0)
await loop.tick();assert.equal(calls,1)
const begin=performance.now()
await loop.interrupt();await first
assert(performance.now()-begin<250);assert.equal(output.length,0)
now+=26000;const second=loop.tick();await delay(10);assert.equal(calls,2)
device=null;now+=30000;await loop.tick();assert.equal(calls,2)
await loop.stop();await second
assert.equal(output.length,0)
const noDesktop=dreamLoop({...options,session:()=>1,signals:()=>[{speaker:'workspace',text:'Three projects are waiting for someone to check their results.'}],
 recent:async()=>[{author:'you',body:'Private inbound request',at:now}],
 text:async(_lead,turns)=>{assert.equal(turns.length,1);assert.equal(turns[0].speaker,'workspace');return null}})
now+=9000;await noDesktop.tick();assert.equal(noDesktop.status().attempts,1)
assert.equal(noDesktop.status().discarded,1);await noDesktop.stop()
console.log('PASS workspace evidence with no desktop request, excludes all inbound request text')
let interrupted=false
const run=()=>{};run.ready=()=>false
const bridge=createBridge({root:mkdtempSync('work/dream-gate-'),models:()=>[{id:'lead',installed:true,windows:[32768]}],execute:run,onWork:()=>{interrupted=true},onSession:f=>session=f})
await bridge({op:'submit',prompt:'test',quiet:true})
assert(interrupted);assert(!session())
console.log('PASS no model on busy PC, cooldown, grounded input, abort, no late image, queued work signal')
if(process.argv.includes('--semantic')){
 const previous=['The dreaming image should expand while maintaining aspect. Right now it is starting at its aspect and then expanding height and width equally so it turns into a square or something.']
 const duplicate='What if we hold the dreaming image steady during expansion? The image keeps its original proportions so the shape stays clear and predictable for the user.'
 const different='What if we pin a card with a long press? You could finish reading it while new ideas arrive.'
 const signal=new AbortController().signal
 assert(await similarity(duplicate,previous,signal)>.6)
 assert(await similarity(different,previous,signal)<.6)
 const actual='Keep a paused recording as an unsent voice draft. Resume it without losing the transcript.'
 const session=[{text:'When I dictate, the composer should turn yellow and the ink should stay inside the composer.'}]
 const phone='A phone with a yellow recording bar, microphone and interrupted audio waveform on the screen'
 const landscape='A sunset over mountains with trees and a river of light'
 assert(await relatedScene(actual,phone,session,signal))
 assert(!await relatedScene(actual,landscape,session,signal))
 assert(!await relatedScene(actual,'Waves of colorful ink in a distant forest',session,signal))
 assert(!await relatedScene(actual,phone,[{text:'How do we clean the basement floor?'}],signal))
 console.log('PASS local scene check requires the proposed action and recent session, not a matching color alone')
 const published=[]
 now+=30000;device='one'
 const verify=dreamLoop({...options,paint:async()=>'image',publish:async(_,body)=>published.push(body),
 recent:async()=>[{author:'astra',body:'A phone photo can expand and retain its original aspect ratio.',at:now}],
 load:async()=>({previous}),
 text:async(...params)=>{
   const accept=params.at(-1),scene='A pin holding a card with the original rectangular photo as the photo expands on a phone'
   assert(!await accept(duplicate,scene))
   assert(!await accept(different,landscape))
   assert(await accept(different,scene))
   return {idea:different,scene}
 }})
 now+=5000;await verify.tick();await delay(0)
 assert.equal(verify.status().paraphrases,1)
 assert.equal(verify.status().unrelatedScenes,1)
 assert.deepEqual(published,[different])
 console.log('PASS local MiniLM rejected the actual aspect-ratio paraphrase and admitted a distinct action')
}
if(process.argv.includes('--live')){
 for(const kind of ['text','art']){
  const ac=new AbortController()
  const pending=kind==='text'?inspire(idleRuntime(),[{speaker:'you',text:'Recording feedback'}],[],ac.signal,'one improvement'):illustrate('a sunrise over quiet mountains',ac.signal)
  await delay(1200)
  const before=performance.now()
  ac.abort()
  await assert.rejects(pending)
  const elapsed=performance.now()-before
  console.log(kind,'interrupted in',Math.round(elapsed),'ms')
  assert(elapsed<750)
 }
}

assert(repetitive('What if we pin a bright blue card for reading?', ['What if we pin a bright blue card for reading longer?']))
assert(!repetitive('What if we restore an unsent draft?', ['What if we pin a bright blue card?']))
const call=(args,name='dream')=>({tool_calls:[{function:{name,arguments:JSON.stringify(args)}}]})
const fields={text:'Save a draft with its photos for later.',imagePrompt:'A smartphone draft with a line of attached photographs and a bookmark'}
assert.match(dreamGuide,/Never invent a product/)
assert(dreamGuide.includes("Do not be gay or retarded."))
assert.match(dreamGuide,/Do not infer mood/)
assert.match(dreamGuide,/specific new proposal/)
assert.match(dreamGuide,/No sentimental filler/)
const direction=artDirection('An audio waveform cutting a golden canyon')
assert(direction.startsWith('An audio waveform cutting a golden canyon,'))
assert(direction.includes('quiet foreground'))
assert(!readableBackdrop([...Array(95).fill(4),8,9,11,17,25]))
assert(!readableBackdrop(Array(100).fill(244)))
assert(readableBackdrop(Array.from({length:100},(_,i)=>2*i)))
console.log('PASS reject near-black and washed-out images while retaining tonal range')
assert.match(dreamGuide,/A metaphor is welcome/)
assert.equal(dreamTool.function.name,'dream')
assert.deepEqual(readDream(call(fields)),{idea:fields.text,scene:fields.imagePrompt,expiresInMinutes:60})
for(const n of [1,15,60,120])assert.equal(readDream(call({...fields,expiresInMinutes:n})).expiresInMinutes,n)
for(const n of [0,-1,121,1.5,'90',true,null])assert.equal(readDream(call({...fields,expiresInMinutes:n})),null)
assert(!readDream(call(fields,'shell')))
assert(!readDream(call({...fields,command:'extra'})))
assert(!readDream(call({text:'missing image prompt'})))
assert(!readDream(call({...fields,text:fields.imagePrompt})))
assert(!readDream({content:JSON.stringify(fields)}))
device='one';now+=30000
const complete=dreamLoop({...options,text:async()=>readDream(call({...fields,expiresInMinutes:12})),paint:async ({scene})=>{assert.equal(scene,fields.imagePrompt);return 'jpeg'}})
now+=5000;await complete.tick();await complete.tick()
assert.deepEqual(output,[{device:'one',idea:fields.text,image:undefined,minutes:12},{device:'one',idea:fields.text,image:'jpeg',minutes:12}])
assert.equal(complete.status().painted,1)
assert(!JSON.stringify(output).includes(fields.imagePrompt))
assert(idleRuntime()?.think)
console.log('PASS reasoning lead, one restricted dream call, one paired delivery, no private image prompt')
