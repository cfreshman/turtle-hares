import {standby,canSpeak,canPaint,pictureKey,pictureModel} from './windows-standby.mjs'
import {desktopLabel,isLunaLight,workerName,secondAstra,localAgentName} from './models.mjs'
import {ownerSpeechAgent} from '../messages/local-speech.mjs'
import {readMacbrokeMingActivity} from '../KioskArchive/ming-activity.mjs'
// Luna's existing portrait and old reply edges use the original stable key.
export const profileKey=p=>isLunaLight(p)?'worker/gpt-6-luna/low/low':'worker/'+p.model+'/'+p.slot+'/'+p.thinking
export function mingEntry(h,observation){
 const task=h.rendering||(h.running?.task?.startsWith('image/')?h.running:null)
 const actual=observation?.state==='rendering'
 // A current process observation distinguishes generation from a queued or
 // transferring assignment. Missing/stale/unknown status uses the old fallback.
 const rendering=actual||(observation?.state!=='idle'&&!!(h.online&&task))
 return {key:'image/'+h.id,name:'Ming',render:h.renderer,role:'Image',host:h.computer,disabled:!h.online,
   status:actual?'Rendering':!h.online?'Offline':rendering?'Rendering':h.running?'Mac busy':'Connected',color:'#acb1ff',busy:rendering,
   ...(actual?{imageActivity:'rendering'}:{})}
}
export async function agentRoster({db,device,models,pool,inventory,backup=standby,dreams,aliases,piAgents,nativeStatus,mingActivity=readMacbrokeMingActivity}){
 const active=db.prepare("SELECT id,modified,json_extract(data,'$.phone.message') AS message,json_extract(data,'$.work.title') AS title,json_extract(data,'$.stage') AS stage,json_extract(data,'$.desktop.worker.threadId') AS worker, json_extract(data,'$.desktop.threadId') AS controller, json_extract(data,'$.work.state') AS hold FROM jobs WHERE json_extract(data,'$.phone.device')=? AND json_extract(data,'$.status')='needs_controller' ORDER BY json_extract(data,'$.updated') DESC").all(device)
 const primary=pool.primary()
 const latest=db.prepare("SELECT json_extract(data,'$.desktop.actor') AS actor FROM jobs WHERE json_extract(data,'$.phone.device')=? AND json_extract(data,'$.desktop.threadId')=? AND json_extract(data,'$.desktop.role')='orchestrator' ORDER BY modified DESC LIMIT 1").get(device,primary)
 const local=db.prepare("SELECT json_extract(data,'$.model') AS model FROM jobs WHERE json_extract(data,'$.status')='running' LIMIT 1").get()
 const rows=[]
 const piRows=piAgents?await piAgents():[];
 function state(thread){
   const jobs=active.filter(a=>(a.worker||a.controller)===thread)
   const native=nativeStatus?.(thread),idle=['idle','notLoaded'].includes(native?.state)&&Number.isFinite(native.at)&&jobs.every(j=>Number(j.modified)<=native.at)
   const refs=jobs.map(j=>({id:j.id,message:j.message,status:j.hold==='blocked'?'Waiting for input':idle&&j.stage==='Work in progress'?'Open checkpoint (desktop idle)':j.stage||'Open',title:j.title||undefined}))
   const requests=refs.filter((_,i)=>jobs[i].hold!=='blocked'),waiting=refs.filter((_,i)=>jobs[i].hold==='blocked')
   const n=requests.length
   return {requests,waiting,busy:!!n&&!idle,status:n?n+' open '+(n===1?'request':'requests')+(idle?' (desktop idle)':''):waiting.length?'Waiting for input':'No open requests',...(idle?{nativeStatus:native.state,nativeObservedAt:native.at}:{})}
 }
 rows.push({key:'coordinator',name:pool.coordinatorName?.()||latest?.actor||'Sol',role:'Coordinator',host:'PC',color:'#ffb02e',...state(primary)})
 for(const p of pool.profiles()){
   if(p.threadId===primary||p.retired)continue
   const name=workerName(p)
   rows.push({key:profileKey(p),name,host:'PC',role:secondAstra(p)?'Public projects':isLunaLight(p)||p.slot==='default'||name===p.actor?'Worker':p.slot,detail:p.model+' · '+p.thinking,color:p.slot==='default'?'#575dd6':'#c7aaf1',...state(p.threadId)})
 }
 for(const model of models().filter(x=>x.installed&&!x.retired&&!piRows.some(p=>p.localModel&&p.model===x.id))){
   const busy=local?.model===model.id
   rows.push({key:'local/'+model.id,name:localAgentName(model.id,model.name),role:model.worker?'Local worker':'Local lead',host:'PC',detail:model.name,
     color:model.worker?'#f8887d':'#52c8a8',busy,status:busy?'Running':model.loaded?'Loaded':'On disk'})
 }
 if(dreams?.enabled(device)){
   const state=await dreams.load(device).catch(()=>null)
   if(state){
     const busy=!!state.pending
     const phase=String(state.phase||'Getting ready')
     const status=busy||phase.startsWith('retry')?phase[0].toUpperCase()+phase.slice(1):'Listening'
     rows.push({key:'dreamer',name:'Dreamer',host:'PC',role:'Creative worker',color:'#cab8eb',status,busy,readOnly:true,
       detail:[state.writer||'qwen3:8b',state.last?.at?'Last piece '+new Date(state.last.at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):null].filter(Boolean).join(' · ')})
   }
 }
 const hosts=await inventory().catch(()=>null)
 for(const h of hosts?.computers||[]){
   const busy=!!h.running,available=h.online
   const task=busy&&h.running.task?.startsWith('image/')?'Rendering':busy?'Working':'Connected'
   const host=h.computer,link=h.chat?.link
   const local=(h.chat?.targets||[]).filter(t=>['ollama','llama.cpp','mlx'].includes(t.provider)).map(({provider,model,label})=>({provider,model,...(label?{label}:{})}))
   rows.push({key:'mac/'+h.id,link,local,localOnly:h.mode!=='codex',model:h.model,disabled:!available||!link||h.mode!=='codex'&&!local.length,name:h.mode==='codex'?desktopLabel(h.model):h.model||'Worker',host,role:'Worker',
     status:available?task:'Offline',busy:busy&&available,offline:!available,detail:[h.model,h.version?'v'+h.version.split('.').at(-1):null].filter(Boolean).join(' · '),color:h.renderer?'#9fc5ff':'#ffb6d6'})
   if(h.renderer)rows.push(mingEntry(h,h.renderer==='ming-image-0.2-design'&&String(h.computer).toLowerCase()==='macbroke'?mingActivity():undefined))
   const ready=canSpeak(h)||canPaint(h)?await backup.ready().catch(()=>null):null
   if(canPaint(h)&&ready?.image)rows.push({key:pictureKey,name:'DreamShaper 8',role:'Image',host:'PC',link:h.id,model:pictureModel,
     detail:'macbroke is offline. Describe a square picture or start with 16:9 or 9:16. Up to 1,400 characters.',status:'Windows backup',color:'#9273c5'})
   if(canSpeak(h)&&ready?.speech)rows.push({key:'speech/'+h.id,link,name:h.speech,role:'Speech',host:'PC',status:'Windows backup',detail:'macold is offline. Using the same stock voices on Windows.',color:'#ffbf8a'})
   else if(h.speech)rows.push({key:'speech/'+h.id,link,name:h.speech,role:'Speech',host,disabled:!available||!h.chat?.link,status:available?task:'Offline',color:'#ffbf8a',busy})
   if(host==='macold'&&h.speech)rows.push({key:ownerSpeechAgent,link,name:'My Voice',role:'Speech',host,
     disabled:!available||!link||h.mode!=='codex'||h.chat?.access!=='full',
     status:available?task:'Offline',color:'#d8a9ed',busy})
 }
 rows.push(...piRows)
 const names=await aliases?.(device)
 return rows.map(row=>names?.[row.key]?.length?{...row,monikers:names[row.key]}:row)
}
