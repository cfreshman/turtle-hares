/* turtle-hares • Windows launcher and localhost-only streaming bridge. Node 22+ */
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {spawn,execFile} from 'node:child_process';
import {freemem,totalmem} from 'node:os';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const host='127.0.0.1', port=3210;
const address=host+':'+port, base='http://'+address;
import {cpuMeter,resourceHistory} from './control/resources.mjs';
import {status,generate,scheduleRelease,release,decidePhone,openLocalPiEndpoint} from './engine.mjs';
import {createBridge} from './bridge.mjs';
import {fileCommand} from './workspace.mjs';
import {runTests} from './sandbox.mjs';
import {phoneOp} from './alerts.mjs';
import {dreaming} from './control/mac-dream.mjs';
import {nightlyFunctional} from './control/nightly-functional.mjs';
import {classifyConsole} from './control/ingress-safety.mjs';
import {createMobile} from './messages/desktop.mjs';
import {configuredPhoneDecoder} from './messages/macold-nemotron.mjs';
import {parkSpeech,hibernateGpuSpeech,resumeGpuSpeech} from './messages/gpu-speech.mjs';
import {createDesk} from './control/dispatch.mjs';
import {linkTag,registerLink} from './control/desktop-link.mjs';
import {receiverProbe,stopReceiver} from './control/receiver-launcher.mjs';
import {loadStandingTalkAtStartup} from './control/standing-talk-config.mjs';
import {createRestartWrapUp} from './control/restart-wrapup.mjs';
import {hibernateController} from './control/hibernate-controller.mjs';
import {reconcileMacHosts} from './control/hibernate-mac-hosts.mjs';
const here=fileURLToPath(new URL('.', import.meta.url));
const key=randomUUID();
const files=new Map([
  ['/', 'index.html'], ['/app.js','app.js'], ['/style.css','style.css'],
  ['/icon.svg','icon.svg'],
  ['/vendor/markdown-it.min.js','vendor/markdown-it.min.js'],
  ['/vendor/noto-sans-mono.ttf','vendor/noto-sans-mono.ttf']
]);
const types={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',ttf:'font/ttf'};
const cpuUsage=cpuMeter();
let history,readout,readoutAt=0;
async function resources(){
  if(Date.now()-readoutAt<8000&&readout)return readout;
  readoutAt=Date.now();
  readout=(async()=>{
    const at=Date.now(),cpu=cpuUsage();
    const total=totalmem(),mib=1024*1024;
    const ram={total:Math.round(total/mib),used:Math.round((total-freemem())/mib)};
    try{
      const {stdout}=await promisify(execFile)(join(process.env.SystemRoot,'System32','nvidia-smi.exe'),
        ['--query-gpu=memory.used,memory.total,utilization.gpu','--format=csv,noheader,nounits','-i','0'],
        {windowsHide:true,timeout:3500});
      const [used,size,busy]=stdout.trim().split(',').map(Number);
      const gpu=Number.isFinite(busy)&&busy>=0&&busy<=100?busy:null;
      if(Number.isFinite(used)&&size>0)return {at,cpu,ram,gpu,vram:{total:size,used}};
    }catch{}
    return {at,cpu,ram,gpu:null};
  })();
  return readout;
}
const json=(res,obj,status=200)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(obj));
};
async function readJson(url,timeout=4000) {
  const r=await fetch(url,{signal:AbortSignal.timeout(timeout),redirect:'error'});
  if(!r.ok) throw Error('HTTP '+r.status);
  return r.json();
}

let active=false,maintenance=null,consoleAbort=null,routeAbort=null,hibernate,dreams;
const hibernateBlocked=()=>hibernate?.blocked()??true;
const hibernateAdmission=(at)=>{const state=hibernate?.state();return state?.enabled===true||state?.version>0&&Number.isSafeInteger(at)&&at<=state.changedAt?"hibernating":hibernateBlocked()?"checking":"active"};
const conversationCompactionStatus={phase:'waiting_for_macbroke',updated:Date.now()};
// Normal diagnostics yield to new jobs. A deliberate in-process model comparison
// can reserve the slot at an idle boundary without changing any job or checkpoint.
export async function whenIdle(run,{exclusive=false}={}){
  if(hibernateBlocked()||active||maintenance||!server.listening)return false;
  const ctrl=new AbortController();
  const task={ctrl,exclusive};
  maintenance=task;
  if(exclusive)active=true;
  task.end=Promise.resolve().then(async()=>{
    if(exclusive){await release();await parkSpeech()}
    return run(ctrl.signal);
  }).finally(async()=>{
    try{await release()}finally{maintenance=null;if(exclusive)active=false}
  });
  try{await task.end;return true}
  catch(e){if(!ctrl.signal.aborted)throw e;return false}
}
async function interruptMaintenance(){
  const task=maintenance;
  if(task){task.ctrl.abort();await task.end.catch(()=>{})}
}
async function background(body,signal,send,project){
  if(hibernateBlocked())throw Error('System hibernating.');
  if(active)throw Error('busy');
  active=true;
  try{await interruptMaintenance();await generate(body,signal,send,project)}
  finally{active=false;scheduleRelease()}
}
background.ready=()=>!hibernateBlocked()&&!active;
const dataRoot=join(process.env.LOCALAPPDATA,'OrbitLocal');
const restartWrapUp=createRestartWrapUp({folder:dataRoot,native:()=>phoneDesk.wrapUp(),pi:id=>mobile.wrapUpPi(id),unsupported:async()=>{const rows=await bridge({op:'agent_roster'},AbortSignal.timeout(8500));return rows.filter(r=>r.busy&&(r.key.startsWith('mac/')||r.key.startsWith('local/')||r.key==='dreamer')).map(r=>({agent:r.name,state:'unsupported',reason:'No verified cooperative steering path for this active runtime.'}))}});
function modelState(){
  if(maintenance?.exclusive)return 'Local model comparison';
  const loaded=status().find(m=>m.loaded);
  if(active)return loaded?'Running · '+loaded.name:'Starting local work';
  return loaded?'Loaded · '+loaded.name:'Local engine idle';
}
import {peerService} from './control/peer-service.mjs'
import {cyrusWebcast} from './voice-notes/webcast.mjs'
// Reserve the same one local GPU worker for the entire Durable turn, including tools/steering.
async function leaseLocalPiModel({model,signal,progress,rejectIfBusy=false}){
  if(hibernateBlocked())throw Error('System hibernating.');
  if(model==='neutrino-2')return (await import('./control/neutrino-local-lease.mjs')).leaseNeutrino({signal,progress,rejectIfBusy});
  if(rejectIfBusy&&active)throw Error("Local engine busy.")
  while(active){signal.throwIfAborted();if(hibernateBlocked())throw Error('System hibernating.');await delay(300,undefined,{signal})}
  signal.throwIfAborted();if(hibernateBlocked())throw Error('System hibernating.');active=true;let closed=false;
  const close=()=>{if(!closed){closed=true;active=false;scheduleRelease()}};
  try{await interruptMaintenance();const endpoint=await openLocalPiEndpoint(model,signal,progress);return {...endpoint,close}}catch(error){close();throw error}
}
const mobile=createMobile({enableRecall:true,hibernateBlocked,hibernateAdmission,leaseLocalPiModel,root:dataRoot,phoneDecoder:configuredPhoneDecoder(dataRoot),defaultWebcast:cyrusWebcast,readUsage:()=>history?.report(),
  readAgents:()=>bridge({op:'agent_roster'},AbortSignal.timeout(8500)),
  servePeer:peerService({appearance:(key,value)=>mobile.editProfile(key,value),readWork:args=>bridge(args,AbortSignal.timeout(7000)),inventory:async()=>(await import('./control/fleet.mjs')).fleet('computers')}),
  receipts:device=>bridge({op:'handoff_receipts',device},AbortSignal.timeout(7000)),
  board:(device,command)=>bridge({op:'board_sync',device,command},AbortSignal.timeout(9000)),
  work:args=>bridge(args,AbortSignal.timeout(300000))});
async function phoneResources(query){
  if(!/\b(?:mac\s*(?:old|broke)|macbooks?|render(?:er|ing)?|ming|images?|voice|speech|fleet|computers?)\b/i.test(query))return
  const {fleet}=await import('./control/fleet.mjs')
  const {computers}=await fleet('computers').catch(()=>({computers:[]}))
  return {computers:computers.map(h=>({name:h.computer,online:h.online,system:h.capabilities?.system,os:h.capabilities?.os,cpu:h.capabilities?.cpu,ramGiB:h.capabilities?.ramGiB,renderer:h.renderer,activity:h.running?.task?.startsWith('image/')?'Generating image':h.running?.status})),
     imageTool:'Ming-Image 0.2 Design is the image renderer on macbroke. Its standalone Phosphene runner reports 12 denoising steps. A step fraction is not a time estimate.'}
}
async function routePhone(data){
  let next=0
  while(active){
    if(hibernateBlocked())throw Error('System hibernating.');
    if(Date.now()>=next){data.progress?.('Waiting for the current local job to finish.');next=Date.now()+20000}
    await delay(300)
  }
  if(hibernateBlocked())throw Error('System hibernating.');
  const ctrl=new AbortController();routeAbort=ctrl;const deadline=AbortSignal.any([AbortSignal.timeout(720000),ctrl.signal]);
  active=true;
  let stage='Starting the local lead'
  const report=text=>{if(text&&text!==stage){stage=text;data.progress?.(stage)}}
  const heartbeat=setInterval(()=>data.progress?.(stage),18000)
  try{await interruptMaintenance();return await decidePhone({...data,progress:report},deadline)}
  finally{clearInterval(heartbeat);if(routeAbort===ctrl)routeAbort=null;active=false;scheduleRelease()}
}
let phoneDesk,phoneStart,bridge;
const receiverBootId=randomUUID();
let registeredBootOwner=null;
async function registerReceiverBoot(){
 const owner=mobile.currentDevice();if(!owner)throw Error('Pairing unavailable')
 if(registeredBootOwner!==owner){const result=await mobile.automationApi('receiver-boot',{bootId:receiverBootId});if(result?.current!==true||result.bootId!==receiverBootId||mobile.currentDevice()!==owner)throw Error('Receiver boot registration not confirmed');registeredBootOwner=owner}
 return owner
}
async function readyReceiverBoot(){
 const owner=await registerReceiverBoot();const result=await mobile.automationApi('receiver-ready',{bootId:receiverBootId});if(!result?.ready||result.bootId!==receiverBootId||mobile.currentDevice()!==owner)throw Error('Receiver readiness not confirmed')
}
async function restartOperatorWrapUp(id){
 if(typeof id!=='string'||!(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)))throw Error('A stable operator request UUID is required.')
 await registerReceiverBoot()
 const held=await mobile.automationApi('restart-hold',{bootId:receiverBootId,requestId:id})
 if(held?.duplicate&&!held.held)return {requestId:id,state:'uncertain',reason:'Prior receiver restart request was not replayed.',results:[]}
 if(!held?.held||held.bootId!==receiverBootId)throw Error('Could not confirm automation admission hold; wrap-up was not sent.')
 const result=await restartWrapUp(id)
 return {...result,automationHold:true}
}
async function cancelOperatorWindDown(){
 const owner=await registerReceiverBoot();
 const state=await mobile.automationApi('restart-hold-state',{bootId:receiverBootId});
 if(state?.current!==true||state.bootId!==receiverBootId||mobile.currentDevice()!==owner||typeof state.held!=='boolean')throw Error('Could not verify the current receiver wind-down hold.');
 if(!state.held)return {...state,cancelled:false,restart:false};
 if(typeof state.holdId!=='string'||!state.holdId)throw Error('Could not verify the current hold identity.');
 const result=await mobile.automationApi('restart-hold-cancel',{bootId:receiverBootId,holdId:state.holdId});
 if(result?.current!==true||result.bootId!==receiverBootId||result.held!==false||result.cancelled!==true||result.holdId!==state.holdId||mobile.currentDevice()!==owner)throw Error('Wind-down cancellation was not confirmed.');
 return {...result,restart:false};
}
let lastInitialRecovery=false,remoteHibernate=null;
const remotePending=()=>[{id:'macbroke',label:'Macbroke',state:'pending'},{id:'macold',label:'Macold',state:'pending'}]
function remoteForMode(mode){
 const key=mobile.currentDevice()+'/'+mode.version
 if(remoteHibernate?.key!==key){remoteHibernate?.controller.abort();remoteHibernate={key,controller:new AbortController(),hosts:remotePending(),job:null}}
 const current=remoteHibernate
 if(!current.job&&mode.stillCurrent()){
   const signal=AbortSignal.any([mode.signal,current.controller.signal])
   current.job=reconcileMacHosts({...mode,signal,stillCurrent:()=>remoteHibernate===current&&mode.stillCurrent()}).then(hosts=>{if(remoteHibernate===current&&mode.stillCurrent())current.hosts=hosts}).catch(()=>{if(remoteHibernate===current&&mode.stillCurrent())current.hosts=remotePending()}).finally(()=>{current.job=null})
 }
 return current.hosts
}
const wrapId=(version)=>{const h=createHash('sha256').update('hibernate/'+mobile.currentDevice()+'/'+version).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)};
async function reconcileHibernate(mode){
 const {enabled,version,stillCurrent,progress}=mode;
 const pc=(state,detail)=>({id:'pc',label:'PC',state,...(detail?{detail}:{})})
 const pendingHosts=remotePending
 if(!stillCurrent())return [pc('pending')]
 if(enabled){
   // Pause queued local tasks, abort only owned active inference and exact Pi
   // stop tokens. The native operator message is idempotent across restarts.
   const drained=await bridge.hibernateDrain(mode);
   const dream=await dreams?.pauseForHibernate(mode);
   if(!stillCurrent())return [pc('pending')]
   consoleAbort?.abort();routeAbort?.abort();
   await interruptMaintenance();
   const pi=await mobile.stopPiForHibernate(mode);
   if(!stillCurrent())return [pc('pending')]
   if(pi?.state==='ready'&&!pi.busy)bridge.hibernateCloseIdlePi(mode)
   const wrapped=await restartWrapUp(wrapId(version));
   if(!stillCurrent())return [pc('pending')]
   let busyNative=0,unknownNative=false;
   const checkedNative=new Set();
   for(const p of [{threadId:phoneDesk.pool?.primary()},...(phoneDesk.pool?.profiles()||[]).filter(p=>!p.retired)]){
     if(!p.threadId||checkedNative.has(p.threadId))continue;checkedNative.add(p.threadId)
     const state=await phoneDesk.turnStatus?.(p.threadId,p.model).catch(()=>null)
     if(state==='active')busyNative++
     else if(!['idle','notLoaded'].includes(state))unknownNative=true
   }
   if(!stillCurrent())return [pc('pending')]
   const workers=unknownNative||pi?.state==='unavailable'||!Number.isSafeInteger(pi?.busyCount)||drained.peerBusy?null:drained.localWorkerCount+pi.busyCount+busyNative+Number(!!consoleAbort)+Number(!!routeAbort)+Number(dream?.state==='draining'&&!dreams?.busy())
   const waiting=[pc('draining','Waiting for owned work to stop or reach a safe checkpoint.'),{id:'dreamer',label:'Dreamer',state:dream?.state||'pending',detail:dream?.detail},...pendingHosts()]
   progress?.({workers,hosts:waiting})
   if(drained.busy||active||pi?.busy||busyNative||dreams?.busy()||dream?.state==='draining')return waiting
   const speech=await mobile.parkSpeechModels(mode);
   if(!stillCurrent())return [pc('pending')]
   const gpu=await hibernateGpuSpeech();
   if(!stillCurrent())return [pc('pending')]
   await release();
   if(!stillCurrent())return [pc('pending')]
   const modelsUnloaded=!status().some(m=>m.loaded);
   const remote=remoteForMode(mode);
   if(!stillCurrent())return [pc('pending')]
   const localReady=modelsUnloaded&&speech?.state==='unloaded'&&gpu?.state==='unloaded'&&pi?.state==='ready'
   const hosts=[localReady&&!unknownNative?pc('hibernated'):pc(localReady?'unsupported':'draining',localReady?'Native desktop status not confirmed.':'Waiting for speech/model release.'),{id:'dreamer',label:'Dreamer',state:dream?.state||'pending',detail:dream?.detail},...remote]
   progress?.({workers:unknownNative||pi?.state==='unavailable'?null:0,hosts});return hosts
 }
 const dream=await dreams?.resumeFromHibernate(mode);
 if(!stillCurrent())return [pc('pending')]
 const speech=await mobile.resumeSpeechModels(mode);
 if(!stillCurrent())return [pc('pending')]
 const gpu=await resumeGpuSpeech();
 if(!stillCurrent())return [pc('pending')]
 const remote=remoteForMode(mode);
 if(!stillCurrent())return [pc('pending')]
 // Only recover the ordinary queue once on a normal (never-hibernated) boot.
 // Resuming from Hibernate never auto-replays any old request.
 if(speech?.state==='ready'&&gpu?.state==='ready')await readyReceiverBoot().catch(()=>{})
 const hosts=[speech?.state==='ready'&&gpu?.state==='ready'?pc('active'):pc('resuming','Waiting for configured speech services.'),{id:'dreamer',label:'Dreamer',state:dream?.state||'pending',detail:dream?.detail},...remote];progress?.({workers:null,hosts});return hosts
}
async function chat(req,res){
  if(hibernateBlocked())return json(res,{error:'System hibernating. Wake it in Settings.'},409);
  if(active) return json(res,{error:'Another reply is running. Let it finish or stop it first.'},409);
  let raw='';
  req.setEncoding('utf8');
  for await(const part of req){
    raw+=part;
    if(raw.length>96*1024*1024) return json(res,{error:'This request exceeds 96 MiB. Split the attachment.'},413);
  }
  if(hibernateBlocked())return json(res,{error:'System hibernating. Wake it in Settings.'},409);
  if(active) return json(res,{error:'Another reply is running. Try again shortly.'},409);
  active=true;
  const abort=new AbortController();consoleAbort=abort;
  res.once('close',()=>abort.abort());
  const send=value=>res.write(JSON.stringify(value)+'\n');
  try {
    const body=JSON.parse(raw);
    // The separate loopback model console has no paired message envelope.
    // Do not dispatch held content via a new remote execution path; use paired
    // Chat for an authenticated, exact-message approval Card.
    const safety=await classifyConsole(body,{signal:abort.signal});
    if(safety.hold)return json(res,{error:'Safety review required. No local model run began. Send the request through paired Turtle Hares Chat for a safety approval Card.'},403);
    abort.signal.throwIfAborted();
    await interruptMaintenance();
    res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'});
    res.flushHeaders();
    const [memory,current]=await Promise.all([bridge({op:'memory_core'},abort.signal),bridge({op:'work_status',compact:true},abort.signal)]);
    await generate({...body,coreMemory:memory.items,currentWork:current,interactive:true,allowResearch:false},abort.signal,send);
  } catch(err){
    if(!abort.signal.aborted && !res.destroyed){
      const error=err.name==='TimeoutError'?'The reply timed out. Try shortening your prompt.':
        err.message==='fetch failed'?'The local engine stopped. Try a smaller context window or another model.':err.message;
      if(res.headersSent) send({error}); else json(res,{error},400);
    }
  } finally {
    scheduleRelease();
    if(consoleAbort===abort)consoleAbort=null;active=false;
    if(!res.writableEnded) res.end();
  }
}

const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; style-src 'self'");
  if(req.headers.host!==address || (req.headers.origin && req.headers.origin!==base) ||
     req.headers['sec-fetch-site']==='cross-site' && req.headers['sec-fetch-mode']!=='navigate')
    return json(res,{error:'This app is local only.'},403);
  const path=req.url.split('?')[0];
  try{
    if(req.method==='GET'){
      if(path==='/api/ping') return json(res,{app:'orbit-local-v1',key,desktopTag:linkTag(key)});
      if(path==='/api/resources')return json(res,await resources());
      if(path==='/api/status'){
        return json(res,{models:status(),online:true});
      }
      if(path==='/api/demo'||path==='/api/team-demo'){
        const demo=await readFile(join(here,path==='/api/demo'?'demo.json':'team-demo.json'),'utf8').catch(()=>null);
        return json(res,demo?JSON.parse(demo):null);
      }
      if(files.has(path)){
        const file=files.get(path);
        const data=await readFile(join(here,'public',file));
        res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)]});
        return res.end(data);
      }
    }else if(req.method==='POST' && req.headers['x-orbit-key']===key){
      if(path==='/api/phone'&&req.headers['content-type']==='application/json'){
        let text='';
        for await(const part of req){text+=part;if(text.length>180)return json(res,{error:'Invalid request.'},400)}
        try{return json(res,await phoneOp(JSON.parse(text).op))}
        catch{return json(res,{error:'Could not complete the notification request.'},502)}
      }
      if(path==='/api/files'&&req.headers['content-type']==='application/json'){
        let raw='';req.setEncoding('utf8');
        for await(const part of req){
          raw+=part;
          if(raw.length>28*1024*1024)return json(res,{error:'Workspace file is too large.'},413);
        }
        try{
          const request=JSON.parse(raw);
          if(request.op==='run')return json(res,await runTests(request.path));
          return json(res,fileCommand(request));
        }
        catch(e){return json(res,{error:e.code?'File unavailable. Check the name or whether it is in use.':e.message},400)}
      }
      if(path==='/api/desktop-link'&&req.headers['content-type']==='application/json'){
        let raw='';req.setEncoding('utf8');
        for await(const part of req){raw+=part;if(raw.length>5000)return json(res,{error:'Registration too large.'},400)}
        try{
          const result=await registerLink(JSON.parse(raw).packet,key,phoneDesk.diagnose)
          if(result.changed)phoneDesk.reconnectUnsent()
          return json(res,result)
        }
        catch{return json(res,{error:'Desktop link unavailable.'},409)}
      }
      if(path==='/api/bridge' && req.headers['content-type']==='application/json'){
        const abort=new AbortController();res.once('close',()=>abort.abort());
        let text='';req.setEncoding('utf8');
        for await(const part of req){
          text+=part;
          if(text.length>32000000)return json(res,{error:'Job too large.'},413);
        }
        try{
          const request=JSON.parse(text)
          if(request.op==='restart_wrapup'){if(Object.keys(request).some(k=>!['op','requestId'].includes(k)))throw Error('Unexpected operator fields.');return json(res,await restartOperatorWrapUp(request.requestId))}
          if(request.op==='restart_wrapup_cancel'){if(Object.keys(request).some(k=>k!=='op'))throw Error('Unexpected operator fields.');return json(res,await cancelOperatorWindDown())}
          if(request.op==='operator_agent_stop'){if(Object.keys(request).some(k=>!['op','selector','stopToken'].includes(k)))throw Error('Unexpected operator fields.');return json(res,await mobile.stopPiForOperator({selector:request.selector,stopToken:request.stopToken}))}
          if(request.op==='test_local_route'){
            if(request.example==='context'){
              if(active)throw Error('The local engine is busy.')
              const {probeContext}=await import('./control/context-probe.mjs')
              return json(res,await probeContext({models:status,route:routePhone}))
            }
            const fixture={simple:'What is 6 times 7? Just the number.',work:'Change the composer in my app and run the tests.',web:'Look up the latest news about a new processor and give me the sources.'}[request.example]
            if(typeof fixture!=='string')throw Error('Choose a built-in example.')
            if(active)throw Error('The local engine is busy.')
            const began=Date.now(),r=await routePhone({query:fixture,recent:[]})
            return json(res,{...r,elapsedMs:Date.now()-began})
          }
          if(request.op==='read'&&!mobile.connected()&&phoneStart)await Promise.race([phoneStart,delay(9000)]);
          return json(res,await bridge(request,abort.signal))
        }
        catch(e){return json(res,{error:e.message},400)}
      }
      if(path==='/api/chat' && req.headers['content-type']==='application/json') return await chat(req,res);
      if(path==='/api/quit'){
        if(active) return json(res,{error:'Wait for the current reply to finish.'},409);
        active=true;await mobile.stop();await interruptMaintenance();await release(); json(res,{ok:true}); server.close(); return;
      }
    }
    json(res,{error:'Not found.'},404);
  } catch {
    if(!res.headersSent) json(res,{error:'Could not complete this request.'},500);
    else res.end();
  }
});
server.requestTimeout=0;
function openTab(){
  spawn('rundll32.exe',['url.dll,FileProtocolHandler',base+'/'],{detached:true,windowsHide:true,stdio:'ignore'}).unref();
}
async function launch(){
  const probe=()=>receiverProbe({read:timeout=>readJson(base+'/api/ping',timeout),wait:delay});
  const found=await probe();
  if(found.state==='unknown')throw Error('Cannot confirm receiver status; no start or stop attempted.');
  if(found.state==='online'){
    if(process.argv.includes('--stop')){
      await stopReceiver({current:found.current,quit:key=>fetch(base+'/api/quit',{method:'POST',headers:{'X-Orbit-Key':key}}),probe,wait:delay});
      console.log('turtle-hares stopped.');
    }else if(process.argv.includes('--open')) openTab();
    return;
  }
  if(process.argv.includes('--stop')){console.log('turtle-hares is already stopped.');return}
  if(process.argv.includes('--open')||process.argv.includes('--start')){
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url)],{
      cwd:here,stdio:'ignore',detached:true,windowsHide:true
    });
    child.unref();
    for(let i=0;i<45;i++){
      await delay(300);
      try{if((await readJson(base+'/api/ping',750)).app==='orbit-local-v1'){
        if(process.argv.includes('--open'))openTab();
        return;
      }}catch{}
    }
    throw Error('Unable to open turtle-hares. Check that port 3210 is free.');
  }
  server.listen(port,host,()=>{
    void import('./work/dot-kiosk-archive/kiosk-archive-start.mjs').then(m=>m.startKioskArchive()).catch(()=>console.warn('Kiosk archive startup deferred.'));
    void import('./control/library101.mjs').then(({library101})=>library101({op:'list',edition:'1gb'})).catch(()=>console.warn('101GB replication could not start.'))
    // Only the process owning the listening port can recover work or run the
    // queue. Starting a second launcher must never touch the running worker.
    loadStandingTalkAtStartup();
    hibernate=hibernateController({root:dataRoot,device:mobile.currentDevice,api:mobile.automationApi,apply:reconcileHibernate,onReady:mode=>{if(mode.version===0&&!lastInitialRecovery){lastInitialRecovery=true;bridge.recoverInitial()}}});
    bridge=createBridge({execute:background,models:status,root:dataRoot,mobile,hibernateBlocked,hibernateAdmission,conversationCompactionStatus:()=>conversationCompactionStatus,
      makeDesk:options=>(phoneDesk=createDesk({...options,handlerEnabled:true,route:routePhone,localContext:phoneResources,inventory:async()=>(await import('./control/fleet.mjs')).fleet('computers')}))});
    console.log('turtle-hares is running on '+base);
    try{
      history=resourceHistory(join(dataRoot,'resource-history.sqlite'),resources,modelState);
      history.start();
      server.once('close',()=>history.stop());
    }catch{console.warn('PC resource history unavailable.')}
    dreams=dreaming(mobile,{isSuspended:hibernateBlocked});
    server.once('close',()=>dreams.stop());
    phoneStart=mobile.start();
    dreams.start();
    const nightly=nightlyFunctional({folder:dataRoot,root:here,whenIdle,isSuspended:hibernateBlocked});
    nightly.start();
    server.once('close',()=>nightly.stop());
    hibernate.start();server.once('close',()=>hibernate.close());
    void phoneStart.then(async()=>{
      const paired=mobile.connected()&&(await mobile.status()).paired
      if(!paired){hibernate.allowInitialUnpaired();bridge.recoverInitial()}
      await hibernate.tick()
    }).catch(()=>console.warn('Desktop inbox restoration deferred.'));
    // Ordinary management, pairing, receipts and Station remain available.
  });
}
export const launched=launch().catch(e=>{console.error(e.message);process.exitCode=1});


