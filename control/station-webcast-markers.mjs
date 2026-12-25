// Strict local Station owner UI: public metadata only, typed existing Rain media path.
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {playMusicSource} from './music-control.mjs'
const endpoint='https://webcast.social/api/streams',origin='http://127.0.0.1:18773',host='127.0.0.1:18773'
const handle=v=>typeof v==='string'&&/^[a-z0-9_]{1,15}$/.test(v)
export function publicMarkers(payload){
 if(!Array.isArray(payload?.streams))throw Error('Public station list unavailable')
 const found=new Map()
 for(const row of payload.streams){
  const id=row?.roomId,c=row?.coordinates
  if(!handle(id)||row.hostPresent!==true||!c||c.lat==null||c.lon==null||!['geo','timezone','fallback'].includes(c.source))continue
  const lat=Number(c.lat),lon=Number(c.lon),hue=Number(row.state?.stationHue??row.stationHue)
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)continue
  found.set(id,{id,lat,lon,hue:Number.isFinite(hue)?((Math.round(hue)%360)+360)%360:120,playable:row.registered===true})
 }
 return [...found.values()]
}
const mediaState=s=>({source:s?.source==='webcast'?'webcast':'spotify',stationId:handle(s?.stationId)?s.stationId:null,state:['playing','loading','paused','stopped'].includes(s?.state)?s.state:'stopped'})
const exactHeader=(req,key,value)=>req.headers[key]===value
export function createStationWebcastMarkers({fetchStreams=()=>fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)}).then(async r=>{if(!r.ok)throw Error('Station list unavailable');return r.json()}),control,awake=async()=>true,now=Date.now}){
 const token=randomBytes(24).toString('hex');let cache=null,inFlight=null,mutating=false
 async function list(force=false){
   if(!force&&cache&&now()-cache.at<15000)return cache.markers
   if(inFlight)return inFlight
   inFlight=(async()=>{const markers=publicMarkers(await fetchStreams());cache={at:now(),markers};return markers})()
   try{return await inFlight}finally{inFlight=null}
 }
 const json=(res,status,value)=>{const body=JSON.stringify(value);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(body),'X-Content-Type-Options':'nosniff'});res.end(body)}
 const validToken=value=>typeof value==='string'&&/^[a-f0-9]{48}$/.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(token))
 async function handler(req,res){
  const path=req.url
  if(!['/api/webcast-markers','/api/webcast-marker-toggle'].includes(path))return false
  if(!exactHeader(req,'host',host)){json(res,403,{error:'Local Station only'});return true}
  if(path==='/api/webcast-markers'){
   if(req.method!=='GET'){json(res,405,{error:'Method not allowed'});return true}
   try{json(res,200,{markers:await list(),token})}catch{json(res,503,{error:'Webcast station list unavailable'})}return true
  }
  if(req.method!=='POST'||!exactHeader(req,'origin',origin)||!exactHeader(req,'sec-fetch-site','same-origin')||!exactHeader(req,'content-type','application/json')||!validToken(req.headers['x-station-marker'])){json(res,403,{error:'Station request not authorized'});return true}
  if(mutating){json(res,409,{error:'A station action is pending'});return true}
  mutating=true
  try{
   let raw='';for await(const c of req){raw+=c.toString();if(Buffer.byteLength(raw)>512){json(res,413,{error:'Request too large'});return true}}
   let payload;try{payload=JSON.parse(raw)}catch{json(res,400,{error:'Invalid request'});return true}
   if(!payload||typeof payload!=='object'||Object.keys(payload).length!==1||!handle(payload.station)){json(res,400,{error:'Invalid station'});return true}
   if(!await awake()){json(res,409,{error:'Station is hibernating'});return true}
   const station=payload.station,markers=await list(true)
   if(!markers.some(m=>m.id===station&&m.playable)){json(res,409,{error:'Station no longer available'});return true}
   const withinScope=()=>!res.destroyed&&!res.writableEnded;const guardedControl=async(action,value)=>{if(!withinScope()||!await awake())throw Error('Station request closed');return control(action,value)}
   const current=await guardedControl('status')
   if(!await awake()||!withinScope()){json(res,409,{error:'Station request closed'});return true}
   let result
   if(current.source==='webcast'&&current.stationId===station&&current.state==='playing'){
     result=await guardedControl('pause')
     if(result?.source!=='webcast'||result.stationId!==station||!['paused','stopped'].includes(result.state))throw Error('Pause not confirmed')
   }else result=await playMusicSource(guardedControl,'webcast',station,{active:withinScope})
   json(res,200,{media:mediaState(result)})
  }catch{if(!res.headersSent)json(res,503,{error:'Playback not confirmed'});else res.end()}finally{mutating=false}
  return true
 }
 return {handler}
}
