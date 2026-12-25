import {machine as thMachineConfig} from '../config/machines.mjs'
import {connect,checkServerIdentity} from 'node:tls'
import {createHash,X509Certificate,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {macbrokeModeFiles,validAck,validMode} from '../KioskArchive/neutrino-hibernate.mjs'
const defaults=()=>join(process.env.LOCALAPPDATA,'OrbitLocal')
const hostRecord=(id,label,state,detail)=>({id,label,state,...(detail?{detail}:{})})

/** Fixed one-message management channel, using the existing Macold decoder peer pin. */
export function macoldHibernate(mode,{root=defaults(),signal}={}){
 if(!validMode(mode))return Promise.reject(Error('Invalid Mac mode'))
 const dir=join(root,'macold-decoder-tls'),cert=readFileSync(join(dir,'pc-cert.pem')),key=readFileSync(join(dir,'pc-key.pem')),ca=readFileSync(join(dir,'macold-cert.pem'))
 const hash=raw=>createHash('sha256').update(raw).digest(),pin=hash(new X509Certificate(ca).raw)
 const hostname=thMachineConfig.speechMacHostname,host=thMachineConfig.speechMacAddress,localAddress=thMachineConfig.pcLanAddress
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return}
  const sock=connect({host,port:20164,localAddress,servername:hostname,minVersion:'TLSv1.3',ca,cert,key,rejectUnauthorized:true,
    checkServerIdentity:(name,peer)=>{const error=checkServerIdentity(name,peer);if(error)return error;return peer.raw&&timingSafeEqual(hash(peer.raw),pin)?undefined:Error('Macold identity mismatch')}})
  let closed=false,buffer=''
  const done=(error,value)=>{if(closed)return;closed=true;signal?.removeEventListener('abort',abort);sock.destroy();error?reject(error):resolve(value)}
  const abort=()=>done(Error('Mode changed'))
  signal?.addEventListener('abort',abort,{once:true})
  sock.setTimeout(15000,()=>done(Error('Macold management unavailable')))
  sock.once('error',done);sock.once('close',()=>done(Error('Macold management closed')))
  sock.once('secureConnect',()=>sock.write(JSON.stringify({enabled:mode.enabled,version:mode.version})+'\n'))
  sock.on('data',chunk=>{buffer+=chunk.toString('utf8');if(buffer.length>2048){done(Error('Invalid Macold receipt'));return}
   const nl=buffer.indexOf('\n');if(nl<0)return
   try{const v=JSON.parse(buffer.slice(0,nl));if(!validAck(v))throw Error('Invalid Macold receipt');done(null,v)}catch(e){done(e)}
  })
 })
}

/** Call only after the PC's local speech/model work has drained. */
export async function reconcileMacHosts(mode,{root=defaults(),clock=Date.now,macold=macoldHibernate}={}){
 if(!validMode(mode))throw Error('Invalid Mac mode')
 const current=()=>!mode.signal?.aborted&&(typeof mode.stillCurrent!=='function'||mode.stillCurrent())
 if(!current())return [hostRecord('macbroke','Macbroke','pending'),hostRecord('macold','Macold','pending')]
 const files=macbrokeModeFiles(root,clock)
 let bro
 try{files.publish(mode);bro=hostRecord('macbroke','Macbroke',files.status(mode).state)}
 catch{bro=hostRecord('macbroke','Macbroke','error','Management state unavailable')}
 let old
 try{
  const receipt=await macold(mode,{root,signal:mode.signal})
  old=validAck(receipt)&&receipt.version===mode.version&&receipt.enabled===mode.enabled&&current()?hostRecord('macold','Macold',receipt.state):hostRecord('macold','Macold','pending')
 }catch{old=hostRecord('macold','Macold',current()?'offline':'pending','Management link unavailable')}
 return [bro,old]
}
