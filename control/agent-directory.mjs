import {createHash} from 'node:crypto'
import {agentRoster,profileKey} from './agent-panel.mjs'
import {desktopLabel} from './models.mjs'

// Refs are derived from stable panel keys, never a position in the list.
// Neither the underlying machine/thread IDs nor profile connection data go to Jev.
export const shortRef=key=>'a_'+createHash('sha256').update('phone-recipient/'+key).digest('hex').slice(0,12)
export const addressLabel=s=>String(s||'').toLowerCase().replace(/[·,()/._–—-]+/g,' ').replace(/\s+/g,' ').trim()
const extra={
 'local/qwen4':['qwen','qwen4','qwen 4','quen','quen 4','gwen','gwen 4'],
 'local/glimmer':['glimmer','muse glimmer','muse','turtle'],
 'local/spark4':['spark','spark4','spark 4','spark x2.6'],
 'worker/gpt-6-luna/low/low':['luna','luna low','luna lo','lunar light','luna lite','luna light','luna medium','lunar medium','lunar max'],
 'worker/gpt-6.2-sol/default/medium':['sol medium','sol light','soul light','sol lite','soul lite','soul medium'],
 coordinator:['coordinator','orchestrator','codex']
}
function aliasesFor(row,pool,worker){
 const {key,name}=row,kind=key.split('/')[0]
 const names=new Set([name,...(row.monikers||[]),...(extra[key]||[])])
 if(worker)names.add(desktopLabel(worker.model))
 if(kind==='coordinator'&&pool?.coordinatorActor?.())names.add(pool.coordinatorActor())
 if(worker?.slot==='repo-discovery'){names.add('repo scout');names.add('repo discovery')}
 if(kind==='speech')names.add(name.split(' ')[0])
 if(kind==='local')names.add(key.slice(6))
 return [...new Set([...names].map(addressLabel).filter(Boolean))]
}

// Search the same current registered roster as agent_roster. Match ranking is
// informational only: ambiguous names return all matching stable keys.
export function searchAgentRoster(rows,query,{pool,models=[]}={}){
 if(typeof query!=='string'||!query.trim())throw Error('Enter an agent name or stable key.')
 const raw=query.trim().replace(/^@/,'').toLowerCase(),needle=addressLabel(raw)
 if(!needle)throw Error('Enter an agent name or stable key.')
 const workers=new Map((pool?.profiles?.()||[]).map(p=>[p.threadId===pool?.primary?.()?'coordinator':profileKey(p),p]))
 const localModels=new Map(models.map(m=>['local/'+m.id,m]))
 const results=[]
 for(const row of rows){
   if(typeof row?.key!=='string'||typeof row.name!=='string')continue
   const key=row.key.toLowerCase(),name=addressLabel(row.name),worker=workers.get(row.key),local=localModels.get(row.key)
   const aliases=aliasesFor(row,pool,worker)
   const rank=key===raw?0:name===needle?1:aliases.includes(needle)?2:aliases.some(a=>a.startsWith(needle))||key.startsWith(raw)?3:aliases.some(a=>a.includes(needle))||key.includes(raw)?4:Infinity
   if(!Number.isFinite(rank))continue
   const model=row.model||worker?.model||local?.id,provider=row.provider||worker?.provider||local?.provider
   const match={key:row.key,name:row.name,role:row.role,host:row.host,available:!(row.disabled||row.offline||(row.key.startsWith('worker/')&&!worker)),status:row.status,
     ...(typeof row.busy==='boolean'?{busy:row.busy}:{}),...(row.readOnly?{readOnly:true}:{}),...(row.offline?{offline:true}:{}),
     ...(typeof model==='string'&&model?{model}:{}),...(typeof provider==='string'&&provider?{provider}:{}),...(row.detail?{detail:row.detail}:{}),
     aliases:aliases.filter(a=>a!==name)}
   results.push({rank,match})
 }
 return results.sort((a,b)=>a.rank-b.rank||a.match.name.localeCompare(b.match.name)||a.match.key.localeCompare(b.match.key)).map(x=>x.match)
}
export async function routingRoster({db,device,models,pool,inventory=async()=>null,aliases,piAgents}){
 const rows=await agentRoster({db,device,models,pool,inventory,aliases,piAgents})
 // Keep an unavailable address for the retired name, but never expose it in the active roster.
 const previous=pool.formerCoordinator?.()
 if(previous?.retired)rows.push({key:profileKey(previous),name:previous.actor||desktopLabel(previous.model),role:'Retired',host:'PC',disabled:true,readOnly:true})
 const workers=new Map(pool.profiles().map(p=>[profileKey(p),p]))
 const primary=pool.byName?.()
 return rows.map(row=>{
   const {key,name,role,host}=row,ref=shortRef(key)
   const worker=workers.get(key)
   const kind=key.split('/')[0]
   const enabled=!(row.disabled||row.offline||kind==='worker'&&!worker)
   const aliasNames=aliasesFor(row,pool,worker)
   const preferred=!!worker&&primary?.threadId===worker.threadId
   const qualifiers=[host,role,worker?.slot,worker?.thinking].filter(Boolean)
   // Spoken forms identify Neutrino to Jev; they do not alter deterministic routing aliases.
   const monikers=row.provider==='th-mac-neutrino'&&row.model==='neutrino-2'?[...new Set([...(row.monikers||[]),'Nematron','Nemotron'])]:row.monikers
   const descriptor={ref,name,role,host,enabled,chat:['coordinator','worker','local','pi','mac','runtime'].includes(kind),...(monikers?{monikers}:{}),...(preferred?{preferred:true}:{})}
   return {key,kind,row,ref,enabled,preferred,descriptor,aliases:aliasNames,
     qualifiers:qualifiers.map(addressLabel),worker:worker&&{...worker,actor:desktopLabel(worker.model)}}
 })
}

// Ignore conversational introductions only at the beginning. The rest must
// still look like direct speech, so “why do I see …” never becomes an address.
const lead=/^(?:by the way|btw|one more thing|quick question|all right|alright|okay|ok|hey|hi|hello|yo|dude|please|so|well|oh|also|actually|anyway|now|wait|look|yeah|um|uh|and)(?=[\s.,:!?…—–-])[\s.,:!?…—–-]+/i
const speech=/^(?:$|\s*[,.:!?…—–-]|\s+(?:please|(?:can|could|would|will|are|have|did) (?:you|we)|how|why|what|when|where|who|any update|status|is there|do you|I|you|take|do|tell|check|look|go|give|make|fix|show|draw|run|read|say|explain|help|send|try|build|find|write|start|stop|review|keep|continue|let|use|create)\b)/i
const normalize=s=>s.toLowerCase().replace(/\s+/g,' ').trim()
const escape=s=>s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&')
const terms=s=>s.split(' ').map(escape).join('[\\s._-]+')
export function addressedAgent(text,entries){
 let input=normalize(text)
 while(lead.test(input))input=input.replace(lead,'')
 const at=input.startsWith('@')
 if(at)input=input.slice(1)
 const hits=[]
 for(const target of entries){
   for(const alias of target.aliases){
     const names=[terms(alias)]
     for(const part of new Set(target.qualifiers)){
       const q=terms(part)
       names.push(terms(alias)+'(?:\\s*[,·:(]\\s*|\\s+)(?:(?:on|at|the|on the)\\s+)?'+q+'\\)?',q+'\\s+'+terms(alias))
     }
     for(const pattern of names){
       const match=new RegExp('^'+pattern+'(?=$|[\\s,.!?…:—–-])','i').exec(input)
       if(!match)continue
       const rest=input.slice(match[0].length)
       if(!at&&!speech.test(rest))continue
       hits.push({target,length:match[0].length})
     }
   }
 }
 if(!hits.length)return
 const length=Math.max(...hits.map(h=>h.length))
 const matches=[...new Set(hits.filter(h=>h.length===length).map(h=>h.target))]
 if(matches.length===1)return matches[0]
 const named=matches.filter(x=>addressLabel(x.row.name)===addressLabel(input.slice(0,length)))
 return matches.find(x=>x.kind==='coordinator')||(named.length===1?named[0]:undefined)||matches.find(x=>x.preferred)||
   (matches.filter(x=>x.kind==='worker').length===1?matches.find(x=>x.kind==='worker'):null)||{ambiguous:true}
}

// Speech recognition can flatten a vocative into a filler phrase. Apply
// the correction only to a dictated phrase leading into a request.
export function addressedAgents(text,entries){
 if(typeof text!=='string')return
 const targets=[]
 for(const part of text.split(/\s+(?:and|&)\s+|\s*,\s*/i)){
   const target=addressedAgent(part,entries)
   if(!target||target.ambiguous){if(targets.length)break;return}
   if(!targets.some(x=>x.key===target.key))targets.push(target)
 }
 return targets.length>1?targets:undefined
}

export function dictatedAgent(text,entries){
 let input=normalize(text)
 while(lead.test(input))input=input.replace(lead,'')
 const horse=entries.find(entry=>entry.row.name==='Horse'&&entry.enabled)
 if(horse&&/^(?:of course|course|a horse)[,.:!?…—–\s-]+(?:(?:can|could|would|will) you|figure out|look at|check|tell me|show me|help me|fix)\b/i.test(input))return horse

 const afterPause=/["“”]/.test(input)?[]:input.split(/[.!?]+\s+/).slice(1)
 for(const clause of afterPause){
   if(/^(?:["“'‘]|(?:he|she|they|it|you) said\b)/i.test(clause))continue
   const direct=addressedAgent(clause,entries)
   if(direct)return direct
 }
 const closing=/^(?:what do you think|are you there|do you hear me|can you take this|can you help)(?:[?,.!…—–\s-]+)([^.!?]+)[.!?]*$/i.exec(input)
 return closing?addressedAgent(closing[1],entries):undefined
}
