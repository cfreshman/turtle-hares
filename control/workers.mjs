import {machine as thMachineConfig} from "../config/machines.mjs"
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {desktopLabel,workerName} from './models.mjs'

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
export const slotName=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9-]{0,39}$/.test(value)
const modelName=value=>typeof value==='string'&&/^[a-z0-9][a-zA-Z0-9._-]{1,79}$/.test(value)
const efforts=['none','minimal','low','medium','high','xhigh','max','ultra']
const profile=p=>p&&modelName(p.model)&&efforts.includes(p.thinking)&&slotName(p.slot)
const equal=(a,b)=>a.model===b.model&&a.thinking===b.thinking&&a.slot===b.slot
const file=()=>join(process.env.LOCALAPPDATA,'OrbitLocal','dispatch','workers.json')

function automaticProfile(pool){
 const configured=pool.default
 if(!configured?.model.endsWith('-astra'))return configured
 const horse=pool.workers.find(worker=>workerName(worker)==='Horse')
 return horse?{model:horse.model,thinking:horse.thinking,slot:horse.slot}:configured
}

export function loadPool(setup,path=file()){
 if(!existsSync(path))return {version:1,workers:[],primary:setup.threadId}
 const pool=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
 if(!pool||pool.version!==1||pool.primary!==setup.threadId||!profile(pool.default)||!Array.isArray(pool.workers))throw Error('Invalid worker configuration.')
 const ids=new Set([setup.threadId,setup.transportId])
 for(const p of pool.workers){
   if(!profile(p)||!uuid(p.threadId)||ids.has(p.threadId))throw Error('Worker conversations must be distinct from the coordinator and transport.')
   ids.add(p.threadId)
 }
 if(setup.coordinatorProfile){
   const active=setup.coordinatorProfile,former=setup.formerCoordinatorProfile
   if(!profile(active)||!pool.workers.some(p=>p.threadId===active.threadId&&equal(p,active))||!profile(former)||former.threadId!==setup.threadId||pool.workers.some(p=>equal(p,former)))throw Error('Invalid coordinator promotion.')
 }
 return pool
}
export function savePool(pool,path=file()){
 const tmp=path+'.'+randomUUID()+'.tmp'
 try{
   writeFileSync(tmp,JSON.stringify(pool,null,2)+'\n',{flag:'wx',mode:0o600})
   renameSync(tmp,path)
 }finally{if(existsSync(tmp))unlinkSync(tmp)}
}
export function pickProfile(pool,options={},catalog=[]){
 const fallback=automaticProfile(pool)
 const model=options.model||fallback?.model
 const chosen=catalog.find(m=>m.model===model)
 const thinking=options.thinking||(model===fallback?.model?fallback.thinking:chosen?.efforts?.includes('xhigh')?'xhigh':chosen?.defaultThinking)
 const slot=options.slot||(model===fallback?.model&&thinking===fallback.thinking?fallback.slot:'default')
 const target={model,thinking,slot}
 if(!profile(target))throw Error('Specify the desktop model ID, supported thinking effort and worker slot.')
 const worker=pool.workers.find(p=>equal(p,target))
 if(!worker&&(!chosen||!chosen.efforts.includes(thinking)))throw Error('Worker model or effort unavailable. Check the desktop model list.')
 return {...target,actor:desktopLabel(model),threadId:worker?.threadId}
}
// Only the authenticated desktop coordinator selects a destination. The
// orchestrator supplies model preferences, never an arbitrary thread ID.
export function workerPool({config,locate,connect,wake,load=loadPool,save=savePool}){
 const activeId=setup=>setup.coordinatorProfile?.threadId||setup.threadId
 const former=(setup,thread)=>setup.coordinatorProfile&&setup.formerCoordinatorProfile&&(!thread||thread===setup.formerCoordinatorProfile.threadId)?setup.formerCoordinatorProfile:undefined
 const registry=setup=>{const pool=load(setup);const previous=former(setup);return previous?{...pool,workers:[...pool.workers,previous]}:pool}
 let serial=Promise.resolve()
 const exclusive=fn=>{const job=serial.then(fn,fn);serial=job.catch(()=>{});return job}
 const admin=(setup,caller)=>{
   if(!uuid(caller)||caller!==activeId(setup))throw Error('The paired coordinator must request this operation from its desktop session. Use node controller.cjs in that chat.')
 }
 const catalog=async setup=>connect(await locate(setup.executable),setup,chat=>chat.models())
 const resolve=async(setup,options)=>{
   const pool=registry(setup)
   const preferred=options.model?pool.default:automaticProfile(pool)
   const model=options.model||preferred?.model
   const matches=pool.workers.filter(w=>w.model===model&&(!options.thinking||w.thinking===options.thinking)&&(!options.slot||w.slot===options.slot))
   const known=matches.find(w=>preferred&&equal(w,preferred))||
     matches.find(w=>w.slot==='default'&&matches.filter(x=>x.slot==='default').length===1)||
     (matches.length===1?matches[0]:undefined)
   if(known?.retired)throw Error('This former coordinator is retired.')
   if(known)return pickProfile(pool,{model,slot:known.slot,thinking:known.thinking})
   if(matches.length>1)throw Error('Several registered workers match. Choose a slot and effort from worker_chats.')
   return pickProfile(pool,options,await catalog(setup))
 }
 const list=async(includeModels=false)=>{
   const setup=config(),pool=registry(setup)
   const preferred=automaticProfile(pool)
   return {default:preferred,...(preferred!==pool.default?{configuredDefault:pool.default}:{}),workers:pool.workers.filter(p=>p.threadId!==activeId(setup)&&!p.retired).map(({model,slot,thinking,actor})=>({model,slot,thinking,actor:workerName({model,slot,thinking,actor})})),...(includeModels?{available:await catalog(setup)}:{})}
 }
 const configure=(caller,options)=>exclusive(async()=>{
   const setup=config()
   admin(setup,caller)
   const {model,thinking,slot}=await resolve(setup,options)
   const pool=load(setup)
   pool.default={model,thinking,slot}
   save(pool)
   return {default:pool.default}
 })
 const existingOwner=Symbol('trusted registered continuation')
 const dispatch=(caller,job,options,eligible,ready,direct=false)=>exclusive(async()=>{
   const setup=config()
   const continuing=caller===existingOwner
   if(!continuing)admin(setup,caller)
   if(!eligible())throw Error('Request no longer available.')
   if(continuing&&!registry(setup).workers.some(m=>m.threadId===options.threadId&&equal(m,options)))throw Error('Worker registration changed.')
   if(direct){
     const pool=registry(setup)
     const choices=pool.workers.filter(w=>w.model===options.model&&(!options.thinking||w.thinking===options.thinking)&&(!options.slot||w.slot===options.slot))
     const known=choices.find(w=>pool.default&&equal(w,pool.default))||(choices.length===1&&choices[0])
     if(known)options={model:known.model,thinking:known.thinking,slot:known.slot}
     else if(choices.length>1)throw Error('Several worker chats match. Choose the slot and effort from model_catalog.')
   }
   const target=await resolve(setup,options)
   if(former(setup)?.retired&&target.threadId===former(setup).threadId)throw Error('This former coordinator is retired.')
   if(!continuing&&target.threadId===activeId(setup))throw Error('This profile is the coordinator; select another worker.')
   if(continuing&&(!target.threadId||target.threadId!==options.threadId))throw Error('Original conversation is unavailable.')
   const {model,slot,thinking,actor}=target
   if(direct&&!uuid(job.id))throw Error('Invalid internal message ID.')
   const prompt=direct?
     'turtle-hares direct model message '+job.id+(". Read this ID with read_model_message and return the answer to the coordinator with reply_model_message using the same id and body. This is internal coordination. Do not send a phone message, take ownership of the phone request, or change the original scope. If these tools are missing, use node "+thMachineConfig.windowsRepository+"\\controller.cjs TOOL - with JSON on standard input in this worker chat."):
     wake(job.id,job.desktopScope,'worker')
   const exe=await locate(setup.executable)
   const creating=!target.threadId
   const visit=creating?{...setup,allowNew:true}:{...setup,threadId:target.threadId}
   return connect(exe,visit,async chat=>{
     if(!eligible())throw Error('The request was withdrawn or replaced.')
     if(!creating&&(chat.threadId!==target.threadId||chat.model!==model||!['active','idle','notLoaded'].includes(chat.status)))throw Error('The registered worker is unavailable or its model changed.')
     if(!creating&&chat.status==='active'&&chat.thinking&&chat.thinking!==thinking&&chat.thinking!=='persistent')throw Error('This worker has an active turn with another effort.')
     if(direct&&creating&&load(setup).workers.some(w=>equal(w,target)))throw Error('That worker profile just opened. No message was sent.')
     // A model listing says nothing about permission to accept a phone job.
     // Do not start a turn or reserve the request while that is unknown.
     if(creating&&typeof chat.createAuthorizedWorker!=='function'){
       const summary='No registered '+actor+' worker matches. This handoff connector can only reuse registered chats. For a requested new worker use Codex desktop chat creation, verify access and register it first. The coordinator still has this request.'
       throw Object.assign(Error(summary),{code:'WORKER_ACCESS_UNVERIFIED',attempted:false})
     }
     ready(target)
     let accepted
     try{
       if(creating){
         accepted=await chat.createAuthorizedWorker({model,thinking,prompt,title:'turtle-hares · '+actor+' · '+slot})
         const pool=load(setup)
         if(!uuid(accepted.threadId)||[setup.threadId,setup.transportId,...pool.workers.map(w=>w.threadId)].includes(accepted.threadId))throw Error()
         pool.workers.push({model,slot,thinking,threadId:accepted.threadId})
         save(pool)
       }else{
         const preferences=chat.status!=='active'&&chat.thinking!=='persistent'?{model,thinking}:{}
         accepted=await chat.send(prompt,preferences)
         if(accepted?.threadId!==target.threadId||!uuid(accepted?.turnId))throw Error()
       }
     }catch{throw Object.assign(Error('The desktop did not confirm worker delivery. Check the conversation before retrying.'),{attempted:true})}
     return {...target,threadId:accepted.threadId,turnId:accepted.turnId,actor,mode:creating?'created':chat.status==='active'?'steered':'delivered'}
   })
 })
 const message=(caller,id,options,eligible,ready)=>dispatch(caller,{id},options,eligible,ready,true)
 const registered=(threadId,model)=>registry(config()).workers.some(w=>w.threadId===threadId&&w.model===model)
 const byName=name=>{
   const setup=config(),pool=registry(setup),eligible=pool.workers.filter(w=>w.threadId!==activeId(setup)&&!w.retired),exact=name?eligible.filter(w=>workerName(w).toLowerCase()===name):[]
   if(name&&former(setup)?.retired&&name===workerName(former(setup)).toLowerCase()&&!exact.length)return undefined
   const workers=exact.length?exact:eligible.filter(w=>!name||desktopLabel(w.model).toLowerCase()===name)
   const preferred=name?pool.default:automaticProfile(pool)
   const w=workers.find(p=>preferred&&equal(p,preferred))||(workers.length===1?workers[0]:null)
   if(w)return {...w,actor:desktopLabel(w.model)}
 }
 // This entry point is private to the local handler, never an MCP operation.
 const resume=(job,worker,eligible,ready)=>dispatch(existingOwner,job,worker,eligible,ready)
 return {list,configure,dispatch,message,registered,byName,resume,primary:()=>activeId(config()),profiles:()=>registry(config()).workers,
   coordinatorProfile:()=>config().coordinatorProfile,coordinatorName:()=>{const p=config().coordinatorProfile;return p&&workerName(p)},
   coordinatorActor:()=>{const p=config().coordinatorProfile;return p&&desktopLabel(p.model)},formerCoordinator:thread=>former(config(),thread)}
}
