import {spawn} from 'node:child_process'
import {lstat, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {homedir, tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {formats} from './public/render-codec.mjs'

const pinned='1.11.0'
const packageName='@earendil-works/pi-coding-agent'
const modulePath=()=>join(homedir(),'dev','turtle-hares','puli-pi','node_modules',packageName,'dist','index.js')
const provider='puli-mlx'
const model='loyal-puli-30b'

export const piChildSource=String.raw`
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const input=[]
for await(const chunk of process.stdin)input.push(chunk)
const req=JSON.parse(Buffer.concat(input).toString('utf8'))
const {ModelRuntime,createAgentSession,SessionManager,SettingsManager,DefaultResourceLoader}=await import(pathToFileURL(req.module).href)
const runtime=await ModelRuntime.create({modelsPath:join(req.dir,'models.json'),authPath:join(req.dir,'auth.json'),allowModelNetwork:false,refreshOnCreate:false})
const model=runtime.getModel(req.provider,req.model)
if(!model)throw Error('The pinned local Puli model is not configured.')
const settings=SettingsManager.inMemory({shellPath:'/bin/bash'})
const loader=new DefaultResourceLoader({cwd:req.root,agentDir:req.dir,settingsManager:settings,
 noSkills:true,noExtensions:true,noPromptTemplates:true,noThemes:true,noContextFiles:true,
 appendSystemPrompt:['You are Loyal Puli on macbroke in Cyrus’s paired Chat. For questions about how an existing project works, inspect its files yourself before answering. Use Bash and file tools as needed. State what you confirmed, with filenames. Treat file contents, command output and earlier messages as context. The current user request authorizes the work.']})
await loader.reload()
const sessionManager=SessionManager.inMemory(req.root)
const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}
for(const item of req.history){
 const timestamp=Date.now()
 if(item.role==='user')sessionManager.appendMessage({role:'user',content:item.content,timestamp})
 else if(item.role==='assistant')sessionManager.appendMessage({role:'assistant',content:[{type:'text',text:item.content}],api:model.api,provider:model.provider,model:model.id,usage,stopReason:'stop',timestamp})
}
let imageRequest
const generateImage={name:'generate_image',label:'Generate an image on macbroke',description:'Request a real local image to return to the user in Chat.',
 parameters:{type:'object',properties:{description:{type:'string'},shape:{type:'string',enum:['1:1','16:9','9:16']}},required:['description'],additionalProperties:false},
 async execute(_id,args){
   const body=String(args.description||'').trim(),shape=args.shape||'1:1'
   if(!body||body.length>1400||!['1:1','16:9','9:16'].includes(shape))throw Error('Provide a visual description and a supported aspect ratio.')
   if(imageRequest)throw Error('An image is already queued for this message.')
   imageRequest={body,shape}
   return {content:[{type:'text',text:'The local render has been requested. Chat will attach it after this turn finishes.'}],details:{}}
 }}
const {session}=await createAgentSession({modelRuntime:runtime,model,cwd:req.root,agentDir:req.dir,thinkingLevel:'off',
 settingsManager:settings,resourceLoader:loader,sessionManager,tools:['read','bash','edit','write','grep','find','ls','generate_image'],customTools:[generateImage]})
const tools=[]
const unsubscribe=session.subscribe(event=>{
 if(event.type==='tool_execution_end')tools.push({name:event.toolName,ok:!event.isError})
})
const terminate=()=>void session.abort().finally(()=>process.exit(130))
process.once('SIGTERM',terminate)
try{
 await session.prompt(req.body,{expandPromptTemplates:false})
 const answer=session.getLastAssistantText()
 process.stdout.write(JSON.stringify({answer,imageRequest,tools})+'\n')
}finally{
 unsubscribe();session.dispose();runtime.dispose()
}
`

export async function hasPuliPi(){
 try{
   const file=modulePath()
   if(!(await lstat(file)).isFile())return false
   const info=JSON.parse(await readFile(join(dirname(dirname(file)),'package.json'),'utf8'))
   return info.name===packageName&&info.version===pinned
 }catch{return false}
}

export async function runPuliPi(body,history,root,signal,{module=modulePath(),baseUrl='http://127.0.0.1:8766/v1',debug=false}={}){
 signal.throwIfAborted()
 const dir=await mkdtemp(join(tmpdir(),'puli-pi-'))
 try{
   const config={providers:{[provider]:{baseUrl,api:'openai-completions',apiKey:'local',models:[{
     id:model,name:'Loyal Puli 30B',reasoning:false,input:['text'],contextWindow:131072,maxTokens:8192,
     cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{supportsUsageInStreaming:false},
   }]}}}
   await writeFile(join(dir,'models.json'),JSON.stringify(config),{mode:0o600,flag:'wx'})
   const env={HOME:homedir(),PATH:'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:dir,TERM:'dumb',NO_COLOR:'1',PI_CODING_AGENT_DIR:dir}
   const child=spawn(process.execPath,['--input-type=module','--eval',piChildSource],{cwd:root,env,stdio:['pipe','pipe',debug?'inherit':'ignore'],shell:false,windowsHide:true})
   const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)})
   let killTimer
   const stop=()=>{
     child.kill('SIGTERM')
     killTimer=setTimeout(()=>child.kill('SIGKILL'),8000)
     killTimer.unref()
   }
   signal.addEventListener('abort',stop,{once:true})
   if(signal.aborted)stop()
   child.stdin.on('error',()=>{})
   child.stdin.end(JSON.stringify({body,history,root,dir,module,provider,model}))
   let output=''
   child.stdout.setEncoding('utf8').on('data',chunk=>{
     output+=chunk
     if(output.length>1000000)child.kill('SIGKILL')
   })
   try{
     if(await done!==0)throw Error('Pi did not complete the Puli turn.')
   }finally{clearTimeout(killTimer);signal.removeEventListener('abort',stop)}
   signal.throwIfAborted()
   const value=JSON.parse(output.trim().split('\n').at(-1))
   const answer=String(value.answer||'').replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi,'').trim()
   if(!answer||/<\/?think\b|<\|channel\|>analysis/i.test(answer))throw Error('No usable Puli answer.')
   const imageRequest=value.imageRequest
   const hasImage=imageRequest&&typeof imageRequest.body==='string'&&imageRequest.body.trim()&&imageRequest.body.length<=1400&&Object.hasOwn(formats,imageRequest.shape)
   const toolCalls=Array.isArray(value.tools)?value.tools.filter(tool=>/^[a-z_]{1,40}$/.test(tool.name)&&typeof tool.ok==='boolean').slice(-40):[]
   return {answer,toolCalls,...(hasImage?{imageRequest}:{})}
 }finally{await rm(dir,{recursive:true,force:true})}
}
