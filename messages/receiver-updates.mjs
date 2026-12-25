import {machine as thMachineConfig} from "../config/machines.mjs"
// Only the active foreground receiver participates. No scheduled services,
// data-dependent filenames, downloaded shell commands or login hooks.
import {createHash,createPublicKey,verify,randomUUID} from 'node:crypto'
import {readFile,writeFile,lstat,rename,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fork,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
const origin=(thMachineConfig.hubOrigin+"/")
const product='turtle-hares-receiver'
const hex=/^[a-f0-9]{64}$/
const max=1500000
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const validVersion=v=>typeof v==='string'&&/^\d{4}\.\d\d\.\d\d\.\d{1,8}$/.test(v)
const sequence=v=>Number(v.split('.').at(-1))
export const canonical=m=>Buffer.from([product,m.version,m.sha256,String(m.size)].join('\n'))
export function checkRelease(m,trust,bytes){
 if(m?.product!==product||!validVersion(m.version)||!hex.test(m.sha256)||!Number.isSafeInteger(m.size)||m.size<1000||m.size>max||typeof m.signature!=='string')throw Error('Invalid receiver manifest.')
 const key=createPublicKey({format:'der',type:'spki',key:Buffer.from(trust,'base64url')})
 if(!verify(null,canonical(m),key,Buffer.from(m.signature,'base64url')))throw Error('Untrusted receiver release.')
 if(bytes&&(m.size!==bytes.length||digest(bytes)!==m.sha256))throw Error('Receiver file does not match the signed release.')
 return m
}
async function get(path,limit,client){
 const r=await client(origin+path,{redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)})
 if(!r.ok||Number(r.headers.get('content-length'))>limit)throw Error('Receiver update unavailable.')
 const chunks=[];let length=0
 for await(const c of r.body){
   length+=c.length
   if(length>limit)throw Error('Receiver update too large.')
   chunks.push(c)
 }
 return Buffer.concat(chunks)
}
export async function prepareUpdate(folder,trust,version,client=fetch){
 const manifest=checkRelease(JSON.parse((await get('receiver.json',4096,client)).toString()),trust)
 if(!validVersion(version)||sequence(manifest.version)<=sequence(version))return null
 const bytes=await get('turtle-hares-worker.mjs?release='+encodeURIComponent(manifest.version),max,client)
 checkRelease(manifest,trust,bytes)
 const dir=join(folder,'releases')
 await mkdir(dir,{mode:0o700,recursive:true})
 const stat=await lstat(dir)
 if(stat.isSymbolicLink()||!stat.isDirectory()||process.platform!=='win32'&&(stat.uid!==process.getuid()||stat.mode&0o077))throw Error('Unsafe receiver release directory.')
 const path=join(dir,manifest.sha256+'.mjs')
 const temp=join(dir,randomUUID()+'.mjs')
 await writeFile(temp,bytes,{mode:0o600,flag:'wx'})
 await promisify(execFile)(process.execPath,['--check',temp],{timeout:12000,windowsHide:true})
 await rename(temp,path)
 return {path,manifest}
}
async function cached(folder,trust,current){
 const manifest=checkRelease(JSON.parse(await readFile(join(folder,'current-release.json'),'utf8')),trust)
 if(sequence(manifest.version)<=sequence(current))return
 const path=join(folder,'releases',manifest.sha256+'.mjs')
 checkRelease(manifest,trust,await readFile(path))
 return {path,manifest}
}
async function remember(folder,release){
 const path=join(folder,randomUUID()+'.tmp')
 await writeFile(path,JSON.stringify(release.manifest),{flag:'wx',mode:0o600})
 await rename(path,join(folder,'current-release.json'))
}
export async function adopt(connection,folder,file,trust,client=fetch){
 // The first upgrade is deliberately two-phase. A still-running v75
 // receiver finishes its own assignment before the desktop releases it.
 const bytes=await readFile(file)
 const signed=checkRelease(JSON.parse((await get('receiver.json',4096,client)).toString()),trust,bytes)
 const binding=JSON.parse(await readFile(join(folder,'worker-chat-'+connection.id+'.json'),'utf8'))
 if(!binding.thread||!binding.link)throw Error('No established worker conversation on this computer.')
 const until=Date.now()+880000
 let stage=true
 console.log('Verified '+signed.version+'. Waiting for the desktop to finish and transfer the live session.')
 while(Date.now()<until){
   const answer=await client(origin+'v1/board-station-adopt',{method:'POST',headers:{'Content-Type':'application/json','x-th-key':connection.token},
     redirect:'error',cache:'no-store',credentials:'omit',body:JSON.stringify({agent:connection.id,digest:signed.sha256,stage,preflight:2}),signal:AbortSignal.timeout(8000)}).catch(()=>null)
   if(!answer||answer.status>=500||answer.status===429){await wait(2000);continue}
   if(!answer.ok)throw Error('This computer cannot transfer the existing receiver.')
   const state=await answer.json().catch(()=>null)
   if(!state){await wait(1500);continue}
   if(state.approved){
     await wait(8500)
     return
   }
   stage=false
   await wait(2500)
 }
 throw Error('Receiver handover expired. The previous worker is unchanged.')
}
export async function supervise({folder,file,trust,version,args,launch=fork,prepare=prepareUpdate,period=90000,log=console.log}){
 let running={path:file,manifest:{version}},prior=null,blocked=null,stopping=false,child
 const stop=()=>{stopping=true;if(child?.connected)child.send({type:'stop'})}
 process.on('SIGINT',stop);process.on('SIGTERM',stop)
 try{
   const available=await cached(folder,trust,version).catch(()=>null)
   if(available){prior=running;running=available}
   while(!stopping){
     let candidate=null,ready=false,checking=false,watch,boot
     if(running.manifest.sha256)checkRelease(running.manifest,trust,await readFile(running.path))
     const next=async()=>{
       if(checking||candidate||stopping||!ready||!child?.connected)return
       checking=true
       const active=child
       try{
         const update=await prepare(folder,trust,running.manifest.version)
         if(!update||update.manifest.sha256===blocked||active!==child||!active.connected||stopping)return
         checkRelease(update.manifest,trust,await readFile(update.path))
         candidate=update
         log('Verified update '+update.manifest.version+'. Applying when idle.')
         active.send({type:'update'})
       }catch{log('Update check failed. Keeping the current receiver.')}
       finally{checking=false}
     }
     child=launch(running.path,['serve',...args],{execArgv:[],stdio:['inherit','inherit','inherit','ipc'],windowsHide:true})
     const result=await new Promise(resolve=>{
       child.once('exit',(code,signal)=>resolve({code,signal}))
       child.once('error',()=>resolve({code:1}))
       if(prior&&!args.includes('--choose'))boot=setTimeout(()=>{if(!ready)child.kill()},100000)
       child.on('message',msg=>{
         if(msg?.type!=='ready'||ready||msg.version!==running.manifest.version)return
         ready=true;clearTimeout(boot)
         args=args.filter(x=>x!=='--choose')
         if(running.manifest.sha256)void remember(folder,running).catch(()=>log('Could not save the launch version.'))
         watch=setInterval(next,period)
         void next()
       })
     })
     clearInterval(watch);clearTimeout(boot)
     if(stopping||result.signal==='SIGINT')return
     if(ready&&result.code===42&&candidate){
       prior=running;running=candidate
       await wait(1000);continue
     }
     if(!ready&&prior){
       blocked=running.manifest.sha256;running=prior;prior=null
       log('Updated receiver could not start. Restoring the previous signed release.')
       continue
     }
     if(result.code!==0)throw Error('Receiver stopped. Check the status above.')
     return
   }
 }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop)}
}
