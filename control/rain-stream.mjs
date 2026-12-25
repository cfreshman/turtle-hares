import {machine as thMachineConfig} from "../config/machines.mjs"
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
const args=['-T','-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),'-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2',(thMachineConfig.mediaPiSshTarget),("python3 "+thMachineConfig.unixOwnerHome+"/rain-media/media_daemon.py stream")]
const sourceSelection=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>['source','station'].includes(k))&&((v.source==='spotify'&&v.station===undefined)||(v.source==='webcast'&&typeof v.station==='string'&&/^[a-z0-9_]{1,40}$/.test(v.station)))
const valid=(a,v)=>a==='sourceSelect'?sourceSelection(v):a==='stations'?v===undefined:a==='status'||['play','pause','next','previous'].includes(a)?v===undefined:a==='repeat'?['None','Playlist','Track'].includes(v):a==='shuffle'?typeof v==='boolean':['volume','seek'].includes(a)&&Number.isInteger(v)&&v>=0&&v<=(a==='volume'?100:86400000)
export function createRainStream({launch=()=>spawn('ssh',args,{stdio:['pipe','pipe','ignore'],windowsHide:true}),timeout=5000}={}){
 let process=null,lines=null
 const pending=new Map()
 const reset=(child,error)=>{
   if(process!==child)return
   const old=lines;process=null;lines=null;old?.close()
   for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(error)}
   pending.clear();if(!child.killed)child.kill()
 }
 function start(){
   if(process)return process
   const child=launch();process=child
   lines=createInterface({input:child.stdout,crlfDelay:Infinity})
   child.on('error',()=>reset(child,Error('Rain connection failed')))
   child.on('exit',()=>reset(child,Error('Rain disconnected')))
   child.stdin.on('error',()=>reset(child,Error('Rain input closed')))
   lines.on('line',line=>{
     if(line.length>12000){reset(child,Error('Rain response too large'));return}
     let response;try{response=JSON.parse(line)}catch{reset(child,Error('Invalid Rain response'));return}
     const entry=pending.get(response.id)
     if(!entry)return
     pending.delete(response.id);clearTimeout(entry.timer)
     if(response.error||!response.state)entry.reject(Error('Rain control failed'))
     else entry.resolve(response.state)
   })
   return child
 }
 async function request(action='status',value){
   if(!valid(action,value))throw Error('Unsupported Rain control')
   if(pending.size>=8)throw Error('Rain busy')
   const child=start(),id=randomUUID()
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reset(child,Error('Rain did not acknowledge operation')),timeout);timer.unref?.()
     pending.set(id,{resolve,reject,timer})
     child.stdin.write(JSON.stringify({id,action,value})+'\n',error=>{if(error)reset(child,Error('Rain write failed'))})
   })
 }
 // Do not retry a mutating request after a disconnect: the action might have succeeded.
 return {request,close:()=>{if(process)reset(process,Error('Rain connection closed'))}}
}

