import modelPaths from '../config/model-paths.cjs'
// Windows utilities are local-only. Use CPU backends so independent GPU
// work is not evicted when a Mac goes offline.
import {join,resolve} from 'node:path'
import {tmpdir,freemem} from 'node:os'
import {spawn,execFile} from 'node:child_process'
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises'
import {promisify} from 'node:util'
import {synth,sample,performanceSpec,checkClip,checkReference,digest} from '../messages/local-speech.mjs'
import {localDream} from '../messages/local-dream.mjs'
import {formats,pngSize} from '../messages/public/render-codec.mjs'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const exec=promisify(execFile)
const base=join(process.env.LOCALAPPDATA||tmpdir(),'OrbitLocal')
const root=fileURLToPath(new URL('../',import.meta.url))
const voice=join(base,'backup','speech')
const py=join(voice,'env','Scripts','python.exe')
const art=join(base,'dream'),tool=join(art,'cpu','sd-cli.exe'),weights=join(modelPaths().dream,'DreamShaper8_LCM.safetensors'),ttsWeights=modelPaths().tts
const exists=async path=>!!(await stat(path).catch(()=>null))?.isFile()
const prepare=async fn=>{
 const dir=await mkdtemp(join(tmpdir(),'th-windows-'))
 try{return await fn(dir)}finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
const python=async(bin,args,input,cwd,signal)=>{
 signal.throwIfAborted()
 const child=spawn(bin,args,{cwd,windowsHide:true,shell:false,signal,timeout:615000,
   env:{SystemRoot:process.env.SystemRoot,Path:process.env.Path,LOCALAPPDATA:process.env.LOCALAPPDATA,TMP:tmpdir(),TEMP:tmpdir(),USERPROFILE:process.env.USERPROFILE,
     HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',PYTHONUTF8:'1',PYTHONNOUSERSITE:'1',CUDA_VISIBLE_DEVICES:'-1',OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'1'}})
 let report='',reason=''
 child.stdout.on('data',b=>{report=(report+b).slice(-64000)})
 child.stderr.on('data',b=>{reason=(reason+b).slice(-500)})
 const done=new Promise((ok,no)=>{child.once('error',no);child.once('close',ok)})
 child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input))
 if(await done!==0)throw Error('Windows speech failed ('+(reason.match(/\b[A-Za-z]+Error\b/)?.[0]||'runtime')+').')
 return report
}
async function audioFile(file,dir,signal){
 if((await stat(file)).size<=2100000)return checkClip(await readFile(file))
 const tiny=join(dir,'audio.m4a')
 await exec('ffmpeg',['-v','error','-nostdin','-i',file,'-c:a','aac','-b:a','128k','-movflags','+faststart',tiny],{windowsHide:true,timeout:45000,signal})
 return checkClip(await readFile(tiny))
}
export async function windowsSpeech(p,signal){
 const spec=performanceSpec(p)
 return prepare(async dir=>{
   const out=join(dir,'audio.wav')
   const input=spec.sample?{voice:spec.voice,parts:[{text:sample,speed:1,pauseMs:0}]}:spec
   await python(py,['-I','-B','-c',synth,out,ttsWeights],input,voice,signal)
   return audioFile(out,dir,signal)
 })
}
export async function windowsLux(spec,reference,signal){
 if(spec.voiceEngine)throw Error('The explicitly requested alternate voice engine is unavailable here.')
 checkReference(reference,spec.referenceHash)
 return prepare(async dir=>{
   const input=join(dir,'input.wav'),out=join(dir,'output.wav')
   const script=join(root,'voice-notes','owner.py')
   await writeFile(input,reference,{mode:0o600,flag:'wx'})
   const report=await python(join(root,'work','lux-tts','env','Scripts','python.exe'),['-B',script,input,out],spec.parts,root,signal)
   const cues=JSON.parse(report.trim().split('\n').at(-1))
   if(cues.length!==spec.parts.length||cues.some((c,i)=>c.text!==spec.parts[i].text||c.end<=c.start))throw Error('Voice timing mismatch.')
   return {audio:await audioFile(out,dir,signal),cues,engineHash:digest(await readFile(script))}
 })
}
const cpuOnly=(url,options)=>{
 if(!/^http:\/\/127\.0\.0\.1:11434\/api\/(tags|version|chat|ps|show)$/.test(url))throw Error('Invalid runtime URL.')
 if(url.endsWith('/chat')){
   const body=JSON.parse(options.body)
   body.options={...body.options,num_gpu:0,num_thread:4}
   body.keep_alive=0
   options={...options,body:JSON.stringify(body)}
 }
 return fetch(url,{...options,redirect:'error',credentials:'omit'})
}
export async function windowsWriter(target,body,signal,_client,report,explore,window,recall){
 if(!/^qwen3\.5:9b-q4_k_m$/i.test(target.model))throw Error('Unsupported PC writer.')
 const available=freemem()
 const context=window||(available>11*1024**3?65536:32768)
 return localDream(target,body,signal,cpuOnly,report,explore,context,recall)
}
export async function windowsReady(){
 const files=['vocoder.onnx','duration_predictor.onnx','text_encoder.onnx','vector_estimator.onnx','tts.json','unicode_indexer.json']
 const voices=['M','F'].flatMap(prefix=>[1,2,3,4,5].map(i=>prefix+i+'.json'))
 const speech=await exists(py)&&(await Promise.all([
   ...files.map(name=>exists(join(ttsWeights,'onnx',name))),
   ...voices.map(name=>exists(join(ttsWeights,'voice_styles',name)))
 ])).every(Boolean)
 const personal=await exists(join(root,'work','lux-tts','env','Scripts','python.exe'))&&await exists(join(root,'work','lux-tts','models','lux','vocoder','vocos.bin'))
 const image=await exists(tool)&&await exists(weights)
 const tags=await cpuOnly('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(3500)}).then(r=>r.json()).catch(()=>null)
 const writer=tags?.models?.find(m=>/^qwen3\.5:9b-q4_k_m$/i.test(m.name)&&m.size>1e9&&!m.remote_host&&!m.remote_model)?.name
 return {speech,personal,image,writer}
}
export const windowsImage={
 model:'dreamshaper-8-lcm',
 available:async()=>await exists(tool)&&await exists(weights),
 async run(input,signal,progress=()=>{}){
   const size=formats[input.shape]
   if(!size||!Number.isInteger(input.seed)||typeof input.body!=='string'||!input.body.trim()||input.body.length>1400)throw Error('Invalid image request.')
   return prepare(async dir=>{
     const file=join(dir,'art.png')
     progress({phase:'encode',step:0,total:12})
     // sd-cli rounds dimensions to a 64-pixel grid. Keep the exact aspect
     // ratio at generation time and encode for the existing delivery canvas.
     const [w,h]=input.shape==='16:9'?[1024,576]:input.shape==='9:16'?[576,1024]:size
     const child=spawn(tool,['-m',weights,'-W',String(w),'-H',String(h),'--sampling-method','lcm','--steps','6','--cfg-scale','1.4','-t','4','-s',String(input.seed),'-p',input.body,'-n','cropped, text, signature, watermark, border','-o',file],
       {cwd:dir,shell:false,windowsHide:true,timeout:750000,signal,stdio:['ignore','pipe','pipe']})
     const report=b=>{
       for(const m of b.toString().matchAll(/(\d+)\s*\/\s*6\b/g)){
         const step=Math.min(12,Number(m[1])*2)
         progress({phase:'denoise',step,total:12})
       }
     }
     child.stdout.on('data',report);child.stderr.on('data',report)
     const code=await new Promise((ok,no)=>{child.once('error',no);child.once('close',ok)})
     signal.throwIfAborted()
     if(code!==0)throw Error('The Windows renderer failed.')
     const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
     const png=sharp(await readFile(file),{limitInputPixels:1600000})
     const meta=await png.metadata()
     if(meta.format!=='png'||meta.width!==w||meta.height!==h)throw Error('Unexpected native Windows canvas '+meta.width+'x'+meta.height)
     const bytes=await png.resize(size[0],size[1],{fit:'inside'}).png().toBuffer()
     pngSize(bytes,input.shape)
     return {bytes,steps:6}
   })
 }
}
