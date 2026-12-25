import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {mkdtemp,readdir,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {modelMenu,chooseTarget,localDialogue} from '../messages/local-dialogue.mjs'
import {addressModel} from '../control/address-model.mjs'
import {fleet} from '../control/fleet.mjs'
import {discoverLocalModels,receiver} from '../messages/station.mjs'
import {pair} from '../messages/board-worker.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
try{
 const t=await issueInvite(env.secret,'My test computer')
 await env.mobile('board-invite',t.request)
 const device=await pair(t.code,env.client)
 const folder=await mkdtemp(resolve('work/local-model-test-'))
 const details={local:[{model:'apple:4b',runtime:'ollama'},{model:'worker-gguf',runtime:'llama'}]}
 const targets=modelMenu('codex',details,[{model:'gpt-6.2-sol',efforts:['low','xhigh']}])
 assert.equal(modelMenu('local',details,[{model:'gpt-test'}]).length,2)
 const link=id()
 const selected=[]
 const station=await receiver(device,{mode:'codex',model:'gpt-6.2-sol',version:'2026.12.19.76',chat:{link,targets}},details,
  {client:env.client,publicKey:env.pc.pk,generate:()=>assert.fail('No proxy Codex turn'),direct:async(target,input,_s,_e,request)=>{
   selected.push([target.provider,target.model,target.effort])
   if(target.provider==='codex')return 'sol'
   return localDialogue(folder,device,link,target,{id:request,body:input},async history=>{
     assert(input.includes('Unique private payload'))
     return history.length?'continued':'first'
   })
  }})
 await station.open()
 const address=(op,args)=>addressModel(op,args,{},{
   desktop:async()=>({models:[]}),fleet:(op,args)=>fleet(op,args,env)
 })
 const computer='My test computer',job=id()
 const catalog=await address('model_catalog',{computer})
 assert.deepEqual(catalog.models.map(m=>m.provider),['codex','ollama','llama.cpp'])
 assert.throws(()=>chooseTarget(targets,{model:'gpt-6.2-sol',provider:'ollama'}))
 const message=(model,provider='local')=>({computer,id:id(),model,provider,job,waitSeconds:0,body:'Unique private payload'})
 await assert.rejects(address('message_model',message('unknown')))
 await assert.rejects(address('message_model',message('apple:4b','codex')))
 for(const [model,provider,expected] of [['apple:4b','local','first'],['worker-gguf','local','first'],['apple:4b','ollama','continued'],['gpt-6.2-sol','codex','sol']]){
   const args=message(model,provider),r=await address('message_model',args)
   assert.equal(r.status,'offered')
   const {offer,now}=await station.poll()
   await station.handle(offer,now)
   const reply=await address('model_result',args)
   assert.equal(reply.model,model)
   assert.equal(reply.output,expected)
   assert.equal(reply.job,job)
 }
 assert.deepEqual(selected[3],['codex','gpt-6.2-sol','xhigh'])
 assert.equal(selected[0][0],'ollama')
 const added=await discoverLocalModels(async url=>new Response(JSON.stringify(url==='http://127.0.0.1:8766/v1/models'?
   {data:[{id:'loyal-puli-30b'},{id:'unspecified'}]}:{})))
 assert.deepEqual(added,[{runtime:'mlx',model:'loyal-puli-30b'}])
 targets.push(...modelMenu('local',{local:added}))
 await station.open()
 assert((await address('model_catalog',{computer})).models.some(m=>m.model==='loyal-puli-30b'&&m.provider==='mlx'))
 const puli=message('loyal-puli-30b','local')
 assert.equal((await address('message_model',puli)).status,'offered')
 const next=await station.poll()
 await station.handle(next.offer,next.now)
 const puliReply=await address('model_result',{computer,id:puli.id,job})
 assert.equal(puliReply.provider,'mlx')
 assert.equal(puliReply.output,'first')
 assert.deepEqual(selected.at(-1),['mlx','loyal-puli-30b',undefined])
 const isolated={provider:'mlx',model:'loyal-puli-30b'}
 const turn=(body,channel,invoke)=>localDialogue(folder,device,link,isolated,{id:id(),body,channel},invoke)
 await turn('Desktop coordination message. Reply directly to the desktop. If a decision is needed, start your reply with [question].',undefined,async()=>'[question]')
 await turn('Direct message from Cyrus on his phone. Your final answer goes back to him in Chat.\nRequest '+id()+'\nHi',undefined,async()=>'Hello')
 await turn('Check the service','desktop',async history=>{
   assert(!history.some(item=>item.content==='Hi'))
   return 'Checked'
 })
 await turn('What should we do today?','phone',async history=>{
   assert.deepEqual(history,[{role:'user',content:'Hi'},{role:'assistant',content:'Hello'}])
   return 'Pick a small task.'
 })
 for(const name of await readdir(folder))assert(!(await readFile(join(folder,name),'utf8')).includes('Unique private payload'))
 await station.close()
 console.log('PASS exact local routes, no cloud proxy, authenticated reply, per-model context, encrypted local cache, unknown model rejection and explicit cloud model')
}finally{await env.close()}
