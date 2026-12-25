// The sole render engine is the standalone Phosphene 5.2.15 MLX runner.
// No shell, network model, background service or model-selected executable.
import {join} from 'node:path'
import {homedir,tmpdir,platform,arch} from 'node:os'
import {lstat,readFile,mkdtemp,writeFile,rm,stat} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import readProgress from './renderer-progress.cjs'
import {setTimeout as wait} from 'node:timers/promises'
import {digest,formats,renderer,readImageOrder,galleryKey,pngSize} from './public/render-codec.mjs'
const revision='80bebb6baba7f7dae2c174957ea4d3e39c04b27a'
const sources={
 "LICENSE": "9ae7b328893431c17affeaf8dd711067063e2c3435ed89f7e190a6db16163b8f",
 "ram_limits.py": "ec2487e846a5092de431c5c23ebbf913ffe5c7135d3445f1c5872827ca2c1a43",
 "ram_limits.json": "ac020ec6c24e1fa116b6b7364c12cbae3c92aec68a399359dc184bf2207c657b",
 "image_cache_policy.py": "fc25da5387af2667b13dbde53cc0ced23011911654318d3bd426b0b170a02a64",
 "scripts/ming_image/__init__.py": "42627d7c306341515839f2624bd1dd81be83af7786732345688b038742bb2542",
 "scripts/ming_image/models.py": "4556ceaf1499da5872330d810afb0d33ccbdcbef0ff20dfe4c7ee3027f60dd3a",
 "scripts/ming_image/weights.py": "d3a99e6f651d0fcb2412f4dcf5553ae1e455c4209b870dd73f655c68b5459340",
 "scripts/ming_image/pins.py": "c185648cfb364f07d3d25af2178460956621284e354bba985ef7208c20fb2099",
 "scripts/ming_image/run.py": "2d213f88bcfe4dee849a81dfc98475f53edbc785abf10c69c04d7bb3273c3ae4",
 "scripts/ming_image/fetch.py": "94a47f76b073705711f74ff7061803cc2b8db817d1f9b32eaa2937f17e385046"
}
const root=join(homedir(),'dev','turtle-hares','renderer')
const engine=join(root,'phosphene'),python=join(root,'.venv','bin','python')
const weights=join(root,'ming')
const error=code=>Object.assign(Error('Local image request failed.'),{stage:code})

async function trusted(){
 for(const folder of [root,engine,weights,join(engine,'scripts'),join(engine,'scripts','ming_image')]){
   const s=await lstat(folder)
   if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o022)!==0)return false
 }
 if((await readFile(join(root,'ming-ready'),'utf8')).trim()!==revision||!(await stat(python)).isFile())return false
 for(const [file,hash] of Object.entries(sources)){
   const path=join(engine,file)
   const info=await lstat(path)
   if(!info.isFile()||info.size>1000000||info.uid!==process.getuid()||await digest(await readFile(path))!==hash)return false
 }
 return true
}
// Each pipe can split a line across chunks. Only pass complete runner events
// to the parser. The public progress signal contains no prompt or log text.
export function progressReader(report){
 let latest
 const phases=['encode','denoise','decode']
 return function stream(){
   let buffer=''
   return chunk=>{
     const lines=(buffer+chunk.toString()).split(/\r?\n/)
     buffer=lines.pop().slice(-512)
     for(const line of lines){
       if(!line.startsWith('[ming-image] '))continue
       const event=readProgress(latest,line.slice(13))
       if(!phases.includes(event.phase)||event.step<0||event.step>12||!Number.isSafeInteger(event.step)||
         event.total!==12&&!(event.total===0&&event.step===0&&event.phase!=='decode'))continue
       if(latest&&(phases.indexOf(event.phase)<phases.indexOf(latest.phase)||event.step<latest.step||
         event.step===latest.step&&event.phase===latest.phase))continue
       latest={...event,total:12}
       report({phase:event.phase,step:event.step,total:12})
     }
   }
 }
}
export function installedRenderer(){
 if(platform()!=='darwin'||arch()!=='arm64')return
 let tested=0,available=false
 return {
   async available(){
     if(Date.now()-tested>20000){available=await trusted().catch(()=>false);tested=Date.now()}
     return available
   },
   async run(request,signal,progress=()=>{}){
     signal.throwIfAborted()
     if(!await trusted().catch(()=>false))throw error('setup')
     const dir=await mkdtemp(join(tmpdir(),'th-picture-'))
     try{
       const file=join(dir,'image.png'),metrics=join(dir,'metrics.json'),prompt=join(dir,'input.txt')
       await writeFile(prompt,request.body,{mode:0o600,flag:'wx'})
       const args=renderArgs({model:weights,prompt,file,metrics},request)
       await new Promise((resolve,reject)=>{
         let stage='startup',tail='',timer
         const child=spawn(python,args,{cwd:engine,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],
           env:{PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:homedir(),TMPDIR:dir,LANG:'en_US.UTF-8',HF_HUB_OFFLINE:'1',PYTHONNOUSERSITE:'1'}})
         const abort=()=>{child.kill('SIGTERM');timer=setTimeout(()=>child.kill('SIGKILL'),5000);timer.unref()}
         signal.addEventListener('abort',abort,{once:true})
         if(signal.aborted)abort()
         const track=data=>{
           tail=(tail+data.toString()).slice(-2000)
           for(const m of tail.matchAll(/stage (encode|denoise|decode)|step (\d+)\/12/g))stage=m[1]||'denoise'
           if(/out of memory|metal.*memory/i.test(tail))stage='memory'
           else if(/ModuleNotFoundError|ImportError/.test(tail))stage='dependencies'
           else if(/FileNotFoundError/.test(tail))stage='setup'
         }
         child.stdout.on('data',track)
         child.stderr.on('data',track)
         const reader=progressReader(progress)
         child.stdout.on('data',reader())
         child.stderr.on('data',reader())
         child.once('error',()=>reject(error('startup')))
         child.once('close',code=>{
           clearTimeout(timer);signal.removeEventListener('abort',abort)
           if(code===0&&!signal.aborted)resolve()
           else reject(error(stage))
         })
       })
       signal.throwIfAborted()
       const results=JSON.parse(await readFile(metrics,'utf8'))
       if(results.task!=='text-to-image'||results.low_memory!=='full'||results.steps!==12||results.seed!==request.seed||
         !String(results.model).endsWith('@1672125')||!Number.isFinite(results.peak_gib))throw error('verification')
       if((await stat(file)).size>5000000)throw error('size')
       const bytes=await readFile(file)
       const size=pngSize(bytes,request.shape)
       if(results.width!==size.width||results.height!==size.height||bytes.byteLength<4096)throw error('verification')
       return {bytes,peakGiB:results.peak_gib,steps:results.steps}
     }finally{await rm(dir,{recursive:true,force:true})}
   }
 }
}
export function renderArgs({model,prompt,file,metrics},{shape,seed}){
 if(!Object.hasOwn(formats,shape)||!Number.isInteger(seed)||seed<0||seed>2147483647)throw error('input')
 return ['-B','-s','-m','scripts.ming_image.run','--model',model,'--prompt-file',prompt,'--out',file,
   '--tier','standard','--aspect',shape,'--steps','12','--seed',String(seed),'--low-memory','full','--metrics',metrics]
}

// Generation and both encrypted deliveries run without a Codex turn.
export async function renderOrder({agent,user,keys,publicKey,offer,post,notify=post,poll,upload,engine,interval,signal}){
 const {id,recipient}=offer,row={id,agent}
 let input
 try{
   if(!engine||!await engine.available())throw error('setup')
   input=await readImageOrder(user,publicKey,agent,offer)
 }catch{await post('station-decline',{id,op:crypto.randomUUID()});return}
 const output=await galleryKey(user,recipient,'pc',row)
 signal.throwIfAborted()
 const taken=await post('image-take',{id})
 if(taken.status!=='running')return
 const start=Date.now(),stop=new AbortController(),done=new AbortController()
 const cancel=AbortSignal.any([signal,stop.signal,AbortSignal.timeout(840000)])
 const monitor=(async()=>{
   let ok=Date.now()
   while(!done.signal.aborted){
     await wait(interval,undefined,{signal:done.signal}).catch(()=>{})
     if(done.signal.aborted)break
     try{
       const {offer:check}=await poll()
       if(check?.id!==id||check.status!=='running'||check.recipient!==recipient){stop.abort();return}
       ok=Date.now()
     }catch(err){if(err.status===403||Date.now()-ok>40000){stop.abort();return}}
   }
 })()
 try{
   let status='answered',checksum,desktopChecksum,details
   try{
     // Slow or missing progress acknowledgments never hold up the render.
     const progress=state=>{
       if(!cancel.aborted&&!done.signal.aborted)void notify('image-progress',{id,...state}).catch(()=>{})
     }
     const generated=await engine.run(input,cancel,progress)
     cancel.throwIfAborted()
     progress({phase:'transfer',step:12,total:12})
     const size=pngSize(generated.bytes,input.shape)
     const box=await output.photoSeal(generated.bytes,id,'picture')
     checksum=await digest(box)
     const saved=await upload(id,box,cancel)
     if(saved.checksum!==checksum)throw error('transfer')
     // The paired phone can repair a missed desktop copy on its next sync.
     // A desktop upload failure cannot discard a successful phone render.
     try{
       const desktop=await galleryKey(user,publicKey,'phone',row)
       const copy=await desktop.photoSeal(generated.bytes,id,'picture')
       const delivery=await upload(id,copy,AbortSignal.any([cancel,AbortSignal.timeout(18000)]),true)
       if(delivery.checksum===await digest(copy))desktopChecksum=delivery.checksum
     }catch{}
     details={...size,bytes:generated.bytes.length,steps:generated.steps,peakGiB:generated.peakGiB,sha256:await digest(generated.bytes)}
   }catch(e){
     if(stop.signal.aborted)return {id,state:'cancelled'}
     status=cancel.aborted?'cancelled':'failed'
     const known=['input','setup','startup','encode','denoise','decode','verification','memory','dependencies','size','transfer']
     details={stage:known.includes(e.stage)?e.stage:'render'}
   }
   const stats={...details,elapsedMs:Date.now()-start,model:renderer,state:status}
   const result=await output.seal({kind:'picture',body:input.body,shape:input.shape,seed:input.seed,...stats},id)
   result.proof=await keys.seal({kind:'renderReceipt',body:'Image render',...stats},id)
   if(!stop.signal.aborted)await post('image-finish',{id,status,result,checksum,desktopChecksum})
   return {id,state:status}
 }finally{done.abort();await monitor}
}
