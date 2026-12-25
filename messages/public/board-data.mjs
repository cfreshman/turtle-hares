// Shared wire format. Board keys are distinct from chat, pairing and relay keys.
import {encode,decode,random,hash} from './keys.mjs'
const bytes=s=>new TextEncoder().encode(s)
const text=b=>new TextDecoder('utf-8',{fatal:true}).decode(b)
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const folder='turtle-hares/board/v1/'
export const libraryPlan='00000000-0000-4000-8000-000000000000'
export const lanes={todo:'To do',doing:'Doing',review:'Review',done:'Done'}
export const defaultPriority=50
export function cleanPriority(value=defaultPriority){
 if(!Number.isInteger(value)||value<0||value>100)throw Error('Priority must be a whole number from 0 to 100.')
 return value
}
export const defaults=[{priority:defaultPriority,id:'reviews',title:'Local reviews',notes:'Follow the local team’s reports through review and approval.',linked:true,kind:'plan'},
 {priority:defaultPriority,id:'desk',title:'Phone requests',notes:'Tasks accepted by the desktop team.',linked:true,kind:'plan'}]
export async function boardKey(seed){
 const material=await crypto.subtle.importKey('raw',decode(seed),'HKDF',false,['deriveBits'])
 return encode(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:bytes(folder),info:bytes('workspace')},material,256))
}
async function key(secret){
 return crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt','decrypt'])
}
async function seal(secret,context,value){
 const iv=random(12),additionalData=bytes(folder+context)
 const box=encode(await crypto.subtle.encrypt({name:'AES-GCM',iv:decode(iv),additionalData},await key(secret),bytes(JSON.stringify(value))))
 return {iv,box}
}
async function open(secret,context,row){
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.iv),additionalData:bytes(folder+context)},await key(secret),decode(row.box))
 return JSON.parse(text(raw))
}
export async function issueInvite(secret,label){
 label=label.trim()
 if(!label||label.length>42)throw Error('Choose a name for the computer.')
 const code=random(18),id=crypto.randomUUID(),proof=await hash(folder+'invite/'+code)
 const wrap=await hash(folder+'wrap/'+code)
 const tag=await seal(secret,'label/'+id,label)
 return {code,request:{label:tag.iv+'.'+tag.box,id,proof,...await seal(wrap,'invite/'+id,{key:secret})}}
}
export async function connectionLabel(secret,entry){
 const [iv,box]=entry.label.split('.')
 return open(secret,'label/'+entry.id,{iv,box})
}
export async function claimInvite(code,post){
 code=code.trim()
 if(!/^[\w-]{24}$/.test(code))throw Error('Paste the complete connection code.')
 const proof=await hash(folder+'invite/'+code),wrap=await hash(folder+'wrap/'+code)
 const reply=await post('board-claim',{proof})
 const item=await open(wrap,'invite/'+reply.id,reply)
 if(decode(item.key).length!==32)throw Error('Invalid board key.')
 return {label:await connectionLabel(item.key,reply),id:reply.id,key:item.key}
}
// Goal/run separation and source-linked timeline concepts adapted from Kulo
// (AGPL-3.0, revision 2a0079c57baf25ef7ea4947ddc45153825ee2e7b).
// See vendor/Kulo-NOTICE.md. Existing encrypted v1 records remain readable.
export const timelineKinds=Object.freeze({note:'Note',progress:'Progress',decision:'Decision',evidence:'Evidence (reported)',correction:'Correction',blocker:'Blocker',outcome:'Outcome (reported)'})
function cleanSource(source){
 if(!source||!['chat','task'].includes(source.kind)||!uuid.test(source.id))throw Error('Choose a valid source reference.')
 return {kind:source.kind,id:source.id}
}
export function cleanGoal(goal){
 if(!goal||typeof goal.objective!=='string'||goal.objective.length>600||!goal.objective.trim()||!Array.isArray(goal.acceptance)||goal.acceptance.length>8||
    goal.acceptance.some(x=>typeof x!=='string'||!x.trim()||x.length>240))throw Error('Use an objective and up to eight concise acceptance criteria.')
 return {objective:goal.objective.trim(),acceptance:[...new Set(goal.acceptance.map(x=>x.trim()))]}
}
export function timelineMetadata(value){
 const out={}
 if(value.kind!==undefined){if(!Object.hasOwn(timelineKinds,value.kind))throw Error('Unknown timeline kind.');out.kind=value.kind}
 if(value.source!==undefined)out.source=cleanSource(value.source)
 return out
}
export function recommendGoalIntake(board,{message,intent,target,title,goal}){
 if(!uuid.test(message)||!['new-goal','continue-goal','conversation','unclear'].includes(intent))throw Error('Use a verified source message and explicit intake judgment.')
 const source={kind:'chat',id:message}
 // Entirely data-only. Even a create recommendation never writes a card,
 // claims work, changes status or calls an agent.
 if(intent==='conversation')return {kind:'none',source}
 if(intent==='unclear')return {kind:'clarify',source}
 const cards=board.cards.filter(c=>!c.linked&&!c.archived)
 const duplicates=cards.filter(c=>c.message===message)
 if(duplicates.length>1)return {kind:'clarify',source}
 const existing=target?cards.find(c=>c.id===target):duplicates[0]
 if(target&&!existing||existing&&duplicates.length&&duplicates[0].id!==existing.id)return {kind:'clarify',source}
 if(existing)return {kind:'recommend-update',source,card:{id:existing.id,version:existing.version,title:existing.title},timeline:{kind:'correction',source}}
 if(intent==='continue-goal')return {kind:'clarify',source}
 if(typeof title!=='string'||!title.trim()||title.length>110)throw Error('Provide a concise goal title.')
 const draft={kind:'card',priority:defaultPriority,title:title.trim(),goal:cleanGoal(goal),message,state:'todo'}
 if(!draft.goal.acceptance.length)throw Error('Provide at least one acceptance criterion for a new goal.')
 return {kind:'recommend-create',source,draft}
}
export function clean(input){
 const field=(name,max)=>{const x=input[name]??'';if(typeof x!=='string'||x.length>max)throw Error('Check '+name+'.');return x.trim()}
 const item={id:input.id,kind:input.kind,version:input.version,priority:cleanPriority(input.priority),title:field('title',110),notes:field('notes',1400),owner:field('owner',42),due:field('due',10),archived:input.archived===true}
 if(!uuid.test(item.id)||!['card','plan'].includes(item.kind)||!Number.isSafeInteger(item.version)||item.version<0||!item.title)throw Error('Check the title and version.')
 if(item.due&&(!/^\d{4}-\d\d-\d\d$/.test(item.due)||Number.isNaN(Date.parse(item.due))||new Date(item.due).toISOString().slice(0,10)!==item.due))throw Error('Check the due date.')
 if(item.kind==='card'){
   item.plan=field('plan',36);item.message=field('message',36);item.state=input.state??'todo'
   if(input.goal!==undefined)item.goal=input.goal===null?null:cleanGoal(input.goal)
   item.parent=field('parent',36)
   item.waiting=input.waiting??[]
   if(item.parent&&(!uuid.test(item.parent)||item.parent===item.id))throw Error('Choose a different parent task.')
   if(!Array.isArray(item.waiting)||item.waiting.length>16||!item.waiting.every(id=>uuid.test(id)&&id!==item.id)||new Set(item.waiting).size!==item.waiting.length)throw Error('Check the tasks this one is waiting for.')
   item.epoch=input.epoch??0
   if(!Number.isSafeInteger(item.epoch)||item.epoch<0)throw Error('Check the current claim.')
   if(!Object.hasOwn(lanes,item.state)||item.plan&&!uuid.test(item.plan)&&!defaults.some(p=>p.id===item.plan)||item.message&&!uuid.test(item.message))throw Error('Check the plan and status.')
 }
 return item
}
async function claimTag(secret,id,epoch,name){
 if(typeof name!=='string'||!name.trim()||name.length>42)throw Error('Identify the worker claiming this task.')
 const encoded=await seal(secret,'claim/'+id+'/'+epoch,name.trim())
 return encoded.iv+'.'+encoded.box
}
// Notes are independent of mutable board revisions and the read-only PC
// projection. A retried add keeps its UUID even if it has since been removed.
export async function taskNotes(secret,post,command,board,author){
 const {id,action='list',key,noteId,before}=command
 if(!uuid.test(id)||!['list','add','delete'].includes(action))throw Error('Select a task and note action.')
 const task=board.cards.find(c=>c.id===id)
 if(!task)throw Error('This task is unavailable.')
 const args={id,action,...(task.linked?{jobs:board.revision}:{})}
 if(action==='add'){
   const text=typeof command.text==='string'&&command.text.trim()
   if(!uuid.test(key)||!text||text.length>4000||!author?.trim()||author.length>60)throw Error('Use a new note UUID and 1 to 4,000 characters.')
   const value={text,author:author.trim(),...timelineMetadata(command)}
   const encrypted=await seal(secret,'task-note/'+id+'/'+key,value)
   const tag=await hash(JSON.stringify([secret,id,key,value]))
   return post('board-notes',{...args,key,tag,...encrypted})
 }
 if(action==='delete'){
   if(!uuid.test(noteId))throw Error('Select the note UUID to delete.')
   return post('board-notes',{...args,noteId})
 }
 const result=await post('board-notes',{...args,before})
 const notes=await Promise.all(result.notes.map(async row=>{
   if(!uuid.test(row.id)||!Number.isSafeInteger(row.created))throw Error('Invalid task note.')
   const {text,author,...metadata}=await open(secret,'task-note/'+id+'/'+row.id,row)
   if(typeof text!=='string'||typeof author!=='string'||text.length>4000||author.length>60)throw Error('Invalid task note content.')
   return {id:row.id,author,text,created:row.created,...timelineMetadata(metadata)}
 }))
 return {id,notes,...(result.before?{before:result.before}:{})}
}
export async function claimChange(secret,{id,version,epoch},action,name,op=crypto.randomUUID()){
 if(!uuid.test(id)||!uuid.test(op)||!['claim','release'].includes(action)||!Number.isSafeInteger(version)||version<1||!Number.isSafeInteger(epoch)||epoch<0)throw Error('Use the current task version and claim number.')
 return {id,op,base:version,epoch,action,...(action==='claim'?{tag:await claimTag(secret,id,epoch+1,name)}:{})}
}
export async function packRow(secret,item,op=crypto.randomUUID(),claimAs){
 const {id,version:base}=item
 if(!uuid.test(op))throw Error('Missing change ID.')
 const value=id==='jobs'?item.rows:clean(item)
 // Independent goal metadata survives the old client's ordinary card write.
 const goal=id==='jobs'?undefined:value.goal
 if(id!=='jobs')delete value.goal
 const meta=id==='jobs'?{kind:'jobs'}:{kind:value.kind,epoch:value.epoch||0,parent:value.parent||null,plan:value.plan||null,
   waiting:value.waiting||[],finished:value.state==='done',archived:value.archived}
 if(claimAs!==undefined){
   if(meta.kind!=='card'||base!==0||meta.archived||meta.finished)throw Error('Only a new, open task can be claimed during creation.')
   meta.tag=await claimTag(secret,id,1,claimAs)
 }
 return {id,op,base,...meta,...await seal(secret,'record/'+id+'/'+(base+1)+'/'+op,value),
   ...(goal!==undefined?{goal:await seal(secret,'goal/'+id+'/'+(base+1)+'/'+op,goal)}:{})}
}
// Merge only caller-supplied fields against the authoritative observed record.
export async function saveBoardPatch(secret,post,command,view){
 const {id,key,version,claimAs}=command
 if(!uuid.test(id)||!uuid.test(key)||!Number.isSafeInteger(version)||version<0)throw Error('Use a task ID, current version and retry key.')
 const raw=view.rows.find(r=>r.id===id)
 const board=await unpackRows(secret,view.rows,{includeArchived:true})
 const old=[...board.cards,...board.plans].find(c=>c.id===id)
 if(old?.linked)throw Error('Linked tasks are read only.')
 const retry=raw?.op===key&&raw.revision===version+1
 if((raw?.revision??0)!==version&&!retry)throw Error('Task conflict. Read the current version before saving.')
 if(old&&command.kind!==undefined&&command.kind!==old.kind)throw Error('Task type cannot change.')
 if(command.epoch!==undefined&&old?.kind==='card'&&command.epoch!==old.epoch&&!(retry&&claimAs!==undefined&&command.epoch===0))throw Error('Task claim changed. Refresh the task.')
 const patched={...old,...Object.fromEntries(Object.entries(command).filter(([,v])=>v!==undefined)),version}
 if(retry&&claimAs!==undefined)patched.epoch=0
 const candidate=clean(patched)
 if(candidate.plan&&!defaults.some(p=>p.id===candidate.plan)&&!board.plans.some(p=>p.id===candidate.plan&&!p.archived))throw Error('This plan is unavailable.')
 if(candidate.archived&&board.cards.some(c=>!c.archived&&c.plan===id))throw Error('Move the tasks out of this plan first.')
 const expectedGoal=candidate.goal??null
 // Do not rewrite independent goal metadata unless specifically changed.
 if(!Object.hasOwn(command,'goal'))delete candidate.goal
 const comparable=(item)=>{const value=clean({...item,version:0,epoch:0});delete value.goal;return JSON.stringify(value)}
 const matches=item=>!!item&&comparable(item)===comparable(candidate)&&JSON.stringify(item.goal??null)===JSON.stringify(expectedGoal)
 if(retry&&!matches(old))throw Error('Retry key already belongs to different content. Read the task before changing it.')
 const packet=await packRow(secret,candidate,key,claimAs)
 requireGoalSupport(view,packet)
 const receipt=await post('board-write',packet)
 verifyGoalReceipt(receipt,packet)
 if(receipt?.ok!==true||receipt.revision!==version+1)throw Error('Task write receipt was not confirmed; reread before retrying.')
 let observed,reason
 try{const board=await unpackRows(secret,(await post('board-read',{})).rows,{includeArchived:true});observed=[...board.cards,...board.plans].find(c=>c.id===id)}catch{reason='Write acknowledged; readback unavailable. Reread before retrying.'}
 const verified=observed?.version===receipt.revision&&matches(observed)&&(candidate.kind!=='card'||observed.epoch===receipt.epoch)
 return {...receipt,id,verified,...(!verified?{reason:reason||'Write acknowledged; task changed after the receipt. Reread before another edit.',...(observed?{currentVersion:observed.version,currentEpoch:observed.epoch}:{})}:{})}
}
export function requireGoalSupport(response,packet){
 if(packet.goal!==undefined&&response?.goalMetadata!==1)throw Error('Update the board server before saving goal fields. Your draft is still here.')
}
export function verifyGoalReceipt(response,packet){
 if(packet.goal!==undefined&&(response?.goalRevision!==packet.base+1||response?.goalOp!==packet.op))throw Error('Goal metadata was not confirmed. Refresh and retry after the server update.')

}
export async function unpackRows(secret,rows,{includeArchived=false}={}){
 const out={cards:[],plans:[],revision:0}
 for(const row of rows){
   const {id,revision,op}=row
   const data=await open(secret,'record/'+id+'/'+revision+'/'+op,row)
   if(id==='jobs'){
     out.revision=revision;out.measured=row.updated
     for(const value of data)if(uuid.test(value.id)&&value.linked&&Object.hasOwn(lanes,value.state))out.cards.push({...value,priority:defaultPriority})
   }else{
     if(data.id!==id||data.version+1!==revision)throw Error('This board item failed verification.')
     const item=clean(data)
     if(row.goalRevision!=null){
       if(item.kind!=='card'||!Number.isSafeInteger(row.goalRevision)||row.goalRevision<1||row.goalRevision>revision||!uuid.test(row.goalOp)||typeof row.goalIv!=='string'||typeof row.goalBox!=='string')throw Error('Goal metadata failed verification.')
       const goal=await open(secret,'goal/'+id+'/'+row.goalRevision+'/'+row.goalOp,{iv:row.goalIv,box:row.goalBox})
       if(goal===null)delete item.goal
       else item.goal=cleanGoal(goal)
     }else if(row.goalOp!=null||row.goalIv!=null||row.goalBox!=null)throw Error('Goal metadata failed verification.')
     if(item.kind!==row.kind||(item.parent||null)!==(row.parent||null)||(item.plan||null)!==(row.plan||null)||
       !!row.finished!==(item.state==='done')||!!row.archived!==item.archived||JSON.stringify(item.waiting||[])!==(row.waiting||'[]'))throw Error('Task links failed verification.')
     if(item.kind==='card'){
       item.epoch=row.epoch||0
       if(row.claimed){
         const [iv,box]=row.claimed.split('.')
         item.claimedBy=await open(secret,'claim/'+id+'/'+item.epoch,{iv,box})
         item.mine=!!row.mine;item.claimedAt=row.claimedAt
       }
     }
     if(includeArchived||!item.archived)out[item.kind==='card'?'cards':'plans'].push({...item,version:revision,updated:row.updated})
   }
 }
 const protectedIds=new Set(out.cards.filter(c=>c.linked).map(c=>c.id))
 out.cards=out.cards.filter(c=>c.linked||!protectedIds.has(c.id))
 out.plans=out.plans.filter(p=>!protectedIds.has(p.id))
 for(const p of defaults)if(out.cards.some(c=>c.plan===p.id))out.plans.push(p)
 return out
}
export function taskIndex(board){
 const byId=new Map(board.cards.map(c=>[c.id,c])),children=new Map(),unlocks=new Map()
 const link=(map,id,c)=>{if(!map.has(id))map.set(id,[]);map.get(id).push(c)}
 for(const c of board.cards){
   if(c.parent)link(children,c.parent,c)
   for(const id of c.waiting||[])link(unlocks,id,c)
 }
 const unfinished=c=>(c.waiting||[]).filter(id=>byId.get(id)?.state!=='done')
 const available=c=>!c.linked&&!c.claimedBy&&c.state!=='done'&&!unfinished(c).length
 const leaves=items=>{
   const ids=new Set(items.map(c=>c.id))
   return items.filter(c=>!(children.get(c.id)||[]).some(child=>ids.has(child.id)))
 }
 return {byId,children,unlocks,unfinished,available,leaves}
}
export function boardQuery(board,query={}){
 const index=taskIndex(board)
 const brief=c=>c&&({id:c.id,title:c.title,version:c.version,epoch:c.epoch,claimedBy:c.claimedBy,mine:c.mine,state:c.state,plan:c.plan,parent:c.parent||undefined,owner:c.owner||undefined,due:c.due||undefined,priority:cleanPriority(c.priority),linked:c.linked})
 if(query.op==='ready'){
   const items=index.leaves(board.cards).filter(c=>index.available(c)&&c.state!=='review'&&(!query.plan||c.plan===query.plan))
   items.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||a.updated-b.updated)
   return {total:items.length,ready:items.slice(0,Math.min(50,Math.max(1,query.limit||8))).map(brief)}
 }
 if(query.op==='get'){
   const task=index.byId.get(query.id)
   if(!task)throw Error('Task unavailable.')
   return {task,parent:brief(index.byId.get(task.parent)),children:(index.children.get(task.id)||[]).map(brief),
     waiting:(task.waiting||[]).map(id=>brief(index.byId.get(id))),unlocks:(index.unlocks.get(task.id)||[]).map(brief),
     blockedBy:index.unfinished(task),claimable:index.available(task)}
 }
 return board
}
export function applyEdit(board,item){
 const k=item.kind==='plan'?'plans':'cards',list=board[k],next={...board,[k]:list.filter(x=>x.id!==item.id)}
 if(!item.archived)next[k].unshift({...item,version:item.version+1,updated:Date.now()})
 return next
}
