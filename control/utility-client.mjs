import {channel} from '../messages/public/keys.mjs'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {transfer,receiveBytes,payload} from '../messages/utility-transfer.mjs'

export async function transferJob({desk,host,device,now,post,client,action,bytes,signal}){
 const id=randomUUID(),task='chat/'+id,agent=host.id,pk=host.session
 const keys=await channel(desk,pk,'pc','station/'+agent)
 const meta=payload(bytes)
 const request=await keys.seal({kind:'stationRequest',action:'utility',utility:action,meta,body:'Private local utility',conversation:host.chat.link,task,mode:'codex',device,agent,issuedAt:now,epoch:0,revision:0},id)
 request.utility=device
 const context={id,agent,token:desk.token,signal,client}
 const offered=await post('letter',{id,agent,pk,request})
 if(offered.status!=='offered')throw Error('No utility slot.')
 let collected=false,external=!meta.inline
 try{
   if(!meta.inline)await transfer(context,'put',await keys.photoSeal(bytes,id,'note'))
   const stop=Date.now()+(action==='conversation-compaction'?630000:120000)
   while(Date.now()<stop){
     await delay(420,undefined,{signal})
     const row=await post('order-status',{id})
     if(row.agent!==agent||row.id!==id||row.pk!==pk||row.task!==task)throw Error('Utility changed')
     if(['running','offered'].includes(row.status))continue
     collected=true
     if(!row.result)throw Object.assign(Error('Interrupted local utility.'),{code:'interrupted'})
     const box=JSON.parse(row.result)
     if(box.from!=='phone'||box.id!==id)throw Error('Wrong utility result.')
     const msg=await keys.open(box)
     if(msg.kind!=='utilityResult'||msg.action!==action||msg.task!==task||msg.deviceId!==device||msg.state!==row.status)throw Error('Wrong utility response.')
     if(msg.state!=='answered')throw Error('Receiver utility failed: '+String(msg.reason||'unknown').slice(0,64))
     external||=!msg.meta.inline
     const data=await receiveBytes(context,keys,msg.meta,'phone')
     return JSON.parse(data.toString())
   }
   throw Error('Local utility timeout')
 }finally{
   if(!collected)await post('order-cancel',{id}).catch(()=>{})
   if(external||!collected)await transfer({...context,signal:undefined},'clear').catch(()=>{})
 }
}
