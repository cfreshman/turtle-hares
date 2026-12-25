// Isolate the new writer on macbroke. The active Ollama app, its settings,
// model cache and login services are never replaced. No user-supplied paths,
// binaries, addresses, command flags or model registry URLs enter this code.
import {execFile,spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdir,lstat,statfs,mkdtemp,rename,rm,writeFile,readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {createServer} from 'node:net'
import {setTimeout as pause} from 'node:timers/promises'
const exec=promisify(execFile)
export const writerVersion='0.40.25'
const artifact='https://github.com/ollama/ollama/releases/download/v'+writerVersion+'/ollama-darwin.tgz'
const archiveHash='156f23311c9c6fe4c103f9f8dcbb9333856993d670991ab77205cfe23eadd988'
const size=195338844
async function digest(file){
 const h=createHash('sha256')
 for await(const chunk of createReadStream(file))h.update(chunk)
 return h.digest('hex')
}
async function dir(path){
 await mkdir(path,{recursive:true,mode:0o700})
 const s=await lstat(path)
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o022))throw Error('Untrusted runtime directory.')
 return path
}
async function resolveBinary(root,install,cancel,progress){
 const path=join(root,'ollama-'+writerVersion),bin=join(path,'ollama')
 const existing=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
 if(!existing){
   if(!install)throw Error('Missing staged writer runtime.')
   const disk=await statfs(root)
   if(disk.bavail*disk.bsize<12*1024**3)throw Error('Low disk space.')
   const temp=await mkdtemp(join(root,'download-'))
   try{
     const archive=join(temp,'ollama-darwin.tgz'),unpacked=await dir(join(temp,'build'))
     progress.stage='download'
     await exec('/usr/bin/curl',['-q','--proto','=https','--proto-redir','=https','--location','--fail','--silent','--show-error','--max-time','230','--retry','2','--max-filesize',String(size),'--output',archive,artifact],{cwd:temp,signal:cancel,timeout:265000})
     progress.stage='checksum'
     if((await lstat(archive)).size!==size||await digest(archive)!==archiveHash)throw Error('Release digest mismatch.')
     cancel.throwIfAborted()
     progress.stage='extract'
     await exec('/usr/bin/tar',['-xzf',archive,'-C',unpacked],{cwd:temp,signal:cancel,timeout:45000})
     const exe=join(unpacked,'ollama')
     if(!(await lstat(exe)).isFile())throw Error('Missing CLI.')
     await writeFile(join(unpacked,'release.json'),JSON.stringify({archiveHash,executable:await digest(exe)}),{mode:0o600,flag:'wx'})
     cancel.throwIfAborted()
     await rename(unpacked,path)
   }finally{await rm(temp,{recursive:true,force:true})}
 }
 progress.stage='verify'
 await dir(path)
 const record=JSON.parse(await readFile(join(path,'release.json'),'utf8'))
 if(record.archiveHash!==archiveHash||!(await lstat(bin)).isFile()||record.executable!==await digest(bin))throw Error('Staged runtime changed.')
 return bin
}
async function freePort(){
 const server=createServer()
 await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
 const {port}=server.address()
 await new Promise(resolve=>server.close(resolve))
 return port
}
export function runtimeEnv(root,port){
 return {PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:root,TMPDIR:join(root,'tmp'),LANG:'en_US.UTF-8',
   OLLAMA_HOST:'127.0.0.1:'+port,OLLAMA_MODELS:join(root,'models'),OLLAMA_NO_CLOUD:'1',OLLAMA_MAX_LOADED_MODELS:'1',
   OLLAMA_KEEP_ALIVE:'0',OLLAMA_NUM_PARALLEL:'1',OLLAMA_FLASH_ATTENTION:'1',OLLAMA_KV_CACHE_TYPE:'q8_0'}
}
export function routeClient(port,client=fetch){
 return (url,options)=>{
   const prefix='http://127.0.0.1:11434/api/'
   const name=String(url).slice(prefix.length)
   if(!String(url).startsWith(prefix)||!['version','tags','ps','pull','chat','show'].includes(name))throw Error('Invalid local endpoint.')
   return client('http://127.0.0.1:'+port+'/api/'+name,{...options,redirect:'error',credentials:'omit'})
 }
}
export async function withWriterRuntime({install=false,cancel,report},use){
 if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('Requires Apple Silicon.')
 const progress={runtime:writerVersion,stage:'preflight'}
 report?.(progress)
 if(!install){
   const current=await fetch('http://127.0.0.1:11434/api/ps',{signal:AbortSignal.any([cancel,AbortSignal.timeout(3000)]),credentials:'omit',redirect:'error'})
   if(!current.ok||(await current.json()).models?.length)throw Error('Another local model is loaded.')
 }
 const root=await dir(join(homedir(),'Library','Application Support','turtle-hares','dream-writer'))
 await dir(join(root,'models'));await dir(join(root,'tmp'))
 const bin=await resolveBinary(root,install,cancel,progress)
 const port=await freePort()
 const client=routeClient(port)
 cancel.throwIfAborted()
 progress.stage='startup'
 const child=spawn(bin,['serve'],{cwd:root,env:runtimeEnv(root,port),stdio:['ignore','ignore','pipe'],detached:true})
 let ended=false
 const done=new Promise(resolve=>{
   const close=()=>{ended=true;resolve()}
   child.once('error',close);child.once('close',close)
 })
 child.stderr.on('data',chunk=>{
   if(/out of memory|insufficient memory/i.test(String(chunk)))progress.reason='memory'
 })
 const kill=signal=>{if(!ended&&child.pid)try{process.kill(-child.pid,signal)}catch{}}
 const abort=()=>kill('SIGTERM')
 cancel.addEventListener('abort',abort,{once:true})
 try{
   for(let i=0;i<100;i++){
     cancel.throwIfAborted()
     if(ended)throw Error('Staged server exited.')
     const live=await client('http://127.0.0.1:11434/api/version',{signal:AbortSignal.any([cancel,AbortSignal.timeout(800)])}).then(r=>r.json()).catch(()=>null)
     if(live){
       if(ended||live.version!==writerVersion)throw Error('Staged runtime version mismatch.')
       progress.stage=install?'weights':'inference'
       return await use(client,details=>{Object.assign(progress,details);report?.(progress)})
     }
     await pause(180,undefined,{signal:cancel})
   }
   throw Error('Startup timeout.')
 }finally{
   cancel.removeEventListener('abort',abort)
   kill('SIGTERM')
   await Promise.race([done,pause(1600,undefined,{ref:false})])
   if(!ended){kill('SIGKILL');await Promise.race([done,pause(800,undefined,{ref:false})])}
 }
}
