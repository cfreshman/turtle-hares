import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {dreamState} from '../control/dream-state.mjs'
import {chatLibrary} from '../control/dream-library.mjs'
import {dreaming,chooseCreation,artDirection,dreamCaptions} from '../control/mac-dream.mjs'
import {channel,identity} from '../messages/public/keys.mjs'
import {photoRelay} from './image-relay.mjs'
import {fleet} from '../control/fleet.mjs'
import {mingEntry} from '../control/agent-panel.mjs'
import {render} from '../control/render.mjs'
import {imageOrder} from '../messages/public/render-codec.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE outgoing(k TEXT PRIMARY KEY,device TEXT,id TEXT,seq INTEGER,at INTEGER)')
const device='ABCDEFGHIJKLMNOP',desk=await identity(),peer=await identity()
const keys=await channel(desk,peer.pk,'pc',device)
let now=Date.now(),paired=device,order,images=0,voices=0,ideas=0,deliveries=0,busy=true,failOnce=true
const dreams=dreamState(db,()=>({device:paired,keys}),r=>({...r,stored:!!r.seq}))
const pretend={kind:'compose',idea:'A tuba catches a cold and the orchestra must play in warm clothing.',title:'Sick leave',parts:[{text:'Yesterday a tuba sneezed. Today the entire orchestra is wearing little scarves. The winter concert will start as soon as the conductor finds the thermometer.',speed:1,pauseMs:200}],voice:'M3',scene:'A tuba in the snow, wrapped in a scarf, with icicles dripping in the shape of musical notes.',music:'quiet'}
const png=Buffer.from('fixture')
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
const plan=pretend
const candidates=[
 {detail:'winter concert',premise:'Cold affects reeds before brass.',payoff:'The lead instrument to tune changes.'},
 {detail:'scarf in the poster',premise:'The poster is a weather forecast for instruments.',payoff:'It warns that musicians need to retune.'},
 {detail:'large tuba',premise:'A tuba gets cold and asks for sick leave.',payoff:'The whole orchestra takes the joke literally.'}
]
const labelled=candidates.map((row,i)=>({...row,label:'ABC'[i]}))
const reviews=labelled.map(({label},i)=>({candidate:label,feedback:i===2?'A concrete turn in a clearly fictional scene.':'Needs evidence about material or instrument physics.'}))
const stages={brainstorm:{ideas:candidates},review:{reviews,pick:'C',revision:'Develop the fictional orchestra taking sick leave literally.'},write:pretend,audit:{verdict:'pass',issues:[],checks:[{claim:'Yesterday a tuba sneezed.',finding:'fiction',evidence:''}]}}
const mobile={dreams,currentDevice:()=>paired,owns:d=>paired===d,
 recent:async()=>[{at:now,author:'astra',ongoing:true,body:'Private progress example about candidate compasses and release comparisons.'},{at:now,author:'you',body:'Do not expose my private question to the worker.'},
   {at:now,author:'sol',body:'The finished poster contains a scarf, a winter concert and a large tuba.'}],
 send:async(m,key,d,media)=>{
   assert.equal(m.agentLabel,'Dreaming')
   assert.equal(d,device)
   assert(!m.photo)
   assert.equal(m.note.engine,'THVN')
   assert.equal(m.body,plan.title)
   assert.equal(m.note.voice,'M3')
   assert(media.length)
   deliveries++
   db.prepare('INSERT INTO outgoing VALUES(?,?,?,?,?)').run(device+':'+key,d,randomUUID(),3,now)
   throw Error('lost reply after durable send')
 }}
let image=false
const call=async(op,a)=>{
 if(op==='computers')return {computers:[{computer:'macbroke',version:'2026.12.21.141',online:true,running:busy,dreamTools:'idea',renderer:'ming-image-0.2-design'},{computer:'macold',online:true,dreamTools:'voice'}]}
 if(op==='dream_idea'){
   assert.equal(a.target.provider,'ollama')
   assert(!a.body.includes('private question'))
   assert(!a.body.includes('candidate compasses'))
   assert(a.body.length<=3000)
   const {stage,ideas:options,selected,revision}=JSON.parse(a.body)
   if(stage==='review')assert.deepEqual(options,labelled)
   if(stage==='write'){assert.deepEqual(selected,labelled[2]);assert.match(revision,/sick leave/)}
   if(stage==='audit')assert.equal(JSON.parse(a.body).draft.script,pretend.parts[0].text)
   order={...a,stage,status:++ideas===1?'cancelled':'answered',worker:a.target,output:JSON.stringify(stages[stage])}
   return order
 }
 if(op==='computer_result'){
   if(failOnce){failOnce=false;throw Error('temporary transport failure')}
   assert.equal(a.id,order.id)
   return order
 }
 if(op==='dream_voice'){
   if(a.id!==order.id){voices++;order={...a,status:'answered'};return}
   return {audio:png,clip:{name:'Supertonic 3',sha256:sha256(png),voice:'M3'}}
 }
 throw Error(op)
}
let paint
const draw=async(op,a)=>{
 if(op==='start'){assert(a.background);assert.equal(a.computer,'macbroke');paint=a.id;images++;return}
 assert.equal(a.id,paint)
 if(op==='status')return {status:images===1?'cancelled':'answered',render:{model:'ming-image-0.2-design',sha256:sha256(png)}}
 if(op==='open')return {bytes:png,info:{sha256:sha256(png)}}
 throw Error(op)
}
// Recreate the scheduler at every step to exercise restart recovery.
const tick=()=>dreaming(mobile,{call,clock:()=>now,draw,inspect:async()=>assert.fail('No contrast approval for personal Dreams'),compose:async(p,a,b)=>{
 assert.equal(p.script,pretend.parts[0].text)
 assert.equal(a,png);assert.equal(b,png)
 return {attachment:png,note:{voice:p.performance.voice,engine:'THVN',projectBytes:1,sha256:sha256(png)}}}}).tick()
const step=async (phase,seconds=0)=>{now+=seconds*1000;await tick();assert.equal((await dreams.load(device)).phase,phase)}
await tick()
assert.equal(ideas,0)
db.prepare('INSERT INTO dream_worker VALUES(1,?,NULL)').run(device)
await dreams.save(device,{writer:'qwen3:14b'})
const fenced='\x60\x60\x60json\n'+JSON.stringify(pretend)+'\n\x60\x60\x60'
assert.equal((await chooseCreation(fenced,[{text:'winter concert'}],[])).title,pretend.title)
assert.equal(await chooseCreation('Read this: '+fenced,[{text:'winter concert'}],[]),undefined)
await step('waiting for macbroke')
busy=false
await step('imagining',31)
assert.equal(order.target.model,'qwen3:14b')
assert(!db.prepare('SELECT packet FROM dream_worker').get().packet.includes('tuba'))
await step('retry idea')
await step('retry idea',3)
await step('interrupted',13)
await step('imagining',16)
await step('ready to review')
await step('imagining')
assert.equal(order.stage,'review')
await step('ready to write')
await step('imagining')
assert.equal(order.stage,'write')
await step('ready to audit')
await step('imagining')
assert.equal(order.stage,'audit')
assert.equal(images,0)
await step('ready')
paired='replacement'
await tick()
assert.equal(voices,0)
paired=device
await step('painting')
await step('interrupted')
await step('painting',16)
await step('illustrated')
await step('recording')
await step('retry compose')
await step('delivered',16)
await step('delivered',3601)
assert.deepEqual([ideas,voices,deliveries],[5,1,1])
assert.equal((await dreams.load(device)).last.interruptions,2)
assert.equal((await dreams.load(device)).last.model,'qwen3:14b')
assert.deepEqual((await dreams.load(device)).lastCheck.reasons,[])
assert.equal(await chooseCreation(JSON.stringify({kind:'image',idea:'The Melting Watch',scene:'A golden pocket watch melts into a river of liquid silver, its gears dissolving into bubbles.'}),[{text:'A melting watch'}],[]),undefined)
assert.equal(chooseCreation(JSON.stringify({...pretend,parts:[{...pretend.parts[0],speed:120}]})).performance.parts[0].speed,1.35)
assert.equal(chooseCreation(JSON.stringify(pretend),[{text:'A completely unrelated theme'}],[pretend]).script,pretend.parts[0].text)
assert.equal(await chooseCreation('{"kind":"skip"}',[],[]),null)
console.log('PASS encrypted checkpoint, offline and busy gate, transient failure, interruption, replacement pairing, lost ACK, one voice delivery, unchanged context and rejection')
assert.deepEqual([ideas,voices,images,deliveries],[5,1,2,1])
console.log('PASS a single illustrated note survives interruption of both the writer and artist, no standalone posts')
assert.match(artDirection('A billboard with a headline.'),/billboard/)
assert.match(artDirection(plan.scene),/French Rococo oil painting/)
const alien=artDirection('A spaceship in orbit over an icy moon. An empty tether floats beside the hull.')
assert.match(alien,/spaceship in orbit/)
assert.match(alien,/Fragonard/)
assert(!/tree|forest|costume|palace|courtier|gilded frame/i.test(alien))
const failed={...pretend,scene:'A bookshelf glows with faint light, the pages of a book fluttering open as if breathed by wind. The words shift and rewrite themselves, glowing softly. The final line is a question, written in ink that flows like water.'}
assert.equal(chooseCreation(JSON.stringify(failed)).content,failed.scene)
await dreams.save(device,{preview:true,pending:{plan:failed,job:randomUUID()},next:now+1e7})
await step('imagining')
assert.equal((await dreams.load(device)).preview,undefined)
await step('ready to review')
await step('imagining')
await step('ready to write')
await step('imagining')
order.output=JSON.stringify(failed)
await step('ready to audit')
await step('imagining')
await step('ready')
assert.equal((await dreams.load(device)).pending.plan.content,failed.scene)
assert.equal(deliveries,1)
console.log('PASS a reviewed draft retains its writer-selected scene')
const passedAudit=stages.audit
stages.audit={verdict:'pass',issues:['The script asserts an outcome absent from the exchange.'],checks:[{finding:'unsupported',claim:pretend.parts[0].text,evidence:''}]}
await dreams.save(device,{writer:'qwen3:14b',pending:{job:randomUUID(),trigger:'audit-test',triggerAt:now,turns:[{text:'The finished poster contains a scarf, a winter concert and a large tuba.'}],draft:chooseCreation(JSON.stringify(pretend)),ideation:{stage:'audit',draft:{script:pretend.parts[0].text}}}})
await step('imagining')
await step('skipped')
assert.deepEqual([images,voices,deliveries],[2,1,1])
stages.audit=passedAudit
console.log('PASS an unsupported claim prevents painting, recording, and delivery even when the audit verdict says pass')
// A legacy hour-long deadline must not stop the first idle check.
const deliveredAt=now
let reactiveState={phase:'delivered',last:{at:deliveredAt},next:now+3600000}
let scans=0,archiveReads=0,explorations=0,compositions=0,answer
const conversation=[{id:'previous',at:now-1000,author:'you',body:'The circus conductor gave every tuba a scarf.'}]
const reactions=dreaming({
 currentDevice:()=>device,owns:d=>d===device,
 dreams:{enabled:()=>true,load:async()=>structuredClone(reactiveState),save:async(_,value)=>{reactiveState=structuredClone(value)},receipt:()=>null},
 recent:async()=>{scans++;return conversation},
 dreamHistory:async()=>{
   archiveReads++
   return chatLibrary(conversation.map((m,i)=>({ref:i+1,at:m.at,id:m.id,from:m.author==='you'?'Cyrus':m.agentLabel||m.author,text:m.body})))
 },
 send:async()=>assert.fail('A quiet pass must not send a message')
},{clock:()=>now,call:async(op,args)=>{
 if(op==='computers')return {computers:[{computer:'macbroke',online:true,version:'2026.12.21.141',dreamTools:'idea'}]}
 if(op==='dream_explore'){
   explorations++
   assert.match(JSON.parse(args.body).purpose,/current exchange/)
   answer={...args,status:'answered',worker:args.target,output:'{"action":"done"}'}
   return
 }
 if(op==='dream_idea'){
   compositions++
   assert.equal(JSON.parse(args.body).grounded,true)
   assert.equal(JSON.parse(args.body).stage,'brainstorm')
   answer={...args,status:'answered',worker:args.target,output:'{"ideas":[]}'}
   return
 }
 if(op==='computer_result')return answer
 assert.fail(op)
}})
await reactions.tick()
assert.equal(scans,1)
assert.equal(reactiveState.next,now+60000)
assert.equal(archiveReads,0)
now+=1000
conversation.push({id:'fresh',at:now,author:'you',ask:true,body:'What happens when the band mistakes its conductor for a runaway kite?'})
await reactions.tick()
assert.equal(scans,1)
now+=59000
await reactions.tick()
assert.deepEqual([compositions,explorations],[1,0])
await reactions.tick()
assert.equal(reactiveState.phase,'skipped')
assert.equal(compositions,1)
assert.equal(explorations,0)
assert.equal(reactiveState.consideredTrigger,'fresh')
const countsAfterSkip=[archiveReads,explorations,compositions]
now+=60000
conversation.push({id:'own-output',at:now,author:'system',agentLabel:'Dreaming',body:'That old scarf needs a story of its own.'})
await reactions.tick()
assert.deepEqual([archiveReads,explorations,compositions],countsAfterSkip)
reactions.stop()
assert.equal(chooseCreation(fenced).script,pretend.parts[0].text)
console.log('PASS one-minute idle checks, legacy deadline migration, recent-context decision, quiet skip and no self-trigger')
db.close()
const env=await photoRelay(process.argv.includes('--d1'))
try{
 const {pc,phone,device,desk,mobile,station}=env
 const visible=async()=>mingEntry((await fleet('computers',{},env)).computers.find(c=>c.renderer))
 assert.equal((await visible()).busy,false)
 assert.equal(mingEntry({online:true,running:{task:'chat/test'}}).busy,false)
 const background=await render('start',{computer:'Test Mac',body:'A visual analogy',shape:'16:9',id:randomUUID(),background:true},env)
 env.mode('blocked')
 const latch=env.started(),rendering=env.handle()
 await latch
 const {machines}=await mobile('board-image-sources')
 assert(!machines[0].busy)
 assert.equal((await visible()).status,'Rendering')
 assert((await visible()).busy)
 const request=await imageOrder(phone,'phone',machines[0],device,'A foreground request')
 await assert.rejects(mobile('board-image-start',{...request,background:true}))
 assert.equal((await mobile('board-image-start',request)).status,'offered')
 assert.equal((await rendering).state,'cancelled')
 assert.equal((await render('status',background,env)).status,'cancelled')
 assert.equal((await station.poll()).offer.id,request.id)
 assert.equal((await visible()).status,'Rendering')
 env.mode('ok')
 assert.equal((await env.handle()).state,'answered')
 assert.equal((await mobile('board-image-list')).rows.length,1)
 assert.equal(env.counts().modelCalls,0)
 assert.equal((await visible()).busy,false)
 const again=await render('start',{computer:'Test Mac',body:'Second fixture',shape:'16:9',background:true,id:randomUUID()},env)
 assert.equal((await visible()).busy,true)
 await render('stop',again,env)
 assert.equal((await visible()).status,'Connected')
 console.log('PASS phone image preempts in-flight background image on the paired receiver')
}finally{await env.close()}

for(const script of ['Build one three two is live. The ink stays inside the rounded corners.', 'Build 132 is live. A second thought follows in three parts. One, two, three.','Good morning.']){
 const cues=dreamCaptions(script,5,Array.from({length:720},(_,i)=>i%180<29?0:245))
 assert.equal(cues.map(c=>c.text).join(' '),script)
 assert.equal(cues[0].start,0)
 assert.equal(cues.at(-1).end,5)
 assert(cues.every((c,i)=>c.end>c.start&&c.start===(cues[i-1]?.end||0)))
}
console.log('PASS Dreaming uses the original script and a complete caption timeline without transcription')


