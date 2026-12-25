import {machine as thMachineConfig} from "../config/machines.mjs"
import {join} from 'node:path'
import {requireWriting} from './library-plan.mjs'
import {delegate} from './delegate.mjs'
import {fileName,sha} from '../messages/library-files.mjs'

// Local inference sees one selected file inside the existing worker sandbox.
// Only the verified output of this assignment can replace that same file.
export async function localRevision(call,args,helpers){
 const {edition,path,sourceRequest,objective,requestKey,title}=args
 fileName(edition,path)
 if(!/\.(md|txt|csv|jsonl?|tsv)$/i.test(path))throw Error('Choose a text record.')
 if(typeof objective!=='string'||!objective.trim())throw Error('Provide the author’s objective.')
 await requireWriting(edition,id=>call('workspace_board',{command:{op:'get',id}}))
 const root=join(process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"),edition)
 const view=await call('library_101',{action:'status',edition,path})
 if(!view.hash)throw Error('Select an existing file.')
 let task
 if(args.task){
   task=await call('task_summary',{id:args.task})
   if(!task.project||task.edit?.length!==1||task.edit[0]!==path)throw Error('The worker scope does not match this file.')
 }else{
   task=await delegate(call,{root,sourceRequest,title,objective,requestKey,edit:[path],seconds:0},root,helpers)
 }
 const {id,project}=task
 const job=await call('read_local_task',{id})
 if(job.sourceRequest!==sourceRequest||job.project!==project)throw Error('This is a different assignment.')
 const old=await call('project_read',{project,path})
 if(old.sha256!==view.hash)throw Error('The source has changed. Reconcile before starting a new edit.')
 const result=await helpers.waitForTask(call,id,args.seconds||3600)
 const summary=await call('task_summary',{id})
 const {revision,status}=summary
 if(!['completed','awaiting_review'].includes(status)||!revision||result.timeout||!summary.changedPaths?.includes(path))return {id,revision,status,applied:false}
 if(summary.tests?.length&&!summary.verification?.ok)throw Error('The checks did not pass.')
 const source=await call('read_local_task',{id:sourceRequest})
 if(!source.pairedRequest)throw Error('The original assignment is no longer open.')
 let value='',offset=0,digest
 do{
   const part=await call('project_read',{project,path,task:id,revision,offset,lines:500,chars:60000})
   digest=part.sha256;value+=part.content;offset=part.nextOffset
 }while(offset!==null&&offset!==undefined)
 if(!value||sha(value)!==digest)throw Error('Worker file did not match its digest.')
 const stored=await call('library_101',{action:'write',edition,path,key:id,expected:old.sha256,text:value})
 return {id,status,revision,applied:true,...stored}
}
