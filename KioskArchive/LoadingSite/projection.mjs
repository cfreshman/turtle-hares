import {createHash} from 'node:crypto'
import {openKiosk3DArchive} from '../kiosk3d-reader.mjs'
const sha=/^[a-f0-9]{64}$/
export function makeLoadingProjection({archive=openKiosk3DArchive(),clock=Date.now}={}){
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

 return current
}
export const publicLoadingManifest=record=>record?{sha256:record.sha256,bytes:record.bytes,name:record.name,caption:record.caption}:null
