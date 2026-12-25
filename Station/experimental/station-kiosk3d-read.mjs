import {createHash} from 'node:crypto'
import {openKiosk3DArchive} from '../../KioskArchive/kiosk3d-archive.mjs'

const validId=/^(first-object|run-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/
const validSha=/^[a-f0-9]{64}$/

// Preserve the archived source and actual browser display receipt. Never infer
// that "latest archive" means the TV is actually showing it.
export function makeStationKiosk3d(archive=openKiosk3DArchive()){
 let cached=null
 async function current(){
  const status=await archive.readCurrent(),state=status?.current
  if(!status?.available||!state||!validId.test(state.id||'')||!validSha.test(state.modelSha256||'')){cached=null;return null}
  if(cached?.id!==state.id||cached.sha256!==state.modelSha256){
   cached=null
   const artifact=await archive.artifact(state.id,'sculpture.glb')
   if(!artifact||artifact.sha256!==state.modelSha256||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1)return null
   const chunks=[],hash=createHash('sha256');let bytes=0
   for await(const part of artifact.stream()){bytes+=part.length;if(bytes>artifact.bytes)return null;hash.update(part);chunks.push(part)}
   if(bytes!==artifact.bytes||hash.digest('hex')!==state.modelSha256)return null
   // Verify the display identity again after reading an artifact, since it can
   // change while the transfer/manifest is being read.
   const after=await archive.readCurrent()
   if(!after?.available||after.current?.id!==state.id||after.current?.modelSha256!==state.modelSha256)return null
   cached={id:state.id,sha256:state.modelSha256,bytes,body:Buffer.concat(chunks)}
  }
  return {id:cached.id,sha256:cached.sha256,bytes:cached.bytes}
 }
 async function model(id,sha){
  const state=await current()
  return state?.id===id&&state.sha256===sha&&cached?.id===id&&cached.sha256===sha?cached.body:null
 }
 return {current,model}
}
