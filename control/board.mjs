import {machine as thMachineConfig} from "../config/machines.mjs"
import {ordinaryTask} from './dictionary-queue.mjs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {boardKey,packRow,unpackRows,claimChange,taskNotes,boardQuery,recommendGoalIntake,requireGoalSupport,verifyGoalReceipt,saveBoardPatch} from '../messages/public/board-data.mjs'
import {surveyTable,occupiedBounds,tableItem,tableMetadata} from '../messages/site/public/table-data.mjs'
import {readTableCatalog,tableView,saveTable,queryTable,saveTableMetadata} from '../messages/site/public/table-wire.mjs'
const idPattern=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const stateFor={running:'doing',queued:'todo',waiting_for_research:'review',paused:'todo',failed:'review',needs_input:'review',awaiting_review:'review',completed:'done',answered:'done'}
const cache=new WeakMap()
const request=link((thMachineConfig.hubOrigin))
let authorization
async function access(){
 if(!authorization)authorization=(async()=>{
   const desk=await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal'))
   if(!desk)throw Error('No PC identity.')
   return {secret:await boardKey(desk.token),post:(name,args)=>request(name,args,desk.token)}
 })().catch(e=>{authorization=null;throw e})
 return authorization
}
// Keep a small local index of only explicitly tracked jobs. Never publish
// private transcripts, generated answers, source files or prompts.
export async function storedCard(id){
 const {secret,post}=await access()
 const {rows}=await post('board-read',{})
 return boardQuery(await unpackRows(secret,rows.filter(r=>r.kind==='card')),{op:'get',id})
}
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS board_jobs(id TEXT PRIMARY KEY,title TEXT,created INT);
   CREATE TABLE IF NOT EXISTS board_links(id TEXT PRIMARY KEY, parent TEXT, owner TEXT, stage TEXT);`)
}
function organize({db,read,continuity},command){
 const {id,related=[],owner='',stage=''}=command
 if(!idPattern.test(id)||!Array.isArray(related)||related.length>20||related.includes(id)||typeof owner!=='string'||owner.length>42||!['','todo','doing','review'].includes(stage))throw Error('Invalid tracking details.')
 const job=read(id)
 if(job.workflow==='dictionary'||!db.prepare('SELECT 1 FROM jobs WHERE id=? AND '+ordinaryTask(db)).get(id))throw Error('Routine work stays in Dictionary.')
 if(!continuity.owns(job)||job.desktop?.state==='withdrawn'||job.status==='cancelled')throw Error('That job is no longer available.')
 const local=job.type==='local'
 if(local){
   if(related.length||job.phone||job.sourceRequest||!job.title||job.body?.messages?.[0]?.content?.includes(job.title)&&!job.persistence?.named)throw Error('Choose a named, independent local task.')
 }else if(!job.work||!job.phone||job.status!=='needs_controller')throw Error('Select an open work checkpoint.')
 for(const other of related){
   const r=read(other)
   if(!r.work||r.status!=='needs_controller'||r.phone?.device!==job.phone.device||!continuity.owns(r))throw Error('Only related active work from this phone can be grouped.')
 }
 init(db)
 db.exec('BEGIN IMMEDIATE')
 try{
   db.prepare('INSERT OR REPLACE INTO board_jobs VALUES(?,?,?)').run(id,(job.work?.title||job.title).slice(0,110),Date.now())
   const link=db.prepare('INSERT OR REPLACE INTO board_links VALUES(?,?,?,?)')
   db.prepare('DELETE FROM board_links WHERE parent=?').run(id)
   link.run(id,null,owner.trim(),stage)
   for(const other of related)link.run(other,id,'','')
   db.exec('COMMIT')
 }catch(err){db.exec('ROLLBACK');throw err}
 return {tracked:id,related:related.length}
}
export function jobCards({db,read,mobile,continuity}){
 init(db)
 const work=continuity.snapshot({limit:180,includeFacts:false})
 const add=db.prepare('INSERT INTO board_jobs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title WHERE title<>excluded.title')
 const visible=db.prepare('SELECT 1 FROM jobs WHERE id=? AND '+ordinaryTask(db))
 const active=new Map()
 for(const item of [...work.active,...work.attention]){
   if(!item.id||!item.title||!visible.get(item.id))continue
   active.set(item.id,item)
   add.run(item.id,item.title.slice(0,110),Date.now())
 }
 const result=[]
 const libraryJob="json_extract(j.data,'$.type')='local' AND b.title GLOB '101GB · *'"
 const priority="CASE WHEN json_extract(j.data,'$.status') IN ('answered','completed','cancelled') THEN 1 ELSE 0 END, j.modified DESC"
 const items=db.prepare(`SELECT * FROM (SELECT b.id,b.title,b.created,l.parent,l.owner,l.stage as placement,
       json_extract(j.data,'$.reviews[#-1].verdict') verdict,json_extract(j.data,'$.reviews[#-1].feedback') feedback,
       j.modified as updated,json_extract(j.data,'$.type') type,json_extract(j.data,'$.status') status,
       json_extract(j.data,'$.stage') stage,json_extract(j.data,'$.model') model,json_extract(j.data,'$.stats.limited') limited,
       json_extract(j.data,'$.desktop.actor') actor,json_extract(j.data,'$.desktop.state') delivery,
       json_extract(j.data,'$.desktop.worker.actor') worker,json_extract(j.data,'$.work') work,
       json_extract(j.data,'$.phone.device') device,json_extract(j.data,'$.phone.message') message,
       json_extract(j.data,'$.sourceRequest') sourceRequest,json_extract(j.data,'$.answeredBy') answeredBy
       ,(${libraryJob}) as library,ROW_NUMBER() OVER (PARTITION BY (${libraryJob}) ORDER BY ${priority}) AS positionInBoard
       FROM board_jobs b JOIN jobs j ON b.id=j.id LEFT JOIN board_links l ON l.id=b.id
       WHERE ${ordinaryTask(db,'b.id')}) WHERE positionInBoard<=180 ORDER BY positionInBoard`).all()
 for(const j of items){
   if(j.parent&&active.has(j.parent)||j.answeredBy||j.delivery==='withdrawn'||j.status==='cancelled')continue
   if(j.device){
     j.phone={message:j.message,device:j.device}
     if(!mobile?.owns(j.device)||!continuity.owns(j))continue
   }
   if(j.sourceRequest){
     let origin;try{origin=read(j.sourceRequest)}catch{continue}
     if(!continuity.owns(origin)||origin.desktop?.state==='withdrawn')continue
   }
   if(j.work)j.work=JSON.parse(j.work)
   if(j.type!=='local'&&!j.work&&j.status!=='answered')continue
   const cutoff=j.limited&&j.status==='completed'
   const rejected=j.status==='needs_input'&&j.verdict==='reject'
   const state=rejected?'todo':cutoff||j.work?.state==='blocked'?'review':j.work?(j.placement||'todo'):stateFor[j.status]
   if(!state)continue
   const owner=j.worker||j.owner||j.model||j.actor||'PC'
   const current=active.get(j.id),position=current?.position
   const notes=rejected?'Changes requested · '+j.feedback:j.work?.next||({answered:'Answered',completed:'Completed',failed:'Check the local task',needs_input:'Waiting for input',waiting_for_research:'Waiting for research',awaiting_review:'Report ready for review.',queued:position?'Queue position '+position:'Waiting for the local model.'})[j.status]||j.stage||''
   const progress=j.status==='running'&&current?.progress?.total>0?[current.progress.processed,current.progress.total]:null
   result.push({id:j.id,kind:'card',linked:true,version:0,title:j.title,owner,state,notes:cutoff?'Output stopped at the answer limit. The report is incomplete.':notes.slice(0,260),
      plan:j.library?thMachineConfig.libraryPlan:j.type==='local'?'reviews':'desk',status:rejected?'changes_requested':cutoff?'incomplete':j.status,blocked:!!cutoff||j.work?.state==='blocked',message:j.message||undefined,updated:j.updated,progress,position})
 }
 return result
}
const waits=new WeakMap()
export function mirror(context){
 const {db}=context
 let timer,fast=false,active=false,last=0,retries=0
 try{active=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='board_connected'").get()}catch{}
 function schedule(job){
   if(!active&&!cache.has(db))return
   const urgent=!job||!['running','queued'].includes(job.status)
   if(timer&&(fast||!urgent))return
   clearTimeout(timer);fast=urgent
   const delay=urgent?1250:Math.max(4000,30000-(Date.now()-last))
   timer=setTimeout(async()=>{
     timer=null;fast=false;last=Date.now()
     try{await workspace(context,{command:{op:'refresh'}});retries=0}
     catch{if(++retries<4)schedule({status:'queued'})}
   },delay)
   timer.unref()
 }
 if(active)schedule()
 return schedule
}
// Job status is an encrypted read-only projection. Edits to board cards have
// no path to the inference queue, command execution, pairing or deployment.
export async function workspace(context,args={},connection){
 const {db}=context
 const turn=(waits.get(db)||Promise.resolve()).catch(()=>{}).then(()=>exchange(context,args,connection))
 waits.set(db,turn)
 try{return await turn}finally{if(waits.get(db)===turn)waits.delete(db)}
}
async function exchange(context,{device,command,actor,noteAuthor}={},connection){
 const {db,mobile}=context
 if(device!==undefined&&(!device||!mobile?.owns(device)))throw Error('Device is no longer paired.')
 if(command?.op==='track'){
   if(device!==undefined)throw Error('PC only.')
   return organize(context,command)
 }
 const {secret,post:send}=connection||await access()
 const post=(op,payload)=>send(op,{...payload,actor})
 // Table is a separate content collection. No task claims or work dispatch.
 if(['table-read','table-list','table-survey'].includes(command?.op)){
   const catalog=await readTableCatalog(secret,post)
   if(device!==undefined&&!mobile.owns(device))throw Error('Device changed.')
   if(command.op==='table-list'){
     const offset=command.offset??0,limit=command.limit??40
     if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Use a valid directory page.')
     const directory=catalog.tables.filter(t=>command.includeArchived===true||!t.archived)
     const tables=directory.slice(offset,offset+limit).map(t=>{const items=catalog.items.filter(n=>n.table===t.id&&!n.archived);return {...t,count:items.length,bounds:occupiedBounds(items)}})
     return {tables,total:directory.length,...(offset+tables.length<directory.length?{next:offset+tables.length}:{})}
   }
   if(command.id){const item=catalog.items.find(n=>n.id===command.id&&!n.archived);return {table:item?.table??command.table??'table',item:item||null}}
   if(command.op==='table-survey'){const view=tableView(catalog,command.table??'table');return {metadata:view.metadata,...surveyTable(view.items)}}
   if(command.table==='all'){if(!command.search?.trim())throw Error('Cross-table search requires text.');return queryTable({id:'all',items:catalog.items},command)}
   return queryTable(tableView(catalog,command.table??'table'),command)
 }
 if(['table-metadata-save','table-archive'].includes(command?.op)){
   if(device!==undefined)throw Error('The paired viewer is read-only.')
   const {base,key}=command
   const archiving=command.op==='table-archive'
   if(archiving&&(!idPattern.test(command.id)||typeof command.archived!=='boolean'||!Number.isSafeInteger(base)||base<1))throw Error('Archive or restore an existing non-Main Table by exact ID and revision.')
   const metadata=archiving?{id:command.id,archived:command.archived}:command.metadata
   if(!Number.isSafeInteger(base)||base<0||!metadata||!idPattern.test(key))throw Error('Use a Table ID, revision and retry key.')
   const {tables}=await readTableCatalog(secret,post)
   const previous=tables.find(t=>t.id===metadata.id)
   if(archiving&&!previous)throw Error('Table not found.')
   if((previous?.revision??0)!==base)throw Error('Refresh the Table metadata.')
   if(!archiving&&Object.hasOwn(metadata,'archived'))throw Error('Use table-archive to change archive state.')
   const candidate=tableMetadata({...previous,...metadata,revision:base+1})
   const receipt=await saveTableMetadata(secret,post,{base,key,metadata:candidate})
   if(receipt?.ok!==true||receipt.revision!==candidate.revision)throw Error('Table metadata write receipt was not confirmed; reread before retrying.')
   let observed,reason
   try{observed=(await readTableCatalog(secret,post)).tables.find(t=>t.id===candidate.id)}catch{reason='Write acknowledged; readback unavailable. Reread before retrying.'}
   const verified=!!observed&&JSON.stringify(tableMetadata(observed))===JSON.stringify(candidate)
   return {...receipt,id:candidate.id,metadata:candidate,verified,...(!verified?{reason:reason||'Write acknowledged; metadata changed after the receipt.',...(observed?{currentRevision:observed.revision}:{})}:{})}
 }
 if(command?.op==='table-save'){
   if(device!==undefined)throw Error('The paired viewer is read-only.')
   const {base,item,key}=command
   if(!Number.isSafeInteger(base)||base<0||!item||!idPattern.test(item.id)||!idPattern.test(key))throw Error('Use a Table item ID, revision and retry key.')
   const catalog=await readTableCatalog(secret,post)
   const previous=base>0?catalog.items.find(n=>n.id===item.id):null
   if(base>0&&previous?.revision!==base)throw Error('Refresh the Table item before editing.')
   if(base===0&&(!Object.hasOwn(item,'table')||typeof item.table!=='string'))throw Error('Creating a Table item requires item.table: the exact ID from table-list (Main is table). Nothing was saved.')
   if(base===0&&(!Object.hasOwn(item,'body')||typeof item.body!=='string'))throw Error('Creating a Table item requires explicit item.body. Notes need nonempty text; use an intentional empty string only for a supported title-only or attached item. Nothing was saved.')
   const author=noteAuthor||'PC',merged={...previous,...item,author:previous?.author||author,editedBy:author,revision:base+1}
   const table=merged.table
   if(typeof table!=='string'||!catalog.tables.some(t=>t.id===table))throw Error('Table not found. Use its exact ID from table-list, not its name. Nothing was saved.')
   if(merged.kind==='note'&&(base===0||Object.hasOwn(item,'body')||previous?.kind!=='note')&&!(typeof merged.body==='string'&&merged.body.trim())&&!(base>0&&merged.archived===true&&previous?.kind==='note'&&!previous.body.trim()))throw Error('Notes need nonempty body text. Nothing was saved.')
   const candidate=tableItem(merged)
   const receipt=await saveTable(secret,post,{base,key,item:candidate})
   if(receipt?.ok!==true||receipt.revision!==candidate.revision)throw Error('Table write receipt was not confirmed; reread before retrying.')
   // An acknowledged revision is not enough to claim the intended placement/content.
   // A concurrent edit or failed read must not imply that a second write is needed.
   let observed,reason;try{observed=(await readTableCatalog(secret,post)).items.find(n=>n.id===candidate.id)}catch{reason='Write acknowledged; readback unavailable. Reread before retrying.'}
   const comparable=n=>{const {updated,...fields}=n;return JSON.stringify(tableItem(fields))}
   const verified=!!observed&&observed.revision===candidate.revision&&comparable(observed)===comparable(candidate)
   return {...receipt,id:candidate.id,table:candidate.table,bodyLength:candidate.body.length,preview:candidate.body.slice(0,300),verified,...(!verified?{reason:reason||'Write acknowledged; current item differs from this receipt. Reread before another edit.',...(observed?{currentRevision:observed.revision,currentTable:observed.table}:{})}:{})}
 }
 if(['claim','release'].includes(command?.op)){
   const packet=await claimChange(secret,command,command.op,command.name,command.key)
   return post('board-hold',packet)
 }
 if(command?.op==='goal-intake'){
   // The bridge checks the original paired job and caller before this
   // data-only recommendation. No refresh/write/claim/execution is needed.
   if(device!==undefined)throw Error('PC intake only.')
   const {rows}=await post('board-read',{})
   return recommendGoalIntake(await unpackRows(secret,rows),command)
 }
 const jobs=jobCards(context)
 const fingerprint=createHash('sha256').update(JSON.stringify(jobs)).digest('hex')
 const cached=cache.get(db)
 if(command?.op==='refresh'&&fingerprint===cached?.fingerprint)return {refreshed:true,revision:cached.revision}
 const view=await post('board-read',command?.op==='refresh'?{jobsOnly:true}:{})
 let rows=view.rows||[]
 let revision=view.revision??rows.find(r=>r.id==='jobs')?.revision??0
 if(cached?.fingerprint!==fingerprint||cached?.revision!==revision){
   if(device!==undefined&&!mobile.owns(device))throw Error('Device changed.')
   const payload=await packRow(secret,{id:'jobs',version:revision,rows:jobs})
   const result=await post('board-write',payload)
   revision=result.revision
   cache.set(db,{fingerprint,revision})
   if(!connection)db.exec('CREATE TABLE IF NOT EXISTS board_connected(version INTEGER)')
   rows=[{...payload,revision,updated:Date.now()},...rows.filter(r=>r.id!=='jobs')]
 }
 if(command?.op==='refresh')return {refreshed:true,revision}
 if(command?.op==='save'){
   if(!idPattern.test(command.id)||!idPattern.test(command.key)||jobs.some(j=>j.id===command.id))throw Error('Invalid or linked card.')
   return saveBoardPatch(secret,post,command,{...view,rows})
 }
 const board=await unpackRows(secret,rows)
 if(command?.op==='notes'){
   if(device!==undefined&&command.action!=='list')throw Error('Only board agents may change task notes.')
   return taskNotes(secret,post,command,board,noteAuthor||'PC')
 }
 return boardQuery(board,command)
}
// Only the approved encrypted phone channel can receive this derived board key.
// It is distinct from both the desktop bearer credential and the chat keys.
export async function sendBoard({message,keys,connected,load,send}){
 if(!connected()||!idPattern.test(message.id))return
 const {secret}=await access()
 if(!connected())return
 let refreshed=false,revision
 try{({refreshed,revision}=await load({op:'refresh'}))}catch{}
 if(!connected())return
 const response=await keys.seal({kind:'workspace',body:'Workspace',reply:message.id,boardKey:message.link?secret:undefined,refreshed,revision})
 if(connected())await send(response)
}

