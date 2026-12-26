import http from 'node:http'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {makeLoadingProjection,publicLoadingManifest} from './projection.mjs'
import {loadingAssets} from './assets.mjs'
const here=fileURLToPath(new URL('.',import.meta.url))
const modelMime='model/gltf-binary'
export async function createLoadingServer({archive,threeRoot,clock=Date.now}={}){
 const assets=await loadingAssets(threeRoot)
 const importmap=assets.get('/').body.toString().match(/<script type="importmap">([^<]+)<\/script>/)[1]
 const importHash=createHash('sha256').update(importmap).digest('base64')
 const common={'Content-Security-Policy':"default-src 'none'; script-src 'self' 'sha256-"+importHash+"'; style-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
 const current=makeLoadingProjection({archive,clock})
 function reply(res,status,body,type,head=false,cache='no-store'){
  res.writeHead(status,{...common,'Content-Type':type,'Content-Length':Buffer.byteLength(body),'Cache-Control':cache})
  res.end(head?undefined:body)
 }
 return http.createServer(async(req,res)=>{
  const head=req.method==='HEAD'
  try{
   if(!head&&req.method!=='GET'){res.setHeader('Allow','GET, HEAD');return reply(res,405,'Method not allowed','text/plain')}
   const path=req.url.split('?')[0]
   const asset=assets.get(path)
   if(asset)return reply(res,200,asset.body,asset.type,head,'public, max-age=300')
   if(path==='/current.json'){
    const record=await current()
    const projection=publicLoadingManifest(record)
    return reply(res,200,JSON.stringify(projection),'application/json; charset=utf-8',head)
   }
   const match=/^\/model\/([a-f0-9]{64})\.glb$/.exec(path)
   if(match){
    const record=await current()
    if(record?.sha256===match[1])return reply(res,200,record.body,modelMime,head,'public, max-age=31536000, immutable')
   }
   return reply(res,404,'Not found','text/plain; charset=utf-8',head)
  }catch{if(!res.headersSent)reply(res,503,'Unavailable','text/plain; charset=utf-8',head);else res.end()}
 })
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const server=await createLoadingServer()
 server.listen(18785,'127.0.0.1',()=>console.log('Loading site listening on 127.0.0.1:18785'))
}
