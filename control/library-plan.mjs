import {machine as thMachineConfig} from "../config/machines.mjs"
import {proposedCoverage} from './coverage101.mjs'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {libraryPlan as plan} from '../messages/public/board-data.mjs'
export {plan}
const areas=["Immediate safety and emergencies","Health, prevention and caregiving","Water, sanitation and hygiene","Food, nutrition and agriculture","Shelter, energy and infrastructure","Environment, weather and natural resources","Mathematics, science and evaluating evidence","Language, learning and teaching","Tools, materials, construction and repair","Navigation, transport, communication and computing","Work, money, production and trade","Relationships, cooperation, law and public institutions"]
const id=name=>{
 const h=createHash('sha256').update(plan+'/production-v1/'+name).digest('hex')
 return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-')
}
export const fullEdition=id('1gb/edition-complete')
export async function requireWriting(edition,lookup){
 if(edition!=='100gb')return
 const record=await lookup(fullEdition)
 const card=record?.task
 if(!card||card.id!==fullEdition||card.kind!=='card'||card.plan!==plan||card.archived||card.state!=='done'||record.blockedBy?.length)
   throw Error('100 GB writing waits for the complete verified 1 GB edition. Both editions can continue planning.')
}
const score='Rate preventable harm, reach, frequency and cross-topic usefulness from 0 to 4. Weight them 3, 2, 1 and 2. Resolve ties by urgency and missing coverage. Prerequisites come first.'
const check='An independent reviewer must find the answer through this edition’s index, solve the intended problem using this edition alone, verify material claims and limitations, and resolve every reference. Check originality, overlap and packaged bytes. Consequential guidance also needs qualified review.'
export function flow(gb){
 const root=gb+'gb'
 const make=(code,title,owner,notes,wait=[],parent=root)=>({id:id(root+'/'+code),kind:'card',plan,title:gb+' GB · '+title,owner,notes,parent:parent?id(root+'/track'):'',state:'todo',waiting:wait.map(k=>id(root+'/'+k)).concat(gb===100&&code==='draft'?[fullEdition]:[])})
 const n=gb===1?3:5
 return [
  make('track','Plan coverage and verify the first release','','Independent edition. Count verified needs a reader can meet. The supply and measurement drafts are workflow examples only. Keep planning records outside the data packages.',[],null),
  make('map','01 · Allocate coverage across 12 areas','Turtle','Plan before drafting. Allocate a provisional data budget for each area and for indexes and references. Mark the biggest uncertainty.\n'+areas.map((a,i)=>(i+1)+'. '+a).join('\n')),
  ...[0,1,2].map(i=>make('inventory'+i,'02'+('abc'[i])+' · '+['Essential needs','Systems and learning','Tools and societies'][i],'Local writers','Planning only. Propose '+n+' concrete reader questions per area. Each needs an outcome, scores with reasons, prerequisites and evidence required. '+score+'\n'+areas.slice(4*i,4*i+4).join('\n'),['map'])),
  make('rank','03 · Resolve prerequisites and rank six briefs','Turtle','Unify equivalent questions inside this edition. Identify gaps. Order six specific reader needs and give each an acceptance test. '+score,['inventory0','inventory1','inventory2']),
  make('commission','04 · Check priorities and commission one brief','Astra · macbroke','Test the ranking against likely omissions, hidden prerequisites, budget and evidence availability. Record the chosen question, constraints and unseen test before unlocking writing.',['rank']),
  make('draft','05 · Write the commissioned answer','Local writers','Only the commissioned brief. Write original material from scratch in this edition’s workspace. Identify what changes the answer and how a reader can check it.',['commission']),
  make('review','06 · Test the answer independently','Independent reviewer',check,['draft']),
  make('include','07 · Check bytes and include verified work','Turtle','Include only the independently verified answer, evidence and required index entries. Publish no internal planning records, working drafts or interface files. Record outcomes covered and measured bytes.',['review']),
  ...(gb===1?[make('edition-complete','08 · Finish and verify the entire 1 GB edition','Astra · macbroke','Mark done only after the complete standalone 1 GB edition has passed coverage, evidence, retrieval and packaged byte checks. A first brief, pilot or individual verified answer is insufficient. This milestone controls only when writing can start for 100 GB. No 1 GB content or outlines transfer.',['include'])]:[])
 ]
}
export async function manage(call,{action='status',sourceRequest}={}){
 const directory=process.env.TURTLE_LIBRARY_OPS||(thMachineConfig.windowsDevDirectorySlash+"/101GB-operations")
 await mkdir(directory,{recursive:true})
 const board=command=>call('workspace_board',command?{command}:{})
 const initial=await board()
 if(!initial.plans.some(p=>p.id===plan))throw Error('Expected the active 101GB plan.')
 if(action==='schedule'){
   const milestone=flow(1).find(c=>c.id===fullEdition)
   const draft=flow(100).find(c=>c.waiting.includes(fullEdition))
   if(!initial.cards.some(c=>c.id===fullEdition)){
     const created=await board({...milestone,op:'save',key:id('create/'+milestone.id),version:0})
     if(!created.ok)throw Error('Completion milestone not confirmed.')
   }
   const {task}=await board({op:'get',id:draft.id})
   if(!task.waiting.includes(fullEdition)){
     if(task.claimedBy||task.state!=='todo'||task.plan!==plan)throw Error('Writing assignment already active. Inspect the current claim.')
     const {kind,title,owner,notes,plan:track,parent,version,epoch,due,message,waiting}=task
     const changed=await board({op:'save',kind,id:task.id,key:id('wait-full/'+task.id+'/'+version),title,owner,notes,plan:track,parent,version,epoch,due,message,state:'todo',waiting:[...waiting,fullEdition]})
     if(!changed.ok)throw Error('Writing dependency not confirmed.')
   }
   for(const gb of [1,100]){
     const path=join(directory,gb+'gb','workflow.json')
     const saved=JSON.parse(await readFile(path,'utf8'))
     if(saved.edition!==gb)throw Error('Wrong operations directory.')
     if(gb===1&&!saved.cards.some(c=>c.id===fullEdition))saved.cards.push(milestone)
     if(gb===100){
       const first=saved.cards.find(c=>c.id===draft.id)
       if(!first.waiting.includes(fullEdition))first.waiting.push(fullEdition)
     }
     await writeFile(path,JSON.stringify(saved,null,2))
   }
   const proof=await board({op:'get',id:draft.id})
   return {fullEdition,draft:draft.id,waiting:proof.task.waiting,blockedBy:proof.blockedBy,claimable:proof.claimable}
 }
 const summary=[]
 for(const gb of [1,100]){
   const cards=flow(gb),map=cards[1],folder=join(directory,gb+'gb')
   const receipt=join(folder,'coverage-job.json')
   const prior=await readFile(receipt,'utf8').then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e})
   const current=initial.cards.find(c=>c.id===map.id)
   if(action==='start'){
     const original=await call('read_local_task',{id:sourceRequest})
     if(!original.pairedRequest||original.work?.state!=='checkpoint')throw Error('Use an open production assignment.')
     await mkdir(folder,{recursive:true})
     for(const card of cards){
       if(initial.cards.some(c=>c.id===card.id))continue
       await board({...card,op:'save',key:id('create/'+card.id),version:0})
     }
     await writeFile(join(folder,'workflow.json'),JSON.stringify({edition:gb,areas,score,check,cards},null,2))
     if(!prior){
       const {task,blockedBy}=await board({op:'get',id:map.id})
       if(task.state!=='todo'||task.claimedBy||blockedBy.length)throw Error('Coverage planning already assigned or blocked.')
       const acquired=await board({op:'claim',id:map.id,name:'Turtle',version:task.version,epoch:task.epoch,key:id('claim/'+map.id)})
       if(!acquired.ok)throw Error('Could not claim this task.')
       const prompt='You are Turtle, the local editorial lead for the standalone '+gb+' GB edition of 101GB. This assignment is coverage planning only. No articles, outlines of articles, or procedural advice. Do not use any other edition’s work. The output is internal planning material. For each numbered area choose a provisional percentage of this data-only budget based on practical consequences and interdependencies. Include number 13 for indexes and source references. Return JSON only: {"percent":[13 positive integer values totaling exactly 100 in order],"uncertainty":"one concrete risk of undercoverage","check":"one way to test the allocation"}. Never allocate bytes to the UI, MCP or operations.\n'+map.notes
       const job=await call('submit_local_task',{sourceRequest,model:'qwen4',title:'101GB · '+gb+' GB · Coverage planning only',team:false,think:false,quiet:true,isolatedContext:true,persistent:true,allowResearch:false,allowJev:false,requestKey:'101gb.coverage.'+gb+'gb.v1',prompt})
       await writeFile(receipt,JSON.stringify({board:map.id,job:job.id,edition:gb},null,2),{flag:'wx'})
       await board({...map,state:'doing',notes:map.notes+'\nLocal job '+job.id,op:'save',key:id('run/'+map.id),version:acquired.revision||task.version,epoch:acquired.epoch})
     }
   }
   const job=prior||await readFile(receipt,'utf8').then(JSON.parse).catch(()=>null)
   const task=job?await call('task_summary',{id:job.job,includeResult:action==='collect'}):null
   if(action==='collect'&&task?.status==='completed'&&current?.state==='doing'){
     const raw=task.result||''
     await writeFile(join(folder,'coverage-response.txt'),raw)
     let data
     try{data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))}catch{}
     const checked=proposedCoverage(data)
     const weights=checked.percent
     {
       const notes=checked.adjustment+'\n'+areas.concat('Index and references').map((t,i)=>weights[i]+'% · '+t).join('\n')+'\nRisk: '+data.uncertainty+'\nCheck: '+data.check
       await writeFile(join(folder,'coverage.json'),JSON.stringify({areas,...checked},null,2))
       await board({...map,state:'review',notes:notes.slice(0,1320)+'\nLocal job '+job.job,op:'save',key:id('review/'+map.id),version:current.version,epoch:current.epoch})
     }
   }
   summary.push({gb,card:map.id,job:job?.job,status:task?.status,stage:task?.stage})
 }
 const b=await board()
 return {summary,cards:b.cards.filter(c=>c.plan===plan).map(c=>[c.title,c.state,c.claimedBy,c.waiting?.length])}
}
