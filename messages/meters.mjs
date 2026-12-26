import {inspectMessage,coverage} from '../control/handler-intelligence.mjs'

const time=()=>Date.now()
export function phoneMeters({db,keys,device,api,owner,judge=inspectMessage,review=coverage,previous=async()=>[],readPhotos,assessImage}){
 const pending=new Map(),streams=new Map(),rated=new Set()
 let latest=0
 const clock=()=>latest=Math.max(latest+1,time())
 async function publish(kind,ref,content,forDevice=device(),stamp=clock()){
   if(!owner(forDevice))return
   const k=keys()
   const packet=await k.seal({kind:'meter',body:'Display',ref,group:kind,content,stamp})
   if(!owner(forDevice)||k!==keys())return
   const receipt=await api('meter-write',{kind,ref,packet,stamp},AbortSignal.timeout(8500))
   if(receipt.stored&&owner(forDevice)){
     // Speed up an already open tab. Reconnect and missed events use the
     // durable encrypted reading with the same packet ID.
     void api('live',packet,AbortSignal.timeout(4500)).catch(()=>{})
   }
   return receipt
 }
 async function measure(ref,text,known,route,forDevice){
   if(!owner(forDevice)||pending.has(ref))return
   const stamp=clock()
   const task=(async()=>{
     const reading=known||await judge(text,[])
     const {reason,actor,ms}=route||{}
     if(!reading?.ok)return
     const data={ratings:reading.ratings,model:reading.model,ms:reading.ms,intent:reading.intent,route:{reason,actor,ms,match:reading.match,choice:reading.subject?.p,confidence:reading.subject?.confidence},aspects:reading.scores}
     if(data.ratings)await publish('reading',ref,data,forDevice,stamp)
   })().finally(()=>pending.delete(ref))
   pending.set(ref,task);return task
 }
 async function preference(reader,forDevice){
   const pref=await api('meter-preference',{},AbortSignal.timeout(6000))
   if(!owner(forDevice)||reader!==keys())return {enabled:false}
   if(!pref.packet)return null
   const setting=await reader.open(JSON.parse(pref.packet))
   if(setting.kind!=='ratingSetting'||setting.enabled!==true)return {enabled:false}
   return {enabled:true}
 }
 async function ratePhotos(m,forDevice){
   if(!m?.photo||m.author!=='you'||m.to==='local'||rated.has(m.id)||!owner(forDevice)||!readPhotos||!assessImage||pending.has(m.id))return
   const reader=keys()
   const task=(async()=>{
     const pref=await preference(reader,forDevice)
     if(!(pref?.enabled??m.jev))return
     const images=await readPhotos(m,reader)
     if(!owner(forDevice)||reader!==keys())return
     if(images.length!==(m.photo.count||1))return
     const r=await assessImage(m.body,images,AbortSignal.timeout(15000))
     if(r?.ratings&&reader===keys()&&owner(forDevice)){
       const receipt=await publish('reading',m.id,{model:r.model,ms:r.ms,ratings:r.ratings,photos:r.photos},forDevice)
       if(receipt?.stored){rated.add(m.id);if(rated.size>800)rated.delete(rated.values().next().value)}
       return receipt
     }
   })().finally(()=>pending.delete(m.id))
   pending.set(m.id,task);return task
 }
 async function response(message,forDevice,manual=false){
   if(!owner(forDevice)||message.kind||!['astra','sol','terra','codex','luna'].includes(message.author)||!message.body||
      rated.has(message.id)||pending.has(message.id))return
   const task=(async()=>{
     const reader=keys()
     const row=message.reply&&db.prepare('SELECT box FROM received WHERE device=? AND id=?').get(forDevice,message.reply)
     const origin=row?await reader.open(JSON.parse(row.box)):null
     if(origin?.to==='local'||origin?.to==='agent'&&/^(local|speech|runtime)\//.test(origin.agentKey))return
     const pref=await preference(reader,forDevice)
     if(pref&&!pref.enabled)return
     if(!pref&&!origin?.jev&&!manual){
       // Before the phone has synced the preference, require a positive signal
       // on the latest eligible text from the current paired device.
       const latest=(await previous()).slice().reverse().find(m=>m.author==='you'&&!m.photo&&!m.kind&&['cloud','auto'].includes(m.to))
       if(latest?.jev!==true)return
     }
     if(!owner(forDevice)||reader!==keys())return
     // An attachment belongs to this message, never to a quoted question.
     const question=!manual&&origin?.author==='you'&&origin.jev&&!origin.kind&&!origin.photo?origin.body:undefined
     let r
     if(message.photo){
       if(!readPhotos||!assessImage)return
       const photos=await readPhotos(message,reader)
       if(!owner(forDevice)||reader!==keys()||photos.length!==(message.photo.count||1))return
       r=await assessImage(message.body,photos,AbortSignal.timeout(15000))
     }else r=await review(question,message.body)
     if(!r?.ok||!r.ratings||!owner(forDevice)||reader!==keys())return
     const coverage=r.total?{values:r.values,covered:r.covered,total:r.total,missing:r.missing}:undefined
     const receipt=await publish('reading',message.id,{model:r.model,ms:r.ms,author:message.author,photos:r.photos,ratings:r.ratings,highlights:r.highlights,coverage},forDevice)
     if(receipt?.stored){
       rated.add(message.id)
       if(rated.size>800)rated.delete(rated.values().next().value)
     }
     return receipt
   })().finally(()=>pending.delete(message.id))
   pending.set(message.id,task);return task
 }
 async function status(){
   const reader=keys(),result=await api('meter-state')
   const rows=await Promise.all(result.rows.map(async ({reading,...row})=>{
     if(!reading||reader!==keys())return row
     const item=await reader.open(JSON.parse(reading)).catch(()=>null)
     if(item?.kind!=='meter'||item.ref!==row.ref)return row
     const {model,ratings,author,highlights,photos}=item.content
     return {...row,model,author,photos,...(author?{cool:ratings?.[0]?.[0],highlightSelection:!!highlights}:{})}
   }))
   return {rows:reader===keys()?rows:[]}
 }
 async function activity(ref,label,phase,summary,forDevice=device(),member=false,agentKey,count,recipientStatus){
   if(!ref||!owner(forDevice))return
   const members=streams.get(ref)||new Map(),at=clock()
   const closed=['idle','withdrawn'].includes(phase)
   const routing=phase==='multiple'||phase==='recipient'
   const key=phase==='multiple'?'route:multiple':phase==='recipient'?'route:recipient:'+agentKey:'activity:'+(agentKey||label)
   for(const [k,v] of members)if(at-v.at>=120000)members.delete(k)
   const existing=[...members].find(([k,v])=>!k.startsWith('route:')&&(agentKey&&v.agentKey?agentKey===v.agentKey:label===v.label))
   const liveKey=existing?.[0]||key
   const streamKey=routing?key:liveKey
   const lines=closed||routing?[]:members.get(streamKey)?.lines.slice(-4)||[]
   if(!closed&&summary&&lines.at(-1)!==summary)lines.push(summary)
   const row={label,phase,lines,at,member,agentKey,count,recipientStatus}
   if(closed&&!member&&!members.has('route:multiple'))members.clear()
   else if(closed)members.delete(liveKey)
   else {members.delete(streamKey);members.set(streamKey,row)}
   // Routing metadata is separate from actual activity. Keep the existing
   // live-stream bound without dropping explicit recipient identities.
   const live=[...members.keys()].filter(k=>!k.startsWith('route:'))
   while(live.length>5)members.delete(live.shift())
   if(!members.size)streams.delete(ref)
   else streams.set(ref,members)
   if(streams.size>30)streams.delete(streams.keys().next().value)
   const snapshot={...row,others:[...members].filter(([k])=>k!==streamKey).map(([,v])=>v)}
   // Fit the authenticated envelope even when all summaries contain emoji.
   while(Buffer.byteLength(JSON.stringify(snapshot))>9700){
     const longest=[snapshot,...snapshot.others].sort((a,b)=>b.lines.length-a.lines.length)[0]
     if(longest.lines.length<=1)break
     longest.lines=longest.lines.slice(1)
   }
   return publish('activity',ref,snapshot,forDevice,row.at)
 }
 return {measure,response,ratePhotos,activity,publish,status,reset(){streams.clear();pending.clear();rated.clear()}}
}
