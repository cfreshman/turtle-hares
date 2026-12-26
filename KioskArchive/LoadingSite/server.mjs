import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {openKiosk3DArchive} from '../kiosk3d-reader.mjs'
const here=fileURLToPath(new URL('.',import.meta.url))
const sha=/^[a-f0-9]{64}$/
const mime='text/javascript; charset=utf-8'
const modelMime='model/gltf-binary'
const threeFiles=['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js']
export async function createLoadingServer({archive=openKiosk3DArchive(),threeRoot=resolve(here,'../../work/station/node_modules/three'),clock=Date.now}={}){
 const staticFiles=new Map([
  ['/',[resolve(here,'index.html'),'text/html; charset=utf-8']],
  ['/loading.css',[resolve(here,'loading.css'),'text/css; charset=utf-8']],
  ['/loading.mjs',[resolve(here,'loading.mjs'),mime]],
  ['/kiosk3d-viewer.mjs',[resolve(here,'../kiosk3d-viewer.mjs'),mime]],
  ...threeFiles.map(name=>['/three/'+name,[resolve(threeRoot,name),mime]])])
 const assets=new Map()
 for(const [url,[file,type]] of staticFiles){const body=await readFile(file);assets.set(url,{body,type})}
 const importmap=assets.get('/').body.toString().match(/<script type="importmap">([^<]+)<\/script>/)[1]
 const importHash=createHash('sha256').update(importmap).digest('base64')
 const common={'Content-Security-Policy':"default-src 'none'; script-src 'self' 'sha256-"+importHash+"'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
 let snapshot=null,checked=-Infinity,pending=null
 async function current(){
  if(pending)return pending
  if(clock()-checked<5000)return snapshot
  pending=(async()=>{
   try{
    const state=await archive.readCurrent()
    if(!state?.available)return snapshot
    const r=state.record,digest=state.current?.modelSha256
    if(!sha.test(digest||'')||r?.model?.sha256!==digest||typeof r.caption!=='string'||!r.caption.trim())return snapshot
    if(snapshot?.sha256===digest)return snapshot
    const artifact=await archive.artifact(state.current.id,'sculpture.glb')
    if(artifact.sha256!==digest||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1)return snapshot
    const chunks=[];let bytes=0;const hash=createHash('sha256')
    for await(const chunk of artifact.stream()){bytes+=chunk.length;if(bytes>artifact.bytes)return snapshot;hash.update(chunk);chunks.push(chunk)}
    if(bytes!==artifact.bytes||hash.digest('hex')!==digest)return snapshot
    const after=await archive.readCurrent()
    if(!after?.available||after.current?.modelSha256!==digest||after.current?.id!==state.current.id)return snapshot
    const name=typeof r.name==='string'?r.name.replace(/[\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim():''
    snapshot={sha256:digest,bytes,name:name||null,caption:r.caption,body:Buffer.concat(chunks)}
    return snapshot
   }catch{return snapshot}
   finally{checked=clock();pending=null}
  })()
  return pending
 }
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
    const projection=record?{sha256:record.sha256,bytes:record.bytes,name:record.name,caption:record.caption}:null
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
