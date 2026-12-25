import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as sleep} from 'node:timers/promises'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {modelMenu} from '../messages/local-dialogue.mjs'
import {fleet} from '../control/fleet.mjs'
import {agentMessages} from '../control/agent-messages.mjs'
import {receiver} from '../messages/station.mjs'
import {pair} from '../messages/board-worker.mjs'
import {agentRoster} from '../control/agent-panel.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY,data TEXT,modified INTEGER);CREATE TABLE phone_receipts(device,message,job)')
const read=k=>JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(k).data)
const write=j=>db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?)').run(j.id,JSON.stringify(j),Date.now())
const history=[],deliveries=[]
const picturePrompt='Please make a square picture of a blue sphere'
const voice=Buffer.alloc(1260,19);voice.write('ftyp',4)
const invoke=(op,x={})=>fleet(op,x,env).catch(error=>{
 console.error('Fixture operation failed',op,error.message)
 throw error
})
const device=env.device
const pngFixture=Buffer.from('fixture jpeg')
const queue=agentMessages({db,write,read,invoke,draw:async(j,image,active)=>{
 assert.equal(j.provider,'mlx');assert(active());assert.deepEqual(image,{body:'a blue sphere',shape:'1:1'})
 return {photo:{width:1024,height:1024,count:1,captioned:true},jpeg:pngFixture}
},mobile:{owns:d=>d===device,activity:async()=>{},send:async (m,k,d,clip)=>{
 deliveries.push({m,k,d,clip});return {stored:true,id:id()}
}}})
try{
 const invite=await issueInvite(env.secret,'macbroke')
 await env.mobile('board-invite',invite.request)
 const peer=await pair(invite.code,env.client)
 const capabilities={local:[{model:'small',runtime:'ollama'},{model:'loyal-puli-30b',runtime:'mlx'}]}
 const model='gpt-6.2-sol'
 const targets=modelMenu('codex',capabilities,[{model,efforts:['low']}])
 const profile={mode:'codex',model,chat:{link:id(),targets}}
 const station=await receiver(peer,profile,capabilities,{client:env.client,publicKey:env.pc.pk,
    generate:()=>assert.fail('Wrong session'),
    speechEngine:async x=>{history.push(x.voice);return voice},
    direct:async (target,prompt)=>{
      if(target.provider==='codex'){
        assert(prompt.includes('Direct message from Cyrus on his phone.'))
        assert(prompt.includes('Fixture request'))
      }else assert.equal(prompt,target.model==='loyal-puli-30b'?picturePrompt:'Fixture request')
      history.push(target.model)
      if(target.model==='loyal-puli-30b')return {answer:'I’ll make the image on macbroke.',imageRequest:{body:'a blue sphere',shape:'1:1'}}
      return 'Verified '+target.model
    }})
 await station.open()
 const roster=await agentRoster({device,db,inventory:()=>invoke('computers'),pool:{primary:()=>id(),profiles:()=>[]},models:()=>[]})
 const mac=roster.find(x=>x.key==='mac/'+peer.id),speech=roster.find(x=>x.key==='speech/'+peer.id)
 assert.equal(mac.link,profile.chat.link);assert.equal(speech.link,profile.chat.link)
 assert.equal(mac.local[0].model,'small')
 for(const kind of ['mac','runtime','speech','puli']){
   const j={id:id(),type:'agent',status:'agent_pending',phone:{device,message:id()},query:kind==='puli'?picturePrompt:'Fixture request',link:mac.link,
     expectedModel:kind==='puli'?'loyal-puli-30b':kind==='runtime'?mac.local[0].model:model,
     provider:kind==='puli'?'mlx':kind==='runtime'?mac.local[0].provider:undefined,
     destination:(kind==='puli'?'runtime':kind)+'/'+peer.id,voice:'M2',expires:Date.now()+15000}
   write(j)
   db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(device,j.phone.message,j.id)
   const request=queue.run(j.id)
   let assigned=false
   for(let i=0;i<36;i++){
     const {offer,now}=await station.poll()
     if(offer){
       assert.equal(offer.id,j.id);assert(!offer.request.includes(j.query))
       assert.equal((await station.handle(offer,now)).state,'answered')
       assigned=true;break
     }
     if(read(j.id).status==='failed')break
     await sleep(35)
   }
   assert(assigned,'No assignment for '+kind)
   await request
   const {m,clip}=deliveries.at(-1)
   assert.equal(m.reply,j.phone.message)
   assert.equal(read(j.id).status,'answered',m.body)
   assert.equal(m.agentKey,j.destination)
   if(kind==='speech'){assert.equal(m.note.voice,'M2');assert.deepEqual(Buffer.from(clip),voice)}
   else if(kind==='puli'){assert.equal(m.photo.width,1024);assert.deepEqual(clip,pngFixture);assert.match(m.body,/Made this/)}
   else assert.equal(m.body,'Verified '+j.expectedModel)
 }
 await station.close()
 assert.deepEqual(history,[model,'small','M2','loyal-puli-30b'])
 console.log('PASS encrypted phone-to-Mac routing, receiver, local model, and verified speech results on original requests')
}finally{db.close();await env.close()}
