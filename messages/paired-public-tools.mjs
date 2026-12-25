// Authenticated receiver-only direct tools. Never a remotely selectable filesystem path.
import {sharedPublicTools,publicApiLedger,validPublicRequest} from '../control/shared-public-api.mjs'
export function pairedPublicTools({db,tools=sharedPublicTools,clock=Date.now}){
 const ledger=publicApiLedger(db,clock)
 let busy=false,last=0
 return async({msg,packet,device,connected,deliver,deliverImage,loadMedia})=>{
  if(packet.from!=='phone'||packet.device!==device||!connected()||!validPublicRequest(msg.id)||!Number.isSafeInteger(packet.at)||packet.at>clock()+5000||clock()-packet.at>30000)return
  const answer=(value)=>connected()?deliver({kind:'publicToolResult',body:'Tool result',reply:msg.id,...value}):undefined
  if(busy||clock()-last<10000){await answer({failed:true,error:'Another API tool is running. Try later.'});return}
  if(!['research','image','analysis'].includes(msg.tool))return
  busy=true;last=clock()
  try{
   await ledger('direct/'+device+'/'+new Date(clock()).toISOString().slice(0,10),msg.id,20,async()=>{
    const signal=AbortSignal.timeout(200000)
    let media
    if(msg.selection){
     if(msg.confirmExternal!==true||!validPublicRequest(msg.selection.message)||!Number.isSafeInteger(msg.selection.index)||msg.selection.index<0||msg.selection.index>15||!['image','dictation'].includes(msg.selection.kind))throw Error('Select one attachment and confirm sharing it with the API.')
     if(msg.tool==='research')throw Error('Web search never receives private attachments.')
     media=await loadMedia(msg.selection)
     if(!connected())throw Error('Pairing changed.')
    }
    if(msg.tool==='research'){
     const result=await tools.research({query:msg.text,mode:msg.mode},signal)
     // The existing live envelope is capped at 24 KB. Do not truncate invalid JSON or send oversized data.
     while(Buffer.byteLength(JSON.stringify(result))>18000&&(result.references.length||result.sources.length)){
      if(result.references.length)result.references.pop();else result.sources.pop()
     }
     if(Buffer.byteLength(JSON.stringify(result))>18000)result.answer=result.answer.slice(0,3000)
     await answer({result})
    }else if(msg.tool==='analysis'){
     if(!media)throw Error('Select an attachment first.')
     await answer({result:await tools.analyze({question:msg.text,media},signal)})
    }else{
     const result=await tools.image({prompt:msg.text,aspect:msg.aspect,quality:msg.quality,media},signal)
     if(!connected())throw Error('Pairing changed.')
     await deliverImage(result,msg.id)
     await answer({result:{answer:'Image delivered in Chat.',usage:result.usage}})
    }
   })
  }catch(e){await answer({failed:true,error:String(e.message||'Tool unavailable').slice(0,180)})}
  finally{busy=false}
 }
}

