import {playMusicSource} from './music-control.mjs'
const operations={
 play:'Resume or play the current music source, or explicitly named Spotify or Webcast source. No named track, artist, album, station or other content selection.',
 pause:'Pause the current music source.',
 next:'Skip forward or go to the next item.',
 previous:'Go to the previous item.',
 volume:'Set an absolute volume level, or ask for a volume level if the owner omitted it. Not relative louder/quieter/up/down.'
}
const words=new Map(Object.entries({zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90}))
const tens=[...words.keys()].filter(w=>words.get(w)>=20).join('|')
const units=[...words.keys()].filter(w=>words.get(w)>0&&words.get(w)<10).join('|')
const single=[...words.keys()].sort((a,b)=>b.length-a.length).join('|')
const wordTail='(?:(?:'+tens+')[ -](?:'+units+')|'+single+')'
const wordPattern=new RegExp('\\b(?:one[ -]hundred(?:[ -](?:and[ -])?'+wordTail+')?|'+wordTail+')\\b','gi')
const bounded=n=>Number.isInteger(n)&&n>=0&&n<=100
export function volumeCandidates(text){
 const choices=new Map(),source=String(text)
 const signed=m=>/(?:\b(?:minus|negative|point)|[+-])\s*$/i.test(source.slice(0,m.index))||/^\s+point\b/i.test(source.slice(m.index+m[0].length))
 for(const m of source.matchAll(/(?<![\w.+-])\d{1,3}(?![\w.])/g)){
   if(signed(m))continue
   const n=Number(m[0]);if(bounded(n))choices.set(n,m[0])
 }
 for(const m of source.matchAll(wordPattern)){
   if(signed(m))continue
   const s=m[0].toLowerCase().replace(/-/g,' ')
   const n=s==='one hundred'?100:s.split(' ').reduce((sum,w)=>sum+(words.get(w)??NaN),0)
   if(bounded(n))choices.set(n,m[0])
 }
 return Object.fromEntries([...choices].map(([n,span])=>['level_'+n,String(n)+'% (explicit text “'+span+'”)']))
}
export function possibleQuickMedia(text){return /\b(?:play|resume|pause|next|previous|skip|volume)\b/i.test(text)}
export function quickParts(message){
 const text=String(message),parts={}
 // Exact spans only, never generated text. A boundary is useful only when
 // one side appears to contain a media operation and the other does not.
 for(const m of text.matchAll(/(?:\s+(?:and then|and also|then|also|and)\s+|[;.!?]\s+)/gi)){
   const before=text.slice(0,m.index).trim(),after=text.slice(m.index+m[0].length).trim()
   if(!before||!after||possibleQuickMedia(before)===possibleQuickMedia(after))continue
   const command=possibleQuickMedia(before)?before:after,remainder=command===before?after:before
   if(Object.values(parts).some(p=>p.command===command&&p.remainder===remainder))continue
   parts['part_'+(Object.keys(parts).length+1)]={command,remainder}
 }
 return parts
}
const modes={
 quick_only:'One direct current-music operation, with no independent agent request.',
 quick_and_agent:'One direct current-music operation in its own clause plus a distinct request that should go to an agent. The media clause is not addressed to that agent.',
 ordinary:'No independently executable quick media command, or an inseparable/ambiguous request, multiple media actions, or the whole request belongs to an agent.'
}
export function quickQuestions(message){
 const levels=volumeCandidates(message),parts=quickParts(message)
 const namedSources=Object.fromEntries([["spotify","Spotify"],["webcast","Webcast"]].filter(([key])=>new RegExp("\\b"+key+"\\b","i").test(message)))
 const questions={
  quickApplies:{type:'noul',instructions:'Does the new message itself ask the interface to carry out one immediate current-music operation (including explicitly named Spotify or Webcast as the source), either alone or in a distinct independent clause alongside an agent request: Play/resume, Pause, Next/skip, Previous, or setting absolute volume? A volume request without a specified level also qualifies. Do not count named content selection, relative volume changes, statements/questions about controls or coding, pausing an agent or task, a media request itself addressed to a particular agent, or a media command that cannot be separated from another request. Judge the whole message, not an isolated phrase.'},
  quickOperation:{type:'choice',instructions:'Which one current-music operation does the new message ask the interface to do?',criteria:operations},
  quickMode:{type:'choice',instructions:'Is the requested media operation alone, a separate action followed by a distinct agent task, or ordinary routing?',criteria:modes}
 }
 if(Object.keys(namedSources).length)questions.quickSource={type:"choice",instructions:"For Play only, choose the explicitly requested music source in the media command. Choose current if no source was requested; do not use a source in a different clause.",criteria:{current:"Current music source",...namedSources}}
 if(Object.keys(levels).length){
   questions.quickLevel={type:'noul',instructions:'Does the new message explicitly specify an absolute target volume represented by one of the listed quickLevels? Do not use a previous level, relative change, count, date, or number not requested as target volume.'}
   if(Object.keys(levels).length>1)questions.quickVolume={type:'choice',instructions:'Which of quickLevels is the explicitly requested absolute target volume?',criteria:levels}
 }
 if(Object.keys(parts).length)questions.quickPart={type:'choice',instructions:'Which listed quickParts split isolates the independently requested media command without changing the remaining agent request? Choose only if that exact split is appropriate.',criteria:Object.fromEntries(Object.entries(parts).map(([k,p])=>[k,'Media command: '+p.command+' | Remaining agent request: '+p.remainder]))}
 return {questions,levels,parts}
}
const probability=p=>typeof p==='number'&&Number.isFinite(p)&&p>=0&&p<=1
const yes=a=>a?.type==='noul'&&probability(a.noul)?a.noul:0
const choose=(a,criteria)=>a?.type==='choice'&&Object.hasOwn(criteria,a.choice)&&probability(a.probabilities?.[a.choice])&&a.probabilities[a.choice]>=.8?a.choice:null
export function quickDecision(answers,questions,levels={},parts={}){
 if(yes(answers?.quickApplies)<.84)return null
 const action=choose(answers.quickOperation,operations),mode=choose(answers.quickMode,modes)
 if(!action||!mode||mode==='ordinary')return null
 let forward=null
 if(mode==='quick_and_agent'){
   const key=choose(answers.quickPart,parts)
   if(!key)return null
   forward=parts[key]
 }
 if(action==='play'&&questions.quickSource){
   const source=choose(answers.quickSource,questions.quickSource.criteria)
   if(!source)return null
   if(source!=='current'){if(forward&&!new RegExp('\\b'+source+'\\b','i').test(forward.command))return null;return {action,source,...(forward?{forward}:{})}}
 }
 if(action!=='volume')return {action,...(forward?{forward}:{})}
 let value=null
 if(questions.quickLevel&&yes(answers.quickLevel)>=.84){
   const keys=Object.keys(levels),key=keys.length===1?keys[0]:choose(answers.quickVolume,levels)
   if(key&&(!forward||Object.hasOwn(volumeCandidates(forward.command),key))){const n=Number(key.slice(6));if(bounded(n))value=n}
 }
 return {action,value,...(forward?{forward}:{})}
}
export function quickForRouting(judgment){
 const quick=judgment?.quickMedia,route=judgment?.recipientIntent
 if(!quick||route?.kind==='conflict')return null
 if(quick.forward)return quick
 if(judgment.address||judgment.directAddress>=.7||route?.specific>=.7||route?.chosen?.length||['single','multiple'].includes(route?.kind))return null
 return quick
}
export function validQuick(command){
 if(!command||typeof command!=='object'||Array.isArray(command)||!Object.hasOwn(operations,command.action))return false
 if(command.action==='volume')return (command.value===null||bounded(command.value))&&Object.keys(command).every(k=>['action','value'].includes(k))
 if(command.action==='play'&&command.source!==undefined)return ['spotify','webcast'].includes(command.source)&&Object.keys(command).every(k=>['action','source'].includes(k))
 return command.value===undefined&&Object.keys(command).every(k=>k==='action')
}
export async function executeQuickMedia(command,control){
 if(!validQuick(command))return {ok:false,body:'Rain could not confirm that control.'}
 if(command.action==='volume'&&command.value===null)return {ok:true,body:'What volume, from 0 to 100%?'}
 try{
   const state=command.action==='play'&&command.source?await playMusicSource(control,command.source):await control(command.action,command.value)
   if(!state||typeof state!=='object')throw Error('No result')
   if(command.action==='play'){
     if(state.state==='playing')return {ok:true,body:'Playing.'}
     if(state.state==='loading')return {ok:true,body:'Resuming playback.'}
     throw Error('Play not confirmed')
   }
   if(command.action==='pause'){
     if(['paused','stopped'].includes(state.state))return {ok:true,body:'Paused.'}
     throw Error('Pause not confirmed')
   }
   if(command.action==='volume'){
     if(!bounded(state.volume))throw Error('Volume not confirmed')
     return {ok:true,body:'Volume is '+state.volume+'%.'}
   }
   return {ok:true,body:command.action==='next'?'Skipped.':'Previous.'}
 }catch(error){return {ok:false,body:error?.message==='Which Webcast station? Give its @handle.'?error.message:'Rain could not confirm that control.'}}
}