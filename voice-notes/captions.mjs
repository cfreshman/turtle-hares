import modelPaths from '../config/model-paths.cjs'
import {execFile} from 'node:child_process'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'

const run=promisify(execFile)
const formats={'audio/wav':'wav','audio/mpeg':'mp3','audio/mp4':'mov','audio/webm':'matroska','audio/ogg':'ogg','audio/flac':'flac'}
const key=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const words=text=>Array.from(text.matchAll(/\S+/gu),m=>({text:m[0],index:m.index,key:key(m[0])}))
const needsPhrases=cue=>cue.text.length>42||words(cue.text).length>7
export const voiceFrameRate=30
const leadMs=70

// ASR often writes a spoken sequence such as “one three two” as “132”.
// Only join literal digits. Keep original display words and the whole span.
const digitNames=['zero','one','two','three','four','five','six','seven','eight','nine']
function digits(item){
 if(!item)return ''
 if(/^\d+$/.test(item.key)&&!/[0-9][.,][0-9]/.test(item.text))return item.key
 const index=digitNames.indexOf(item.key)
 return index<0?'':String(index)
}
function spellings(items){
 const normalized=[]
 for(let i=0;i<items.length;i++){
   const item=items[i]
   if(!item.key)continue
   if(digits(item)){
     const first=i
     let number=digits(item)
     while(digits(items[i+1])&&!/[.!?]$/.test(items[i].text.trim()))number+=digits(items[++i])
     if(number.length>=2){
       normalized.push({...item,text:items.slice(first,i+1).map(w=>w.text).join(' '),key:'digits/'+number,first,last:i,end:items[i].end})
       continue
     }
   }
   if(['high','hi'].includes(item.key)&&items[i+1]?.key==='jinks'){
     const next=items[i+1]
     normalized.push({...item,key:'hijinks',text:item.text+' '+next.text,first:i,last:i+1,end:next.end})
     i++
   }else normalized.push({...item,key:item.key==='highjinks'?'hijinks':item.key,first:i,last:i})
 }
 return normalized
}

function matchWords(source,recognized){
 // Align in order so repetitions remain separate. Recognition supplies timestamps, never caption text.
 const script=spellings(source),heard=spellings(recognized)
 const width=heard.length+1
 const lengths=new Uint16Array((script.length+1)*width)
 for(let i=script.length-1;i>=0;i--){
   for(let j=heard.length-1;j>=0;j--){
     const cell=i*width+j
     lengths[cell]=script[i].key&&script[i].key===heard[j].key?1+lengths[cell+width+1]:Math.max(lengths[cell+width],lengths[cell+1])
   }
 }
 const aligned=new Array(source.length),missing=[]
 let i=0,j=0,previousScript=-1,previousHeard=-1
 const setTime=(s,h)=>aligned.fill(heard[h],script[s].first,script[s].last+1)
 const checkGap=(nextScript,nextHeard)=>{
   const expected=nextScript-previousScript-1,observed=nextHeard-previousHeard-1
   const numberMismatch=expected>0&&script.slice(previousScript+1,nextScript).some(item=>item.key.startsWith('digits/'))
   if(expected>observed||numberMismatch)missing.push(script.slice(previousScript+1,nextScript).map(word=>word.text).join(' '))
   // A timed recognizer substitution is evidence of speech, never replacement caption text.
   if(expected===1&&observed===1)setTime(previousScript+1,previousHeard+1)
 }
 while(i<script.length&&j<heard.length){
   if(script[i].key&&script[i].key===heard[j].key){
     checkGap(i,j)
     setTime(i,j)
     previousScript=i++
     previousHeard=j++
   }else if(lengths[(i+1)*width+j]>=lengths[i*width+j+1])i++
   else j++
 }
 checkGap(script.length,heard.length)
 return {aligned,matches:lengths[0],total:script.length,missing}
}

export function phraseCues(cues,timedWords,{retime=false}={}){
 return cues.flatMap(cue=>{
   if(!retime&&!needsPhrases(cue))return [cue]
   const script=words(cue.text)
   const heard=timedWords.filter(w=>(w.start+w.end)/2>=cue.start&&(w.start+w.end)/2<cue.end)
     .map(w=>({...w,key:key(w.text)})).filter(w=>w.key)
   const {aligned,matches,total}=matchWords(script,heard)
   if(!total||matches<Math.ceil(total*.65))throw Error('Could not align enough of the spoken note. Supply timed captions for this take.')
   const groups=[]
   let begin=0,first,last
   for(let i=0;i<script.length;i++){
     if(aligned[i]){first??=aligned[i];last=aligned[i]}
     if(!first)continue
     const text=cue.text.slice(script[begin].index,script[i].index+script[i].text.length)
     const next=aligned[i+1]
     const terminal=/[.!?…][”’"')\]]*$/u.test(script[i].text)
     const clause=i-begin>=2&&/[,;:][”’"')\]]*$/u.test(script[i].text)
     const phraseEnd=(terminal||clause)&&last.end-first.start>=.72||
       retime&&terminal&&next&&next.start-last.end>=.16
     const speechPause=(retime||i-begin>=2)&&next&&next.start-last.end>=.36
     if(next&&next.start>first.start&&next!==last&&(phraseEnd||i-begin>=6||text.length>=42||speechPause)){
       groups.push({text,start:first.start,end:last.end})
       begin=i+1;first=last=undefined
     }
   }
   groups.push({text:cue.text.slice(script[begin].index).trimEnd(),start:first.start,end:last.end})
   return groups.map((group,i)=>{
     const start=Math.max(cue.start,group.start)
     const end=Math.min(cue.end,groups[i+1]?.start??cue.end,Math.max(start+.6,group.end+.12))
     if(end<=start)throw Error('Could not produce ordered speech captions.')
     return {text:group.text,start,end}
   })
 })
}

const checkReadback=(script,timedWords)=>matchWords(words(script),timedWords.map(w=>({...w,key:key(w.text)})))

export function speechPauses(wave,seconds){
 if(!wave.length)return []
 const pauses=[],step=seconds/wave.length
 let quiet=0
 for(let i=0;i<=wave.length;i++){
   // Peaks use a square-root scale. 24 is just under 1% of the dry peak amplitude.
   if(i<wave.length&&wave[i]<24)continue
   if((i-quiet)*step>=.19)pauses.push({start:quiet*step,end:i*step})
   quiet=i+1
 }
 return pauses
}

export function refineWordTimes(timed,pauses,seconds,leadingSilence){
 // Whisper's split-word offsets can put a word on the preceding phrase.
 // Cross-attention anchors identify which side of a dry pause each word belongs to.
 const starts=timed.map((word,i)=>{
   const anchor=word.anchor
   if(!Number.isFinite(anchor))return word.start
   if(i===0)return leadingSilence??pauses.find(p=>p.start===0)?.end??Math.max(0,anchor-.10)
   const previous=timed[i-1]
   const pause=pauses.findLast(p=>p.end>previous.anchor&&p.start>=previous.anchor-.12&&p.end>=anchor-.36&&p.end<=anchor+.06)
   return pause?.end??Math.max(previous.anchor??0,anchor-.10)
 })
 return timed.map((word,i)=>{
   if(!Number.isFinite(word.anchor))return word
   const start=starts[i],next=starts[i+1]??seconds
   const pause=pauses.find(p=>p.start>=Math.max(start,(word.lastAnchor??word.anchor)-.32)&&p.end>=next-.015&&p.start<next)
   const end=Math.min(next,pause?.start??Math.max(word.lastAnchor??word.anchor,next-.025))
   return {...word,start,end:Math.max(start,end)}
 })
}

export function selectSpeechReadback(script,passes){
 const reports=passes.map(timed=>({timed,...checkReadback(script,timed)})).sort((a,b)=>b.matches-a.matches)
 const supported=reports.find(r=>r.total&&r.matches>=Math.ceil(r.total*.65)&&!r.missing.length)
 if(supported)return supported.timed
 const [best,other]=reports
 const repeated=best?.missing.filter(phrase=>other?.missing.some(second=>key(second)===key(phrase)))
 const describe=items=>items?.map(phrase=>phrase.replace(/[.,!?;:…]+$/u,'')).join(' / ').slice(0,240)
 if(repeated?.length)throw Error('Both local speech checks missed '+describe(repeated)+'. Try a fresh take before delivery.')
 const unresolved=describe(best?.missing)
 throw Error(unresolved?'Local readback could not verify '+unresolved+'.':'Local readback could not verify enough of the spoken script.')
}

function attentionWords(transcription){
 return transcription.flatMap(row=>{
   const tokens=row.tokens.filter(t=>!t.text.startsWith('[_'))
   const groups=[]
   for(const token of tokens){
     if(!groups.length||/^\s/u.test(token.text))groups.push([])
     groups.at(-1).push(token)
   }
   return groups.flatMap(group=>{
     const text=group.map(t=>t.text).join('')
     if(!key(text))return []
     const lexical=group.filter(t=>key(t.text))
     const anchor=lexical[0].t_dtw/100
     const lastAnchor=lexical.at(-1).t_dtw/100
     if(!(anchor>=0&&lastAnchor>=anchor))throw Error('Local speech alignment returned a missing word anchor.')
     return [{text,anchor,lastAnchor,start:anchor,end:lastAnchor}]
   })
 })
}

async function readCaptionWords(audio,seconds,script){
 const speech=join(process.env.LOCALAPPDATA,'OrbitLocal','speech')
 const dir=await mkdtemp(join(tmpdir(),'th-caption-'))
 try{
   const source=join(dir,'source'),wav=join(dir,'speech.wav'),output=join(dir,'words')
   await writeFile(source,new Uint8Array(await audio.arrayBuffer()))
   await run('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file,pipe','-f',formats[audio.type],'-i',source,
     '-map','0:a:0','-t',String(seconds),'-ac','1','-ar','16000','-c:a','pcm_s16le',wav],{windowsHide:true,timeout:90000})
   const read=async (model,attention)=>{
     await run(join(speech,'b5907','Release','whisper-cli.exe'),['-m',join(modelPaths().speech,model),
       '-np','-ng','-l','en','-t','4','-bs','1','-bo','1','-nf',
       ...(attention?['-nfa','-dtw',attention]:['-sow','-ml','1']),'-ojf','-of',output,'-f',wav],{
       cwd:speech,windowsHide:true,timeout:120000,env:{SystemRoot:process.env.SystemRoot,Path:join(process.env.SystemRoot,'System32')}})
     const {transcription}=JSON.parse(await readFile(output+'.json','utf8'))
     if(attention)return attentionWords(transcription)
     return transcription.flatMap(row=>{
       if(!key(row.text))return []
       const lexical=row.tokens.filter(t=>!t.text.startsWith('[_')&&key(t.text)&&t.offsets.from>=0&&t.offsets.to>=t.offsets.from)
       // Whisper can recognize a short word and give it a zero-length timestamp. Keep its text.
       const start=(lexical[0]?.offsets.from??row.offsets.from)/1000
       const end=(lexical.at(-1)?.offsets.to??row.offsets.to)/1000
       return [{text:row.text,start,end:Math.max(start,end)}]
     })
   }
   const primary=await read('ggml-small.en-q5_1.bin',script?'small.en':undefined)
   if(!script)return primary
   const assessment=checkReadback(script,primary)
   if(assessment.total&&assessment.matches===assessment.total)return primary
   return selectSpeechReadback(script,[primary,await read('ggml-large-v3-turbo-q5_0.bin','large.v3.turbo')])
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}

export async function alignCaptions(audio,cues,seconds){
 if(!cues.some(needsPhrases))return cues
 return phraseCues(cues,await readCaptionWords(audio,seconds))
}

export function leadCaptions(cues,seconds,{fresh=false,leadingSilence=0}={}){
 if(!cues.length)return {cues,preRollMs:0}
 // The recognizer can place the first token at zero even when the dry audio starts with silence.
 const firstWord=Math.max(cues[0].start,leadingSilence)
 const preRollMs=fresh?Math.max(0,leadMs-Math.floor(firstWord*1000+1e-7)):0
 const shift=preRollMs/1000
 const led=[]
 for(const [i,cue] of cues.entries()){
   const wordStart=i===0?firstWord:cue.start
   // Round toward the earlier MP4 frame for about two to three frames of lead.
   const frame=Math.floor((wordStart+shift-leadMs/1000)*voiceFrameRate+1e-7)
   const start=Math.max(0,frame)/voiceFrameRate
   const end=Math.min(seconds,cue.end)+shift
   const previous=led.at(-1)
   if(previous&&start<=previous.start){
     previous.text+=' '+cue.text
     previous.end=Math.max(previous.end,end)
   }else led.push({text:cue.text,start,end})
 }
 return {preRollMs,cues:led.map((cue,i)=>({...cue,end:Math.min(cue.end,led[i+1]?.start??seconds+shift)}))}
}

export async function verifyRenderedTake(audio,script,seconds,{manualCues,leadingSilence,fresh=true,wave=[]}={}){
 const timed=refineWordTimes(await readCaptionWords(audio,seconds,script),speechPauses(wave,seconds),seconds,leadingSilence)
 const lead=cues=>leadCaptions(cues,seconds,{fresh,leadingSilence})
 if(!manualCues)return lead(phraseCues([{text:script,start:0,end:seconds}],timed,{retime:true}))
 const groups=manualCues.map(cue=>words(cue.text))
 const plain=items=>items.map(w=>w.text).join(' ')
 // Explicit display text that differs from the spoken script retains the supplied times.
 if(plain(groups.flat())!==plain(words(script)))return {cues:manualCues,preRollMs:0}
 const {aligned}=checkReadback(script,timed)
 let offset=0
 const cues=groups.map((group,i)=>{
   const matched=aligned.slice(offset,offset+group.length).filter(Boolean)
   offset+=group.length
   if(!matched.length)throw Error('Could not verify a spoken caption start for this take.')
   return {text:manualCues[i].text,start:matched[0].start,end:Math.max(matched[0].start+.6,matched.at(-1).end+.12)}
 })
 return lead(cues)
}
