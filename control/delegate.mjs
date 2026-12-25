// One local CLI call. Only named files enter an immutable project and the
// controller receives a short status receipt. No model receives a host path.
import {safePath} from '../project-files.mjs'
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
const list=(paths,limit)=>{
 if(paths===undefined)return []
 if(!Array.isArray(paths)||paths.length>limit)throw Error('Invalid list of assigned paths.')
 return paths.map(p=>safePath(p))
}
export function handoffReceipt(s){
 return {id:s.id,project:s.project,revision:s.revision,status:s.status,model:s.model,
   changed:s.changedPaths||[],checks:(s.checks||[]).map(r=>({passed:r.ok,ms:r.ms})),
   actions:s.workerEvents?.length,localUsage:s.localUsage,earlierLocalUsage:s.earlierLocalUsage,verification:s.verification||undefined,
   stage:s.stage,review:s.outcome||undefined,timeout:s.timeout||undefined}
}
export async function delegate(call,args,here,{importFiles,waitForTask}){
 const {root,sourceRequest,requestKey,title,objective,seconds=0}=args
 if(!uuid(sourceRequest)||typeof requestKey!=='string'||!/^[A-Za-z0-9._:-]{8,96}$/.test(requestKey))throw Error('Provide the open phone request ID and a stable requestKey.')
 if(typeof title!=='string'||!title.trim()||title.length>88||typeof root!=='string'||!root.trim())throw Error('Choose a project root and a brief title.')
 if(objective!==undefined&&(typeof objective!=='string'||!objective.trim()||objective.length>4000))throw Error('Use a short objective or omit it to use the phone request.')
 if(!Number.isInteger(seconds)||seconds<0||seconds>86400)throw Error('Invalid wait time.')
 const read=list(args.read,64),edit=list(args.edit,16),create=list(args.create,16),checks=list(args.checks,8)
 const files=[...read,...edit,...checks]
 if(!files.length||read.length+edit.length+create.length===0||edit.length+create.length>16)throw Error('Choose the existing files and at most 16 writable paths.')
 const every=[...files,...create]
 if(new Set(every.map(p=>p.toLowerCase())).size!==every.length)throw Error('List each path once. Editable files and checks can also be read.')
 if(checks.some(p=>!/\.(js|cjs|py)$/i.test(p)))throw Error('Checks must be Python or CommonJS files for the isolated runner.')
 const source=await call('read_local_task',{id:sourceRequest})
 if(!source.pairedRequest||!source.phone?.message||source.work?.state!=='checkpoint'||source.desktopScope)throw Error('An open, in-scope phone request with an active work checkpoint is required.')
 if(args.contextMessages!==undefined&&!Array.isArray(args.contextMessages))throw Error('Use an array of scoped message IDs.')
 const ids=[...new Set([source.phone.message,...(args.contextMessages||[])])]
 if(ids.length>16||!ids.every(uuid))throw Error('Provide at most 15 extra message IDs from the paired conversation.')
 const snapshot=await importFiles(call,{root,files,requestKey,title},here)
 const job=await call('submit_project_task',{requestKey:requestKey+'.task',project:snapshot.project,title,model:'auto',
   prompt:objective||'Use read_chat for the original request. The first entry is the assignment and any other messages are supporting context. Work only in the assigned project scope.',
   sourceRequest,contextMessages:ids,toolWorker:true,team:false,read,edit:[...edit,...create],tests:checks.map(path=>({path})),quiet:true})
 const result=seconds?await waitForTask(call,job.id,seconds):await call('task_summary',{id:job.id})
 return handoffReceipt(result)
}
