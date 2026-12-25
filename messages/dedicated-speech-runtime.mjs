import {liveSpeech} from './live.mjs'
import {orderedMicIngress} from './mic-ingress.mjs'
import {nemotronModel} from './pc-nemotron.mjs'
// Injected dependencies exist only for isolated synthetic fixture; the
// production entrypoint pins its existing owner-local identity and hub.
export function createSpeechRuntime({loadIdentity,createChannel,makeTransport,makeSocket,service,emit,home}){
const valid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
let current=null,ready=Promise.resolve(),closing=false,timer
const send=m=>{if(!closing)try{emit(m)}catch{}}
function state(c,extra={}){if(current===c)send({type:'state',device:c.device,configured:!!c.reader,connected:!!c.socket?.ready(),modelWarm:c.modelWarm===true,inFlight:!!c.mic?.inFlight(),jarvisInFlight:!!c.localMic?.inFlight(),parked:c.parked===true,...extra})}
function dispose(){const c=current;current=null;clearInterval(timer);c?.socket?.stop();c?.localMic?.clear();c?.mic?.close();c?.ingress?.clear()}
function scope(c){return !closing&&!!c&&current===c&&!!c.reader}
async function configure(m){
 if(current||typeof m.root!=='string'||typeof m.device!=='string'||!m.device||typeof m.pk!=='string')return
 const c={device:m.device,reader:null,parked:false};current=c
 // Ordinary existing local owner identity load. No exported key or credential
 // IPC, no network destination except the already paired Turtle Hares hub.
 const desk=await loadIdentity(m.root);if(!desk||current!==c)throw Error('No owner pairing')
 c.reader=await createChannel(desk,m.pk,'pc',c.device);if(current!==c)return
 const transport=makeTransport(home)
 c.mic=liveSpeech(async msg=>{
   if(!scope(c))return
   if(msg.final&&msg.complete)state(c,{lastTranscription:{computer:'pc',model:nemotronModel,ms:msg.finalMs,streaming:true,at:Date.now(),pendingFrames:msg.pendingFrames,queueMs:msg.queueMs,decoderMs:msg.decoderMs,audioMs:msg.audioMs,stream:{...c.mic.diagnostics(msg.session,msg.bytes),...c.ingress.stats(msg.session)},dedicated:true}})
   const envelope=await c.reader.seal(msg)
   if(!scope(c))return
   if(c.socket.ready())try{await c.socket.request('live',{...envelope,micLane:true});return}catch{}
   if(scope(c))send({type:'preview',device:c.device,envelope}) // same envelope, existing legacy parent relay
 },{service})
 // Separate ordered speech stream, same warmed model. Native post-wake
 // PCM never enters the phone socket or preview delivery path.
 c.localMic=liveSpeech(async()=>{}, {service})
 c.localSession=null
 c.ingress=orderedMicIngress(msg=>c.mic.receive(msg))
 async function receive(packet,direct){
   if(!scope(c)||c.parked||packet?.from!=='phone'||packet.device!==c.device||!Number.isSafeInteger(packet.seq)||packet.seq<=0)return
   const msg=await c.reader.open(packet)
   if(!scope(c)||msg.id!==packet.id||msg.kind!=='mic')return
   const was=c.mic.inFlight();c.ingress.receive(msg,packet.seq,direct);if(was!==c.mic.inFlight())state(c)
 }
 c.receive=receive
 c.socket=makeSocket({url:home.replace(/^http/,'ws')+'/realtime/v1',expectedScope:'speech',
   enabled:()=>scope(c),ticket:()=>transport('socket-ticket',{device:c.device,scope:'speech'},desk.token,AbortSignal.timeout(5000)),
   onConnection:()=>state(c),onMic:row=>receive(row,true)})
 const warm=()=>{if(c.parked)return;void service.warm().then(()=>{if(!c.parked)c.modelWarm=true;state(c)}).catch(()=>{c.modelWarm=false;state(c)})}
 c.socket.start();warm();state(c);let nextWarm=Date.now()+60000;timer=setInterval(()=>{state(c);if(c.socket.ready()&&Date.now()>=nextWarm){nextWarm=Date.now()+60000;warm()}},1000);timer.unref()
}
function message(m){
 if(closing||!m||typeof m!=='object')return
 if(m.type==='configure'){ready=configure(m).catch(()=>{dispose()});return}
 void ready.then(async()=>{
   const c=current;if(!scope(c))return
   if(m.type==='lifecycle'&&m.device===c.device&&valid(m.id)&&['park','resume'].includes(m.action)){
     let result={state:'unavailable'}
     if(m.action==='park'){
       if(c.mic.inFlight()||c.localMic.inFlight())result={state:'busy'}
       else if(service.park){c.parked=true;c.modelWarm=false;c.mic.clear();c.localMic.clear();c.localSession=null;c.ingress.clear();result=await service.park()}
     }else if(service.resume){
       c.parked=false
       try{result=await service.resume();c.modelWarm=result?.state==='ready'}catch{c.modelWarm=false;result={state:'pending'}}
     }
     if(scope(c)){send({type:'lifecycle',device:c.device,id:m.id,state:result?.state||'unavailable'});state(c)}
     return
   }
   if(c.parked)return
   if(m.type==='packet'){await c.receive(m.packet,false);return}
   if(m.device===c.device&&valid(m.session)){
     if(m.type==='localFrame'&&Number.isSafeInteger(m.part)&&m.part>=0&&m.part<1875&&typeof m.samples==='string'&&m.samples.length<=13656){
       if(c.localSession!==m.session){if(m.part!==0)return;c.localMic.clear();c.localSession=m.session}
       c.localMic.receive({kind:'mic',session:m.session,part:m.part,samples:m.samples});return
     }
     if(m.type==='localClear'&&c.localSession===m.session){c.localMic.clear(m.session);c.localSession=null;state(c);return}
     if(m.type==='localFinish'&&c.localSession===m.session&&valid(m.id)&&Number.isSafeInteger(m.part)&&m.part>=1&&m.part<=1875&&Number.isSafeInteger(m.bytes)&&m.bytes>=6400&&m.bytes<=19200000){
       const began=performance.now()
       c.localMic.receive({kind:'mic',session:m.session,part:m.part,done:true})
       const body=await c.localMic.final(m.session,m.bytes)
       if(!scope(c)||c.localSession!==m.session)return
       send({type:'localFinal',device:c.device,id:m.id,session:m.session,body:typeof body==='string'&&body.length<=8000?body:null,
         metrics:{...c.localMic.metrics(m.session),childFinalMs:Math.round(performance.now()-began)},diagnostics:c.localMic.diagnostics(m.session,m.bytes)})
       state(c);return
     }
   }
   if(m.type==='clear'&&valid(m.session)){c.mic.clear(m.session);state(c);return}
   if(m.type==='final'&&valid(m.id)&&valid(m.session)&&Number.isSafeInteger(m.bytes)&&m.bytes>=6400&&m.bytes<=19200000){
     const body=await c.mic.final(m.session,m.bytes);if(!scope(c))return
     send({type:'final',device:c.device,id:m.id,session:m.session,body:typeof body==='string'&&body.length<=5200?body:null,metrics:c.mic.metrics(m.session),diagnostics:{...c.mic.diagnostics(m.session,m.bytes),...c.ingress.stats(m.session)}});state(c)
   }
 }).catch(()=>{})
}
return {message,close(){closing=true;dispose()}}

}
