import {createHash,randomBytes,timingSafeEqual} from 'node:crypto'
const b64=/^[\w-]{43}$/
const digest=token=>createHash('sha256').update(token).digest('base64url')
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const ticketLife=30_000,sessionLife=600_000
export function pairingRealtimeAuth({db,desktopHash,worker,env,origin='http://127.0.0.1:3877',now=Date.now}){
 if(!b64.test(desktopHash))throw Error('Desktop hash missing')
 const tickets=new Map()
 async function paired(token,device){
   if(typeof token!=='string'||!b64.test(token)||typeof device!=='string')return null
   const peer=await db.prepare('SELECT code, hash FROM peer WHERE id=1').first()
   if(!peer||peer.code!==device)return null
   const h=digest(token),role=eq(h,desktopHash)?'pc':eq(h,peer.hash)?'phone':null
   return role?{device,role,token}:null
 }
 async function issue(token,device,scope="general"){
   const auth=await paired(token,device)
   if(!auth||!["general","speech"].includes(scope)||scope==="speech"&&auth.role!=="pc")return null
   for(const [ticket,value] of tickets)if(value.ticketExpires<=now())tickets.delete(ticket)
   if(tickets.size>=128)return null
   const ticket=randomBytes(32).toString('base64url')
   tickets.set(ticket,{auth:{...auth,scope},ticketExpires:now()+ticketLife})
   return {ticket,expires:now()+ticketLife}
 }
 async function authorize(ticket){
   const stored=tickets.get(ticket);tickets.delete(ticket)
   if(!stored||stored.ticketExpires<=now())return null
   const auth=await paired(stored.auth.token,stored.auth.device)
   return auth&&{...auth,scope:stored.auth.scope,expires:now()+sessionLife}
 }
 async function dispatch(auth,route,data){
   const active=await paired(auth.token,auth.device)
   if(!active||active.role!==auth.role||auth.expires<=now())return {status:401,body:{error:'Pairing changed.'},revoked:true}
   if(auth.scope==="speech"&&(auth.role!=="pc"||route!=="live"||data?.micLane!==true||data?.mediaLane===true))return {status:403,body:{error:"Speech scope only."}}
   const path='/v1/'+route
   const response=await worker(new Request(origin+path,{method:'POST',headers:{'content-type':'application/json','x-th-key':auth.token,origin},body:JSON.stringify({...data,device:auth.device})}),env,path)
   const body=await response.json()
   let mediaPacket,micPacket
   // The ordinary live route has already authenticated, validated and written
   // the sealed event. Only push the exact committed row, never supplied bytes.
   if(response.ok&&route==='live'&&(data.mediaLane===true)!==(data.micLane===true)&&typeof data.id==='string'){
     try{
       const row=await db.prepare('SELECT id,seq,device,sender AS "from",iv,box,at FROM live WHERE id=? AND device=? AND sender=?').bind(data.id,auth.device,auth.role).first()
       if(row&&row.iv===data.iv&&row.box===data.box&&Number.isSafeInteger(row.seq)&&row.at>now()-30000){if(data.micLane===true)micPacket=row;else mediaPacket=row}
     }catch{} // A failed push lookup must not turn an already-committed write into a failure.
   }
   return {status:response.status,body,...(mediaPacket?{mediaPacket}:{}),...(micPacket?{micPacket}:{})}
 }
 async function currentOwner(){return (await db.prepare('SELECT code FROM peer WHERE id=1').first())?.code??null}
 async function registry(){
   await db.prepare('CREATE TABLE IF NOT EXISTS rain_media_device (id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,hash TEXT NOT NULL)').run()
 }
 async function loadRain(){await registry();return db.prepare('SELECT owner,hash FROM rain_media_device WHERE id=1').first()}
 async function saveRain(record){await registry();if(!record)return db.prepare('DELETE FROM rain_media_device WHERE id=1').run();return db.prepare('INSERT INTO rain_media_device(id,owner,hash) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,hash=excluded.hash').bind(record.owner,record.hash).run()}
 return {issue,authorize,dispatch,paired,currentOwner,loadRain,saveRain}
}
