import {machine as thMachineConfig} from "../config/machines.mjs"
// One-time transfer for a previously full-access v75 installation.
// A newer receiver handles its own signed updates at task boundaries.
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {signingKey} from '../messages/release-signing.mjs'
import {checkRelease} from '../messages/receiver-updates.mjs'
import {fleet} from './fleet.mjs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

async function published(){
 const base=(thMachineConfig.hubOrigin+"/")
 const get=async path=>{
   const res=await fetch(base+path,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(18000)})
   if(!res.ok)throw Error('Receiver source unavailable.')
   return Buffer.from(await res.arrayBuffer())
 }
 const [manifest,script,local]=await Promise.all([get('receiver.json'),get('turtle-hares-worker.mjs'),readFile(new URL('../messages/site/public/receiver.json',import.meta.url))])
 if(!local.equals(manifest))throw Error('The published manifest differs from the reviewed checkout.')
 return checkRelease(JSON.parse(manifest),signingKey().publicKey,script)
}
export async function transfer(computer,order,expectedChat){
 const [desk,manifest]=await Promise.all([loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal')),published()])
 const call=link((thMachineConfig.hubOrigin))
 const config={pc:desk,desk:(name,data)=>call(name,data,desk.token)}
 const [roster,result]=await Promise.all([fleet('computers',{},config),fleet('computer_result',{id:order},config)])
 const matches=roster.computers.filter(h=>h.computer===computer)
 if(matches.length!==1)throw Error('Expected a unique paired computer.')
 const host=matches[0]
 if(!host.online||host.running||host.mode!=='codex'||host.version||host.chat?.access!=='full'||host.chat?.link!==expectedChat)throw Error('Expected the same idle, live, previously approved full-access worker.')
 if(result.status!=='review'||result.agent!==host.id||result.worker?.chat?.link!==expectedChat)throw Error('The staging task has not returned from the selected computer.')
 if(host.stagedDigest!==manifest.sha256||!host.stagedAt||Date.now()-host.stagedAt>15000)throw Error('The expected signed receiver has not reported readiness.')
 const ready=await config.desk('board-station-adopt',{agent:host.id,digest:manifest.sha256})
 if(!ready.ok)throw Error('The transfer was not accepted.')
 return {computer,accepted:true,version:manifest.version}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [computer,order,chat]=process.argv.slice(2)
 try{console.log(JSON.stringify(await transfer(computer,order,chat)))}
 catch(error){console.error(error.message);process.exitCode=1}
}

