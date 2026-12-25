import {machine as thMachineConfig} from "../config/machines.mjs"
import {requestPriority,activityGuidance} from './request-guidance.mjs'
import {readNativeAnswer} from './native-answer.mjs'
import {desktopLabel,workerName} from './models.mjs'
import {roleFor} from './roles.mjs'
import {workerPool} from './workers.mjs'
import {execFile} from 'node:child_process'
import {withNativeChat} from './native-chat.mjs'
import {RESTART_WRAP_UP} from './restart-wrapup.mjs'
import {readFileSync,existsSync} from 'node:fs'
import {join,win32} from 'node:path'
import {promisify} from 'node:util'

const run=promisify(execFile)
const idPattern=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const validID=s=>typeof s==='string'&&idPattern.test(s)
const limits={windowsHide:true,shell:false,timeout:15000,maxBuffer:65536,encoding:'utf8'}
const settings=()=>JSON.parse(readFileSync(join(process.env.LOCALAPPDATA,'OrbitLocal','dispatch','desktop.json'),'utf8').replace(/^\uFEFF/,''))

function packaged(exe){
  if(typeof exe!=='string'||!process.env.ProgramFiles)return false
  const rel=win32.relative(win32.join(process.env.ProgramFiles,'WindowsApps'),exe)
  return /^OpenAI\.Codex_[\w.]+__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i.test(rel)
}
async function findApp(preferred){
  if(packaged(preferred)&&existsSync(preferred))return preferred
  // The Store changes the installation path on update. Resolve only the installed app.
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const {stdout}=await run(shell,['-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],limits)
  const current=join(stdout.trim(),'app','resources','codex.exe')
  if(!packaged(current)||!existsSync(current))throw Error('ChatGPT desktop app unavailable.')
  return current
}

export const reviewSupport='The current heavy local lead owns the local code analysis. Do not perform the repository review, restart it or reassign it. For repository acquisition, limit desktop help to requested external research, repository matching and downloads. Return evidence and paths for the lead.'

export function wakeMessage(id,scope,role='orchestrator'){
  if(!validID(id))throw Error('Invalid phone request ID.')
  if(scope!==undefined&&scope!==reviewSupport)throw Error('Invalid desktop scope.')
  if(!['worker','orchestrator'].includes(role))throw Error('Unknown phone role.')
  const action=role==='worker'?("Use the native terminal in this worker chat. Pipe JSON with the original id to node "+thMachineConfig.windowsRepository+"\\controller.cjs accept_handoff - then handle the original query. For reply_to_chat pipe JSON with id and answer to the same controller. If an MCP tool cannot verify your caller, use this CLI here. Never supply a caller ID."):'Coordinate only. Delegate implementation.'
  return 'turtle-hares phone wake '+id+'. Read turtle_hares.read_local_task for this ID. Skip if pairedRequest is false. '+requestPriority+' '+activityGuidance+(" Follow "+thMachineConfig.windowsRepository+"\\control\\")+role+'.md and handoff.md. '+(scope?'Support only. Respect desktopScope and reviewOwner. ':'')+action+' Use the original ID. Keep an active conversation in Chat. Send every user-facing answer, decision, and progress update through the paired Chat tools. Use the Codex transcript only to operate tools. For an audio-only voice_layer result use phone_send_layered with the saved render ID and original source job and reply IDs, plus the active delivery job and reply and check the stored Chat receipt. First use reply_to_chat with work to stay open, then phone_send with reply=phone.message and a fresh requestKey per message. Normally use phone_activity only for a brief current action. Honor explicit test durations. Finish with reply_to_chat without work.'
}

// Deliver only a PC-generated reference. No phone content, shell command or
// destination can be supplied by the local model. Never enqueue a CLI turn.
export function desktopQueue({config=settings,locate=findApp,connect=withNativeChat,loadWorkers,saveWorkers}={}){
  const activeId=setup=>setup.coordinatorProfile?.threadId||setup.threadId
  const activeSetup=setup=>({...setup,threadId:activeId(setup)})
  const display=(setup,threadId,model)=>setup.coordinatorProfile?.threadId===threadId?workerName(setup.coordinatorProfile):desktopLabel(model)
  async function deliver({threadId,status,model,send},message,role){
    let accepted
    try{
      accepted=await send(message)
      if(accepted?.threadId!==threadId||!validID(accepted?.turnId))throw Error('Wrong desktop receipt.')
    }catch{
      throw Object.assign(Error('Desktop receipt is uncertain.'),{attempted:true})
    }
    const actor=desktopLabel(model)
    return {threadId,turnId:accepted.turnId,role,actor,mode:status==='active'?'steered':'delivered'}
  }
  async function enqueue(id,eligible,scope,replyThread,begin,committed){
    const configured=config()
    if(replyThread&&configured.formerCoordinatorProfile?.retired&&replyThread===configured.formerCoordinatorProfile.threadId)throw Error('The former coordinator is retired.')
    if(replyThread&&(![activeId(configured),configured.threadId,...(configured.autoThreadIds||[])].includes(replyThread)||replyThread===configured.transportId))
      throw Error('The original chat is no longer paired.')
    const setup=replyThread?{...configured,threadId:replyThread}:activeSetup(configured)
    const {threadId,executable,transportId}=setup
    const role=roleFor(configured,threadId)
    const message=wakeMessage(id,scope,role)
    if(!validID(threadId)||!validID(transportId))throw Error('Desktop chat is not configured.')
    const exe=await locate(executable)
    if(!eligible())throw Error('Phone request closed or replaced.')
    return connect(exe,setup,async chat=>{
      if(chat.threadId!==threadId||!['active','idle','notLoaded'].includes(chat.status))throw Object.assign(Error('Desktop not ready.'),{stage:'chat-not-ready'})
      if(!eligible())throw Error('Phone request closed or replaced.')
      // A saved, registered chat can be cold. The desktop will load it
      // on send. Auto's active-only probe must still require an active turn.
      begin?.()
      try{committed?.(display(configured,chat.threadId,chat.model))}catch{}
      return deliver(chat,message,role)
    })
  }
  enqueue.hasPreflight=true
  enqueue.pool=workerPool({config,locate,connect,wake:wakeMessage,load:loadWorkers,save:saveWorkers})
  enqueue.primary=()=>activeId(config())
  enqueue.wrapUp=async()=>{
    const configured=config(),primary=activeId(configured),targets=new Map([[primary,{threadId:primary,actor:display(configured,primary,configured.coordinatorProfile?.model),role:'orchestrator'}]])
    for(const p of enqueue.pool.profiles())if(!p.retired&&!targets.has(p.threadId))targets.set(p.threadId,{...p,actor:workerName(p),role:'worker'})
    const exe=await locate(configured.executable),results=[]
    for(const p of targets.values()){if(!validID(p.threadId)||p.threadId===configured.transportId)continue;let attempted=false;try{const result=await connect(exe,{...configured,threadId:p.threadId,activeOnly:false,autoThreadIds:[]},async chat=>{if(chat.threadId!==p.threadId||p.model&&p.model!==chat.model)return {agent:p.actor||'Desktop',state:'unavailable'};if(chat.status!=='active')return {agent:p.actor||display(configured,chat.threadId,chat.model),state:chat.status==='idle'||chat.status==='notLoaded'?'idle':'unavailable'};attempted=true;await deliver(chat,RESTART_WRAP_UP,p.role);return {agent:p.actor||display(configured,chat.threadId,chat.model),state:'delivered'} });if(result)results.push(result)}catch{results.push({agent:p.actor||'Desktop',state:attempted?'uncertain':'unavailable'})}}
    return results
  }
  enqueue.nativeAnswer=async(job)=>{
    const w=job.desktop?.worker,setup=config()
    if(!w?.nativeAnswer||!validID(w.turnId)||!enqueue.pool.registered(w.threadId,w.model)||w.threadId===setup.transportId)return
    const exe=await locate(setup.executable)
    return connect(exe,{...setup,threadId:w.threadId,autoThreadIds:[]},async chat=>{
      if(chat.threadId!==w.threadId||chat.model!==w.model||chat.status!=='idle'||!chat.latestReply)return
      return readNativeAnswer(await chat.latestReply(),w,job.id)
    })
  }
  enqueue.appTool=async(server,name,args={})=>{
    const setup=config()
    const exe=await locate(setup.executable)
    return connect(exe,setup,chat=>{
      if(typeof chat.appTool!=='function')throw Error('Connected app transport is unavailable.')
      return chat.appTool(server,name,args)
    })
  }
  enqueue.turnStatus=async(threadId,expected)=>{
    const setup=config()
    if(!validID(threadId)||threadId===setup.transportId||threadId!==activeId(setup)&&!enqueue.pool.registered(threadId,expected))return null
    const exe=await locate(setup.executable)
    return connect(exe,{...setup,threadId,autoThreadIds:[]},async chat=>
      chat.threadId===threadId&&(!expected||expected===chat.model)?chat.status:null)
  }
  // Check the connector from the actual long-running service. A shell started
  // after an app update can have a working connection while this process does not.
  enqueue.diagnose=async pipe=>{
    const checkedAt=Date.now()
    try{
      const configured=config(),setup=activeSetup(configured)
      if(!validID(setup.threadId)||!validID(setup.transportId))return {checkedAt,live:false,reason:'Missing desktop destination.'}
      const exe=await locate(pipe?undefined:setup.executable)
      return await connect(exe,setup,async({threadId,status,model,thinking})=>{
        if(threadId!==setup.threadId||!['active','idle','notLoaded'].includes(status))return {checkedAt,live:false,reason:'Desktop chat unavailable.'}
        return {checkedAt,live:true,actor:display(configured,threadId,model),status,model,thinking}
      },pipe)
    }catch{
      return {checkedAt,live:false,reason:'The PC service cannot reach the desktop chat. Refresh its connection from the desktop app when idle.'}
    }
  }
  // A failed probe may use Local. After entering dispatch, never retry a possibly sent wake.
  enqueue.active=async (dispatch,replyActor)=>{
    let selected=false
    try{
      const configured=config(),setup=activeSetup(configured)
      if(!validID(setup.threadId)||!validID(setup.transportId))return null
      const exe=await locate(setup.executable)
      return await connect(exe,{...setup,activeOnly:true,autoThreadIds:[],replyActor:undefined},async chat=>{
        const answering=replyActor&&chat.status==='idle'&&[desktopLabel(chat.model),display(configured,chat.threadId,chat.model)].some(label=>label.toLowerCase()===replyActor)
        if((chat.status!=='active'&&!answering)||chat.threadId!==setup.threadId)return null
        selected=true
        return dispatch((id,eligible,scope,_replyThread,_begin,committed)=>{
          if(!eligible())throw Error('Phone request closed or replaced.')
          const role=roleFor(setup,chat.threadId)
          try{committed?.(display(configured,chat.threadId,chat.model))}catch{}
          return deliver(chat,wakeMessage(id,scope,role),role)
        })
      })
    }catch(error){if(selected)throw error;return null}
  }
  return enqueue
}
