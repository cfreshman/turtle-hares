import {desktopLabel} from './models.mjs'
import {spawn,execFile} from 'node:child_process'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'
import {join,dirname} from 'node:path'
import {existsSync} from 'node:fs'
import {desktopAddress} from './desktop-link.mjs'

// Only the desktop app may steer its active turn. The SDK client below never
// runs a model or loads the destination into a second host. Its own read-only
// setup thread supplies the executor identity required by the desktop MCP.
const exec=promisify(execFile)
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)
const required=['read_thread','send_message_to_thread']
async function connection(exe,pipe=desktopAddress()){
 if(!pipe)throw Error('Desktop connection is unavailable.')
 const {stdout}=await exec(exe,['mcp','get','codex_app','--json'],{windowsHide:true,timeout:5000,maxBuffer:65536})
 const app=JSON.parse(stdout),t=app.transport
 // This transport has no way to verify a new thread's PC access before its first turn.
 const permitted=required
 if(app.name!=='codex_app'||app.disabled_reason||t?.type!=='stdio'||!/[\\/]openai-bundled[\\/]codex-app-tools[\\/]/i.test(t.cwd)
   ||!t.env_vars?.includes('CODEX_APP_TOOLS_PIPE_PATH')||permitted.some(k=>app.disabled_tools?.includes(k)||app.enabled_tools&&!app.enabled_tools.includes(k)))throw Error('Desktop app connector is unavailable.')
 const env={}
 const allowed=/^(APPDATA|LOCALAPPDATA|PROGRAMDATA|USERPROFILE|SYSTEMROOT|WINDIR|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|TEMP|TMP|PATH|PATHEXT|COMSPEC|PROGRAMFILES|PROGRAMFILES\(X86\)|PROCESSOR_ARCHITECTURE|LANG|USERNAME|COMPUTERNAME|CODEX_APP_TOOLS_PIPE_PATH|CODEX_MCP_NODE_PATH|CODEX_POWERSHELL_PATH|CODEX_BROWSER_USE_NODE_PATH|CODEX_ELECTRON_RESOURCES_PATH|CODEX_CLI_PATH|CODEX_APP_RUNTIME_CLI_PATH|XDG_CACHE_HOME|HOME)$/i
 for(const [k,v] of Object.entries(process.env))if(allowed.test(k))env[k]=v
 env.CODEX_APP_TOOLS_PIPE_PATH=pipe
 const packagedNode=join(dirname(exe),'cua_node','bin','node.exe')
 if(existsSync(packagedNode))env.CODEX_MCP_NODE_PATH=packagedNode
 const settings={command:t.command,cwd:t.cwd,args:t.args,env_vars:t.env_vars.filter(n=>allowed.test(n)),enabled:true,enabled_tools:permitted}
 const args=['app-server','--listen','stdio://','-c','mcp_servers.turtle_hares.enabled=false',...Object.entries(settings).flatMap(([k,v])=>['-c','mcp_servers.codex_app.'+k+'='+JSON.stringify(v)])]
 const child=spawn(exe,args,{env,windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:30000})
 let serial=0
 const waiting=new Map()
 const send=msg=>child.stdin.write(JSON.stringify(msg)+'\n')
 const lines=createInterface({input:child.stdout})
 const fail=()=>{for(const reject of [...waiting.values()])reject({error:{message:'Desktop channel closed.'}})}
 child.on('error',fail);child.on('exit',fail);child.stdin.on('error',fail)
 lines.on('line',line=>{
  let packet
  try{packet=JSON.parse(line)}catch{return}
  if(packet.method&&packet.id!=null){
   send({id:packet.id,error:{code:-32601,message:'No interactive action is authorized by this transport.'}})
   return
  }
  waiting.get(packet.id)?.(packet)
 })
 function rpc(method,params){
  return new Promise((resolve,reject)=>{
   const id=++serial
   const timeout=setTimeout(()=>{waiting.delete(id);reject(Error(method+' timed out.'))},9000)
   waiting.set(id,r=>{
     clearTimeout(timeout);waiting.delete(id)
     if(r.error)reject(Error(method+' failed.'));else resolve(r.result)
   })
   send({id,method,params})
  })
 }
 const close=async()=>{
   lines.close()
   if(child.exitCode!==null||child.signalCode!==null)return
   await new Promise(done=>{
     const end=setTimeout(()=>{child.kill();done()},1800)
     child.once('exit',()=>{clearTimeout(end);done()})
     child.stdin.end()
   })
 }
 return {rpc,send,close}
}

export function activeThread(candidates,replyActor){
 // Standalone questions have no job receipt. Use a model match only if unique.
 if(replyActor){
   const matches=candidates.filter(t=>t?.model&&['idle','active'].includes(t.status?.type)&&desktopLabel(t.model).toLowerCase()===replyActor)
   if(matches.length===1)return matches[0]
 }
 return candidates.filter(t=>t?.status?.type==='active').sort((a,b)=>Number(b.updatedAt)-Number(a.updatedAt))[0]
}

// A metadata probe must not contend with a delivery for the same read-only
// transport session. This mutex is confined to the connector lifetime. It
// never enqueues a model turn, keeps a prompt on disk or replays a send.
// An intermittent startup failure can occur while resuming the read-only
// transport. Retry only before the caller could have sent any message.
export async function resumeOnce(connect,use){
 let entered=false
 try{return await connect(chat=>{entered=true;return use(chat)})}
 catch(e){
   if(entered||e.stage!=='resume'||e.message!=='thread/resume failed.')throw e
   await new Promise(resolve=>setTimeout(resolve,350))
   return connect(use)
 }
}
const transports=new Map()
export async function withNativeChat(executable,setup,use,pipe){
 const id=setup.transportId
 const visit=()=>resumeOnce(fn=>visitNativeChat(executable,setup,fn,pipe),use)
 const active=(transports.get(id)||Promise.resolve()).then(visit,visit)
 transports.set(id,active)
 try{return await active}finally{if(transports.get(id)===active)transports.delete(id)}
}
async function visitNativeChat(executable,{threadId,transportId,activeOnly=false,autoThreadIds=[],replyActor},use,pipe){
 if(!uuid(threadId)||!uuid(transportId)||threadId===transportId)throw Error('Invalid desktop chat configuration.')
 const {rpc,send,close}=await connection(executable,pipe).catch(error=>{error.stage='connector';throw error})
 let stage='initialize'
 try{
   await rpc('initialize',{clientInfo:{name:'turtle_hares_phone',version:'1.0'},capabilities:{experimentalApi:true}})
   send({method:'initialized',params:{}})
   stage='resume'
   const ctx=await rpc('thread/resume',{threadId:transportId,cwd:join(process.env.LOCALAPPDATA,'OrbitLocal','luna-test'),
     approvalPolicy:'never',sandbox:'read-only',initialTurnsPage:{limit:1,itemsView:'notLoaded'}})
   if(ctx.thread?.id!==transportId||ctx.sandbox?.type!=='readOnly')throw Error('Expected a read-only transport.')
   async function tool(name,args){
    const response=await rpc('mcpServer/tool/call',{threadId:transportId,server:'codex_app',tool:name,arguments:{hostId:'local',threadId,...args}})
    if(response.isError)throw Error('Desktop app could not complete '+name+'.')
    return response.structuredContent??JSON.parse(response.content[0].text)
   }
   async function appTool(server,name,args={}){
    if(server!=='codex_apps'||!/^sites\./.test(name))throw Error('Unsupported app tool transport.')
    const response=await rpc('mcpServer/tool/call',{threadId:transportId,server,tool:name,arguments:args})
    if(response.isError)throw Error('Connected app could not complete '+name+'.')
    return response.structuredContent??JSON.parse(response.content[0].text)
   }
   // Only PC-configured phone conversations are eligible. Never search unrelated chats.
   if(activeOnly){
     const ids=[...new Set([...autoThreadIds,threadId])].filter(id=>uuid(id)&&id!==transportId)
     const candidates=await Promise.all(ids.map(async id=>{
       try{
         const {thread}=await tool('read_thread',{threadId:id,includeTurns:false})
         if(thread?.id===id&&thread.hostId==='local'&&thread.kind==='codex')return thread
       }catch{}
     }))
     const selected=activeThread(candidates,replyActor)
     if(!selected)return null
     threadId=selected.id
   }
   stage='read-thread'
   const {thread}=await tool('read_thread',{includeTurns:false})
   if(thread?.id!==threadId||thread.hostId!=='local'||thread.kind!=='codex')throw Error('Wrong desktop chat.')
   async function models(){
     const entries=[]
     let cursor=null
     do{
       const page=await rpc('model/list',{includeHidden:false,limit:100,cursor})
       for(const m of page.data||[]){
         if(m.hidden||!m.model)continue
         entries.push({model:m.model,label:m.displayName,efforts:(m.supportedReasoningEfforts||[]).map(v=>v.reasoningEffort||v).filter(s=>typeof s==='string'),defaultThinking:m.defaultReasoningEffort})
       }
       cursor=page.nextCursor
     }while(cursor&&entries.length<500)
     return entries
   }
   return await use({threadId,status:thread.status?.type,model:thread.model,thinking:thread.reasoningEffort,models,appTool,latestReply:()=>tool('read_thread',{includeTurns:true,includeOutputs:false,turnLimit:1,itemLimit:48,maxOutputCharsPerItem:6000}),send:async (prompt,preferences={})=>{
     const result=await tool('send_message_to_thread',{prompt,...preferences})
     if(result.threadId!==threadId||!uuid(result.turnId))throw Error('Desktop did not confirm a turn.')
     return {threadId,turnId:result.turnId}
   }})
 }catch(error){error.stage??=stage;throw error}finally{await close()}
}
