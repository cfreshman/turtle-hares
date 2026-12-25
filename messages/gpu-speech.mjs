import modelPaths from '../config/model-paths.cjs'
import {spawn,execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
const root=join(process.env.LOCALAPPDATA,'OrbitLocal','speech')
const weights=modelPaths().speech
const bin=join(root,'cuda-b5907','Release')
const exe=join(bin,'th-speech-long.exe')
const available=async()=>{
  const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','nvidia-smi.exe'),['--query-gpu=memory.free','--format=csv,noheader,nounits'],{windowsHide:true,timeout:3500})
  return Number(stdout.trim().split('\n')[0])
}
let engine,pending,releaseAt,holdUntil=0,epoch=0,last,hibernate=false,hibernatingExit=null
function timer(){
  clearTimeout(releaseAt);releaseAt=setTimeout(()=>retire(),12*60000);releaseAt.unref()
}
function retire(){
  epoch++
  clearTimeout(releaseAt)
  if(engine){const worker=engine;engine=null;worker.kill()}
}
export async function parkSpeech(){
  holdUntil=Date.now()+25000
  if(engine?.busy){
    const end=Date.now()+5500
    while(engine?.busy&&Date.now()<end)await delay(75)
  }
  retire()
}
function startWorker(model){
  const child=spawn(exe,[join(weights,model),'cuda','greedy'],{
    cwd:bin,windowsHide:true,stdio:['pipe','pipe','ignore'],
    env:{SystemRoot:process.env.SystemRoot,LOCALAPPDATA:process.env.LOCALAPPDATA,
      APPDATA:process.env.APPDATA,TEMP:process.env.TEMP,USERPROFILE:process.env.USERPROFILE,Path:join(process.env.SystemRoot,'System32')}
  })
  const output=createInterface({input:child.stdout})
  let dead=false,task=null,readyResolve,readyReject
  const ready=new Promise((yes,no)=>{readyResolve=yes;readyReject=no})
  const watchdog=setTimeout(()=>worker.kill(),90000);watchdog.unref()
  function failure(){
    if(dead)return
    dead=true;clearTimeout(watchdog)
    if(engine===worker){engine=null;holdUntil=Date.now()+90000}
    readyReject(Error('Speech GPU worker unavailable.'))
    if(task){clearTimeout(task.timeout);task.reject(Error('Speech GPU job failed.'));task=null}
  }
  child.on('error',failure);child.on('exit',failure);child.stdin.on('error',failure)
  output.on('line',s=>{
    if(s==='READY'){clearTimeout(watchdog);readyResolve();return}
    if(!task)return
    if(s.startsWith('P ')){task.progress?.(Number(s.slice(2)));return}
    if(!s.startsWith('TEXT ')&&s!=='ERROR')return
    const t=task;task=null;clearTimeout(t.timeout)
    const text=s==='ERROR'?'':Buffer.from(s.slice(5),'hex').toString('utf8').trim().replace(/\s+/g,' ')
    if(s==='ERROR')t.reject(Error('GPU decode failed.'))
    else t.resolve(text.slice(0,20000))
  })
  const exited=new Promise(resolve=>{if(child.exitCode!=null)resolve();else child.once("exit",resolve)})
  const worker={model,ready,exited,get busy(){return !!task},
    kill(){if(!child.killed)child.kill();failure()},
    decode(bytes,progress){
      if(dead||task||bytes.length>19200000||bytes.length<6400||bytes.length%2)throw Error('Speech GPU unavailable.')
      const header=Buffer.alloc(4);header.writeUInt32LE(bytes.length)
      return new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>worker.kill(),120000);timeout.unref()
        task={resolve,reject,timeout,progress};child.stdin.write(Buffer.concat([header,bytes]))
      })
    }
  }
  return worker
}
export function warmSpeech(){
  if(hibernate||hibernatingExit)return Promise.resolve(null)
  if(Date.now()<holdUntil||!existsSync(exe))return Promise.resolve(null)
  timer()
  if(pending)return pending
  if(engine)return Promise.resolve(engine)
  const version=epoch
  pending=(async()=>{
    const free=await available()
    if(version!==epoch||free<835||!Number.isFinite(free))return null
    const model=free>=1950?'ggml-large-v3-turbo-q5_0.bin':'ggml-small.en-q5_1.bin'
    if(!existsSync(join(weights,model)))return null
    const worker=engine=startWorker(model)
    await worker.ready
    if(version!==epoch)return null
    await worker.decode(Buffer.alloc(32000))
    return version===epoch?worker:null
  })().catch(()=>{if(version===epoch){retire();holdUntil=Date.now()+90000}return null}).finally(()=>pending=null)
  return pending
}
// Stronger than transient maintenance parking: keep the fallback GPU
// engine off until owner-controlled resume, and verify its owned child exit.
export async function hibernateGpuSpeech(){
  if(engine?.busy)return {state:'busy'}
  hibernate=true
  if(engine&&!hibernatingExit){const worker=engine;hibernatingExit=worker.exited.then(()=>{hibernatingExit=null});retire()}
  else retire()
  if(!hibernatingExit)return {state:'unloaded'}
  const done=await Promise.race([hibernatingExit.then(()=>true),delay(8000,false,{ref:false})])
  return {state:done?'unloaded':'pending'}
}
export function resumeGpuSpeech(){hibernate=false;return {state:hibernatingExit?'pending':'ready'}}
export async function gpuSpeech(pcm,progress){
  const worker=await Promise.race([warmSpeech(),delay(1500,null,{ref:false})])
  if(!worker||worker!==engine||worker.busy)return null
  const t=performance.now()
  try{
    const value=await worker.decode(pcm,progress)
    if(!value||/^\[.*\]$/.test(value))return null
    last={model:worker.model,ms:Math.round(performance.now()-t),audioSeconds:+(pcm.length/32000).toFixed(2)}
    timer();return value
  }catch{return null}
}
export const gpuState=()=>({ready:!!engine&&!pending,model:engine?.model,last})
process.once('exit',()=>{if(engine)engine.kill()})
