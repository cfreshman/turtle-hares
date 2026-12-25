import {machine as thMachineConfig} from "../config/machines.mjs"
import {stationUtilities,handleUtility} from './station-utilities.mjs'
import {localDream,validWriter,installWriter,writerDownloads,failureClass} from './local-dream.mjs'
import {asrModel,transcribeOnMac} from './mac-transcription.mjs'
import {filesAt} from './library-files.mjs'
// User-started, outbound-only receiver. Pin the desktop public key in the
// download. There is no inbound network listener or remote shell interface.
import {random,hash,identity,channel} from './public/keys.mjs'
import {claimChange,packRow,unpackRows,taskIndex} from './public/board-data.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import {platform,arch,totalmem,tmpdir,homedir,cpus,freemem} from 'node:os'
import {statfs} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {localChats,conversation,workspaceDirectory} from './mac-conversation.mjs'
import {proveWorkspace} from './workspace-proof.mjs'
import {requestAppDecision} from './app-approval.mjs'
import {modelMenu,chooseTarget,localDialogue} from './local-dialogue.mjs'
import {hasPuliPi,runPuliPi} from './puli-pi.mjs'
import {installedRenderer,renderOrder} from './local-picture.mjs'
import {fileURLToPath} from 'node:url'
import {nativeBridge,openPeerCall} from './peer-tools.mjs'
import {installedSpeech,personalSpec,personalSpeech,personalEngine,checkReference,performanceSpec,digest as clipHash,checkClip,engine as narrator} from './local-speech.mjs'
import {renderer} from './public/render-codec.mjs'

const execute=promisify(execFile)
const loopback={ollama:'http://127.0.0.1:11434',llama:'http://127.0.0.1:8080',mlx:'http://127.0.0.1:8766'}
let codexBinary='codex'
async function codexVersion(){
 const candidates=['codex']
 if(platform()==='darwin'){
   for(const base of ['/Applications',join(homedir(),'Applications')]){
     for(const app of ['ChatGPT.app','Codex.app']){
       const resources=join(base,app,'Contents','Resources')
       candidates.push(join(resources,'codex-cli','CodexCLI.app','Contents','MacOS','codex'),join(resources,'codex'))
     }
   }
   candidates.push(join(dirname(process.execPath),'codex'),join(homedir(),'.local','bin','codex'),'/opt/homebrew/bin/codex','/usr/local/bin/codex')
 }
 for(const file of candidates){
   const found=await version(file,['--version'])
   if(found){codexBinary=file;return found}
 }
 return null
}
export async function preflightWorker(connection,folder){
 const version=await codexVersion()
 if(!version)throw Error('No Codex CLI is visible in the replacement environment. The original receiver remains active.')
 const workspace=await workspaceDirectory()
 const app=localChats(codexBinary,{workspace})
 try{
   const saved=await conversation(folder,connection,app,{select:async()=>{throw Error('No existing chat is saved.')}})
   if(!saved.thread||!await app.verify(saved.thread))throw Error('The replacement cannot reach this Mac’s saved Codex chat.')
   console.log('Codex '+version+' confirmed with the saved conversation in the replacement environment.')
 }finally{app.close()}
}
const safeModel=s=>typeof s==='string'&&/^[a-z0-9][\w.:/@-]{0,119}$/i.test(s)&&!/(^|[-:/])cloud($|[-:/])/i.test(s)
async function version(exe,args){
 try{
   const r=await execute(exe,args,{windowsHide:true,timeout:4000,maxBuffer:8192})
   return r.stdout.match(/\b\d+(?:\.\d+){1,3}[a-z0-9.-]*/i)?.[0]||null
 }catch{return null}
}
async function localJSON(address,init={},client=fetch){
 const r=await client(address,{redirect:'error',cache:'no-store',credentials:'omit',...init})
 if(!r.ok)throw Error('The local model server returned HTTP '+r.status+'.')
 return r.json()
}
export async function discoverLocalModels(client=fetch){
 const probe=(base,path)=>localJSON(base+path,{signal:AbortSignal.timeout(3000)},client).catch(()=>null)
 const [tags,service,puli]=await Promise.all([
   probe(loopback.ollama,'/api/tags'),probe(loopback.llama,'/v1/models'),probe(loopback.mlx,'/v1/models')
 ])
 const installed=(Array.isArray(tags?.models)?tags.models:[]).filter(m=>safeModel(m.name)&&m.size>1048576&&!m.remote_model&&!m.remote_host&&!/embed|rerank|vision-only/i.test(m.name))
 const local=installed.slice(0,20).map(m=>({runtime:'ollama',model:m.name,MiB:Math.round(m.size/1048576)}))
 for(const model of (Array.isArray(service?.data)?service.data:[]).slice(0,8)){
   if(safeModel(model.id))local.push({runtime:'llama',model:model.id})
 }
 if(Array.isArray(puli?.data)&&puli.data.some(model=>model?.id==='loyal-puli-30b'))
   local.push({runtime:'mlx',model:'loyal-puli-30b'})
 return local
}
export async function inspectComputer(client=fetch){
 const [codex,os,local]=await Promise.all([
   codexVersion(),platform()==='darwin'?version('/usr/bin/sw_vers',['-productVersion']):null,discoverLocalModels(client)
 ])
 const disk=await statfs(homedir()).catch(()=>null)
 return {system:platform()==='darwin'?'macOS':platform(),os,arch:arch(),ramGiB:Math.round(totalmem()/1073741824),
   cpu:cpus()[0]?.model?.slice(0,96),logicalCPUs:cpus().length,freeDiskGiB:disk?Math.floor(disk.bavail*disk.bsize/1073741824):null,
   freeRamMiB:Math.floor(freemem()/1048576),codex,local}
}
export function chooseRuntime(mode,chosen,details){
 if(mode==='check')return {mode,model:'Connection test'}
 if(!['local','codex','codex-local'].includes(mode))throw Error('Choose local, codex-local or codex on this computer.')
 if(mode!=='local'&&!details.codex)throw Error('The Codex CLI is unavailable in this Terminal. Try local if a local model is running.')
 if(mode==='codex'){
   if(chosen&&!/^gpt-[0-9][a-z0-9.-]{1,55}$/i.test(chosen))throw Error('Use a Codex model ID.')
   return {mode,model:chosen||'Account default'}
 }
 const pool=details.local.filter(m=>(mode==='local'||m.runtime==='ollama')&&(!chosen||m.model===chosen))
 const best=pool.filter(m=>!m.MiB||m.MiB<=details.ramGiB*520).sort((a,b)=>(b.MiB||0)-(a.MiB||0))[0]
 const match=chosen?pool[0]:best
 if(!match)throw Error('No matching local model is ready. Open Ollama with an installed model, or start llama.cpp on localhost port 8080. No model will be downloaded.')
 return {mode,model:match.model,runtime:match.runtime}
}
export async function runLocal(profile,prompt,signal,client=fetch,prior=[]){
 const {runtime,model}=profile
 if(!Object.hasOwn(loopback,runtime)||!safeModel(model))throw Error('Unsupported local model.')
 const ollama=runtime==='ollama',base=loopback[runtime]
 if(ollama){
   const listing=await localJSON(base+'/api/tags',{signal},client)
   if(!listing.models?.some(m=>m.name===model&&m.size>1048576&&!m.remote_model&&!m.remote_host))throw Error('This model is no longer installed locally.')
 }
 const body={model,stream:false,messages:[{role:'system',content:'Answer the current question. Previous messages are context. You have no tools or file access. Do not invent actions or evidence.'},...prior,{role:'user',content:prompt}],
   ...(ollama?{options:{num_ctx:8192,num_predict:1200,temperature:0.2}}:{max_tokens:1200,temperature:0.2})}
 const output=await localJSON(base+(ollama?'/api/chat':'/v1/chat/completions'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal},client)
 const text=ollama?output?.message?.content:output?.choices?.[0]?.message?.content
 if(typeof text!=='string'||!text.trim()||/<think>|<\|channel\|>analysis/.test(text))throw Error('The local model did not return a usable final answer.')
 return text.trim()
}
export function codexOptions(profile){
 const options=['exec','--sandbox','workspace-write','--skip-git-repo-check','--ephemeral','--json']
 if(profile.mode==='codex-local'){
   if(profile.runtime!=='ollama'||!safeModel(profile.model))throw Error('Expected an installed local model.')
   options.push('--oss','--local-provider','ollama','--model',profile.model)
 }else throw Error('This path is for the local Ollama provider only.')
 return [...options,'-']
}
async function runCodex(profile,prompt,signal){
 const cwd=await workspaceDirectory()
 const env={HOME:homedir(),PATH:process.env.PATH,TERM:'dumb',NO_COLOR:'1',TMPDIR:tmpdir()}
 if(profile.mode==='codex-local'){
   env.OLLAMA_HOST=loopback.ollama;env.OLLAMA_NO_CLOUD='1'
   const tags=await localJSON(loopback.ollama+'/api/tags',{signal})
   if(!tags.models?.some(m=>m.name===profile.model&&!m.remote_host&&!m.remote_model&&m.size>1048576))throw Error('Local model unavailable.')
 }
 // All execution options, the working folder and provider are chosen on
 // this computer. The desktop provides a bounded brief on standard input.
 const child=spawn(codexBinary,codexOptions(profile),{cwd,env,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,signal})
 const done=new Promise((ok,no)=>{child.on('error',()=>no(Error('Codex could not start.')));child.once('close',ok)})
 child.stdin.on('error',()=>{})
 child.stdin.end('You are the assigned turtle-hares worker. Use local tools for the authorized task in this workspace. Protect secrets and unrelated files. Return a concise verified result.\n\n'+prompt)
 let buffered='',answer=''
 child.stdout.setEncoding('utf8')
 child.stdout.on('data',data=>{
   buffered+=data
   if(buffered.length>1000000){child.kill();return}
   const lines=buffered.split('\n');buffered=lines.pop()
   for(const line of lines){
     let item;try{item=JSON.parse(line)}catch{continue}
     if(item.type==='item.completed'&&item.item?.type==='agent_message'&&typeof item.item.text==='string')answer=item.item.text
   }
 })
 if(await done!==0||!answer.trim())throw Error('Codex did not return a final answer. Check its version and local sign-in.')
 return answer.trim()
}
const id=()=>crypto.randomUUID()
const origin=(thMachineConfig.hubOrigin+"/v1/board-")
const label=details=>[details.system,details.os,details.arch,details.ramGiB+' GiB RAM',details.codex?'Codex '+details.codex:'Codex CLI not detected',
  details.local.length?'Local models '+details.local.map(m=>m.model).join(', '):'No local models detected'].filter(Boolean).join(' · ')
const harmless=s=>s.replace(/(?:\bsk-[\w-]{16,}|\bgithub_pat_[\w-]+|\bgh[pousr]_[\w]{20,}|\bBearer\s+\S{10,}|-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----)/gi,'[redacted]')
export async function receiver(connection,profile,details,{client=fetch,publicKey,generate,direct,verifyWorkspace,readTools,imageEngine,speechEngine,utilityRoot,utilityRunner,dreamEngine=localDream,installEngine=installWriter,recognize=transcribeOnMac,personalRenderer=personalSpeech,nativePeer,libraryRoot,report=()=>{},signal=new AbortController().signal,interval=8000}={}){
 const user=await identity(),agent=connection.id,session=random(32),actor=await hash('station/'+session)
 const keys=await channel(user,publicKey,'phone','station/'+agent)
 const canTranscribe=connection.label?.toLowerCase()==='macbroke'&&profile.mode==='codex'&&profile.chat?.access==='full'&&(recognize!==transcribeOnMac||process.platform==='darwin'&&process.arch==='arm64')
 const utilities=profile.mode==='codex'&&profile.chat?.access==='full'&&(utilityRunner||(utilityRoot&&stationUtilities({connection,root:utilityRoot})))
 const speech=profile.mode==='codex'&&speechEngine?narrator:undefined
 const dreamTools=connection.label==='macbroke'&&profile.chat?.targets?.some(validWriter)?'idea':
   connection.label==='macold'&&speech?'voice':undefined
 const identityPacket=()=>keys.seal({kind:'stationIdentity',agent,dreamTools,utilities:utilities?1:undefined,mode:profile.mode,model:profile.model,version:profile.version,chat:profile.chat,details,speech,dictation:canTranscribe?asrModel:undefined,body:'Connected worker'})
 const post=async (name,args={})=>{
   if(!['station-open','station-close','station-poll','station-take','station-decline','station-finish','station-read','station-reply','read','app-key','app-request','app-answer','app-close','image-take','image-progress','image-finish','peer-ask','peer-read'].includes(name))throw Error('Unknown receiver request.')
   const res=await client(origin+name,{method:'POST',headers:{'Content-Type':'application/json','x-th-key':connection.token},redirect:'error',credentials:'omit',cache:'no-store',
     body:JSON.stringify({agent,session,actor,...args}),signal:AbortSignal.timeout(13000)})
   if(!res.ok)throw Object.assign(Error(res.status===403?'Access revoked.':res.status===409?'The claim, request or active receiver changed.':'Receiver could not reach the board.'),{status:res.status})
   return res.json()
 }
 const reliable=async(name,payload,{until,stop}={})=>{
   for(let attempt=0;;attempt++)try{return await post(name,payload)}
   catch(error){
     const pause=Math.min(10000,750*(attempt+1))
     if((until?Date.now()+pause>=until:attempt>=4)||error.status&&error.status<500&&error.status!==429)throw error
     await delay(pause,undefined,{signal:stop})
   }
 }
 const imageModel=async()=>imageEngine&&profile.mode!=='check'&&await imageEngine.available()?renderer:undefined
 const open=async()=>reliable('station-open',{pk:user.pk,mode:profile.mode,info:await identityPacket(),access:profile.chat?.access,version:profile.version,renderer:await imageModel()})
 const poll=async()=>post('station-poll',{renderer:await imageModel()})
 const upload=async(id,bytes,signal,desktop=false,kind='image')=>{
   for(let attempt=0;attempt<3;attempt++){
     signal.throwIfAborted()
     const res=await client(origin+kind+'-put',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
       headers:{'content-type':'application/octet-stream','x-th-key':connection.token,'x-th-agent':agent,'x-th-session':session,'x-th-id':id,...(desktop?{'x-th-copy':'desktop'}:{})},
       body:bytes,signal:AbortSignal.any([signal,AbortSignal.timeout(32000)])}).catch(()=>null)
     if(res?.ok)return res.json()
     if(res&&res.status<500&&res.status!==429)break
     await delay(900*(attempt+1))
   }
   throw Object.assign(Error('Image upload failed.'),{stage:'transfer'})
 }
 const close=update=>update?reliable('station-close',{update:true}):post('station-close',{})
 async function handle(offer,clock){
   const {task,id:order,epoch,revision}=offer
   const chat=task==='chat/'+order&&revision===0&&epoch===0
   if(signal.aborted||offer.status!=='offered'||offer.expires<=clock)return
   const heartbeat=offer.background?Math.min(interval,900):interval
   if(revision===-1)return renderOrder({agent,user,keys,publicKey,offer,post:reliable,notify:post,poll,upload,engine:imageEngine,interval:heartbeat,signal})
   let message,item,destination,performance
   try{
     const packet=JSON.parse(offer.request)
     if(packet.id!==order||packet.from!=='pc')throw Error()
     message=await keys.open(packet)
     if(message.kind!=='stationRequest'||!(chat?['message','speech','library','dictation','dream','utility'].includes(message.action):['work','check','workspace-check'].includes(message.action))||message.mode!==profile.mode||profile.mode==='check'||
        message.task!==task||message.agent!==agent||message.epoch!==epoch||message.revision!==revision||message.body.length>(offer.background&&message.action==='dream'?21000:5600)||
        !Number.isSafeInteger(message.issuedAt)||Math.abs(clock-message.issuedAt)>120000)throw Error()
     if(message.action==='workspace-check'&&(!verifyWorkspace||!['workspace-write','full'].includes(profile.chat?.access)))throw Error()
     if(message.peer&&(!nativePeer||profile.mode!=='codex'||!profile.chat?.nativeTools||message.peer.conversation!==profile.chat.link||
        message.peer.device!==packet.peer||!['message','work','library'].includes(message.action)||message.target&&message.target.provider!=='codex'))throw Error()
     if(chat){
       if(!profile.chat?.link||message.conversation!==profile.chat.link)throw Error()
       if(message.action==='utility'){
         if(!utilities||!offer.background||!message.device||packet.utility!==message.device||packet.dream||message.dream||
            message.peer||packet.peer||packet.speech||message.target||packet.personal||message.fromPhone||!message.meta)throw Error()
       }else if(offer.background){
         if(message.recall&&!message.benchmark||message.window!==undefined&&(!Number.isSafeInteger(message.window)||message.window<1024))throw Error()
         if(!message.device||message.dream!==true||packet.dream!==message.device||packet.peer||message.peer||packet.personal||message.fromPhone||
            !(message.action==='dream'&&dreamTools==='idea'&&validWriter(message.target)&&!packet.speech&&(!message.installWriter||writerDownloads.includes(message.target.model))&&(!message.installWriter||!message.benchmark&&!message.explore)||
              message.action==='speech'&&dreamTools==='voice'&&message.performance?.voice!=='owner'))throw Error()
       }else if(message.action==='dream'||message.dream||packet.dream)throw Error()
       if(message.action==='library'){
         if(!message.peer||!packet.library||message.target||!libraryRoot||!['workspace-write','full'].includes(profile.chat.access))throw Error()
       }else if(message.action==='dictation'){
         if(!canTranscribe||message.target||!packet.transcription||packet.personal||!packet.speech||packet.speech!==message.device)throw Error()
       }else if(message.action==='speech'){
         if(!speech||message.target||!packet.speech||packet.speech!==message.device)throw Error()
         if(message.performance?.voice==='owner'){
           if(!packet.personal||profile.chat.access!=='full'||profile.mode!=='codex')throw Error()
           performance=personalSpec(message.performance)
         }else performance=performanceSpec(message.performance)
       }else if(message.target){
         if(!direct&&message.action!=='dream')throw Error()
         destination=message.action==='dream'?{provider:'ollama',model:message.target.model}:chooseTarget(profile.chat.targets,message.target)
       }else if(message.action!=='utility'&&(!generate||profile.mode!=='codex'))throw Error()
     }else{
       if(message.target)throw Error()
       const board=await unpackRows(connection.key,(await post('read')).rows)
       const index=taskIndex(board);item=index.byId.get(task)
       if(!item||!index.available(item)||item.state==='review'||item.epoch!==epoch||item.version!==revision)throw Error()
     }
   }catch{await post('station-decline',{id:order,op:id()});return}
   if(signal.aborted)return
   if(chat){
     const ack=await post('station-read',{id:order,op:id()})
     if(ack.status!=='running')throw Error('Message delivery not confirmed.')
   }else{
     const change=await claimChange(connection.key,item,'claim',connection.label)
     const take=await packRow(connection.key,{...item,state:'doing',owner:connection.label},change.op)
     const acquired=await post('station-take',{id:order,op:take.op,iv:take.iv,box:take.box,tag:change.tag})
     if(acquired.status!=='running'||acquired.epoch!==epoch+1||acquired.revision!==revision+1)throw Error('The desktop did not confirm the task claim.')
   }
   if(message.action==='utility'){
     const args={order,agent,keys,session,connection,client,signal,reliable,id,task,message,run:utilities}
     if(message.utility!=='conversation-compaction')return handleUtility(args)
     const monitorStop=new AbortController(),claim=new AbortController()
     const active=AbortSignal.any([signal,claim.signal,AbortSignal.timeout(600000)])
     const monitor=(async()=>{
       let lastContact=Date.now()
       while(!monitorStop.signal.aborted){
         await delay(1400,undefined,{signal:monitorStop.signal}).catch(()=>{})
         if(monitorStop.signal.aborted)break
         try{
           const {offer:assigned}=await poll()
           if(assigned?.id!==order||assigned.status!=='running'){claim.abort();break}
           lastContact=Date.now()
         }catch(error){if(error.status===403||Date.now()-lastContact>45000){claim.abort();break}}
       }
     })()
     try{return await handleUtility({...args,signal:active})}
     finally{monitorStop.abort();await monitor}
   }
   if(message.action==='dictation'){
     const start=Date.now()
     let pcm,body,state='failed',reason='load'
     try{
       if(!message.warm){
         const request=clear=>client(origin+'speech-source'+(clear?'-clear':''),{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
           headers:{'content-type':'application/json','x-th-key':connection.token},body:JSON.stringify({id:order,agent,session}),signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])})
         reason='transfer'
         let source
         for(let i=0;i<26;i++){
           const res=await request(false)
           if(res.ok){source=await res.arrayBuffer();break}
           if(res.status!==404)break
           await delay(400,undefined,{signal})
         }
         if(!source)throw Error()
         pcm=Buffer.from(await keys.photoOpen(source,order,'pc','voice'))
         if(pcm.length!==message.bytes||clipHash(pcm)!==message.sha||!(await request(true)).ok)throw Error()
       }
       reason='recognition'
       body=await recognize(pcm)
       if(!body?.trim())throw Error()
       state='answered';reason=undefined
     }catch(e){if(message.warm)reason='setup '+String(e.code||e.name||'failed').slice(0,40)}
     finally{pcm?.fill(0)}
     const result=await keys.seal({kind:'stationResult',body:state==='answered'?body:'No transcript',task,state,reason,asr:asrModel,elapsedMs:Date.now()-start},order)
     await reliable('station-reply',{id:order,op:id(),result,status:state})
     return {id:order,state}
   }
   if(message.action==='library'){
     let file
     try{file=await filesAt(libraryRoot).apply(message.file)}catch{}
     const state=file?'answered':'failed'
     const result=await keys.seal({kind:'stationResult',body:'101GB replica',task,state,file},order)
     await reliable('station-reply',{id:order,op:id(),result,status:state})
     return {id:order,state}
   }
   const start=Date.now(),ctrl=new AbortController(),finished=new AbortController()
   const deadline=AbortSignal.timeout(720000)
   const cancel=AbortSignal.any([signal,ctrl.signal,deadline])
   report(chat?'Desktop message received':'Claimed task '+task.slice(0,8))
   const monitor=(async()=>{
     let seen=Date.now()
     while(!finished.signal.aborted){
       await delay(heartbeat,undefined,{signal:finished.signal}).catch(()=>{})
       if(finished.signal.aborted)break
       try{
         const {offer:current}=await poll()
         if(!current||current.id!==order||current.status!=='running'){ctrl.abort();break}
         seen=Date.now()
       }catch(err){if(err.status===403||Date.now()-seen>45000){ctrl.abort();break}}
     }
   })()
   let state='review',body,clip,imageRequest,toolCalls,leave,endActivity,measurement
   try{
     cancel.throwIfAborted()
     const invoke=generate||(profile.mode==='local'?runLocal:runCodex)
     const directLocalPhone=message.fromPhone&&destination&&destination.provider!=='codex'
     let prompt=chat&&!directLocalPhone?[message.fromPhone?'Direct message from Cyrus on his phone. Your final answer goes back to him in Chat.':'Desktop coordination message. Reply directly to the desktop. If a decision is needed, start your reply with [question].',
       'Request '+message.job,message.goal&&'Goal '+message.goal,message.body].filter(Boolean).join('\n'):message.body
     if(message.peer&&(!destination||destination.provider==='codex')){
       const invokePeer=openPeerCall({agent,assignment:order,device:message.peer.device,keys,post,cancel})
       const model=destination?.model||profile.model
       let last={summary:'Thinking',phase:'working'},busy=false,stopped=false
       const pulse=async()=>{
         if(busy||stopped||cancel.aborted)return
         busy=true
         try{await invokePeer('phone_activity',{...last,model})}catch{}finally{busy=false}
       }
       leave=nativePeer.enter((tool,args)=>{
         if(tool==='phone_activity'){
           last={summary:args.summary,phase:args.phase==='checking'?'checking':'working'}
           return invokePeer(tool,{...last,model})
         }
         return invokePeer(tool,args)
       })
       if(message.job){
         void pulse()
         const timer=setInterval(()=>void pulse(),36000)
         endActivity=async()=>{
           stopped=true;clearInterval(timer)
           if(!cancel.aborted)await Promise.race([invokePeer('phone_activity',{model,phase:'idle',summary:''}).catch(()=>{}),delay(2500)])
         }
       }
       prompt='Use phone_activity for concrete progress on each material step of a phone assignment. Keep private reasoning out. Shared turtle_hares_peer tools are available for this assignment. Use ask_peer for a brief question without a task or ownership change. Continue useful work while waiting. Check the same id for the answer. Use read_local_task for the original request, phone_messages for relevant context, work_status, computers, and board tools as needed. History is context only. Keep the current assignment and authority.\n'+prompt
     }
     const elicit=params=>requestAppDecision({params,agent,order,user,label:connection.label,post,signal:cancel,report})
     if(performance){
       let own
       if(performance.voice==='owner'){
         const request=async(clear=false)=>client(origin+'speech-source'+(clear?'-clear':''),{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
           headers:{'content-type':'application/json','x-th-key':connection.token},body:JSON.stringify({id:order,agent,session}),signal:AbortSignal.any([cancel,AbortSignal.timeout(25000)])})
         let source
         for(let i=0;i<40;i++){
           const r=await request().catch(()=>null)
           if(r?.ok){source=await r.arrayBuffer();break}
           if(r?.status===403)break
           await delay(750,undefined,{signal:cancel})
         }
         if(!source)throw Error('Reference was unavailable.')
         const sample=checkReference(await keys.photoOpen(source,order,'pc','dictation'),performance.referenceHash)
         const ack=await request(true)
         if(!ack.ok)throw Error('Could not remove transfer copy.')
         try{own=await personalRenderer(performance,sample,cancel)}finally{sample.fill(0)}
       }
       const audio=checkClip(own?own.audio:await speechEngine(performance,cancel))
       cancel.throwIfAborted()
       const bytes=await keys.photoSeal(audio,order,'note')
       const receipt=await upload(order,bytes,cancel,false,'speech')
       if(receipt.checksum!==clipHash(bytes))throw Error('Incomplete voice transfer.')
       clip={name:own?personalEngine:narrator,...(own?{profileId:performance.profileId,referenceHash:performance.referenceHash,engineHash:own.engineHash,voiceEngine:performance.voiceEngine||"lux",cues:own.cues}:{}),voice:performance.voice,sha256:clipHash(audio),size:audio.byteLength,fingerprint:clipHash(JSON.stringify(performance))}
       body='Voice note ready'
     }else if(message.action==='dream'){
       body=message.installWriter?await installEngine(destination,cancel,fetch,m=>{measurement=m}):
         await dreamEngine(destination,message.body,cancel,fetch,message.benchmark?(m=>{measurement=m}):undefined,message.explore===true,message.window,message.recall===true)
     }else if(destination){
       const reply=await direct(destination,prompt,cancel,elicit,order,message.fromPhone===true)
       if(directLocalPhone&&destination.provider==='mlx'&&destination.model==='loyal-puli-30b'&&typeof reply==='object'&&typeof reply?.answer==='string'){
         imageRequest=reply.imageRequest
         toolCalls=reply.toolCalls
         body=reply.answer
       }else body=reply
     }else if(message.action==='workspace-check'){
       const proof=await verifyWorkspace(cancel)
       body=proof.body
       if(!proof.ok)state='failed'
     }else body=message.action==='check'?label(details):await invoke(profile,prompt,cancel,elicit)
     cancel.throwIfAborted()
     if(!body||typeof body!=='string')throw Error()
     body=harmless(body.slice(0,6500))
     if(chat){
       state=/^\[question\]\s*/i.test(body)?'question':'answered'
       body=body.replace(/^\[question\]\s*/i,'').trim()||'Please clarify the request.'
     }
   }catch(error){
     if(message.action==='dream'&&(message.installWriter||message.benchmark)&&!cancel.aborted)
       measurement={...measurement,reason:measurement?.reason||failureClass(error)}
     state=cancel.aborted?'cancelled':'failed'
     body=cancel.aborted?'The worker stopped before completion.':'The selected runtime did not return an answer. Check it on the linked computer.'
   }finally{leave?.();await endActivity?.();finished.abort();await monitor}
   const worker=destination?{mode:destination.provider==='codex'?'codex':'local',...destination,chat:{link:profile.chat.link},version:profile.version}:
     {...profile,...(profile.chat?{chat:{...profile.chat,targets:undefined}}:{})}
   const result=await keys.seal({kind:'stationResult',state,body,task,job:message.job,worker,
     clip,measurement,imageRequest:state==='answered'?imageRequest:undefined,toolCalls:state==='answered'?toolCalls:undefined,
     tools:!performance&&message.action!=='check'&&(!destination||destination.provider==='codex')?readTools?.():undefined,elapsedMs:Date.now()-start},order)
   if(chat){
     const reply={id:order,op:id(),result,status:state}
     try{
       if(message.action==='dream'){
         // Reuse the sealed terminal receipt across disconnections, within the 15-minute claim.
         await reliable('station-reply',reply,{until:start+14*60*1000,stop:signal})
       }else await post('station-reply',reply)
     }catch(err){
       if(offer.background&&err.status===409)return {id:order,state:'cancelled'}
       if(message.action==='dream'||err.status)throw err
       await post('station-reply',reply)
     }
     report('Message · '+state)
     return {id:order,state}
   }
   const finish=await packRow(connection.key,{...item,version:revision+1,epoch:epoch+1,owner:connection.label,state:'review'})
   const payload={id:order,op:finish.op,box:finish.box,iv:finish.iv,status:state,result}
   try{await post('station-finish',payload)}
   catch(err){if(err.status)throw err;await post('station-finish',payload)}
   report('Task '+task.slice(0,8)+' · '+state)
   return {id:order,state}
 }
 return {open,close,poll,handle}
}
export async function listen(connection,publicKey,mode='local',chosen,folder,fullAccess=false,lifecycle={}){
 const details=await inspectComputer()
 console.log(label(details))
 let profile
 const choose=chosen==='--choose'
 try{profile=chooseRuntime(mode,choose?undefined:chosen,details)}
 catch(error){
   // Let the paired desktop see why setup stopped. This path never accepts jobs.
   const check=await receiver(connection,chooseRuntime('check',null,details),details,{publicKey})
   await check.open().then(()=>check.close()).catch(()=>{})
   throw error
 }
 const stop=new AbortController()
 profile.version=lifecycle.version
 const halt=()=>stop.abort()
 lifecycle.stop=halt
 process.once('SIGINT',halt);process.once('SIGTERM',halt)
 let opened=false,worker,native,workspace,primary,nativePeer,catalog=[]
 const sessions=new Map()
 try{
   if(profile.mode==='codex'){
     workspace=await workspaceDirectory()
     console.log('Codex workspace · '+workspace)
     if(fullAccess)console.log('Full access selected on this Mac. Codex can use files, commands and the network under this Mac account. Stop with Control+C.')
     nativePeer=await nativeBridge(fileURLToPath(import.meta.url))
     native=localChats(codexBinary,{workspace,fullAccess,additional:nativePeer.args})
     const saved=await conversation(folder,connection,native,{choose})
     primary=saved
     const ready=await native.attach(saved,profile.model)
     profile.model=ready.model||profile.model
     catalog=await native.models().catch(()=>[])
     if(!catalog.some(m=>m.model===profile.model))catalog.push({model:profile.model})
     profile.chat={link:saved.link,attached:saved.attached,access:ready.access,computerUse:ready.computerUse,nativeTools:ready.nativeTools,phoneApprovals:true,targets:modelMenu(profile.mode,details,catalog)}
     sessions.set(profile.model,primary)
     console.log(saved.attached?'Selected Codex conversation attached.':'Dedicated Codex worker conversation ready.')
   }else profile.chat={link:await hash('local-worker/'+connection.id),targets:modelMenu(profile.mode,details)}
   async function askPrimary(prompt,signal,elicit){
     await native.attach(primary,profile.model)
     return native.ask(prompt,signal,elicit)
   }
   async function direct(target,prompt,signal,elicit,order,fromPhone){
     if(target.provider!=='codex'){
       const selected={runtime:target.provider==='llama.cpp'?'llama':target.provider,model:target.model}
       const puliPhone=fromPhone&&platform()==='darwin'&&target.provider==='mlx'&&target.model==='loyal-puli-30b'
       return localDialogue(folder,connection,profile.chat.link,target,{id:order,body:prompt,channel:fromPhone?'phone':'desktop'},
         async prior=>{
           if(puliPhone){
             if(!await hasPuliPi())return '[question] Puli’s Pi coding harness is unavailable on this Mac.'
             return runPuliPi(prompt,prior,await workspaceDirectory(),signal)
           }
           return runLocal(selected,prompt,signal,fetch,prior)
         })
     }
     if(!native)throw Error('This listener has no Codex account enabled.')
     if(!sessions.has(target.model)){
       const profileId=await hash(primary.link+'/model/'+target.model)
       sessions.set(target.model,await conversation(folder,connection,native,{profile:profileId,select:async()=>null}))
     }
     const selected=sessions.get(target.model)
     const checked=await native.attach(selected,target.model)
     if(checked.model!==target.model)throw Error('The requested model is unavailable.')
     return native.ask(prompt,signal,elicit,target.effort)
   }
   worker=await receiver(connection,profile,details,{publicKey,signal:stop.signal,report:console.log,
     direct,nativePeer,utilityRoot:native&&fullAccess?join(folder,'recall'):undefined,libraryRoot:native&&fullAccess?join(homedir(),'dev','101GB'):undefined,imageEngine:installedRenderer(),speechEngine:native?await installedSpeech():undefined,
     verifyWorkspace:native?signal=>proveWorkspace(fullAccess?homedir():workspace,askPrimary,native.tools,signal,{outside:fullAccess}):undefined,
     readTools:native?.tools,
     generate:native?(_profile,message,signal,elicit)=>askPrimary(message,signal,elicit):undefined})
   await worker.open();opened=true
   lifecycle.ready?.()
   console.log('Connected as '+connection.label+' · '+profile.mode+' · '+profile.model+'. Ctrl+C disconnects.')
   let fastUntil=Date.now()+45000
   let nextDiscovery=Date.now()+30000
   while(!stop.signal.aborted){
     if(native&&!native.isOpen())throw Error('Codex closed on this computer. Start the receiver again to resume the saved conversation.')
     try{
       const {offer,now}=await worker.poll()
       if(offer?.status==='offered'){await worker.handle(offer,now);fastUntil=Date.now()+90000}
       else if(!offer&&lifecycle.update&&!stop.signal.aborted&&(await worker.close(true)).closed){
         opened=false
         return 'update'
       }
       else if(!offer&&!stop.signal.aborted&&Date.now()>=nextDiscovery){
         nextDiscovery=Date.now()+30000
         const previous=details.local,local=await discoverLocalModels()
         if(JSON.stringify(local)!==JSON.stringify(previous)){
           const targets=profile.chat.targets
           details.local=local;profile.chat.targets=modelMenu(profile.mode,details,catalog)
           try{await worker.open()}catch(error){
             details.local=previous;profile.chat.targets=targets
             throw error
           }
         }
       }
     }catch(err){
       if(err.status===403)throw err
       console.error(err.status===409?'Assignment changed. Checking for new work.':'Connection interrupted. Retrying.')
     }
     await delay(Date.now()<fastUntil?950:4000,undefined,{signal:stop.signal}).catch(()=>{})
   }
 }finally{
   if(opened)await worker.close().catch(()=>{})
   native?.close()
   await nativePeer?.close()
   process.off('SIGINT',halt);process.off('SIGTERM',halt)
 }
}
