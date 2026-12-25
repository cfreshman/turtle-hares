import {machine as thMachineConfig} from "../config/machines.mjs"
import https from 'node:https'
import {readFileSync} from 'node:fs'
import {statfs} from 'node:fs/promises'
import {X509Certificate} from 'node:crypto'
import {kioskArchive} from './kiosk-archive-tool.mjs'
import {acceptPreview} from './kiosk-preview.mjs'
const host=(thMachineConfig.pcLanAddress), port=18765, max=9*1024*1024
const get=name=>readFileSync(new URL('./archive-tls/'+name,import.meta.url))
const client=get('client.crt'),pin=new X509Certificate(client).fingerprint256
let active=false
const server=https.createServer({key:get('server.key'),cert:get('server.crt'),ca:client,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3',maxHeaderSize:4096},async (req,res)=>{
 const reply=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});res.end(JSON.stringify(body))}
 if(!req.socket.authorized||req.socket.getPeerCertificate()?.fingerprint256!==pin){reply(403,{error:'Unauthorized'});return}
 if(req.method!=='POST'||!['/kiosk_archive','/kiosk_preview'].includes(req.url)||req.headers['content-type']!=='application/json'){reply(404,{error:'Not found'});return}
 const size=Number(req.headers['content-length'])
 if(!Number.isSafeInteger(size)||size<1||size>max){reply(413,{error:'Invalid size'});return}
 if(active){reply(429,{error:'Busy; retry'});return}
 active=true
 try{
  let count=0;const chunks=[]
  for await(const chunk of req){count+=chunk.length;if(count>size||count>max)throw Error();chunks.push(chunk)}
  if(count!==size)throw Error()
  const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if(req.url==='/kiosk_preview'){reply(200,await acceptPreview(payload));return}
  if(!payload||!((payload.generator==='gemma4:latest'&&payload.reviewModel==='gemma4:latest')||(payload.generator==='loyal-puli-30b'&&['loyal-puli-30b:svg-source','svg-facts-v1'].includes(payload.reviewModel))||(payload.generator==='neutrino-2'&&['neutrino-2:svg-source','svg-facts-v1'].includes(payload.reviewModel)))||typeof payload.generatedSource!=='string'||Buffer.byteLength(payload.generatedSource,'utf8')>131072||!payload.generatedSource.startsWith('<svg')||!payload.generatedSource.endsWith('</svg>')||typeof payload.notes!=='string'||payload.notes.length>1200||!Number.isSafeInteger(payload.iteration)||payload.iteration<1)throw Error()
  const n=await statfs('E:\\')
  if(n.bavail*n.bsize<2*1024**3){reply(507,{error:'Archive storage low'});return}
  const receipt=await kioskArchive({operation:'ingest',iteration:payload},{authorizedKiosk:true})
  reply(200,receipt)
 }catch{if(!res.headersSent)reply(422,{error:'Archive record rejected or embedding unavailable'})}
 finally{active=false}
})
server.requestTimeout=20000;server.headersTimeout=10000;server.keepAliveTimeout=1000;server.maxConnections=4
server.listen(port,host,()=>console.log('Kiosk archive-only TLS listener ready'))
