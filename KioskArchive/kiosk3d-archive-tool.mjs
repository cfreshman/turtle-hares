import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createReadStream} from 'node:fs';
import {open,unlink} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {openKiosk3DArchive,defaultKiosk3DArchive} from './kiosk3d-reader.mjs';
import {openKiosk3DSemantic} from './kiosk3d-semantic.mjs';
export const kiosk3DArchiveDefinition={name:'kiosk3d_archive',description:'Read completed, immutable Kiosk 3D archives: catalogue/search by caption or idea, exact run metadata and prompt, current displayed identity, or manifest-listed file metadata. Includes local semantic_search and explicit semantic_index of immutable archive descriptions; no external inference or arbitrary file writes.',inputSchema:{type:'object',properties:{operation:{enum:['list','read','current','file','semantic_search','semantic_index']},query:{type:'string'},limit:{type:'integer',minimum:1,maximum:50},id:{type:'string'},name:{type:'string'}},required:['operation'],additionalProperties:false}};
export async function kiosk3DArchive(args,{root=defaultKiosk3DArchive()}={}){
 const archive=openKiosk3DArchive(root);
 if(args.operation==='semantic_search')return openKiosk3DSemantic({root,archive}).search({query:args.query,limit:args.limit});
 if(args.operation==='semantic_index')return openKiosk3DSemantic({root,archive}).index({limit:args.limit});
 if(args.operation==='list')return archive.list({query:args.query||''});
 if(args.operation==='read')return archive.read(args.id);
 if(args.operation==='current')return archive.readCurrent();
 if(args.operation==='file'){const {stream,...meta}=await archive.artifact(args.id,args.name);return meta}
 throw Error('Unsupported archive operation.');
}
async function digest(path){const h=createHash('sha256');let bytes=0;for await(const chunk of createReadStream(path)){bytes+=chunk.length;h.update(chunk)}return {sha256:h.digest('hex'),bytes}}
export async function downloadKiosk3D(id,name,destination,{root=defaultKiosk3DArchive()}={}){
 const archive=openKiosk3DArchive(root),file=name==='--bundle'?await archive.download(id):await archive.artifact(id,name),target=resolve(destination);
 // Exclusive output: the operator names a destination and we never replace it.
 const handle=await open(target,'wx');
 try{
  await pipeline(file.stream(),handle.createWriteStream());
  const result=await digest(target);if(result.sha256!==file.sha256||result.bytes!==file.bytes)throw Error('Downloaded archive checksum mismatch.');
  return {path:target,sha256:result.sha256,bytes:result.bytes};
 }catch(e){await handle.close().catch(()=>{});await unlink(target).catch(()=>{});throw e}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [operation,a,b,c]=process.argv.slice(2);
 if(operation==='download'){
  if(!a||!b||!c)throw Error('Usage: download <id> <member-or---bundle> <new-output-path>');
  console.log(JSON.stringify(await downloadKiosk3D(a,b,c),null,2));
 }else{
  if(!['list','read','current','file','semantic_search','semantic_index'].includes(operation)){console.log('Usage: list [query] | read <id> | current | file <id> <name> | semantic_search <query> [limit] | semantic_index [limit] | download <id> <name-or---bundle> <new-output-path>');process.exit(0)}
  console.log(JSON.stringify(await kiosk3DArchive({operation,query:['list','semantic_search'].includes(operation)?a:undefined,limit:operation==='semantic_search'&&b!==undefined?Number(b):operation==='semantic_index'&&a!==undefined?Number(a):undefined,id:a,name:b}),null,2));
 }
}
