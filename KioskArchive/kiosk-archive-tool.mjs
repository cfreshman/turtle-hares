import {ingest} from './kiosk-ingest.mjs'
import {localEmbedding} from './kiosk-embedding.mjs'
import {openKioskArchive} from './kiosk-archive.mjs'
export const kioskArchiveDefinition={name:'kiosk_archive',description:'Archive a Kiosk-rendered original visual iteration with source, generated critique and timing, or semantically search archived critiques. Local archive only, no external inference or arbitrary files.',inputSchema:{type:'object',properties:{operation:{enum:['ingest','search']},iteration:{type:'object',description:'Authenticated kiosk spool record; exact fixed payload schema enforced by importer.'},query:{type:'string',maxLength:3000},limit:{type:'integer',minimum:1,maximum:50}},required:['operation'],additionalProperties:false}}
export async function kioskArchive(args,{authorizedKiosk=false,root}={}){
 if(args.operation==='ingest'){
  if(!authorizedKiosk)throw Error('A registered and authenticated kiosk producer is required')
  return ingest(args.iteration,root,{embed:localEmbedding})
 }
 if(args.operation==='search'){
  const v=await localEmbedding(args.query)
  const archive=await openKioskArchive(root)
  try{return {model:v.model,dimensions:384,matches:archive.similar({...v,limit:args.limit??10})}}
  finally{archive.close()}
 }
 throw Error('Unsupported archive operation')
}
