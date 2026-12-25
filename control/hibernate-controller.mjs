// Receiver management stays online. The relay owns desired state; this file
// is only a durable local admission latch and read-only Station projection.
import {readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
const valid=m=>m&&typeof m.enabled==='boolean'&&Number.isSafeInteger(m.version)&&m.version>=0
const terminal=enabled=>new Set(['offline','unsupported','error',enabled?'hibernated':'active'])
export function hibernateController({root,device,api,apply,onReady=()=>{},clock=Date.now,intervalMs=5000,reportMs=20000}){
 const path=join(root,'hibernate-controller.json')
 let cached=null,cacheCorrupt=false
 try{cached=JSON.parse(readFileSync(path,'utf8'));if(!valid(cached)||typeof cached.owner!=='string')throw Error('Invalid local latch')}catch(e){if(e.code!=='ENOENT')cacheCorrupt=true;cached=null}
 let desired=cached,synced=false,settledVersion=null,running=null,probe=null,timer,lastReport=0,closed=false,initialUnpaired=false
 const blocked=()=>cacheCorrupt||desired?.enabled===true||!initialUnpaired&&(!synced||settledVersion!==desired?.version)||!!device()&&(!synced||settledVersion!==desired?.version)
 let workerCount=null
 function writeSnapshot(mode,owner,hosts=[]){
  const known=new Map([['pc','PC'],['macbroke','Macbroke'],['macold','Macold'],['rain','Rain'],['dreamer','Dreamer']].map(([id,label])=>[id,{id,label,state:'pending',updatedAt:null}]))
  if(Array.isArray(hosts))for(const h of hosts)if(h&&typeof h.id==='string'&&typeof h.label==='string'&&typeof h.state==='string'){const {id,label,state,updatedAt}=h;known.set(id,{id,label,state,updatedAt:updatedAt??null})}
  const next={enabled:mode.enabled,version:mode.version,changedAt:mode.changedAt??null,owner,workerCount,hosts:[...known.values()],measuredAt:clock()}
  const tmp=path+'.'+randomUUID()+'.tmp'
  try{writeFileSync(tmp,JSON.stringify(next)+'\n',{flag:'wx',mode:0o600});renameSync(tmp,path)}finally{try{unlinkSync(tmp)}catch{}}
  return next
 }
 function persist(mode,owner){
  workerCount=null
  desired=writeSnapshot(mode,owner,mode.hosts);cacheCorrupt=false
 }
 async function observe(){
  const owner=device();if(!owner)return
  const mode=(await api('hibernate-state',{})).hibernate
  if(!valid(mode)||device()!==owner)throw Error('Hibernate mode not confirmed')
  // Never apply an older result after a newer generation was already observed.
  if(desired?.owner===owner&&mode.version<desired.version)return
  if(!desired||desired.owner!==owner||mode.version!==desired.version||mode.enabled!==desired.enabled||cacheCorrupt){
   const previous=desired
   // Block admissions immediately, even when an earlier drain is still awaiting.
   synced=false;settledVersion=null
   running?.controller.abort()
   persist(mode,owner)
   desired={...desired,previousEnabled:previous?.owner===owner&&previous?.enabled===true}
   lastReport=0
  }
  synced=true
 }
 async function reconcile(){
  if(closed||running||!synced||!desired||device()!==desired.owner)return
  if(lastReport&&clock()-lastReport<reportMs&&settledVersion===desired.version)return
  const generation=desired,controller=new AbortController()
  const stillCurrent=()=>!closed&&!controller.signal.aborted&&desired===generation&&device()===generation.owner
  const run={controller,version:generation.version};running=run
  try{
   const progress=({workers,hosts}={})=>{if(!stillCurrent())return;workerCount=Number.isSafeInteger(workers)&&workers>=0?workers:null;writeSnapshot(generation,generation.owner,hosts)}
   const hosts=await apply({enabled:generation.enabled,version:generation.version,previousEnabled:generation.previousEnabled===true,signal:controller.signal,stillCurrent,progress})
   if(!stillCurrent())return
   // Verify remotely again before reopening admissions or reporting completion.
   await observe()
   if(!stillCurrent())return
   if(!Array.isArray(hosts)||!hosts.length)throw Error('No host status returned')
   const result=await api('hibernate-report',{version:generation.version,hosts})
   if(!stillCurrent()||result?.hibernate?.version!==generation.version)return
   lastReport=clock();writeSnapshot(generation,generation.owner,result.hibernate.hosts)
   const pc=hosts.find(h=>h.id==='pc')
   if(pc?.state===(generation.enabled?'hibernated':'active')){const first=settledVersion!==generation.version;settledVersion=generation.version;if(first&&!generation.enabled)try{onReady(generation)}catch{}}
   // A failed/offline/unsupported remote host is shown honestly and retried on
   // the next heartbeat, never a reason to force-terminate an unknown process.
   return {settled:hosts.every(h=>terminal(generation.enabled).has(h.state)),hosts}
  }catch{if(stillCurrent())settledVersion=null}
  finally{if(running===run)running=null}
 }
 async function tick(){
  if(closed||probe)return
  probe=(async()=>{try{await observe();void reconcile()}catch{if(!desired||desired.enabled)synced=false}})()
  try{await probe}finally{probe=null}
 }
 return {blocked,allowInitialUnpaired(){if(!cached&&!device()&&!cacheCorrupt)initialUnpaired=true},state:()=>desired&&{enabled:desired.enabled,version:desired.version,changedAt:desired.changedAt},
  start(){if(!timer&&!closed){timer=setInterval(()=>void tick(),intervalMs);timer.unref?.();void tick()}},
  tick,close(){closed=true;clearInterval(timer);running?.controller.abort()}}
}
