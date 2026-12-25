import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair,connector} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {nativeBridge,peerRpc} from '../messages/peer-tools.mjs'
import {peerService} from '../control/peer-service.mjs'
import {fleet} from '../control/fleet.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
const {mobile,desk,pc,client,device,secret}=env
const peer=await nativeBridge(process.argv[1])
let active=true
const rpc=(name,args={})=>peerRpc({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}},peer.path,async()=>({error:'No board access in this test'}))
let runs=0,local=0
const progress=[]
const link=id(),job=id(),message=id(),claim=id(),toolIds=[]
const headline='A small request on another device'
const readWork=async({op,id,job:origin,fromAgent,question})=>op==='peer_question'?
  {status:origin===job&&fromAgent&&question==='Which example is clearer?'?'queued':'invalid'}:op==='work_status'?{counts:{running:1},checkpoints:[]}:{id,open:true,message,query:headline}
const inventory=async()=>fleet('computers',{},env)
const portrait=id(),appearance=async(key,{color,id,prompt})=>({key,color,id,prompt})
const service=peerService({appearance,registry:async()=>env.registry(),readWork,inventory})
async function inbox(){
  const response=await desk('messages',{after:0,wait:0,liveAfter:0,peerDesk:true})
  for(const x of response.calls||[]){
    if(toolIds.includes(x.id))continue
    toolIds.push(x.id)
    assert(!JSON.stringify(x).includes(headline))
    await service(x,{device,desk:pc,connected:()=>active,history:async()=>[{body:headline,author:'you',id:message,at:Date.now()}],activity:async(...p)=>{progress.push(p);return {sent:true}},send:args=>desk('board-peer-answer',args)})
  }
}
let listener,session,reporting,failed
try{
  const invite=await issueInvite(secret,'Mac')
  await mobile('board-invite',invite.request)
  const login=await pair(invite.code,client)
  const board=connector(login,client)
  const tools=await peerRpc({id:1,jsonrpc:'2.0',method:'tools/list'},peer.path,board.rpc)
  assert(tools.result.tools.some(t=>t.name==='phone_messages'))
  assert(tools.result.tools.some(t=>t.name==='board_ready'))
  assert(!(await board.rpc({id:1,jsonrpc:'2.0',method:'tools/list'})).result.tools.some(t=>t.name==='phone_messages'))
  const grant={agent:login.id,conversation:link,device,name:'Mac'}
  let grants=[grant]
  env.registry=async()=>grants
  const call=args=>fleet('worker_chat',args,env)
  const args={id:claim,computer:'Mac',body:'Verify the shared context',waitSeconds:0,job}
  assert((await rpc('phone_messages')).result.isError)
  const profile={mode:'codex',model:'test',chat:{link,access:'full',nativeTools:true,targets:[{model:'local',provider:'ollama'}]}}
  const responses=[]
  listener=await receiver(login,profile,{},{client,publicKey:pc.pk,nativePeer:peer,interval:260,
    generate:async(_,prompt)=>{
      runs++
      if(runs===1){
        try{
          assert(prompt.includes('turtle_hares_peer'))
          for(const [name,input] of [['phone_messages',{}],['read_local_task',{}],['computers',{}],['work_status',{}],['phone_activity',{summary:'Checking a calculation'}],['agent_appearance',{color:'#77ffaa'}],['agent_appearance',{id:portrait,prompt:'A warm orange bat'}],['ask_peer',{id:id(),peer:'Turtle',question:'Which example is clearer?'}]]){
            const r=await rpc(name,input)
            assert(!r.result.isError,'Failed '+name)
            responses.push(JSON.parse(r.result.content[0].text))
          }
          assert((await rpc('ask_peer',{id:id(),peer:'Hares',question:'Bearer xxxxxxxxxxxxxxxxxxxxxx'})).result.isError)
          grants=[]
          assert((await rpc('ask_peer',{id:id(),peer:'Hares',question:'Does this reach you?'})).result.isError)
          assert((await rpc('phone_messages')).result.isError)
        }catch(e){failed=e;throw e}
      }else{
        assert(!prompt.includes('turtle_hares_peer'))
        assert((await rpc('read_local_task')).result.isError)
      }
      return 'Context checked'
    },
    direct:async(target,prompt)=>{
      local++
      assert(!prompt.includes('turtle_hares_peer'))
      assert((await rpc('phone_messages')).result.isError)
      return 'Local request stayed separate'
    }})
  await listener.open()
  assert.equal((await inventory()).computers[0].sharedTools,true)
  const wait=async()=>{
    const {offer,now}=await listener.poll()
    assert.equal(offer.status,'offered')
    return listener.handle(offer,now)
  }
  assert.equal((await call(args)).status,'offered')
  session=(async()=>{while(active){await inbox();await delay(55)}})().catch(e=>{failed=e})
  const first=await wait()
  if(failed)throw failed
  assert.equal(first.state,'answered')
  assert.equal(responses[0].messages[0].body,headline)
  assert.equal(responses[1].query,headline)
  assert.equal(responses[2].computers[0].computer,'Mac')
  assert.equal(responses[3].counts.running,1)
  assert.equal(responses[4].sent,true)
  assert.deepEqual(responses[5],{key:'mac/'+login.id,color:'#77ffaa'})
  assert.deepEqual(responses[6],{key:'mac/'+login.id,id:portrait,prompt:'A warm orange bat'})
  assert.equal(responses[7].status,'queued')
  assert(progress.some(p=>p[0]==='Thinking'&&p[1]===message&&p[3]==='Mac'&&p[5]))
  assert.deepEqual(progress.find(p=>p[0]==='Checking a calculation').slice(0,4),['Checking a calculation',message,'working','Mac'])
  assert(peer.args.includes('mcp_servers.turtle_hares_peer.tools.board_save.approval_mode="approve"'))
  assert(!peer.args.some(s=>s.includes('default_tools_approval_mode')))
  assert((await rpc('phone_messages')).result.isError)
  assert.equal((await call({...args,id:id()})).status,'offered')
  assert.equal((await inventory()).computers[0].sharedTools,false)
  assert.equal((await wait()).state,'answered')
  grants=[grant]
  await call({...args,id:id(),target:profile.chat.targets[0]})
  assert.equal((await wait()).state,'answered')
  assert.equal(local,1);assert.equal(runs,2)
  assert.equal(toolIds.length,13) // Includes one Ask, sensitive input and revoked access.
  assert.equal((await mobile('messages',{after:0,wait:0,liveAfter:0,peerDesk:true})).calls,undefined)
  assert.equal((await desk('messages',{after:0,wait:0,liveAfter:0,peerDesk:true})).calls.length,0)
  assert((await rpc('phone_messages')).result.isError)
  grants=[{...grant,device:'unpaired'}]
  await call({...args,id:id()})
  assert.equal((await wait()).state,'answered')
  grants=[{...grant,conversation:id()}]
  await call({...args,id:id()})
  assert.equal((await wait()).state,'answered')
  console.log('PASS native IPC and encrypted scoped context across devices, task and computer evidence, worker activity, completed, revoked, replaced and local-model exclusions')
}finally{active=false;await session;await peer.close();await env.close()}
