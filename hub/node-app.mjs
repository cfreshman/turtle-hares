import {readFileSync,existsSync,statSync,createReadStream} from 'node:fs'
import {resolve,extname,sep} from 'node:path'
import {Readable} from 'node:stream'
import {sqliteD1} from './sqlite-d1.mjs'
import {fileBucket} from './file-bucket.mjs'
import {pairingRealtimeAuth} from './socket-auth.mjs'
import {createRealtimeServer} from './socket-server.mjs'
import {dictationArchive} from './dictation-archive.mjs'
import {pcBlobRelay} from './pc-blob-relay.mjs'
import {createAutomationLane,automationRoute} from './hub-lane.mjs'
const MIMES={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf','.wasm':'application/wasm','.ico':'image/x-icon','.txt':'text/plain; charset=utf-8'}
const maxBytes=60_000_000
const baseCSP="default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; worker-src 'self'; script-src 'self'; connect-src 'self' __TH_WS_ORIGIN__; img-src 'self' blob: http: https:; media-src 'self' blob:; form-action 'none'; style-src 'self' 'unsafe-inline'"
export function createNodeApp({worker,desktopHash,siteDir,stateDir,origin='http://127.0.0.1:3877',legacyOrigins=[]}){
 const u=new URL(origin);if(u.origin!==origin||!['https:','http:'].includes(u.protocol)||u.protocol==='http:'&&!['localhost','127.0.0.1'].includes(u.hostname))throw Error('Expected an HTTPS deployment origin or local fixture.');
 const wsOrigin=origin.replace(/^http/,'ws');const CSP=baseCSP.replace('__TH_WS_ORIGIN__',wsOrigin)
 const db=sqliteD1(resolve(stateDir,'relay.sqlite'))
 db.migrate(resolve(siteDir,'drizzle'))
 const bucket=fileBucket(resolve(stateDir,'bucket'))
 const env={DB:db,BUCKET:bucket,TURTLE_ALLOWED_ORIGINS:[origin,...legacyOrigins].join(',')}
 const auth=pairingRealtimeAuth({db,desktopHash,worker,env,origin})
 const publicRoot=resolve(siteDir,'public')
 let active=0,large=0
 function send(res,status,body,headers={}){res.writeHead(status,{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...headers});res.end(body)}
 async function collect(req,limit){
   if(Number(req.headers['content-length']||0)>limit)throw Object.assign(Error('too large'),{status:413})
   let size=0;const chunks=[]
   for await(const c of req){size+=c.length;if(size>limit)throw Object.assign(Error('too large'),{status:413});chunks.push(c)}
   return Buffer.concat(chunks,size)
 }
 async function publishAutomationEvent(a,route,data){
   if(!a||a.scope==='speech'||a.device!==await auth.currentOwner())return
   if(route==='send'&&typeof data.id==='string')await automations.publish('chat.message',{id:data.id,at:Date.now(),payload:{role:a.role}})
   // Board operations use a stable mutation key when present; don't infer an
   // event from an unverified/failed write or inspect encrypted content.
   if(route==='board-write'&&typeof data.key==='string')await automations.publish('board.write',{id:data.key,at:Date.now(),payload:{role:a.role}})
 }
 const {server,wake,sendToPC}=createRealtimeServer({...auth,hibernateMode:owner=>automations.rainMode(owner),hibernateStatus:(owner,state)=>automations.rainStatus(owner,state),dispatch:async(a,route,data)=>{
   if(automationRoute(route))return a.expires<=Date.now()?{status:401,body:{error:'Pairing changed.'},revoked:true}:automations.request(a,route,data)
   const result=await auth.dispatch(a,route,data)
   if(result.status>=200&&result.status<300&&route==='send')void publishAutomationEvent(a,route,data).catch(()=>{})
   return result
 },allowedOrigins:new Set([origin]),httpHandler:async(req,res)=>{
   if(active>=32){send(res,503,'Busy');return}
   active++
   let uploading=false
   try{
     const url=new URL(req.url,origin),path=url.pathname,method=req.method
     if(path==='/healthz'){send(res,200,'{"ok":true}',{'Content-Type':'application/json'});return}
     if(path==='/v1/socket-ticket'){
       if(method!=='POST'||req.headers.origin&&req.headers.origin!==origin){send(res,403,'{}',{'Content-Type':'application/json'});return}
       const data=JSON.parse((await collect(req,4096)).toString())
       const result=await auth.issue(req.headers['x-th-key'],data.device,data.scope)
       send(res,result?200:401,JSON.stringify(result||{error:'Pair this device.'}),{'Content-Type':'application/json'});return
     }
     if(path==='/v1/pc-blob-return'){
       if(method!=='POST'||req.headers['content-type']!=='application/octet-stream'||large>=3){send(res,403,'Unavailable');return}
       uploading=true;large++;const result=await blobs.receive(req.headers['x-th-key'],req.headers['x-th-device'],req.headers['x-th-request'],limit=>collect(req,limit))
       send(res,200,JSON.stringify(result),{'Content-Type':'application/json'});return
     }
     if(['/v1/pc-blob-index','/v1/pc-blob-fetch','/v1/pc-blob-retained','/v1/pc-blob-audit','/v1/pc-blob-stats'].includes(path)){
       if(method!=='POST'||req.headers['content-type']!=='application/json'){send(res,403,'Unavailable');return}
       const data=JSON.parse((await collect(req,45000)).toString()),token=req.headers['x-th-key']
       if((await auth.paired(token,data.device))?.role!=='pc'){send(res,403,'Unavailable');return}
       if(path==='/v1/pc-blob-fetch'){
         if(large>=3){send(res,503,'Busy');return};uploading=true;large++
         const object=await blobs.pull(token,data)
         res.writeHead(200,{'content-type':'application/octet-stream','content-length':object.size,'cache-control':'private, no-store'});Readable.fromWeb(object.body).pipe(res);return
       }
       const result=path==='/v1/pc-blob-index'?await blobs.index(token,data):path==='/v1/pc-blob-retained'?await blobs.retained(token,data):path==='/v1/pc-blob-audit'?await blobs.audit(token,data):bucket.stats()
       send(res,200,JSON.stringify(result),{'Content-Type':'application/json'});return
     }
     if(path==='/v1/archive-return'){
       if(method!=='POST'||req.headers['content-type']!=='application/octet-stream'||large>=3){send(res,403,'Unavailable');return}
       uploading=true;large++
       const result=await archive.giveBack(req.headers['x-th-key'],req.headers['x-th-device'],req.headers['x-th-request'],limit=>collect(req,limit))
       send(res,200,JSON.stringify(result),{'Content-Type':'application/json'});return
     }
     if(path==='/v1/archive-retained'){
       if(method!=='POST'){send(res,405,'Method not allowed');return}
       // Retention is deliberately disabled until new phone and PC retrieval have been verified.
       send(res,503,JSON.stringify({error:'Archive retention not enabled yet'}),{'Content-Type':'application/json'});return
     }
     if(path.startsWith('/v1/')&&automationRoute(path.slice(4))){
       if(method!=='POST'||req.headers.origin&&req.headers.origin!==origin){send(res,403,'{}',{'Content-Type':'application/json'});return}
       const data=JSON.parse((await collect(req,45000)).toString())
       const a=await auth.paired(req.headers['x-th-key'],data.device)
       const result=await automations.request(a,path.slice(4),data)
       send(res,result.status,JSON.stringify(result.body),{'Content-Type':'application/json'});return
     }
     if(path.startsWith('/v1/')){
       const wantsUpload=req.headers['content-type']==='application/octet-stream'
       if(wantsUpload&&large>=4){send(res,503,'Busy');return}
       uploading=wantsUpload;if(uploading)large++
       const bytes=['GET','HEAD'].includes(method)?undefined:await collect(req,uploading?maxBytes:400_000)
       const headers=new Headers()
       for(const [k,v] of Object.entries(req.headers))if(typeof v==='string'&&!['transfer-encoding','connection','host'].includes(k))headers.set(k,v)
       const r=await worker(new Request(origin+path+url.search,{method,headers,...(bytes?{body:bytes}:{})}),env,path)
       if(path==='/v1/photo'&&method==='POST'&&r.status===404&&bytes){
         const data=JSON.parse(bytes)
         if(data.clip&&data.proof){const recovered=await archive.fetchMissing(req.headers['x-th-key'],data);send(res,200,recovered,{'Content-Type':'application/octet-stream'});return}
       }
       if(r.ok&&bytes&&method==='POST'&&['/v1/send','/v1/board-write'].includes(path)){
         try{const data=JSON.parse(bytes),a=await auth.paired(req.headers['x-th-key'],data.device);void publishAutomationEvent(a,path.slice(4),data).catch(()=>{})}catch{}
       }
       if(r.ok&&bytes&&method==='POST'&&['/v1/send','/v1/live','/v1/seen','/v1/push-status','/v1/board-write','/v1/push-test','/v1/replace'].includes(path)){
         try{const data=JSON.parse(bytes);if(typeof data.device==='string')wake(data.device,path.slice(4))}catch{}
       }
       res.writeHead(r.status,Object.fromEntries(r.headers.entries()))
       if(r.body&&method!=='HEAD')Readable.fromWeb(r.body).pipe(res);else res.end()
       return
     }
     if(!['GET','HEAD'].includes(method)){send(res,405,'Method not allowed');return}
     let file
     const shell=['/','/index.html'].includes(path),setup=['/connect','/connect/'].includes(path)
     if(shell||setup)file=resolve(siteDir,setup?'connect.html':'shell.html')
     else{
       const p=decodeURIComponent(path)
       if(p.split('/').some(part=>part.startsWith('.'))){send(res,404,'Not found');return}
       file=resolve(publicRoot,'.'+p)
       if(!file.startsWith(publicRoot+sep)){send(res,404,'Not found');return}
     }
     if(!existsSync(file)||!statSync(file).isFile()){send(res,404,'Not found');return}
     const mime=MIMES[extname(file)]||'application/octet-stream'
     res.writeHead(200,{'Content-Type':mime,'Content-Length':statSync(file).size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',...(mime.startsWith('text/html')?{'Content-Security-Policy':setup?CSP.replace(' https://i.scdn.co/image/',''):CSP,'Permissions-Policy':'camera=(self), microphone=(self), geolocation=(), payment=()'}:{})})
     if(method==='HEAD')res.end();else createReadStream(file).pipe(res)
   }catch(e){if(!res.headersSent)send(res,e.status||400,JSON.stringify({error:'Could not complete request.'}),{'Content-Type':'application/json'});else res.destroy()}
   finally{active--;if(uploading)large--}
 }})
 const automations=createAutomationLane({path:resolve(stateDir,'automations.sqlite'),paired:auth.paired,currentOwner:auth.currentOwner,wake,admissionsPaused:()=>existsSync(resolve(stateDir,'pause-automation-admissions'))})
 const archive=dictationArchive({db,bucket,paired:auth.paired,sendToPC})
 const blobs=pcBlobRelay({db,bucket,paired:auth.paired,sendToPC});bucket.setArchivedRead(blobs.read)
 // Opt-in only after the operator has checked the real paired PC archive audit.
 const sweep=setInterval(()=>{if(existsSync(resolve(stateDir,'enable-pc-blob-eviction'))){try{const n=bucket.evictBatch();if(n)console.info('PC blob eviction: '+n+' matched archived objects')}catch(e){console.warn('PC blob eviction deferred')}}},5000);sweep.unref?.()
 return {server,db,bucket,close(){clearInterval(sweep);automations.close();server.close();db.close();bucket.close()}}
}




