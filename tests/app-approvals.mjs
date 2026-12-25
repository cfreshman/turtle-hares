// Native worker -> relay -> paired phone -> worker. All identities, jobs,
// queries and decisions in this file are private to this isolated test.
import {strict as assert} from 'node:assert'
import {randomUUID as id} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {relay} from './board-relay.mjs'
import {channel,identity,hash,random} from '../messages/public/keys.mjs'
import {issueInvite,claimChange,packRow,unpackRows} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {fleet} from '../control/fleet.mjs'
import {approvalForm,requestAppDecision} from '../messages/app-approval.mjs'

const denial={action:'decline',content:null}
const basic={serverName:'cua_repl',mode:'form',message:'Allow Computer Use to use Calculator?',requestedSchema:{type:'object',properties:{}}}
const detailed={...basic,requestedSchema:{type:'object',properties:{
  allow:{title:'Allow this action?',type:'boolean'},scope:{title:'Duration',type:'string',enum:['once','session'],enumNames:['Once','This session']}
},required:['allow','scope']}}
const denied=(p,...status)=>assert.rejects(p,e=>status.includes(e.status))

export async function fixture(d1=false,{claimedName,boardChange=false}={}){
 const env=await relay({d1}),{pc,secret,mobile,client,post}=env
 const invite=await issueInvite(secret,'Test laptop')
 await mobile('board-invite',invite.request)
 const login=await pair(invite.code,client)
 const agent=login.id,station=post(login.token)
 const call=(op,args)=>fleet(op,args,env)
 const tx={};let decide
 const sample=async(url,opts)=>{
   if(url.endsWith('/board-station-open')){
     const {actor,session}=JSON.parse(opts.body)
     Object.assign(tx,{agent,actor,session})
   }
   return client(url,opts)
 }
 const runner=await receiver({...login,label:claimedName||login.label},{mode:'codex',model:'test',chat:{link:id(),attached:true,access:'full'}},{system:'fixture'},
  {client:sample,publicKey:pc.pk,interval:350,generate:async(_profile,_prompt,_signal,elicit)=>{
    const result=await elicit(boardChange?{...detailed,serverName:'turtle_hares_peer',message:'Allow board_save to create a task in 101GB?'}:detailed)
    decide=result
    return 'Approval flow ended.'
  }})
 await runner.open()
 const request=async(name,args)=>station('board-'+name,{...tx,...args})
 const list=async()=>(await mobile('board-app-pending')).requests
 const issue=async()=>{
   const msg={id:id(),job:id(),computer:'Test laptop',body:'Test Computer Use without opening any app.',waitSeconds:0}
   await call('worker_chat',msg)
   return (await runner.poll()).offer
 }
 const pending=async()=>{
   for(let n=0;n<80;n++){
     const [row]=await list()
     if(row)return row
     await new Promise(r=>setTimeout(r,50))
   }
   throw Error('No pending request reached the phone.')
 }
 const start=async()=>{
   const offer=await issue()
   const dispatch=runner.handle(offer,Date.now())
   const row=await pending()
   return {offer,dispatch,row}
 }
 const decision=async(row,action='accept',values={allow:true,scope:'once'})=>{
   const keys=await channel(env.phone,row.pk,'phone','approval/'+row.agent+'/'+row.assignment)
   return {id:row.id,agent:row.agent,order:row.assignment,decision:await keys.seal({kind:'appDecision',body:'Decision',order:row.assignment,values,action},row.id)}
 }
 return {...env,call,runner,agent,request,station,list,pending,issue,start,decision,result:()=>decide}
}

async function run(d1){
 const context=await fixture(d1)
 const {db,agent,request,runner,issue,mobile,desk,station,start,list,decision,phone,device,secret,call}=context
 try{
   const board={...basic,serverName:'turtle_hares_peer',message:'Allow board_save to create an architecture task on 101GB?'}
   assert.equal(approvalForm(board).category,'board')
   assert.equal(approvalForm({...board,serverName:'other'}),undefined)
   assert.equal(approvalForm({...board,message:'Allow unrelated access?'}),undefined)
   assert.equal(approvalForm({...board,mode:'url'}),undefined)
   for(const bad of [
     {serverName:'file-transfer'},{mode:'url'},{message:'Bearer '+random(28)},
     {requestedSchema:{type:'object',properties:{password:{type:'string'}}}},
     {requestedSchema:{type:'object',required:'allow'}},
     {requestedSchema:{type:'object',properties:{grant:{oneOf:[null]}}}},
     {requestedSchema:{type:'object',properties:{grant:{type:'string',enum:['grant','deny'],enumNames:['Allow','Allow']}}}},
     {requestedSchema:{type:'object',properties:{constructor:{type:'boolean'}}}},
   ]){
     assert.equal(approvalForm({...basic,...bad}),undefined)
     assert.deepEqual(await requestAppDecision({params:{...basic,...bad},post:()=>assert.fail('Unsupported request reached the relay')}),denial)
   }
   assert.deepEqual(await requestAppDecision({params:basic,signal:AbortSignal.abort(),post:()=>assert.fail('Cancelled request reached the relay')}),denial)
   const {offer,dispatch,row}=await start()
   const key={id:row.id,order:offer.id}
   const keys=await channel(phone,row.pk,'phone','approval/'+agent+'/'+offer.id)
   const form=await keys.open(JSON.parse(row.request))
   assert.equal(form.body,basic.message)
   assert.equal(form.fields.length,2)
   assert.equal(form.label,'Test laptop')
   assert(!JSON.stringify(row).includes('Calculator'))
   assert.equal(context.result(),undefined)
   assert.equal((await mobile('messages',{after:0,appApprovals:true})).approvals[0].id,row.id)
   assert.deepEqual(Object.keys((await desk('messages',{after:0,appApprovals:true})).approvals[0]).sort(),['expires','id'])
   await denied(desk('board-app-pending'),403)
   await denied(station('board-app-pending'),403)
   await denied(request('app-answer',{...key,session:random(32)}),410)
   await denied(request('app-answer',{...key,order:id()}),410)
   await denied(request('app-answer',{...key,agent:id()}),403)
   const signed=await decision(row)
   await denied(station('board-app-decision',signed),403)
   await denied(desk('board-app-decision',signed),403)
   await denied(mobile('board-app-decision',{...signed,device:'OTHERDEVICE'}),403)
   await denied(mobile('board-app-decision',{...signed,order:id()}),403)
   const results=await Promise.allSettled([mobile('board-app-decision',signed),mobile('board-app-decision',signed)])
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
   assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
   await dispatch
   assert.deepEqual(context.result(),{action:'accept',content:{allow:true,scope:'once'}})
   assert.equal((await list()).length,0)
   await denied(mobile('board-app-decision',signed),409)
   console.log('PASS encrypted worker approval, phone-only decision, minimal desktop signal, matching device/job/session and one response')
   // Exercise invalidation with the same API routes before the next worker poll.
   const begin=async task=>{
     let order
     if(!task){
       order=(await issue()).id
       await request('station-read',{id:order,op:id()})
     }else{
       order=id()
       const item={kind:'card',id:task,version:0,title:'Approval test'}
       await desk('board-write',await packRow(secret,item))
       await call('send_to_computer',{id:order,computer:'Test laptop',task,mode:'codex',objective:'Read-only fixture'})
       const tag=await claimChange(secret,{...item,epoch:0,version:1},'claim','Test laptop')
       const next=await packRow(secret,{...item,version:1,state:'doing'},tag.op)
       await request('station-take',{id:order,op:tag.op,box:next.box,iv:next.iv,tag:tag.tag})
     }
     const base={order,id:id()}
     const {pk}=await request('app-key',base)
     const user=await identity()
     const keys=await channel(user,pk,'pc','approval/'+agent+'/'+order)
     const packet=await keys.seal({kind:'appPermission',order,body:basic.message,fields:[],label:'Test laptop'},base.id)
     const once={...base,request:packet,target:await hash(pk)}
     await denied(request('app-request',{...base,request:packet,target:random(32)}),403)
     await request('app-request',once)
     await request('app-close',base)
     await denied(request('app-request',once),409)
     base.id=id()
     const retry=await keys.seal({kind:'appPermission',order,body:basic.message,fields:[],label:'Test laptop'},base.id)
     await request('app-request',{...base,request:retry,target:await hash(pk)})
     const [pending]=await list()
     assert.equal(pending.id,base.id)
     return {base,reply:await decision(pending)}
   }
   const invalid=async({base,reply})=>{
     assert.equal((await list()).length,0)
     await denied(mobile('board-app-decision',reply),409)
     await denied(request('app-answer',base),403,410)
   }
   const cancel=async a=>call('cancel_computer_task',{id:a.base.order})
   const clear=async a=>{
     await request('station-reply',{id:a.base.order,op:id(),status:'cancelled',
       result:{id:a.base.order,device:'station/'+agent,from:'phone',iv:random(12),box:random(128)}})
   }
   const cancelled=await begin()
   await cancel(cancelled)
   await invalid(cancelled)
   await clear(cancelled)
   if(!d1){
     for(const alter of ['UPDATE app_requests SET expires=1','UPDATE stations SET seen=1','UPDATE assignments SET expires=1','UPDATE peer SET code=\'REPLACED\'']){
       const pending=await begin()
       db.exec('SAVEPOINT mutate')
       try{
         db.exec(alter)
         assert.equal((await db.prepare('SELECT code FROM peer').get()).code===device,alter!=="UPDATE peer SET code='REPLACED'")
         if(alter.includes('REPLACED')){
           await denied(mobile('board-app-pending'),403)
           await denied(request('app-answer',pending.base),410)
         }else await invalid(pending)
       }finally{db.exec('ROLLBACK TO mutate; RELEASE mutate')}
       await cancel(pending);await clear(pending)
     }
   }
   const task=id(),change=await begin(task)
   const current=(await unpackRows(secret,(await desk('board-read')).rows)).cards.find(t=>t.id===task)
   await mobile('board-hold',await claimChange(secret,current,'release'))
   await invalid(change)
   await runner.poll()
   const revoked=await begin()
   await mobile('board-revoke',{id:agent})
   await invalid(revoked)
   console.log('PASS cancellation, claim release before polling, revocation'+(d1?' (Worker/D1)':' and expired or replaced devices (SQLite)'))
 }finally{await context.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run(process.argv.includes('--d1'))
