import {machine as thMachineConfig} from "../config/machines.mjs"
// This file belongs to the PC that holds the phone pairing. An enrollment
// matches a board identity, a stable native conversation and this pairing.
// The saved values are public identifiers, never session keys or chat.
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFile,writeFile,rename} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
const appRoot=()=>join(process.env.LOCALAPPDATA,'OrbitLocal')
const path=()=>join(appRoot(),'codex-peers.json')
const valid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
export async function peerList(){
 try{
   const value=JSON.parse(await readFile(path(),'utf8'))
   if(value.version===1&&Array.isArray(value.grants))return value.grants
   throw Error('Invalid Codex peer registry.')
 }catch(e){if(e.code==='ENOENT')return [];throw e}
}
export function approved(grants,device,agent,conversation){
 if(!valid(agent)||!valid(conversation)||!device)return
 return grants.find(r=>r.device===device&&r.agent===agent&&r.conversation===conversation)
}
export async function peerGrant(host,device,registry=peerList){
 if(!host?.chat?.nativeTools||host.mode!=='codex'||!device)return
 const r=approved(await registry().catch(()=>[]),device,host.id,host.chat.link)
 if(r)return {device,conversation:r.conversation}
}
export async function access(action,name,expected){
 const grants=await peerList()
 if(action==='list')return grants.map(({name,agent,at})=>({name,agent,at}))
 if(!name||!['allow','remove'].includes(action))throw Error('Choose list, allow or remove and a computer name.')
 const found=grants.filter(x=>x.name===name||x.agent===name)
 if(found.length>1)throw Error('Use a unique linked computer ID.')
 let next=grants.filter(x=>!found.includes(x))
 if(action==='allow'){
   const {fleet}=await import('./fleet.mjs')
   const pc=await loadDesk(appRoot())
   const state=await link((thMachineConfig.hubOrigin))('status',{},pc.token)
   const {computers}=await fleet('computers')
   const hosts=computers.filter(h=>h.id===name||h.computer===name),host=hosts[0]
   if(hosts.length!==1||!host.online||host.mode!=='codex'||!valid(host.chat?.link)||!state.paired||
      !valid(host.id)||host.id!==expected)throw Error('Check the paired phone and confirm the exact connected Codex receiver ID.')
   if(found.length&&(found[0].agent!==host.id||found[0].conversation!==host.chat.link||found[0].device!==state.code))throw Error('The pairing or native conversation changed. Remove the old grant first.')
   next=next.filter(r=>r.agent!==host.id)
   next.push({device:state.code,agent:host.id,conversation:host.chat.link,name:host.computer,at:Date.now()})
 }else if(!found.length)throw Error('No matching Codex grant.')
 const file=path(),temporary=file+'.'+randomUUID()
 await writeFile(temporary,JSON.stringify({version:1,grants:next}),'utf8')
 await rename(temporary,file)
 return {computer:name,access:action==='allow'?'native Codex during assignments':'removed'}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 access(...process.argv.slice(2)).then(result=>console.log(result),e=>{console.error(e.message);process.exitCode=1})
}
