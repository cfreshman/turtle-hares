import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {fleet} from '../control/fleet.mjs'
import {checkClip,performanceSpec,engine as speechEngine} from '../messages/local-speech.mjs'

const run=promisify(execFile)
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
export const stockLayerVoices=Object.freeze(['F1','F2','F3','F4','F5','M1','M2','M3','M4','M5'])
export const cyrusLayerVoices=Object.freeze(Array.from({length:10},(_,i)=>'C'+(i+1)))
const digest=audio=>createHash('sha256').update(audio).digest('hex')
const validM4a=audio=>audio.length>=12&&audio.length<=128*1024*1024&&audio.subarray(4,8).toString('ascii')==='ftyp'

export function splitVoiceSentences(text){
  if(typeof text!=='string'||!text.trim())throw Error('Provide text to speak.')
  const value=text.trim()
  if(typeof Intl.Segmenter==='function'){
    // Sentence segmentation treats lowercase continuations after a period as
    // ambiguous. Normalize sentence-start casing for the boundary pass only.
    const boundaries=value.replace(/(^|[.!?]\s+)([a-z])/g,(_,prefix,letter)=>prefix+letter.toUpperCase())
    return [...new Intl.Segmenter('en-US',{granularity:'sentence'}).segment(boundaries)]
      .map(({index,segment})=>value.slice(index,index+segment.length).trim()).filter(Boolean)
  }
  return value.split(/(?<=[.!?])\s+/u).map(s=>s.trim()).filter(Boolean)
}
function chunkSentence(sentence,max=360){
  if(sentence.length<=max)return [sentence]
  const chunks=[],words=sentence.split(/\s+/u)
  let current=''
  for(const original of words){
    const letters=Array.from(original)
    const pieces=letters.length>max?Array.from({length:Math.ceil(letters.length/max)},(_,i)=>letters.slice(i*max,(i+1)*max).join('')):[original]
    for(const word of pieces){
      const next=current?current+' '+word:word
      if(next.length>max){if(current)chunks.push(current);current=word}
      else current=next
    }
  }
  if(current)chunks.push(current)
  return chunks
}
function batchParts(parts,maxParts=8,maxChars=1000){
  const batches=[]
  let current=[],length=0
  for(const part of parts){
    const chars=part.text.length
    if(current.length&&(current.length>=maxParts||length+chars>maxChars)){
      batches.push(current);current=[];length=0
    }
    current.push(part);length+=chars
  }
  if(current.length)batches.push(current)
  return batches
}
async function ffprobeDuration(path,signal){
  const {stdout}=await run('ffprobe',['-v','error','-show_entries','format=duration',
    '-of','default=noprint_wrappers=1:nokey=1',path],{windowsHide:true,timeout:30000,maxBuffer:100000,signal})
  const duration=Number(stdout.trim())
  if(!Number.isFinite(duration)||duration<=0)throw Error('Layered speech has no measurable duration.')
  return duration
}
function tempoFilters(ratio){
  // Avoid the sample-skipping mode that atempo uses above a factor of 2.
  const stages=Math.max(1,Math.ceil(Math.abs(Math.log2(ratio))))
  const factor=ratio**(1/stages)
  return Array(stages).fill('atempo='+factor)
}
export async function mixVoiceSamples({samples,phrase,signal,mode='stock'}={}){
  const voices=mode==='cyrus'?cyrusLayerVoices.slice(0,samples?.length??0):stockLayerVoices
  const names=new Set((samples||[]).map(sample=>sample?.voice))
  if(typeof phrase!=='string'||!phrase.trim()||!Array.isArray(samples)||!voices.length||samples.length!==voices.length||
    names.size!==voices.length||voices.some(voice=>!names.has(voice)))
    throw Error('The selected mode needs one recording per voice in the mix.')
  const dir=await mkdtemp(join(tmpdir(),'th-layered-stock-'))
  try{
    const files=[]
    for(const sample of samples){
      signal?.throwIfAborted()
      const audio=checkClip(Buffer.from(sample.audio))
      const extension=audio.subarray(0,4).toString('ascii')==='RIFF'?'.wav':'.m4a'
      const file=join(dir,sample.voice+extension)
      await writeFile(file,audio,{flag:'wx',mode:0o600})
      files.push(file)
    }
    const durations=await Promise.all(files.map(file=>ffprobeDuration(file,signal)))
    let fingerprints
    if(mode==='cyrus'){
      fingerprints=await Promise.all(files.map(async file=>{
        const {stdout}=await run('ffmpeg',['-v','error','-i',file,'-ac','1','-ar','48000',
          '-c:a','pcm_s16le','-f','hash','-hash','SHA256','-'],{windowsHide:true,signal,timeout:30000,maxBuffer:100000})
        return stdout.trim().replace(/^SHA256=/,'')
      }))
      if(fingerprints.some(hash=>!/^[a-f0-9]{64}$/.test(hash))||new Set(fingerprints).size!==voices.length)
        throw Error('The Cyrus mix needs one distinct recording from each selected profile.')
    }
    const target=(durations.reduce((sum,duration)=>sum+duration,0)/durations.length).toFixed(6)
    const output=join(dir,'layered.m4a')
    const filters=durations.map((duration,i)=>{
      const chain=['aresample=48000','aformat=sample_fmts=fltp:channel_layouts=stereo',
        ...tempoFilters(duration/Number(target)),
        'apad','atrim=duration='+target,'asetpts=PTS-STARTPTS']
      return '['+i+':a]'+chain.join(',')+'[a'+i+']'
    })
    filters.push(files.map((_,i)=>'[a'+i+']').join('')+
      'amix=inputs='+files.length+':duration=longest:dropout_transition=0:normalize=1'+
      ',volume=1.4,alimiter=limit=0.94:latency=1[out]')
    const args=['-hide_banner','-loglevel','error','-y']
    for(const file of files)args.push('-i',file)
    args.push('-filter_complex',filters.join(';'),'-map','[out]','-vn','-ar','48000','-ac','2',
      '-c:a','aac','-b:a','192k','-movflags','+faststart',output)
    await run('ffmpeg',args,{windowsHide:true,timeout:120000,maxBuffer:1000000,signal})
    const audio=checkClip(await readFile(output,{signal}))
    const duration=await ffprobeDuration(output,signal)
    const cues=[{start:0,end:duration,text:phrase.trim()}]
    return {status:'answered',audio,voices,duration,
      timing:{targetSeconds:Number(target),
        takes:samples.map(({voice},i)=>({voice,seconds:durations[i],...(fingerprints?{pcmSha256:fingerprints[i]}:{})}))},
      clip:{voice:'layered',name:speechEngine,voiceEngine:speechEngine,cues,sha256:digest(audio)}}
  }finally{
    await rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
export async function renderLayeredStockVoices({job,device,parts,active,signal,renderVoice,renderOwner,ownerProfiles}={}){
  if(!uuid(job)||typeof device!=='string'||!device||!Array.isArray(parts)||parts.length<1)
    throw Error('Layered stock speech needs an active phone job and spoken parts.')
  const voices=renderOwner?cyrusLayerVoices.slice(0,ownerProfiles.length):stockLayerVoices
  const batches=renderOwner?parts.map(part=>[part]):batchParts(parts).map(parts=>performanceSpec({voice:stockLayerVoices[0],parts}).parts)
  const phrase=batches.flat().map(part=>part.text.replace(/<(laugh|sigh|breath)>/ig,'').trim()).filter(Boolean).join(' ').replace(/\s+/gu,' ').trim()
  if(!phrase)throw Error('Layered stock speech needs a nonempty script.')
  const render=renderVoice||(async({voice,parts:voiceParts})=>{
    const request={computer:'macold',id:randomUUID(),job,device,
      performance:performanceSpec({voice,parts:voiceParts}),waitSeconds:85}
    for(;;){
      try{return await fleet('worker_voice',request)}
      catch(error){
        if(error.message!=='The worker is busy. No extra turn was queued.')throw error
        await delay(2500,undefined,{signal})
        if(active&&!(await active()))throw Error('The paired request closed during voice layering.')
      }
    }
  })
  const samples=[]
  for(const [index,voice] of voices.entries()){
    const clips=[]
    for(const voiceParts of batches){
      signal?.throwIfAborted()
      if(active&&!(await active()))throw Error('The paired request closed during voice layering.')
      const result=renderOwner?{status:'answered',audio:await renderOwner(voiceParts[0],ownerProfiles[index])}:
        await render({voice,parts:voiceParts,phrase,job,device})
      signal?.throwIfAborted()
      if(result?.status!=='answered'||!result.audio)throw Error('Macold did not render '+voice+'.')
      const audio=checkClip(Buffer.from(result.audio))
      if(result.clip?.voice&&result.clip.voice!==voice)throw Error('Macold returned the wrong stock voice.')
      if(result.clip?.name&&result.clip.name!==speechEngine)throw Error('Macold returned the wrong speech engine.')
      clips.push(audio)
      await result.collected?.().catch(()=>{})
    }
    samples.push({voice,audio:await concatLayers(clips,signal,0)})
  }
  return mixVoiceSamples({samples,phrase,signal,mode:renderOwner?'cyrus':'stock'})
}
async function concatLayers(layers,signal,pause=.22){
  if(layers.length===1)return layers[0]
  const dir=await mkdtemp(join(tmpdir(),'th-layered-sentences-'))
  try{
    const lines=[]
    for(let i=0;i<layers.length;i++){
      const file=join(dir,'layer-'+i+'.m4a')
      await writeFile(file,layers[i],{flag:'wx',mode:0o600})
      lines.push("file '"+file.replace(/\\/g,'/')+"'")
      if(pause&&i<layers.length-1)lines.push("file '"+join(dir,'pause.m4a').replace(/\\/g,'/')+"'")
    }
    if(pause)await run('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',
      'anullsrc=channel_layout=stereo:sample_rate=48000','-t',String(pause),'-c:a','aac','-b:a','192k',
      '-movflags','+faststart',join(dir,'pause.m4a')],{windowsHide:true,timeout:30000,maxBuffer:100000,signal})
    const list=join(dir,'concat.txt'),output=join(dir,'layered-script.m4a')
    await writeFile(list,lines.join('\n')+'\n',{flag:'wx',mode:0o600})
    await run('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',list,
      '-c:a','aac','-b:a','192k','-movflags','+faststart',output],{windowsHide:true,timeout:120000,maxBuffer:1000000,signal})
    const audio=Buffer.from(await readFile(output,{signal}))
    if(!validM4a(audio))throw Error('The sentence-concatenated track is not a valid M4A file.')
    return audio
  }finally{
    await rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
export async function renderLayeredText({job,device,text,active,signal,renderVoice,renderOwner,ownerProfiles=[]}={}){
  if(typeof text!=='string'||!text.trim()||text.length>10000)throw Error('Use text up to 10,000 characters.')
  if(renderOwner&&(!Array.isArray(ownerProfiles)||!ownerProfiles.length||ownerProfiles.length>10||
    new Set(ownerProfiles.map(p=>p.id)).size!==ownerProfiles.length))throw Error('Choose 1–10 distinct saved Cyrus voice profiles.')
  const sentences=splitVoiceSentences(text)
  const tracks=[]
  const render=renderVoice?async({voice,parts,phrase})=>renderVoice({voice,parts,phrase,job,device}):undefined
  for(const sentence of sentences){
    signal?.throwIfAborted()
    const parts=chunkSentence(sentence).map(text=>({text,pauseMs:0}))
    const result=await renderLayeredStockVoices({job,device,parts,active,signal,renderVoice:render,renderOwner,ownerProfiles})
    tracks.push({audio:result.audio,timing:result.timing})
  }
  const audio=await concatLayers(tracks.map(track=>track.audio),signal)
  const duration=await (async()=>{
    const dir=await mkdtemp(join(tmpdir(),'th-layered-total-'))
    try{const path=join(dir,'track.m4a');await writeFile(path,audio,{flag:'wx',mode:0o600});return await ffprobeDuration(path,signal)}
    finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
  })()
  const cues=[{start:0,end:duration,text:sentences.join(' ')}]
  const voices=renderOwner?cyrusLayerVoices.slice(0,ownerProfiles.length):stockLayerVoices
  return {status:'answered',audio,voices,sentences,sentenceCount:sentences.length,
    batches:tracks.length,duration,sentenceTiming:tracks.map(track=>track.timing),
    clip:{voice:'layered',name:speechEngine,voiceEngine:speechEngine,
      cues,sha256:digest(audio)}}
}
