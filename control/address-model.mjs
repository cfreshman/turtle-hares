import {fleet} from './fleet.mjs'
import {setTimeout as delay} from 'node:timers/promises'

const desktop=async(op,args,env)=>(await import('./direct.mjs')).desktopDirect(op,args,env)
export async function addressModel(op,args,context={},routes={desktop,fleet}){
 const here=args.computer==='desktop'
 if(op==='model_catalog'){
   const requested=args.computer
   const [local,network]=await Promise.all([
     (!requested||here)?routes.desktop(op,args,context).catch(error=>({models:[],error:error.message})):null,
     !here?routes.fleet('computers',{}).catch(error=>({computers:[],error:error.message})):null
   ])
   const models=[...(local?.models||[])],computers=[],errors=[local?.error,network?.error].filter(Boolean)
   for(const host of network?.computers||[]){
     if(requested&&requested!==host.computer&&requested!==host.id)continue
     const state={computer:host.computer,id:host.id,online:host.online,version:host.version,busy:!!host.running,access:host.chat?.access,
       sharedTools:host.sharedTools,speech:host.speech,imageRenderer:host.online&&host.renderer==='ming-image-0.2-design'?host.renderer:undefined}
     if(!host.chat?.targets?.length)state.reason='Receiver does not advertise direct model selection.'
     computers.push(state)
     for(const target of host.chat?.targets||[])models.push({computer:host.computer,online:host.online,...target})
   }
   return {models,computers,...(errors.length?{errors}:{})}
 }
 if(here||op==='read_model_message'||op==='reply_model_message')return routes.desktop(op,args,context)
 const hosts=(await routes.fleet('computers',{})).computers.filter(h=>h.computer===args.computer||h.id===args.computer)
 if(hosts.length!==1)throw Error('Choose a single computer from model_catalog.')
 const host=hosts[0]
 if(op==='model_result'){
   let result
   const end=Date.now()+Math.min(90,args.waitSeconds||0)*1000
   do{
     result=await routes.fleet('computer_result',{id:args.id})
     if(host.id!==result.agent||result.task!=='chat/'+args.id||args.job&&result.job&&args.job!==result.job)throw Error('Reply belongs to a different target or job.')
     if(!['offered','running'].includes(result.status)||Date.now()>=end)break
     await delay(1100)
   }while(Date.now()<end)
   return {...result,computer:host.computer,provider:result.worker?.provider,model:result.worker?.model}
 }
 if(op!=='message_model')throw Error('Unknown model operation.')
 if(!host.online)throw Error('That worker is offline. No turn was queued.')
 const matches=(host.chat?.targets||[]).filter(m=>m.model===args.model&&(args.provider==='local'?m.provider!=='codex':m.provider===args.provider))
 if(matches.length!==1)throw Error('This model is unavailable or ambiguous. Check model_catalog. No fallback was used.')
 const {provider,model}=matches[0]
 const target={provider,model,...(args.effort?{effort:args.effort}:{})}
 if(args.slot)throw Error('Slots identify desktop chats. On a Mac choose a computer, provider and model.')
 const result=await routes.fleet('worker_chat',{...args,computer:host.id,target})
 if(result.worker&&(result.worker.model!==model||result.worker.provider!==provider))throw Error('Wrong model in reply.')
 return {...result,computer:host.computer,provider,model}
}
