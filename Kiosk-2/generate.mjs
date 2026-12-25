import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';
import {randomUUID,randomInt} from 'node:crypto';
import {createRequire} from 'node:module';
import {homedir,setPriority,constants} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync,statSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {Script} from 'node:vm';
import {openGallery,validSeed} from './core.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'..'),require=createRequire(join(repo,'engine.mjs')),exec=promisify(execFile);
const argv=Object.fromEntries(process.argv.slice(2).filter(v=>v.startsWith('--')).map(v=>{const [k,...parts]=v.slice(2).split('=');return [k,parts.length?parts.join('='):true]}));
if(argv['run-idle-approved']!==true){
 console.log('No model started. Pause Turtle automation, wait until its current turn finishes, then run node Kiosk-2/generate.mjs --run-idle-approved --effort=medium --title="New artwork" [--brief-file=...]');
 process.exit(0);
}
if(process.platform!=='win32')throw Error('This manual generator uses the existing Windows PC Glimmer runtime.');
const effort=argv.effort||'medium';if(!['low','medium','high','xhigh'].includes(effort))throw Error('Choose low, medium, high or xhigh effort.');
const seed=argv.seed===undefined?randomInt(0,0x100000000):Number(argv.seed);if(!validSeed(seed))throw Error('Invalid generation seed.');
const title=typeof argv.title==='string'&&argv.title.trim()?argv.title.trim():'Canvas artwork '+new Date().toISOString().slice(0,16).replace('T',' ');
const brief=typeof argv['brief-file']==='string'?readFileSync(resolve(argv['brief-file']),'utf8').trim():'';
const prompt=readFileSync(join(here,'artwork-instructions.txt'),'utf8')+(brief?'\n\nCreative direction:\n'+brief:'');
const context=131072,backendRoot=join(homedir(),'AppData','Local','OrbitLocal');
const model=join(require('./config/model-paths.cjs')({localAppData:dirname(backendRoot)}).llm,'Muse-Glimmer-1.5-30B-GSQ-RCO-IQ2_S.gguf');
const binary=join(backendRoot,'llama','llama-server.exe');
if(statSync(model).size!==11805729024||!statSync(binary).size)throw Error('The expected existing Glimmer checkpoint and runtime are not installed.');
const args=port=>['-m',model,'--alias','glimmer','--host','127.0.0.1','--port',String(port),'--offline','--no-webui','--no-mmproj','--no-warmup','--jinja','--reasoning-effort','low','-np','1','-c',String(context),'-t','6','-tb','6','-b','128','-ub','64','-fa','on','-ctk','q8_0','-ctv','q8_0','--load-mode','mmap','--cache-ram','0','--ctx-checkpoints','0','--no-context-shift','--lazy-mode','on','-ngl','36','--no-repack','-fit','off'];
async function idleGate(){
 const api='http://127.0.0.1:3210/api/';
 const key=(await(await fetch(api+'ping',{signal:AbortSignal.timeout(5000)})).json()).key;
 const call=async op=>await(await fetch(api+'bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},body:JSON.stringify({op,compact:true,includeFacts:false}),signal:AbortSignal.timeout(23000)})).json();
 const [p,w,r]=await Promise.all(['phone_status','work_status','agent_roster'].map(call));
 if(!p.paired||!p.listening||p.queue!==0||p.speech?.micInFlight||p.speech?.durableBusy||p.speech?.dedicatedSpeech?.inFlight||!Array.isArray(r)||r.some(x=>x.localModel===true&&x.busy)||w.counts?.running!==0||w.counts?.queued!==0)throw Error('Receiver has ongoing work. Wait until the real local agent and speech are idle.');
}
const ps=async command=>(await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:12000})).stdout.trim();
const modelCount=async()=>Number(await ps("((Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe'\") | Measure-Object).Count"));
async function resources(){
 const a=JSON.parse(await ps('Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory | Select-Object AvailableBytes,CommittedBytes,CommitLimit | ConvertTo-Json -Compress'));
 const {stdout}=await exec('nvidia-smi.exe',['--query-gpu=memory.total,memory.used','--format=csv,noheader,nounits'],{windowsHide:true,timeout:10000});
 const [gpuTotal,gpuUsed]=stdout.trim().split(',').map(Number);
 return {availableMiB:Math.round(a.AvailableBytes/2**20),commitFreeMiB:Math.round((a.CommitLimit-a.CommittedBytes)/2**20),gpuTotal,gpuUsed};
}
await idleGate();const before=await resources();
if(await modelCount()!==0||before.gpuTotal!==8192||before.gpuUsed>1000||before.commitFreeMiB<6144||before.availableMiB<4096)throw Error('An existing model or measured PC memory pressure prevents isolated generation.');
const port=await new Promise((ok,bad)=>{const s=createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))})});
const token=randomUUID(),base='http://127.0.0.1:'+port,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
let child,exited,watcher,failed,stopped=false,monitoring=false;
function stop(reason){failed=failed||reason;stopped=true;if(child&&child.exitCode===null)child.kill()}
process.once('SIGINT',()=>stop('Cancelled by operator'));process.once('SIGTERM',()=>stop('Cancelled by operator'));
let result;
try{
 const cuda=join(process.env.CUDA_PATH||'C:\\Program Files\\NVIDIA GPU Computing Toolkit\\CUDA\\v12.6','bin');
 child=spawn(binary,args(port),{cwd:backendRoot,windowsHide:true,stdio:['ignore','ignore','ignore'],env:{...process.env,LLAMA_API_KEY:token,Path:cuda+';'+process.env.Path}});
 exited=new Promise(ok=>{child.once('error',()=>{failed='Unable to start isolated Glimmer';ok()});child.once('exit',code=>{if(!stopped)failed='Isolated backend exited '+code;ok()})});
 child.once('spawn',()=>{try{setPriority(child.pid,constants.priority.PRIORITY_BELOW_NORMAL)}catch{}});
 const deadline=performance.now()+240000;let ready=false;
 while(performance.now()<deadline){if(failed)throw Error(failed);try{const r=await fetch(base+'/health',{headers,signal:AbortSignal.timeout(2000)});if(r.ok&&(await r.json()).status==='ok'){ready=true;break}}catch{}await delay(500)}
 if(!ready)throw Error('The isolated model did not start.');
 console.log('Glimmer loaded. Generating Canvas artwork; no elapsed-time generation cutoff.');
 watcher=setInterval(async()=>{if(monitoring||failed)return;monitoring=true;try{const r=await resources(),count=await modelCount();if(count>1||r.commitFreeMiB<1024||r.availableMiB<256)stop('Competing local model or imminent PC memory pressure; released only the isolated model.')}catch{}finally{monitoring=false}},20000);
 const start=performance.now(),body={model:'glimmer',messages:[{role:'system',content:'Create one original static artwork. Return the requested Canvas program only.'},{role:'user',content:prompt}],reasoning_effort:effort,seed,max_tokens:context,stream:true,stream_options:{include_usage:true},cache_prompt:false};
 const response=await fetch(base+'/v1/chat/completions',{method:'POST',headers,body:JSON.stringify(body)});
 if(!response.ok)throw Error('Local Glimmer HTTP '+response.status);
 const decoder=new TextDecoder();let buffer='',publicText='',usage,finish,lastStatus=start;
 for await(const bytes of response.body){
  buffer+=decoder.decode(bytes,{stream:true});let i;
  while((i=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);if(!line.startsWith('data:'))continue;
   const raw=line.slice(5).trim();if(raw==='[DONE]')continue;const event=JSON.parse(raw);if(event.error)throw Error('Local generation failed.');
   if(event.usage)usage=event.usage;
   for(const c of event.choices||[]){if(typeof c.delta?.content==='string')publicText+=c.delta.content;if(c.finish_reason)finish=c.finish_reason}
   if(performance.now()-lastStatus>=60000){lastStatus=performance.now();console.log(Math.round((lastStatus-start)/1000)+'s, '+Buffer.byteLength(publicText)+' public source bytes.')}
  }
 }
 if(finish!=='stop'||!publicText.trim())throw Error('Glimmer did not return a complete public Canvas program.');
 let source=publicText.trim();const outer=source.match(/^\u0060\u0060\u0060(?:javascript|js)?\s*\r?\n([\s\S]*?)\r?\n\u0060\u0060\u0060$/i);if(outer)source=outer[1].trim();
 // Syntax check only; never execute generated code in the native process.
 new Script(source,{filename:'generated-canvas.js'});
 if(!/\b(?:function\s+draw\s*\(|(?:const|let|var)\s+draw\b)/.test(source))throw Error('Glimmer output does not define draw(ctx,W,H,random).');
 const gallery=await openGallery();const item=await gallery.storeSource(source+'\n',{title,model:'Muse Glimmer 1.5 30B',effort,defaultSeed:seed,generatedAt:new Date().toISOString(),generationMs:Math.round(performance.now()-start)});
 result={item,usage};console.log('New Canvas source archived: '+item.title+' ('+item.sourceSha256+')');
}finally{
 clearInterval(watcher);stopped=true;if(child&&child.exitCode===null)child.kill();if(exited)await exited;
 console.log('Only the isolated Glimmer model has been released.');
}
if(result)console.log(JSON.stringify(result));
