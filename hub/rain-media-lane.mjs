import {randomBytes,createHash,timingSafeEqual} from 'node:crypto'
const digest=s=>createHash('sha256').update(s).digest('hex')
const token=/^[A-Za-z0-9_-]{43}$/
const id=/^[A-Za-z0-9_-]{1,80}$/
const short=(v,n=300)=>typeof v==='string'?v.slice(0,n):''
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
export function mediaControl(action,value){
 if(['status','play','pause','next','previous','stations'].includes(action))return value===undefined
 if(action==='volume')return integer(value,0,100)
 if(action==='seek')return integer(value,0,86400000)
 if(action==='repeat')return ['None','Playlist','Track'].includes(value)
 if(action==='shuffle')return typeof value==='boolean'
 if(action==='sourceSelect')return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>['source','station'].includes(k))&&((value.source==='spotify'&&value.station===undefined)||(value.source==='webcast'&&typeof value.station==='string'&&/^[a-z0-9_]{1,40}$/.test(value.station)))
 return false
}
function art(v){
 if(typeof v!=='string'||v.length>1200||/[\x00-\x20\x7f]/.test(v))return null
 try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?v:null}catch{return null}
}
export function mediaState(o){
 if(!o||!['spotify','webcast'].includes(o.source)||!['playing','paused','loading','stopped'].includes(o.state))return null
 const controls=Object.fromEntries(['play','pause','next','previous','seek','repeat','shuffle'].map(k=>[k,o.controls?.[k]===true]))
 const source=o.source,live=source==='webcast'
 const metadataState=o.metadataState==='aligned'?'aligned':o.metadataState==='broadcast-current'&&['paused','stopped'].includes(o.state)?'broadcast-current':'station-only'
 if(live)for(const k of ['next','previous','seek','repeat','shuffle'])controls[k]=false
 const fallback=live&&metadataState==='station-only',stationId=short(o.stationId,40)
 return {source,live,metadataState,generation:integer(o.generation,0,Number.MAX_SAFE_INTEGER)?o.generation:0,state:o.state,id:short(o.id,80),title:fallback?'@'+stationId:short(o.title),artist:fallback?'webcast.social':short(o.artist),album:short(o.album),art:fallback?null:art(o.art),stationId,stationTitle:short(o.stationTitle,100),position:live?null:integer(o.position,0,86400000)?o.position:null,duration:live?null:integer(o.duration,0,86400000)?o.duration:null,volume:integer(o.volume,0,100)?o.volume:null,spectrum:o.spectrum===true,repeat:['None','Playlist','Track'].includes(o.repeat)?o.repeat:null,shuffle:typeof o.shuffle==='boolean'?o.shuffle:null,webcastAvailable:o.webcastAvailable===true,controls,...(Array.isArray(o.stations)?{stations:o.stations.filter(x=>x&&typeof x.id==='string'&&/^[a-z0-9_]{1,40}$/.test(x.id)).slice(0,100).map(x=>({id:x.id,title:short(x.title,100),available:x.available===true}))}:{})}
}
// This registry handles only the capability instantiated below. It has no
// arbitrary target, execution, file or generic message forwarding operation.
export function createRainMediaLane({paired,currentOwner,load,save,emit,now=Date.now,timeout=8000,hibernateMode,hibernateStatus}){
 if(![paired,currentOwner,load,save,emit].every(f=>typeof f==='function'))throw Error('Required trusted registry services absent')
 let enrollment=null,rain=null,latest=null,version=0
 const subscribers=new Map(),pending=new Map(),receipts=new Map()
 const send=(s,m)=>{if(s?.readyState===1)emit(s,m)}
 const activePhone=async auth=>auth?.role==='phone'&&auth.expires>now()&&(await paired(auth.token,auth.device))?.role==='phone'&&await currentOwner()===auth.device
 const activeRain=async r=>r&&rain===r&&r.socket.readyState===1&&await currentOwner()===r.owner&&equal((await load())?.hash,r.hash)
 async function syncHibernate(){
   const r=rain;if(!hibernateMode||!hibernateStatus||!await activeRain(r))return
   const mode=await hibernateMode(r.owner);if(!mode||!await activeRain(r))return
   if(r.hibernateLifecycle)send(r.socket,{type:'rainLifecycleDesired',enabled:mode.enabled,version:mode.version})
   else await hibernateStatus(r.owner,{version:mode.version,state:'unsupported'})
 }
 async function publish(owner,state){
   latest={owner,state,version:++version}
   for(const [socket,auth] of subscribers)if(auth.device===owner&&await activePhone(auth))send(socket,{type:'rainMediaState',state,version:latest.version})
 }
 function finish(c,failed,state){
   clearTimeout(c.timer);pending.delete(c.id);const result={type:'rainMediaReply',id:c.id,failed,...(state?{state}:{}),relayRoundTripMs:Math.max(0,Math.round(now()-c.started))}
   receipts.set(c.id,{owner:c.owner,result,at:now()});send(c.socket,result)
 }
 async function fromPhone(socket,auth,m){
   if(!await activePhone(auth))return false
   if(m.type==='rainMediaEnroll'){
     // Only the current already-paired owner can mint a one-time credential.
     enrollment={owner:auth.device,code:randomBytes(16).toString('base64url'),expires:now()+120000}
     send(socket,{type:'rainMediaEnrollment',code:enrollment.code,expires:enrollment.expires});return true
   }
   if(m.type==='rainMediaSubscribe'){
     subscribers.set(socket,auth)
     const online=!!(await activeRain(rain))
     send(socket,{type:'rainMediaAvailability',online})
     if(online&&latest?.owner===auth.device)send(socket,{type:'rainMediaState',state:latest.state,version:latest.version})
     return true
   }
   if(m.type==='rainMediaRevoke'){
     await save(null);enrollment=null;if(rain)rain.socket.close();rain=null;latest=null
     send(socket,{type:'rainMediaAvailability',online:false});return true
   }
   if(m.type!=='rainMediaCommand'||!id.test(m.id||'')||!mediaControl(m.action,m.value))return false
   for(const [key,receipt] of receipts)if(now()-receipt.at>120000)receipts.delete(key)
   const prior=receipts.get(m.id)
   if(prior){if(prior.owner===auth.device)send(socket,prior.result);return true}
   if(pending.has(m.id))return true
   subscribers.set(socket,auth)
   if(!await activeRain(rain)||rain.owner!==auth.device){send(socket,{type:'rainMediaUnavailable',id:m.id});return true}
   if(pending.size>=8){send(socket,{type:'rainMediaReply',id:m.id,failed:true});return true}
   const c={id:m.id,owner:auth.device,socket,started:now(),rain}
   c.timer=setTimeout(()=>finish(c,true),timeout);c.timer.unref?.();pending.set(c.id,c)
   send(rain.socket,{type:'rainMediaCommand',id:c.id,action:m.action,...(m.value===undefined?{}:{value:m.value})})
   return true
 }
 async function fromRain(socket,m){
   if(m.type==='rainMediaEnroll'){
     const e=enrollment
     if(!e||e.expires<=now()||!token.test(m.token||'')||typeof m.code!=='string'||!equal(e.code,m.code)||await currentOwner()!==e.owner)return false
     if(enrollment!==e)return false;enrollment=null;const credential={owner:e.owner,hash:digest(m.token)}
     await save(credential);if(rain)rain.socket.close();rain={socket,...credential,hibernateLifecycle:m.hibernateLifecycle===true};latest=null
     send(socket,{type:'rainMediaReady'});void syncHibernate().catch(()=>{})
     for(const [s,a] of subscribers)if(await activePhone(a))send(s,{type:'rainMediaAvailability',online:true})
     return true
   }
   if(m.type==='rainMediaAuth'){
     if(!token.test(m.token||''))return false
     const record=await load()
     if(!record||record.owner!==await currentOwner()||!equal(record.hash,digest(m.token)))return false
     if(rain&&rain.socket!==socket)rain.socket.close();rain={socket,...record,hibernateLifecycle:m.hibernateLifecycle===true};latest=null;send(socket,{type:'rainMediaReady'});void syncHibernate().catch(()=>{})
     for(const [s,a] of subscribers)if(await activePhone(a))send(s,{type:'rainMediaAvailability',online:true})
     return true
   }
   if(!rain||rain.socket!==socket||!await activeRain(rain))return false
   if(m.type==='rainLifecycleState'){
     if(!rain.hibernateLifecycle||!hibernateStatus||m.component!=='supertonic'||!integer(m.version,0,Number.MAX_SAFE_INTEGER)||!['unloaded','ready','pending','unavailable'].includes(m.state))return false
     await hibernateStatus(rain.owner,{version:m.version,state:m.state});return true // Stale generation ignored, not a reconnect loop.
   }
   if(m.type==='rainMediaState'){
     const state=mediaState(m.state);if(!state)return false;await publish(rain.owner,state);return true
   }
   if(m.type!=='rainMediaReply'||!id.test(m.id||''))return false
   const c=pending.get(m.id);if(!c||c.rain!==rain)return true
   const state=mediaState(m.state)
   const a=subscribers.get(c.socket)
   if(!await activePhone(a)){clearTimeout(c.timer);pending.delete(c.id);return false}
   finish(c,m.failed===true||!state,state)
   if(state)await publish(rain.owner,state)
   return true
 }
 function close(socket){
   subscribers.delete(socket)
   if(rain?.socket===socket){const r=rain;rain=null;latest=null
     for(const c of pending.values())if(c.rain===r)finish(c,true)
     for(const [s] of subscribers)send(s,{type:'rainMediaAvailability',online:false})
   }
 }
 return {fromPhone,fromRain,close,syncHibernate}
}