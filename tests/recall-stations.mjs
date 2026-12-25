import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {relay} from './board-relay.mjs'
import {fleet} from '../control/fleet.mjs'
import {receiver} from '../messages/station.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {stationUtilities} from '../messages/station-utilities.mjs'
import {compactOnMac,macCompactionModel} from '../messages/local-compaction.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
const env=await relay({d1:process.argv.includes('--d1')})
const root=await mkdtemp(join(tmpdir(),'th-index-'))
const {pc,device,client,secret,mobile}=env
const group='index1',v=Buffer.from([127,0,0]).toString('base64')
const batch={group,rows:Array.from({length:280},(_,i)=>({n:i+1,s:i+1,t:[i+1],v,i:0}))}
const grants=[]
const sourceLabel='[seq=1 id=00000000-0000-4000-8000-000000000001]'
env.registry=async()=>grants
try{
 for(const computer of ['macold','macbroke']){
   const t=await issueInvite(secret,computer)
   await mobile('board-invite',t.request)
   const login=await pair(t.code,client)
   const link=randomUUID()
   grants.push({agent:login.id,conversation:link,device,name:computer})
   const samples=[]
   const runner=()=>stationUtilities({root,connection:login,ocr:async()=>'Test picture',
     compaction:async options=>{
       if(options.turns[0].content.includes('wait here')){
         await delay(60000,undefined,{signal:options.signal})
         assert.fail('Cancelled compaction returned data')
       }
       return compactOnMac(options,async(url,init)=>{
       assert(url.startsWith('http://127.0.0.1:11434/api/'))
       if(url.endsWith('/tags'))return Response.json({models:[{name:macCompactionModel,size:4e9}]})
       const request=JSON.parse(init.body)
       const source=JSON.parse(request.messages.at(-1).content)
       assert.equal(request.options.num_predict,3000)
       assert.equal(request.think,false)
       assert(source.turns.at(-1).content.endsWith('preserve this decision'))
       assert.equal(source.draftToRevise,samples.length?'Earlier notes only.':undefined)
       samples.push(request.messages[0].content)
       return Response.json({model:macCompactionModel,done:true,eval_count:samples.length===1?2941:9,
         done_reason:'stop',message:{content:samples.length===1?'Earlier notes only.':sourceLabel+' Keep the decision.'}})
       })
     }})
   const worker=await receiver(login,{mode:'codex',version:'2026.12.21.144',model:'test',chat:{access:'full',nativeTools:true,link,targets:[]}},{},
     {client,publicKey:pc.pk,utilityRunner:runner(),generate:async()=>assert.fail('No paid calls')})
   await worker.open()
   const run=async(action,data)=>{
     const result=fleet('local_utility',{device,computer,action,bytes:Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data)),signal:AbortSignal.timeout(16000)},env)
     const failed=result.then(()=>false,e=>{throw e})
     const deliver=(async()=>{
       for(let i=0;i<80;i++){
         const {offer,now}=await worker.poll()
         if(offer){assert(offer.background);assert(!offer.request.includes('Readable'));return worker.handle(offer,now)}
         await delay(60)
       }
       throw Error('No offer')
     })()
     await Promise.all([failed,deliver])
     return result
   }
   if(computer==='macold'){
     assert.equal((await run('index',batch)).size,280)
     const query={group,q:{v,t:[77]}}
     assert.equal((await run('query',query)).rows[0].s,77)
     assert.equal((await runner()({device,bytes:Buffer.from(JSON.stringify(query)),action:'query',signal:AbortSignal.timeout(1000)})).rows[0].s,77)
     assert.equal((await run('index',batch)).size,280)
   }else{
     const doc=Buffer.from('<p>Readable one</p><script>doNotRun()</script>'+'<b>Words</b>'.repeat(4800))
     const r=await run('document',doc)
     assert(!r.text.includes('doNotRun'));assert(r.text.includes('Readable one'));assert.equal(r.text.match(/Words/g).length,4800)
     assert.equal((await run('ocr',Buffer.from('fixture'))).text,'Test picture')
     const compacted=await run('conversation-compaction',{previousSummary:'Prior evidence '.repeat(1200),turns:[{role:'user',content:sourceLabel+' preserve this decision'}]})
     assert.deepEqual(compacted,{summary:sourceLabel+' Keep the decision.',model:macCompactionModel,computer:'macbroke',tokens:9,targetTokens:3000,attempts:2})
     assert.match(samples[1],/missing reference to a new source turn/)
     assert.match(samples[1],/unchanged 3000-token target/)
     console.log('PASS compaction uses encrypted transfer, fixed budget on retries, and the local model only')
     const pending=fleet('local_utility',{device,computer,action:'conversation-compaction',bytes:Buffer.from(JSON.stringify({turns:[{role:'user',content:'wait here'}]})),signal:AbortSignal.timeout(16000)},env)
     const rejected=assert.rejects(pending,/Receiver utility failed|Interrupted local utility/)
     let assignment
     for(let i=0;i<80&&!assignment;i++){
       const {offer,now}=await worker.poll()
       if(offer)assignment={offer,now}
       else await delay(30)
     }
     assert(assignment)
     const handled=worker.handle(assignment.offer,assignment.now)
     for(let i=0;i<60;i++){
       const {offer}=await worker.poll()
       if(offer?.status==='running')break
       await delay(35)
     }
     assert.equal((await fleet('cancel_computer_task',{id:assignment.offer.id},env)).status,'stopping')
     assert.equal((await handled).state,'cancelled')
     await rejected
     assert.equal((await env.desk('board-order-status',{id:assignment.offer.id})).status,'cancelled')
     console.log('PASS cancelled Mac compaction releases the slot and returns no draft')

   }
   await assert.rejects(fleet('local_utility',{device:'replaced',computer,action:'query'},env))
   await assert.rejects(fleet('local_utility',{device,computer,action:computer==='macold'?'ocr':'query'},env))
   grants.length=0
   await assert.rejects(fleet('local_utility',{device,computer,action:computer==='macold'?'query':'document'},env))
 }
 console.log('PASS paired grants, sealed bulk input/output, restored Mac index, ranked search, inert document and picture routes')
}finally{await env.close();await rm(root,{recursive:true,force:true})}
