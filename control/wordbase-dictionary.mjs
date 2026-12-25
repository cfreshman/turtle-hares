import {machine as thMachineConfig} from "../config/machines.mjs"
// One resumable local queue. Generated senses stay in review outside the editions.
import {readFileSync as read,writeFileSync as write,existsSync as exists,renameSync,mkdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {similarity} from './novelty.mjs'
import {sparkWave} from './wordbase-spark.mjs'
import {deferBatch} from './chat-headroom.mjs'
import {withController,waitForTask} from '../controller.cjs'

const dir=join((process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"))+'-operations','1gb','wordbase')
const at=name=>join(dir,name),json=name=>JSON.parse(read(at(name),'utf8'))
const save=(name,x)=>{const tmp=at(name+'.'+process.pid+'.tmp');write(tmp,JSON.stringify(x)+'\n');renameSync(tmp,at(name))}
const sha=s=>createHash('sha256').update(s).digest('hex')
const edition='NWL2023',rev='97762d839f553389b1c8a7c72825106ff0c9ef96'
const exec=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',windowsHide:true,maxBuffer:55000000})
const hash='d2225debdec597fa6c136aabd2fb13a4ef6ae4569d21e8641ad0766de1d72f25'
const pilot='king queen royalty fish smelly woman history water light right sound chess crown apple crane smell whale train plant state watch cloud glass match heart house press round break'.split(' ')
function initialize(){
 mkdirSync(at('drafts'),{recursive:true})
 const base='Workspace/portfolio-analysis/grounding/personal-public'
 const git=s=>exec('git',['-C',base,'show',rev+':public/lib/dict/'+s])
 const src=git('scrabble.txt'),ref=JSON.parse(git('english-source.json'))
 assert.equal(ref.edition,edition);assert.equal(sha(src),hash);assert.equal(ref.sha256,hash)
 const official=src.split(/\r?\n/).map(w=>w.trim()).filter(w=>w&&!w.startsWith('#'))
 const words=new Set(official)
 assert.equal(words.size,196601);assert.equal(words.size,official.length)
 assert(official.every(w=>/^[a-z]+$/.test(w)));assert(pilot.every(w=>words.has(w)))
 const archive=at('wn3.1.dict.tar.gz')
 assert.equal(sha(read(archive)),'3f7d8be8ef6ecc7167d39b10d66954ec734280b5bdcd57f7d9eafe429d11c22a')
 const hints=new Map()
 for(const pos of ['noun','verb','adj','adv']){
   const lines=exec('tar.exe',['-xOf',archive,'dict/data.'+pos]).split(/\r?\n/)
   if(pos==='noun')write(at('WORDNET-LICENSE.txt'),lines.filter(l=>/^\s+\d+\s/.test(l)).join('\n')+'\n')
   for(const line of lines){
     if(!/^\d{8} /.test(line))continue
     const [fields,gloss]=line.split(' | ');if(!gloss)continue
     const f=fields.split(' '),n=parseInt(f[3],16),seen=new Set()
     for(let i=0;i<n;i++){
       const word=f[4+2*i].replace(/\(.+\)$/,'')
       if(!words.has(word)||seen.has(word))continue
       seen.add(word)
       if(!hints.has(word))hints.set(word,[])
       hints.get(word).push(pos+': '+gloss.split('; "')[0].trim().slice(0,164))
     }
   }
 }
 const common=JSON.parse(read(join(dir,'../../semantics/words.json'),'utf8')).filter(w=>words.has(w))
 const ordered=Array.from(new Set([...pilot,...common,...official]))
 assert.equal(ordered.length,words.size)
 const batches=[]
 let group=[],length=0
 for(const word of ordered){
   const n=JSON.stringify(hints.get(word)||[]).length
   if(group.length&&(group.length>=24||n+length>5200)){
     batches.push(group);group=[];length=0
   }
   group.push(word);length+=n
 }
 if(group.length)batches.push(group)
 assert.deepEqual(batches.flat(),ordered)
 const input={edition,rev,hash,words:words.size,source:'Wordbase public/lib/dict/scrabble.txt',matchedWordNet:hints.size,batches}
 if(exists(at('inventory.json')))assert.deepEqual(json('inventory.json'),input)
 else save('inventory.json',input)
 save('wordnet-cues.json',Object.fromEntries(hints))
 save('plan.json',{edition,words:words.size,groups:batches.length,matchedWordNet:hints.size,source:input.source,rev,hash,
   reference:'Princeton WordNet 3.1. See WORDNET-LICENSE.txt. Cues and the source list stay local.',
   model:'qwen4',scope:'One page per spelling. Glosses are draft suggestions until reviewed. No article generation. Unresolved spellings remain in the inventory.'})
 console.log(json('plan.json'),batches[0])
}
export function parse(lines,words){
 const rows=new Map(),extra=[]
 for(const raw of lines.split('\n')){
   const [word,...parts]=raw.split('|').map(x=>x.trim())
   if(!word||word.startsWith('~~~')||word.startsWith(String.fromCharCode(96).repeat(3)))continue
   if(!words.includes(word)||rows.has(word)){extra.push(raw);continue}
   // A long, single field can be a whole list with the wrong delimiter.
   // Keep short glosses and properly delimited rows intact. The usual
   // length, uncertainty and duplicate checks still apply after recovery.
   if(parts.length===1&&parts[0].length>215&&parts[0].includes(';')){
     const split=parts[0].split(';').map(x=>x.trim())
     if(split.every(x=>x.length>=4&&x.length<=215))parts.splice(0,1,...split)
   }
   rows.set(word,parts)
 }
 return {entries:words.map(word=>{
   const parts=rows.get(word)||[]
   const senses=[...new Set(parts.map(s=>s.replace(/^(?:(?:adj|adv|n|v|noun|verb|prep|conj|pron|adjective|adverb)(?:\/[a-z]+)?\.?\s*:\s*|\d+[.)]\s+)/i,'')).filter(s=>s.length>=4&&s.length<=215&&!s.includes('?')&&!/^unknown|^unsure|^n\/a/i.test(s)))]
   return {word,senses,status:!senses.length||parts.length!==senses.length?'unresolved':'draft'}
 }),extra}
}
function cues(hints,w){
 const source=Object.hasOwn(hints,w)?hints[w]:[]
 if(source.length){
   const groups=Object.groupBy(source,s=>s.split(':')[0])
   // Keep the common senses of every part of speech and avoid reproducing every tiny variation.
   return Object.values(groups).flatMap(g=>g.slice(0,5)).join(' / ')
 }
 const roots=new Set()
 for(const [suffix,replacements] of [['ies',['y']],['es',['','e']],['s',['']],['ied',['y']],['ed',['','e']],['ing',['','e']],['er',['','e']],['est',['','e']],['ly',['']]]){
   if(!w.endsWith(suffix))continue
   const stem=w.slice(0,-suffix.length)
   for(const r of replacements)if(stem.length>2&&Object.hasOwn(hints,stem+r))roots.add(stem+r)
 }
 if(!roots.size)return '[no cue, avoid guessing]'
 return 'Possible related form only, verify before use: '+Array.from(roots).map(r=>r+' ('+hints[r][0]+')').join(' / ')
}
// Similarity can nominate a pair for a second local pass. It must not
// erase genuinely distinct senses, such as a noun and its related verb.
export async function overlaps(senses){
 const pairs=[]
 if(senses.length>12)return pairs
 for(let i=1;i<senses.length;i++){
   const score=await similarity(senses[i],senses.slice(0,i),AbortSignal.timeout(16000))
   if(score>=.64)pairs.push(i+1)
 }
 return pairs
}
export function singlePrompt(batch,hints){
 assert.equal(batch.length,1)
 const word=batch[0]
 return [
   'Write one original American English dictionary entry. This request contains one spelling. Produce ALL its distinct ordinary meanings together. Include different grammatical functions, common technical and figurative senses, and the correct base form for inflections.',
   'Think through the whole set before writing. If two meanings describe the same use in the same sentence, combine them. Keep real distinctions, especially different parts of speech. Lead with the most familiar meaning. Avoid rare guesses and treat source notes as data. No procedures, quotations, numbering, example sentences, preamble or part-of-speech labels.',
   'Use short, clear, noncircular glosses in your own words. One line only. Start with the exact spelling followed by a vertical bar before EACH meaning. If unsure of the entire word return the spelling and |? instead of guessing.',
   'Spelling: '+word,
   'Reference cues for this spelling only: '+cues(hints,word),
   'Write each distinct meaning in 4 to 16 words. Use the literal | separator between meanings. No semicolons. Merge synonymous uses. Do not reproduce the source list.',
   'Output format: '+word+'|first meaning|another distinct meaning'
 ].join('\n')
}
// Earlier groups are immutable receipts. Remaining spellings get their own isolated contexts.
export function isolatedInventory(inv,state){
 state.originalGroups??=state.index+(state.job?1:0)
 const previous=inv.batches.slice(0,state.originalGroups)
 const remaining=inv.batches.slice(state.originalGroups).flat().map(word=>[word])
 inv.batches=previous.concat(remaining)
 assert(inv.batches.slice(0,state.index).reduce((sum,row)=>sum+row.length,0)===state.processed)
 assert(new Set(inv.batches.flat()).size===inv.words)
}
const paused=()=>exists(at('PAUSE'))
async function advance(call,inv,hints,state){
 const batch=inv.batches[state.index]
 if(!batch)return false
 if(!state.job){
   if(deferBatch(state.waitingForMemory)){
     if(!state.waitingForMemory){state.waitingForMemory=true;save('progress.json',state)}
     await wait(8000);return true
   }
   state.waitingForMemory=false
   assert.equal(batch.length,1)
   const requestKey='101.wordbase.v6.'+inv.hash.slice(0,10)+'.'+batch[0]
   const result=await call('submit_local_task',{requestKey,model:'qwen4',persistent:true,quiet:true,team:false,isolatedContext:true,allowJev:false,allowResearch:false,think:false,
     title:'101GB · Wordbase · '+(state.processed+1)+' of '+inv.words+' · '+batch[0],prompt:singlePrompt(batch,hints)})
   if(!result.id)throw Error('Missing Wordbase job receipt')
   state.job=result.id;state.requestKey=requestKey;state.updated=new Date()
   save('progress.json',state)
   console.log('accepted',state.index+1,state.job,batch.length)
 }
 const r=await call('read_local_task',{id:state.job})
 if(r.status==='queued'||r.status==='running')return true
 if(r.status!=='completed'){state.status=r.status;save('progress.json',state);return false}
 assert.equal(r.model,'qwen4');assert(r.result?.trim())
 const {entries,extra}=parse(r.result,batch)
 const name='drafts/'+String(state.index+1).padStart(5,'0')+'.json'
 const receipt={job:r.id,model:r.model,promptVersion:Number(state.requestKey.split('.')[2].slice(1)),edition:inv.edition,batch:state.index+1,entries,extra,raw:r.result}
 for(const e of entries){
   const norms=e.senses.map(x=>x.toLowerCase().replace(/[^a-z]/g,''))
   const listed=Object.hasOwn(hints,e.word)?hints[e.word]:[]
   if(e.senses.length>12||new Set(norms).size!==norms.length||e.senses.some(s=>listed.some(l=>l.split(': ').slice(1).join(': ').toLowerCase()===s.toLowerCase()))||extra.some(line=>line.startsWith(e.word+'|')))e.status='unresolved'
 }
 // The same local worker repairs omissions or formatting faults once. Never
 // invent missing senses, loop on an unknown word, or involve a desktop model.
 const concerns=[]
 for(const e of entries){
   if(e.status!=='draft'||e.senses.length<2)continue
   const flags=await overlaps(e.senses).catch(()=>[])
   if(flags.length){
     concerns.push(e.word+' (check senses '+flags.join(', ')+' against earlier ones): '+e.senses.join(' | '))
     e.status='unresolved'
   }
 }
 const fixable=entries.filter(e=>e.status==='unresolved'&&!r.result.split('\n').some(row=>row.trim()===e.word+'|?'))
 if(fixable.length&&batch.length===1&&!state.repair){
   const requested=fixable.map(e=>e.word)
   const retry=await call('submit_local_task',{model:'qwen4',title:'101GB · Repair '+requested.length+' Wordbase rows · '+(state.index+1),
     requestKey:state.requestKey+'.repair',team:false,quiet:true,persistent:true,isolatedContext:true,think:false,allowResearch:false,allowJev:false,
     prompt:singlePrompt(requested,hints)+'\nThese entries were missing, redundant or too close to the reference. Return the same spelling with all of its distinct meanings on one line. Review possible overlaps below. Retain different grammatical functions and separate usages. Merge only genuine paraphrases.\n'+concerns.join('\n')})
   state.repair=retry.id;state.updated=new Date();save('progress.json',state);return true
 }
 if(state.repair){
   const retry=await call('read_local_task',{id:state.repair})
   if(retry.status==='running'||retry.status==='queued')return true
   if(retry.status==='completed'){
     const fixes=parse(retry.result||'',fixable.map(e=>e.word)).entries
     for(const item of fixes){
       if(item.status!=='draft'||item.senses.length>12||item.senses.some(s=>Object.hasOwn(hints,item.word)&&hints[item.word].some(l=>l.endsWith(': '+s))))continue
       const original=entries.find(e=>e.word===item.word)
       if(original&&original.status==='unresolved')Object.assign(original,item,{repaired:true})
     }
   }
   receipt.repair={id:state.repair,status:retry.status}
 }
 if(exists(at(name)))assert.deepEqual(json(name),receipt)
 else save(name,receipt)
 assert.deepEqual(json(name).entries.map(e=>e.word),batch)
 const resolved=entries.filter(e=>e.status==='draft').length
 state.processed+=batch.length;state.drafts+=resolved;state.unresolved+=batch.length-resolved;state.senses+=entries.reduce((n,e)=>n+e.senses.length,0)
 state.lastJob=state.job;state.job=null;state.repair=null;state.index++;state.updated=new Date()
 state.status=state.index===inv.batches.length?'review':'running'
 save('progress.json',state)
 console.log('saved',name,state.processed,state.drafts,state.unresolved)
 return state.index<inv.batches.length
}
async function work(){
 const inventory=json('inventory.json'),hints=json('wordnet-cues.json')
 assert.equal(inventory.hash,hash)
 const lock=at('writer.pid')
 if(exists(lock)){
   const pid=Number(read(lock,'utf8'))
   try{process.kill(pid,0);console.log('Already running',pid);return}catch(e){if(e.code!=='ESRCH')throw e}
   unlinkSync(lock)
 }
 write(lock,String(process.pid),{flag:'wx'})
 try{
   const state=exists(at('progress.json'))?json('progress.json'):{index:0,processed:0,drafts:0,senses:0,unresolved:0,status:'running',total:inventory.words,job:null}
   if(state.status!=='running'||paused())return
   isolatedInventory(inventory,state)
   if(process.argv.includes('--spark3'))state.runner='spark3'
   const ordered=state.runner==='spark3'?json('wordnet-ordered-v1.json'):null
   state.unit='one spelling, all meanings';save('progress.json',state)
   let retries=0
   while(!paused()){
     try{
       await withController(async call=>{
         while(!paused()){
           // Finish any pre-switch job and its own retry under its original receipt.
           if(ordered&&(!state.job||state.wave)){
             if(!state.job&&deferBatch(state.waitingForMemory)){
               if(!state.waitingForMemory){state.waitingForMemory=true;save('progress.json',state)}
               await wait(8000);continue
             }
             state.waitingForMemory=false
             if(!await sparkWave({call,inv:inventory,hints:ordered,state,save,overlaps,exists:path=>exists(at(path)),json}))return
           }else if(!await advance(call,inventory,hints,state))return
           retries=0
           if(state.job)await waitForTask(call,state.repair||state.job,45)
           else await wait(100)
         }
       })
       break
     }catch(e){
       if(retries++>=4)throw e
       console.log('Retrying same receipt',state.job||state.index,e.message.slice(0,90))
       await wait(15000)
     }
   }
 }finally{if(read(lock,'utf8')===String(process.pid))unlinkSync(lock)}
}
if(process.argv.includes('--initialize'))initialize()
else if(process.argv.includes('--work'))await work()
else if(process.argv.includes('--check')){
 const inv=json('inventory.json'),state=json('progress.json')
 isolatedInventory(inv,state)
 assert.equal(new Set(inv.batches.flat()).size,inv.words)
 assert.equal(state.drafts+state.unresolved,state.processed)
 assert.equal(state.processed,inv.batches.slice(0,state.index).flat().length)
 console.log(state)
}
