// A queue unit is a scheduling envelope. Each spelling has a separate
// prompt, system context, output, retry status and llama-server slot.
export const sparkSchema={type:'object',properties:{meanings:{type:'array',
 items:{type:'string',minLength:3,maxLength:120},minItems:0,maxItems:8}},
 required:['meanings'],additionalProperties:false}
const own=(dict,k)=>Object.hasOwn(dict,k)
export function evidence(word,dict){
 const direct=own(dict,word)?dict[word]:[]
 if(direct.length){
   const groups=Object.values(Object.groupBy(direct,t=>t.split(':')[0]))
   const senses=[]
   for(let n=0;n<10;n++)for(const group of groups)if(group[n])senses.push(group[n])
   return {root:word,notes:senses.slice(0,14)}
 }
 const rules=[['ies',['y']],['es',['','e']],['s',['']],['ied',['y']],['ed',['','e']],['ing',['','e']],['er',['','e']],['est',['','e']],['iest',['y']],['ly',['']],['ness',['']]]
 for(const [suffix,replacements] of rules){
   if(!word.endsWith(suffix))continue
   const stem=word.slice(0,-suffix.length)
   for(const r of replacements){
     const k=stem+r
     if(k.length>=3&&own(dict,k))return {root:k,notes:dict[k].slice(0,3)}
   }
 }
 return {notes:[]}
}
function outline(line){
 const p=line.indexOf(':')
 const tag=line.slice(0,p),body=line.slice(p+1).replace(/\([^)]{35,}\)/g,' ')
 // Short semantic cues, retaining units and numbers. Never hand the model
 // a complete source paragraph to echo as an entry.
 const words=body.toLowerCase().match(/[a-z0-9]+(?:[.-][a-z0-9]+)*/g)||[]
 const reduced=words.filter(w=>!/^(a|an|the|of|and|or|to|with|who|that|from|for|be|being|is|by|used|which|have|been|thing|something|person|having|its|are|has|usually|very|relating|especially|other|such|as|some|someone|his|her|one's)$/.test(w))
 const terms=[...new Set([...reduced.slice(0,8),...words.filter(w=>/\d/.test(w))])]
 return tag+' ['+terms.join(', ')+']'
}
export function wordPrompt(word,hints,revision=''){
 if(!/^[a-z]{2,24}$/.test(word))throw Error('Invalid spelling')
 const {root,notes}=evidence(word,hints)
 return [
   'What does "'+word+'" mean? Write a clear original dictionary entry in American English. Include the main everyday meaning first, then DISTINCT meanings and grammatical uses. Merge two descriptions of the same use. No filler. Quality matters more than the number of meanings.',
   notes.length?(root===word?'Keywords that may jog your memory, unordered and incomplete:':'Possible base "'+root+'". Check the form. Related keywords:')+'\n'+notes.map(outline).join(' / '):'If you cannot identify the word do not guess.',
   revision?'Correct these problems: '+revision:'',
   'Give only a meanings array inside a JSON object. Use a short explanatory phrase per meaning. No headword, labels or examples. Omit dubious uses. Preserve quantities exactly. If unknown return an empty array.',
   'Headword: '+word
 ].filter(Boolean).join('\n')
}
const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
export function inspectMeanings(word,result,hints){
 const {root,notes}=evidence(word,hints)
 const issues=new Set()
 let values=[]
 try{
   const data=JSON.parse(result.answer)
   if(!Array.isArray(data.meanings)||data.meanings.some(s=>typeof s!=='string'))throw Error()
   values=data.meanings.map(x=>x.trim())
 }catch{issues.add('invalid output')}
 if(result.limited)issues.add('truncated')
 if(values.length===0)issues.add('missing')
 if(new Set(values.map(normalize)).size!==values.length)issues.add('repeated')
 const cited=notes.join(' ').match(/\b\d+(?:[.,]\d+)*\b/g)||[]
 for(const sense of values){
   if(!/[a-z]+.*[a-z]+/i.test(sense)||sense.length>120||sense.length<4||/[{}|<>\x60]/.test(sense)||normalize(sense)===word)issues.add('malformed')
   const digits=sense.match(/\b\d+(?:[.,]\d+)*\b/g)||[]
   if(cited.length&&digits.some(value=>!cited.includes(value)))issues.add('number mismatch')
   if(notes.some(s=>normalize(s.split(': ').slice(1).join(': '))===normalize(sense)))issues.add('verbatim')
 }
 if(root===word&&notes.length===1&&cited.length===1&&!values.some(v=>v.includes(cited[0])))issues.add('check measurement')
 return {word,senses:values,flags:[...issues],evidence:!root?'none':root===word?'direct':'related'}
}
// Turtle assigns independent, single-word requests. The durable queue
// transports at most three of them together to share one loaded PC model.
export async function sparkWave({call,inv,hints,state,save,overlaps,exists,json}){
 const start=state.index,batches=inv.batches.slice(start,start+3)
 if(!batches.length)return false
 const words=batches.map(batch=>{
   if(batch.length!==1)throw Error('Expected an isolated spelling')
   return batch[0]
 })
 const commit=()=>{state.updated=new Date();save('progress.json',state)}
 const submit=async (list,repair)=>{
   const key=repair?state.requestKey+'.repair':'101.wordbase.spark3.v2.'+inv.hash.slice(0,10)+'.'+start+'.draft'
   const slots=list.map(item=>({word:item.word,prompt:wordPrompt(item.word,hints,repair?
     'Resolve these problems: '+item.flags.join(', ')+'. Put the common meaning first. Remove duplicates. Do not copy any note. Preserve exact numbers. Draft: '+item.senses.join(' / ').slice(0,500):'')}))
   const r=await call('submit_local_task',{model:'spark4',wordbaseSlots:slots,requestKey:key,think:false,team:false,
     prompt:'One isolated dictionary request per slot.',context:16384,persistent:true,quiet:true,isolatedContext:true,
     allowJev:false,allowResearch:false,title:'101GB · Spark '+(repair?'repair':'dictionary')+' · '+slots.map(s=>s.word).join(', ')})
   if(!r?.id)throw Error('No Spark receipt')
   if(repair)state.repair=r.id
   else{
     state.job=r.id;state.requestKey=key
     state.wave={start,words,started:Date.now(),count:words.length,promptVersion:2}
   }
   commit()
 }
 let failedRepair
 const read=async(id,list,repair=false)=>{
   const r=await call('read_local_task',{id})
   if(['running','queued'].includes(r.status))return null
   if(repair&&r.status==='failed'&&r.model==='spark4'){
     failedRepair={id,status:r.status,stage:r.stage}
     return []
   }
   if(r.status!=='completed'||r.model!=='spark4'){
     state.status=r.status==='completed'?'failed':r.status
     commit()
     return null
   }
   const results=JSON.parse(r.result)
   if(!Array.isArray(results)||results.length!==list.length||results.some((v,i)=>v.slot!==i||v.word!==list[i]))
     throw Error('Mismatched Spark slot receipt')
   return results
 }
 const grade=async result=>{
   const item=inspectMeanings(result.word,result,hints)
   const similar=await overlaps(item.senses)
   if(similar.length)item.flags.push('possible overlap')
   return item
 }
 if(!state.job){await submit(words.map(word=>({word})),false);return true}
 if(!state.wave||state.wave.start!==start||state.wave.words.join(' ')!==words.join(' '))throw Error('Wordbase cursor changed')
 const original=await read(state.job,words)
 if(!original)return state.status==='running'
 const checks=await Promise.all(original.map(grade))
 const redo=checks.filter(r=>r.flags.length)
 if(redo.length&&!state.repair){await submit(redo,true);return true}
 const fixes=state.repair?await read(state.repair,redo.map(r=>r.word),true):[]
 if(!fixes)return state.status==='running'
 const revised=await Promise.all(fixes.map(grade))
 const written=[]
 for(const [i,draft] of checks.entries()){
   const fix=revised.find(r=>r.word===draft.word)
   const best=fix&&fix.senses.length&&(!fix.flags.length||fix.flags.length<draft.flags.length)?fix:draft
   const entry={...best,status:best.flags.length?'unresolved':'draft',...(best===fix?{repaired:true}:{})}
   const receipt={job:state.job,model:'spark4',promptVersion:state.wave.promptVersion||1,edition:inv.edition,batch:start+i+1,slot:i,entries:[entry],
     raw:original[i].answer,seconds:original[i].seconds,
     ...(fix?{repair:{id:state.repair,originalFlags:draft.flags,raw:fixes.find(r=>r.word===draft.word).answer}}:
       failedRepair&&draft.flags.length?{repair:{...failedRepair,originalFlags:draft.flags}}:{})}
   const path='drafts/'+String(start+i+1).padStart(5,'0')+'.json'
   if(!exists(path))save(path,receipt)
   const disk=json(path)
   if(disk.job!==state.job||disk.slot!==i||disk.entries[0].word!==entry.word)throw Error('Word receipt mismatch')
   written.push(disk.entries[0])
 }
 const good=written.filter(e=>e.status==='draft').length
 if(state.wave.promptVersion===2&&!state.sparkV2){
   state.sparkV2={started:state.wave.started,firstIndex:start,words:0,flagged:0,retries:0}
 }
 if(state.wave.promptVersion===2){
   state.sparkV2.words+=written.length
   state.sparkV2.flagged+=written.length-good
   state.sparkV2.retries+=redo.length
   state.sparkV2.updated=Date.now()
 }
 const stats=state.spark??={waves:0,seconds:0,words:0,retries:0,flagged:0,withoutReference:0}
 stats.waves++;stats.seconds+=(Date.now()-state.wave.started)/1000
 stats.words+=written.length;stats.retries+=redo.length;stats.flagged+=written.length-good
 stats.withoutReference+=written.filter(e=>e.evidence==='none').length
 state.processed+=written.length;state.index+=written.length
 state.drafts+=good;state.unresolved+=written.length-good
 state.senses+=written.reduce((s,e)=>s+e.senses.length,0)
 state.lastJob=state.job;state.job=null;state.repair=null;state.wave=null
 state.status=state.index===inv.batches.length?'review':'running'
 commit()
 return state.status==='running'
}
