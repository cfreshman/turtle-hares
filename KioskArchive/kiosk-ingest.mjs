// Fixed stdin importer for authenticated kiosk submissions. No network or model calls.
import {openKioskArchive} from './kiosk-archive.mjs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const max=9*1024*1024
export async function ingest(payload, root,{embed}={}){
 if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('Invalid kiosk payload')
 const allowed=new Set(['id','runId','parentId','at','generator','reviewModel','prompt','generatedSource','notes','timingMs','iteration','imageBase64','imageSha256'])
 if(Object.keys(payload).some(k=>!allowed.has(k)))throw Error('Unexpected kiosk payload field')
 if(typeof payload.imageBase64!=='string'||payload.imageBase64.length>8*1024*1024||typeof payload.at!=='string')throw Error('Invalid kiosk frame or timestamp')
 const bytes=Buffer.from(payload.imageBase64,'base64')
 if(bytes.toString('base64')!==payload.imageBase64||createHash('sha256').update(bytes).digest('hex')!==payload.imageSha256)throw Error('Invalid kiosk frame digest')
 const archive=await openKioskArchive(root)
 try{
  const {imageBase64,imageSha256,...record}=payload
  const embedding=embed ? await embed(record.notes) : null; const out=await archive.append({...record,embedding,at:Date.parse(record.at)},bytes)
  return {id:out.id,imageSha256:out.imageSha256,recordSha:out.sha256}
 }finally{archive.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==2)throw Error('No arguments supported')
  const chunks=[];let count=0
  for await(const chunk of process.stdin){count+=chunk.length;if(count>max)throw Error('Kiosk payload too large');chunks.push(chunk)}
  console.log(JSON.stringify(await ingest(JSON.parse(Buffer.concat(chunks).toString('utf8')))))
 }catch{console.error('Kiosk ingest rejected');process.exitCode=1}
}

