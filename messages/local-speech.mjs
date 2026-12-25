// The receiver accepts text and verified speech data, never a caller-selected path or command.
import {homedir,platform,tmpdir} from 'node:os'
import {join,sep} from 'node:path'
import {lstat,realpath,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
const run=promisify(execFile)
export const engine='Supertonic 3'
export const sample="One small change. Now, when you tap the picture, it fills the screen. Tap again, and you're back in the conversation."
const sampleHashes={F3:'12a2d380d3015943742a523c2b50751b666d64a63b770b5f0f3a8de5817023c6',M1:'3f6a0207b0daa0023acbcb71983a4b6114855dd01962d72ed46bec6b9eccf282'}
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const spokenBudget=1000
function spokenParts(parts,partLimit=360){
 if(!Array.isArray(parts)||!parts.length||parts.length>8)throw Error('Provide one to eight spoken parts.')
 const checked=parts.map(({text,speed=1,pauseMs=200})=>{
   if(typeof text!=='string'||!text.trim()||text.length>partLimit||/[\u0000-\u001f]|<(?!laugh>|breath>|sigh>)/i.test(text))throw Error('Use a spoken part up to '+partLimit+' characters, optionally with <laugh>, <breath> or <sigh>.')
   if(!Number.isFinite(speed)||speed<.75||speed>1.35||!Number.isInteger(pauseMs)||pauseMs<0||pauseMs>3000)throw Error('Use a speed from 0.75 to 1.35 and pauses up to three seconds.')
   return {text:text.trim(),speed,pauseMs}
 })
 if(checked.reduce((n,p)=>n+p.text.length,0)>spokenBudget)throw Error('Keep a voice note within 1,000 characters.')
 return checked
}

export function performanceSpec(x){
 if(!x||typeof x.voice!=='string'||!/^[FM][1-5]$/.test(x.voice))throw Error('Select a stock voice F1–F5 or M1–M5.')
 if(x.sample===true){
   if(!sampleHashes[x.voice]||x.parts!==undefined)throw Error('The preview is available in F3 and M1.')
   return {voice:x.voice,sample:true}
 }
 return {voice:x.voice,parts:spokenParts(x.parts)}
}
export const personalEngine='Mac personal speech'
export const ownerSpeechAgent='speech/owner'
export const isContinuousLux=spec=>spec.voice==='owner'&&!spec.voiceEngine&&spec.parts?.length===1
export function personalSpec(x){
 if(!x||x.voice!=='owner'||!/^([a-f0-9]{64})$/.test(x.referenceHash)||!/^[a-f0-9-]{36}$/.test(x.profileId))throw Error('Invalid reference.')
 if(x.voiceEngine!==undefined&&x.voiceEngine!=='qwen3-tts')throw Error('Unknown personal speech engine.')
 const parts=spokenParts(x.parts,isContinuousLux(x)?spokenBudget:360)
 return {voice:'owner',profileId:x.profileId,referenceHash:x.referenceHash,parts,...(x.voiceEngine?{voiceEngine:x.voiceEngine}:{})}
}
export function checkReference(data,expected){
 const b=Buffer.from(data)
 if(b.length<64044||b.length>2880044||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,16)!=='WAVEfmt '||b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==1||b.readUInt16LE(34)!==16||b.toString('ascii',36,40)!=='data'||b.readUInt32LE(40)!==b.length-44||digest(b)!==expected)throw Error('Reference did not match the chosen voice.')
 const rate=b.readUInt32LE(24),duration=(b.length-44)/(2*rate)
 if(rate<8000||rate>48000||duration<4||duration>30)throw Error('Invalid recording length.')
 return b
}
export async function personalSpeech(spec,sample,signal){
 if(platform()!=='darwin')throw Error('A Mac speech receiver is required.')
 const root=join(homedir(),'dev','turtle-hares-voice'),render=join(root,spec.voiceEngine==='qwen3-tts'?'render-qwen':'render')
 for(const path of [root,render]){
   const st=await lstat(path)
   if(st.uid!==process.getuid()||st.mode&0o022||await realpath(path)!==path||(path===root?!st.isDirectory():!st.isFile()))throw Error('Local personal speech runtime is unavailable.')
 }
 const dir=await mkdtemp(join(tmpdir(),'th-personal-'))
 const input=join(dir,'sample.wav'),out=join(dir,'output.wav')
 try{
   await writeFile(input,checkReference(sample,spec.referenceHash),{mode:0o600,flag:'wx'})
   const result=await new Promise((resolve,reject)=>{
     const child=execFile(render,[input,out],{cwd:root,signal,timeout:600000,windowsHide:true,maxBuffer:1500000,
       env:{HOME:homedir(),PATH:'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:dir,LANG:'en_US.UTF-8',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',OMP_NUM_THREADS:'2'}},
       (err,stdout)=>err?reject(Error('Mac voice rendering failed.')):resolve(stdout))
     child.stdin.on('error',()=>{})
     child.stdin.end(JSON.stringify({parts:spec.parts,...(isContinuousLux(spec)?{continuous:true}:{})}))
   })
   const st=await lstat(out)
   if(!st.isFile()||st.nlink!==1||st.size>12000000)throw Error('Invalid output.')
   let cues
   try{
     const rows=JSON.parse(result.trim().split('\n').at(-1))
     if(rows.length===spec.parts.length&&rows.every((r,i)=>r.text===spec.parts[i].text&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start&&r.start>=(rows[i-1]?.end||0)))cues=rows.map(({start,end,text})=>({start,end,text}))
   }catch{}
   if(spec.voiceEngine==='qwen3-tts'&&!cues)throw Error('Missing Qwen3-TTS timing.')
   let path=out
   if(st.size>2100000){
     path=join(dir,'output.m4a')
     await run('/usr/bin/afconvert',['-f','m4af','-d','aac','-b','160000',out,path],{signal,timeout:30000})
   }
   return {audio:checkClip(await readFile(path)),cues,engineHash:digest(await readFile(render))}
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
export function checkClip(bytes){
 if(!bytes||bytes.length<512||bytes.length>2100000)throw Error('Unexpected voice note size.')
 const head=Buffer.from(bytes.subarray(0,12)).toString('latin1')
 if(head.slice(4,8)!=='ftyp'&&!(head.startsWith('RIFF')&&head.endsWith('WAVE')))throw Error('The local speech encoder did not return WAV or AAC.')
 return bytes
}
export const synth=String.raw`
import json,sys,wave
import numpy as np
from supertonic import TTS
job=json.load(sys.stdin)
tts=TTS(model='supertonic-3',model_dir=sys.argv[2] if len(sys.argv)>2 else 'model',auto_download=False,intra_op_num_threads=2,inter_op_num_threads=1)
style=tts.get_voice_style(job['voice'])
parts=[]
for i,line in enumerate(job['parts']):
    wav,_=tts.synthesize(text=line['text'],voice_style=style,lang='en',total_steps=16,speed=line['speed'])
    data=np.asarray(wav,dtype=np.float32).reshape(-1)
    if not np.isfinite(data).all() or len(data)<2205: raise ValueError('No speech')
    parts.append(data)
    if i<len(job['parts'])-1:
        parts.append(np.zeros(round(44.1*line['pauseMs']),dtype=np.float32))
samples=np.concatenate(parts)
peak=np.max(np.abs(samples))
if peak<0.0001 or samples.size>44100*115: raise ValueError('Invalid audio length')
with wave.open(sys.argv[1],'wb') as out:
    out.setparams((1,2,44100,0,'NONE','not compressed'))
    out.writeframes(np.rint(samples*(30000/peak)).astype('<i2').tobytes())
`
export async function installedSpeech(){
 if(platform()!=='darwin')return
 const root=join(homedir(),'dev','turtle-hares','speech')
 const python=join(root,'.venv','bin','python')
 try{
   const folder=await lstat(root)
   if(!folder.isDirectory()||(folder.mode&0o022)!==0||folder.uid!==process.getuid()||await realpath(root)!==root)return
   if(!(await realpath(python)).startsWith(root+sep)||!(await lstat(join(root,'render-info.json'))).isFile())return
   if(!(await lstat(join(root,'model','onnx'))).isDirectory())return
 }catch{return}
 return async (input,signal)=>{
   const spec=performanceSpec(input)
   const read=async path=>{
     const s=await lstat(path)
     if(!s.isFile()||s.size>2100000)throw Error('Invalid audio.')
     return checkClip(await readFile(path,{signal}))
   }
   if(spec.sample){
     const bytes=await read(join(root,'sample-'+spec.voice+'.wav'))
     if(digest(bytes)!==sampleHashes[spec.voice])throw Error('Preview has changed.')
     return bytes
   }
   const dir=await mkdtemp(join(tmpdir(),'th-voice-'))
   const wav=join(dir,'speech.wav'),out=join(dir,'speech.m4a')
   const options={cwd:root,shell:false,signal,timeout:180000,maxBuffer:150000,env:{PATH:'/usr/bin:/bin',HOME:root,TMPDIR:dir,HF_HOME:dir,HF_HUB_OFFLINE:'1',LANG:'en_US.UTF-8',OMP_NUM_THREADS:'2'}}
   try{
     await new Promise((resolve,reject)=>{
       const child=execFile(python,['-B','-I','-c',synth,wav],options,error=>error?reject(Error('Speech synthesis failed.')):resolve())
       child.stdin.on('error',()=>{})
       child.stdin.end(JSON.stringify(spec))
     })
     if((await lstat(wav)).size<=2100000)return await read(wav)
     await run('/usr/bin/afconvert',['-f','m4af','-d','aac','-b','128000',wav,out],options)
     return await read(out)
   }finally{await rm(dir,{recursive:true,force:true})}
 }
}
