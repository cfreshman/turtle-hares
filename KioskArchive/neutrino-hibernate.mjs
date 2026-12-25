// Macbroke desired/ack files are shared only with the existing pinned archive relay.
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
export const hostStates=new Set(['pending','draining','hibernated','resuming','active','offline','error','unsupported'])
export function validMode(value){return typeof value?.enabled==='boolean'&&Number.isSafeInteger(value.version)&&value.version>=0}
export function validAck(value){return validMode(value)&&hostStates.has(value.state)}
function read(path){try{return JSON.parse(readFileSync(path,'utf8'))}catch(e){if(e?.code==='ENOENT')return null;throw e}}
function atomic(path,value){const temp=path+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600,flush:true});renameSync(temp,path)}finally{try{unlinkSync(temp)}catch(e){if(e?.code!=='ENOENT')throw e}}}
export function macbrokeModeFiles(root,clock=Date.now){
 if(!root)throw Error('Local management directory missing')
 const modeFile=join(root,'macbroke-hibernate-desired.json'),ackFile=join(root,'macbroke-hibernate-ack.json')
 const desired=()=>{const data=read(modeFile);if(data&&!validMode(data))throw Error('Invalid saved Mac mode');return data}
 function publish(value){
  if(!validMode(value))throw Error('Invalid Mac mode')
  const prior=desired()
  if(prior&&prior.version>value.version)return prior
  if(prior&&prior.version===value.version){if(prior.enabled!==value.enabled)throw Error('Conflicting Mac mode');return prior}
  mkdirSync(root,{recursive:true});const next={enabled:value.enabled,version:value.version,changedAt:clock()};atomic(modeFile,next);return next
 }
 function heartbeat(ack){
  const mode=desired()
  if(ack!==null&&ack!==undefined&&!validAck(ack))throw Error('Invalid Mac state')
  // No stale/future acknowledgment can settle the current PC desired revision.
  if(mode&&ack&&ack.version===mode.version&&ack.enabled===mode.enabled){
    const record={version:ack.version,enabled:ack.enabled,state:ack.state,observedAt:clock()}
    atomic(ackFile,record)
  }
  return {mode:mode?{enabled:mode.enabled,version:mode.version}:null}
 }
 function status(value){
  const mode=desired(),ack=read(ackFile)
  if(!mode||!validMode(value)||mode.version!==value.version||mode.enabled!==value.enabled)return {state:'pending'}
  if(validAck(ack)&&ack.version===mode.version&&ack.enabled===mode.enabled&&clock()-ack.observedAt<45000)return {state:ack.state}
  return {state:clock()-mode.changedAt>45000?'offline':'pending'}
 }
 return {publish,desired,heartbeat,status}
}
