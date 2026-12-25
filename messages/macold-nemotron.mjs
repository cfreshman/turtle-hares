import {machine as thMachineConfig} from "../config/machines.mjs"
import {EventEmitter} from 'node:events'
import {connect,checkServerIdentity} from 'node:tls'
import {createHash,X509Certificate,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pcNemotron,nemotron} from './pc-nemotron.mjs'

// The dedicated device, port and local source address were owner-verified.
// Only pinned mutual TLS; no SSH, remote commands, fallback network destinations, or public route.
const hostname=(thMachineConfig.speechMacHostname),host=(thMachineConfig.speechMacAddress),localAddress=(thMachineConfig.pcLanAddress),port=20163
export function launchMacold(root){
 const dir=join(root,'macold-decoder-tls')
 const cert=readFileSync(join(dir,'pc-cert.pem')),key=readFileSync(join(dir,'pc-key.pem'))
 const ca=readFileSync(join(dir,'macold-cert.pem'))
 const hash=raw=>createHash('sha256').update(raw).digest()
 const pinned=hash(new X509Certificate(ca).raw)
 const socket=connect({host,port,localAddress,servername:hostname,minVersion:'TLSv1.3',ca,cert,key,
  rejectUnauthorized:true,checkServerIdentity:(name,peer)=>{
   const error=checkServerIdentity(name,peer);if(error)return error
   if(!peer.raw||!timingSafeEqual(hash(peer.raw),pinned))return Error('Macold decoder identity mismatch.')
  }})
 const child=new EventEmitter()
 child.stdin=socket;child.stdout=socket;child.killed=false
 child.kill=()=>{child.killed=true;socket.destroy();return true}
 socket.setTimeout(5000,()=>socket.destroy(Error('Macold decoder connect timeout.')))
 socket.once('secureConnect',()=>{socket.setTimeout(0);socket.setNoDelay(true)})
 socket.once('close',()=>child.emit('exit'))
 return child
}
export function configuredPhoneDecoder(root,{read=readFileSync,launch=()=>launchMacold(root)}={}){
 let selected=false
 if(process.platform==='win32'){
  try{selected=read(join(root,'phone-decoder.txt'),'utf8').trim()==='macold'}catch{}
 }
 return selected?{computer:'macold',service:pcNemotron({launch,idleMs:86400000})}:{computer:'pc',service:nemotron}
}
