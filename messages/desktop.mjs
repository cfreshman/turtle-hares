import {machine as thMachineConfig} from "../config/machines.mjs"
import {pairedPublicTools} from './paired-public-tools.mjs'
import {wakeController} from './wake-controller.mjs'
import {createJarvisLights} from './jarvis-lights.mjs'
import {readChatDelta} from './chat-page.mjs'
import {nemotron,transcribeNemotron,nemotronModel} from './pc-nemotron.mjs'
import {preference,setPreference,nativeVoiceMessage,localVoiceReceipt,expiredVoice,recordStatus} from './native-voice.mjs'
import {recallService} from '../control/recall-service.mjs'
import {conversationSnapshot} from '../control/dream-library.mjs'
import {projectRestoredArchiveDurations} from '../control/archive-ref-duration.mjs'
import {dreamState} from '../control/dream-state.mjs'
import {recordingStore} from './recording-store.mjs'
import {noteSeconds} from './archive-duration.mjs'
import {requestedTrack,externalAudio,musicMetadata} from '../voice-notes/external-music.mjs'
import {mixExternal,mixWebcast,webcastMusicGain,webcastSpeechGainDb} from '../voice-notes/webcast.mjs'
// Outbound-only messaging client. The relay cannot request a file or run a task.
import {sendResourceReport} from '../control/resources.mjs'
import {ingressSafety} from '../control/ingress-safety.mjs'
import {createSettingsReader,sendSettingsReport} from '../control/settings-health.mjs'
import {readProviderUsage} from '../control/provider-usage.mjs'
import {fleet as settingsFleet} from '../control/fleet.mjs'
import {recentNetworkSummary as settingsNetwork} from '../control/network-summary.mjs'
import {uploadImage} from './outbound.mjs'
import {DatabaseSync} from 'node:sqlite'
import {createHash,timingSafeEqual} from 'node:crypto'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as pause} from 'node:timers/promises'
import * as push from 'web-push'
import {link,pending} from './link.mjs'
import {realtimeClient} from './public/socket-client.mjs'
import {createRainStream} from '../control/rain-stream.mjs'
import {pcBlobArchive} from './pc-blob-archive.mjs'
import {loadDesk,loadPushKeys} from './credentials.mjs'
import {unpackPhotos,channel,random,scanProof,encode,agreement,pastChannels} from './public/keys.mjs'
import {transcribe} from './speech.mjs'
import {liveSpeech,micClientStats} from './live.mjs'
import {orderedMicIngress} from './mic-ingress.mjs'
import {createDedicatedSpeech} from './dedicated-speech-client.mjs'
import {durableReceive} from './durable-receive.mjs'
import {gpuState,parkSpeech} from './gpu-speech.mjs'
import {phoneMeters} from './meters.mjs'
import {agentProfiles} from './agent-profiles.mjs'
import {piAgentChat} from './pi-agent-chat.mjs'
import {stopCurrentPiAgent} from '../control/agent-stop.mjs'
import {assessPhoto} from './jev-image.mjs'
import {performanceSpec,sample as speechSample,engine as speechEngine} from './local-speech.mjs'
const host=(thMachineConfig.hubOrigin)
const home=(thMachineConfig.hubOrigin)
const must=(ok,text)=>{if(!ok)throw Error(text)}
const digest=s=>createHash('sha256').update(s).digest('hex')
const safeSub=sub=>{
  try{
    const u=new URL(sub.endpoint)
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.port&&u.pathname.length>2&&sub.endpoint.length<2048&&
      (['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com'].includes(u.hostname)||
        u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com'))&&
      /^[\w-]{87}=?$/.test(sub.keys?.p256dh)&&/^[\w-]{22}(==)?$/.test(sub.keys?.auth)
  }catch{return false}
}
export function frameSummary(row){
  if(!Array.isArray(row)||row.length!==4||!row.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=600000))return
  const [frames,ms,late,worstMs]=row
  if(late>frames||frames&&!ms||worstMs>ms)return
  return {frames,ms,late,worstMs,fps:ms?Math.round(frames*10000/ms)/10:null}
}

export function createMobile({root,stateRoot=root,enableRecall=false,personalTransfer,readUsage,board,receipts,servePeer,readAgents,work,leaseLocalPiModel,hibernateBlocked=()=>false,hibernateAdmission=()=>'active',address=host,transport=link(address),pushNow=push.sendNotification,defaultWebcast='',phoneDecoder={computer:'pc',service:nemotron}}){
  if(!['pc','macold'].includes(phoneDecoder.computer)||!phoneDecoder.service||!['open','warm','close'].every(k=>typeof phoneDecoder.service[k]==='function'))throw Error('Invalid phone decoder configuration.')
  const db=new DatabaseSync(join(stateRoot,'phone-messages.sqlite'))
  const directPublicTools=pairedPublicTools({db})
  const qr=createRequire(join(root,'bridge','package.json'))('qrcode')
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;"+
    "CREATE TABLE IF NOT EXISTS pairing(id INTEGER PRIMARY KEY, code TEXT,pk TEXT, state TEXT, cursor INTEGER);"+
    "CREATE TABLE IF NOT EXISTS outgoing(k TEXT PRIMARY KEY, device TEXT, fingerprint TEXT, id TEXT UNIQUE, envelope TEXT, seq INTEGER, at INTEGER, pushed TEXT);"+
    "CREATE TABLE IF NOT EXISTS received(id TEXT PRIMARY KEY, device TEXT, seq INTEGER, box TEXT, at INTEGER);")
  if(!db.prepare('PRAGMA table_info(outgoing_images)').all().some(c=>c.name==='duration_seconds'))db.exec('ALTER TABLE outgoing_images ADD COLUMN duration_seconds REAL')
  db.exec('CREATE TABLE IF NOT EXISTS conversation_compaction(device TEXT PRIMARY KEY,through_seq INTEGER NOT NULL,envelope TEXT NOT NULL,updated INTEGER NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS replacing(id INTEGER PRIMARY KEY,code TEXT,pk TEXT)')
  db.exec('CREATE TABLE IF NOT EXISTS outgoing_images(id TEXT PRIMARY KEY, box BLOB NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS recording_archive_pending(device TEXT NOT NULL,message TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(device,message))')

  // Supplemental provenance for exports delivered before notes carried their own source receipts.
  db.exec('CREATE TABLE IF NOT EXISTS soundtrack_sources(id TEXT PRIMARY KEY,attachment TEXT,owner TEXT,urlHash TEXT,sha TEXT,gain REAL)')
  const get=(s,...p)=>db.prepare(s).get(...p)
  const rows=(s,...p)=>db.prepare(s).all(...p)
  const run=(s,...p)=>db.prepare(s).run(...p)
  let desk,vapid,peer,keys,receive,connectedReceiver,voiceReady,confirmedDevice,registered=false,started=false,working=false,lastError='',lastSeen=0,worker
  let stopped=false,activeSend=null,invitation=null,rotating=false,older=new Map(),appearancePredecessor=null
  const saved=()=>get('SELECT * FROM pairing WHERE id=1')
  const boot=async()=>{
    if(!desk)desk=await loadDesk(root)
    must(desk,'Initialize the PC identity first.')
    if(!vapid)vapid=await loadPushKeys(root)
    must(vapid,'No push identity.')
  }
  const httpApi=(name,body={},signal)=>transport(name,{device:peer?.code,...body},desk.token,signal)
let automationWake=()=>{}
const realtime=realtimeClient({
 url:address.replace(/^http/,'ws')+'/realtime/v1',
 enabled:()=>address===home&&registered&&!stopped&&!rotating&&!!peer?.code,
 ticket:()=>httpApi('socket-ticket',{},AbortSignal.timeout(5000)),
 onWake:kind=>{if(kind==='automation-due'||kind==='automations'||kind==='connection')automationWake()},onConnection:()=>worker?.abort(),onMedia:packet=>receiveDirectLive(packet),onMic:packet=>receiveMicPacket(packet),onArchive:archiveRequest,onPcBlob:m=>blobArchive.reply(m)
})
const api=(name,body={},signal)=>realtime.ready()&&realtime.supports(name)?
 realtime.request(name,{device:peer?.code,...body},signal):httpApi(name,body,signal)
  const meters=phoneMeters({db,api,previous:()=>recent(32),assessImage:assessPhoto,readPhotos:async(m,reader)=>{
    const count=m.photo.count||1
    return unpackPhotos(await attachment(m.id,count>1?'album':'photo',reader,m.author==='you'?'phone':'pc'),count)
  },keys:()=>keys,device:()=>peer?.code,owner:code=>!!code&&registered&&!rotating&&peer?.code===code})
  const recordings=recordingStore({db,root:stateRoot===root&&process.platform==='win32'?(thMachineConfig.voiceArchivePath):join(stateRoot,'voice'),
    identity:()=>registered&&!rotating&&keys?{device:peer.code,keys}:null,
    download:async(id,clip,device)=>{
      const r=await fetch(address+'/v1/photo',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'content-type':'application/json','x-th-key':desk.token},body:JSON.stringify({device,id,clip,from:'phone'}),signal:AbortSignal.timeout(30000)})
      if(!r.ok)throw Error('The original dictation could not be downloaded.')
      return new Uint8Array(await r.arrayBuffer())
    }})
  const blobArchive=pcBlobArchive({connection:()=>nativeWake&&registered&&!stopped&&!rotating&&address===home&&peer?.code&&desk?.token?{address,device:peer.code,token:desk.token}:null})
  const blobTimer=setInterval(()=>{void blobArchive.sync().catch(()=>{})},5000);blobTimer.unref?.()
  const archiveSeen=new Map()
  let archiveReads=0
  async function archiveRequest(m){
    if(address!==home||!registered||rotating||stopped||!keys||archiveReads>=2||m?.proof?.from!=='phone')return
    const device=peer.code,reader=keys,now=Date.now()
    for(const [id,at] of archiveSeen)if(at<now-60000)archiveSeen.delete(id)
    if(archiveSeen.size>=64||archiveSeen.has(m.proof.id))return
    archiveReads++
    try{
      const proof=await reader.open(m.proof)
      if(proof.kind!=='archiveRead'||proof.message!==m.message||proof.clip!==m.clip||proof.mediaDevice!==m.mediaDevice||!Number.isSafeInteger(proof.expires)||proof.expires<now||proof.expires>now+30000)return
      if(m.mediaDevice!==device&&!older.has(m.mediaDevice))return
      if(archiveSeen.has(proof.id)||typeof m.id!=='string'||! /^[0-9a-f-]{36}$/.test(m.id))return
      archiveSeen.set(proof.id,now)
      const result=await recordings.encryptedOriginal(m.mediaDevice,m.message,m.clip)
      if(!registered||rotating||stopped||peer?.code!==device||keys!==reader)return
      await fetch(address+'/v1/archive-return',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'content-type':'application/octet-stream','x-th-key':desk.token,'x-th-device':device,'x-th-request':m.id},body:result.box,signal:AbortSignal.timeout(17000)})
    }finally{archiveReads--}
  }
  const memory=enableRecall?recallService({db,identity:()=>registered&&!rotating&&!stopped&&keys?{device:peer.code,keys,older,desk}:null,
    readAsset:async(m,reader,device,docs)=>{
      if(docs){
        if(m.author==='you')throw Error('Expected an authored attachment.')
        const {originalDocument}=await import('./documents.mjs')
        return Promise.all(docs.map(item=>originalDocument(reader,device,item)))
      }
      const count=m.photo.count||1
      return unpackPhotos(await attachment(m.id,count>1?'album':'photo',reader,'phone'),count).map(v=>Buffer.from(v))
    }}):null
  const dreams=dreamState(db,()=>registered&&!stopped&&!rotating&&peer?{device:peer.code,keys}:null,receipt)
  const profiles=agentProfiles({db,device:()=>peer?.code,keys:()=>keys,owns:d=>registered&&!rotating&&d===peer?.code})
  const piAgents=piAgentChat({db,send,activity,work,leaseLocalPiModel,identity:()=>registered&&!rotating&&!stopped&&peer&&keys?{device:peer.code,keys}:null,
    readImages:async(msg,owner)=>{
      must(registered&&!rotating&&owner.keys===keys&&owner.device===peer.code,'Pairing changed.')
      const count=msg.photo.count||1
      const bytes=await attachment(msg.id,count>1?'album':'photo',owner.keys)
      return unpackPhotos(bytes,count).map(data=>({mimeType:'image/jpeg',data:Buffer.from(data).toString('base64')}))
    }})
  let listing=false,phoneViewport,rosterDelivery,profileReader,pendingProfiles
  const profileSeen=new Map()
  async function sendProfiles(message,direct=false){
    const reader=keys,device=peer?.code
    if(!reader||!registered||stopped||rotating||!readAgents||typeof message.id!=='string')return
    if(profileReader!==reader){profileReader=reader;profileSeen.clear();pendingProfiles=null}
    for(const [id,at] of profileSeen)if(Date.now()-at>60000)profileSeen.delete(id)
    if(profileSeen.has(message.id))return
    profileSeen.set(message.id,Date.now())
    const v=message.viewport
    if(v&&Number.isInteger(v.width)&&Number.isInteger(v.height)&&Math.min(v.width,v.height)>0&&Math.max(v.width,v.height)<=8192&&Number.isFinite(v.scale)&&v.scale>0&&v.scale<=8)
      phoneViewport={width:v.width,height:v.height,scale:v.scale,at:Date.now()}
    const request={message,reader,device,direct,at:Date.now()}
    if(listing){pendingProfiles=request;return}
    listing=true
    const valid=()=>registered&&!stopped&&!rotating&&reader===keys&&device===peer?.code
    try{
      rosterDelivery={requestAt:request.at,direct,state:'reading'}
      const rows=await readAgents()
      if(!valid())return
      const predecessor=appearancePredecessor?.device===peer?.code?appearancePredecessor.previous:null
      const {members,photos}=await profiles.snapshot(rows,message.known,predecessor)
      for(const part of [{kind:'agentList',members,at:Date.now()},...photos.map(p=>({kind:'agentPortrait',...p}))]){
        if(!valid())break
        const packet=await reader.seal({body:'Agents',reply:message.id,...part})
        // Existing paired live transport directly pushes the exact committed
        // encrypted row over WebSocket. Ordinary cursor delivery remains fallback.
        if(valid())await api('live',{...packet,mediaLane:true},AbortSignal.timeout(7000))
        if(part.kind==='agentList'&&valid())rosterDelivery={requestAt:request.at,replyAt:Date.now(),direct,state:'relay-acknowledged',members:members.length}
      }
    }catch{
      if(valid()&&rosterDelivery?.state!=='relay-acknowledged')rosterDelivery={requestAt:request.at,direct,state:'failed'}
    }finally{
      listing=false
      const next=pendingProfiles;pendingProfiles=null
      if(next?.reader===keys&&next?.device===peer?.code){profileSeen.delete(next.message.id);void sendProfiles(next.message,next.direct)}
    }
  }
  function stopPiByToken(agentKey,token,device){
    return !!(registered&&!stopped&&!rotating&&keys&&device===peer?.code&&
      typeof token==='string'&&piAgents.stopNamed?.(agentKey,'stop',device,token)===true)
  }
  async function stopPiForOperator(input){
    const device=peer?.code,reader=keys;
    const active=()=>!!(registered&&!stopped&&!rotating&&reader&&reader===keys&&device&&device===peer?.code);
    return stopCurrentPiAgent({rows:()=>piAgents.rows(),active,stop:(agentKey,token)=>active()&&stopPiByToken(agentKey,token,device)},input)
  }
  const stopReceipts=new Map()
  async function receiveAgentStop(packet,msg,reader){
    const device=peer?.code,active=()=>registered&&!stopped&&!rotating&&reader===keys&&device===peer?.code
    if(!active()||packet?.from!=='phone'||packet.device!==device||msg.id!==packet.id||!Number.isSafeInteger(packet.at)||packet.at>Date.now()+5000||Date.now()-packet.at>30000)return
    for(const [id,row] of stopReceipts)if(Date.now()-row.at>60000)stopReceipts.delete(id)
    if(stopReceipts.has(packet.id))return
    const accepted=stopPiByToken(msg.agentKey,msg.stopToken,device)
    stopReceipts.set(packet.id,{at:Date.now()})
    const answer=await reader.seal({kind:'agentStopResult',body:'Agent stop',reply:msg.id,agentKey:msg.agentKey,stopToken:msg.stopToken,accepted})
    if(active())await api('live',{...answer,mediaLane:true},AbortSignal.timeout(7000))
  }
  async function receivePublicActivity(packet,msg,reader){
    const device=peer?.code,active=()=>registered&&!stopped&&!rotating&&reader===keys&&device===peer?.code;
    if(!active()||packet?.from!=='phone'||packet.device!==device||msg.id!==packet.id||!Number.isSafeInteger(packet.at)||packet.at>Date.now()+5000||Date.now()-packet.at>30000)return;
    if(typeof msg.agentKey!=='string'||!/^pi\/[a-f0-9-]{36}$/i.test(msg.agentKey))return;
    try{const stream=await piAgents.readPublic(msg.agentKey,{run:msg.run,after:msg.after??0,previous:msg.previous===true,latest:msg.latest!==false},device);if(!active())return;
      const answer=await reader.seal({body:'Agent public activity',kind:'agentPublicActivity',reply:msg.id,agentKey:msg.agentKey,...stream});
      if(active())await api('live',{...answer,mediaLane:true},AbortSignal.timeout(7000));
    }catch{}
  }
  async function receiveDirectLive(packet){
    const reader=keys,device=peer?.code
    if(!reader||!registered||stopped||rotating||packet?.from!=='phone'||packet.device!==device||!Number.isSafeInteger(packet.seq)||!Number.isSafeInteger(packet.at))return
    const msg=await reader.open(packet)
    if(reader!==keys||!registered||rotating||stopped||peer?.code!==device||msg.id!==packet.id)return
    if(msg.kind==='agentRequest'){if(Date.now()-packet.at<=30000)await sendProfiles(msg,true);return}
    if(msg.kind==='agentPublicRequest')return receivePublicActivity(packet,msg,reader)
    if(msg.kind==='agentStopRequest'&&typeof msg.stopToken==='string')return receiveAgentStop(packet,msg,reader)
    // Keep treatment and timing of existing media commands identical.
    if(['nowPlayingControl','nowPlayingStatusRequest'].includes(msg.kind))return receiveMediaPacket(packet,msg,reader,true)
  }
  async function activity(summary,reply,phase='working',actor='Astra',observedAt=Date.now(),member=false,agentKey,count,recipientStatus){
    if(!registered||!keys)return {sent:false}
    const body=String(summary||'').trim().slice(0,220)
    if(!body&&phase!=='idle')throw Error('Supply a brief user-facing status.')
    if(reply&&['working','checking','blocked','idle','withdrawn','multiple','recipient'].includes(phase)){
      // A linked worker already sends a live copy of the sequenced snapshot.
      // Avoid a second, unsequenced event arriving after its idle marker.
      const event=meters.activity(reply,actor,phase,body,peer.code,member,agentKey,count,recipientStatus)
      if(member)return {sent:!!(await event)?.stored}
      void event.catch(()=>{})
    }
    const env=await keys.seal({kind:'activity',body:body||'Done',reply,phase,label:actor,observedAt,member,agentKey,count,recipientStatus})
    await api('live',env)
    return {sent:true}
  }
  // Track only envelope IDs and timestamps, never text or image data in diagnostics.
  let photoVisible,micFrames
  let lastSettings=0
  const readSettings=createSettingsReader({
    root:stateRoot,archiveRoot:stateRoot===root&&process.platform==='win32'?(thMachineConfig.voiceArchivePath):join(stateRoot,'voice'),
    readFleet:()=>settingsFleet('computers',{}, {pc:desk,registry:async()=>[],desk:(name,body)=>name==='board-stations'?httpApi(name,body,AbortSignal.timeout(3500)):Promise.reject(Error('Not a settings probe'))}),
    readQueue:()=>work?.({op:'work_status',compact:true}),readModel:readUsage,readNetwork:settingsNetwork,readMedia:()=>httpApi('pc-blob-stats',{},AbortSignal.timeout(3500)),readProviderUsage
  })
  let liveAfter=0,ackLive=false,quickUntil=0,lastUsage=0,lastReceipts=0
  let lastTranscription,lastJarvisTranscription,speechParked=false
  const legacyMic=liveSpeech(async msg=>{
    const reader=keys,device=peer?.code
    const active=()=>registered&&!rotating&&!stopped&&reader&&reader===keys&&device===peer?.code
    if(active()){
      if(msg.final&&msg.complete)lastTranscription={computer:phoneDecoder.computer,model:nemotronModel,ms:msg.finalMs,streaming:true,at:Date.now(),pendingFrames:msg.pendingFrames,queueMs:msg.queueMs,decoderMs:msg.decoderMs,audioMs:msg.audioMs,stream:{...mic.diagnostics(msg.session,msg.bytes),...micIngress.stats(msg.session)}}
      const env=await reader.seal(msg)
      if(active())await api('live',{...env,micLane:true})
    }
  },{service:phoneDecoder.service})
  // Only this real owner-local PC can launch its existing scoped speech process.
  // Mock/development instances and the explicitly selected Macold keep their
  // prior in-process transport and durable fallback unchanged.
  const isolatedSpeech=enableRecall&&stateRoot===root&&process.platform==='win32'&&address===home&&phoneDecoder.computer==='pc'&&resolve(root)===resolve(process.env.LOCALAPPDATA||'', 'OrbitLocal')
  const mic=isolatedSpeech?createDedicatedSpeech({root,
    onState:state=>{if(state.device===peer?.code&&registered&&!rotating&&!stopped&&state.lastTranscription)lastTranscription=state.lastTranscription},
    onJarvis:state=>{if(state.device===peer?.code&&registered&&!rotating&&!stopped)lastJarvisTranscription={computer:'pc',model:nemotronModel,dedicated:true,at:Date.now(),...state.metrics,stream:state.diagnostics}},
    onPreview:async(env,device)=>{if(registered&&!rotating&&!stopped&&peer?.code===device)await api('live',{...env,micLane:true})}
  }):legacyMic
  const micIngress=orderedMicIngress(msg=>{quickUntil=Date.now()+8500;legacyMic.receive(msg)})
  async function receiveMicPacket(packet,decoded,decodedReader){
    if(speechParked||hibernateBlocked()&&!mic.inFlight())return
    const reader=decodedReader||keys,device=peer?.code
    const active=()=>registered&&!rotating&&!stopped&&reader&&reader===keys&&device===peer?.code
    if(!active()||packet?.from!=='phone'||packet.device!==device||!Number.isSafeInteger(packet.seq)||packet.seq<=0)return
    const msg=decoded||await reader.open(packet)
    if(!active()||msg.id!==packet.id||msg.kind!=='mic')return
    if(isolatedSpeech){quickUntil=Date.now()+8500;mic.receivePacket(packet)}else micIngress.receive(msg,packet.seq,!decoded)
  }
  // Only an explicit local Windows opt-in can arm this microphone. Native
  // messages are PC-originated with a separate provenance and receipt.
  const nativeVoiceSeal=Symbol('native PC voice')
  let wakePref=null,wakeTimer=null,lastRelayAt=0,wakeRetry=0
  const nativeWake=enableRecall&&process.platform==='win32'&&stateRoot===root&&resolve(root)===resolve(process.env.LOCALAPPDATA,'OrbitLocal')
  const wake=wakeController({indicator:nativeWake?createJarvisLights():undefined,stream:session=>isolatedSpeech?(mic.openLocal(session)||nemotron.open(session)):phoneDecoder.service.open(session),recognize:(pcm,active)=>transcribePC(pcm,{active})})
  const wakeReady=()=>!speechParked&&registered&&!stopped&&!rotating&&!!keys&&confirmedDevice===peer?.code&&Date.now()-lastRelayAt<60000
  async function watchWake(){
    if(!nativeWake||stopped)return
    if(speechParked){recordStatus(root,'hibernating');return}
    // Let a current capture/finalization settle naturally during wind-down.
    // No new wake listener is armed while authoritative mode is blocked.
    if(hibernateBlocked()&&['ready','off','error'].includes(wake.phase())){
      await wake.park();wakePref=null;recordStatus(root,'hibernating');return
    }
    if(hibernateBlocked()&&wake.phase()==='starting')return
    const pref=preference(root),next=pref&&(!pref.device||pref.device===peer?.code)?pref:null
    if(!next||!wakeReady()){
      wake.stop();wakePref=null;recordStatus(root,next?'waiting for paired Chat':'off');return
    }
    if(wakePref?.lease!==next.lease){wake.stop();wakeRetry=0;wakePref=next}
    if(Date.now()<wakeRetry){recordStatus(root,'error');return}
    const device=peer.code,reader=keys,lease=next.lease
    const active=()=>wakeReady()&&peer?.code===device&&reader===keys&&wakePref?.lease===lease
    wake.control({lease,enabled:true},{active,send:async value=>{
      if(!active())return
      if(value.kind==='wakeStatus'){
        if(value.phase==='error')wakeRetry=Date.now()+30000
        recordStatus(root,value.phase);return
      }
      if(value.kind==='wakeTranscript'){
        // Send through the normal encrypted PC outbox, never through a
        // forged phone identity or a callable agent/MCP endpoint.
        const msg=nativeVoiceMessage(value.body,value.request)
        if(active())await send(msg,'pc-voice.'+value.request,device,undefined,nativeVoiceSeal)
      }
    }})
  }
  async function state(){
    const st=await api('status')
    if(st.paired&&peer&&st.code===peer.code&&st.pk===peer.pk)lastSeen=st.readThrough||0
    return st
  }
  const matches=st=>!!peer&&st.paired&&peer.code===st.code&&peer.pk===st.pk
  const signaledApprovals=new Set()
  async function notify(envelope=null,approval=null){
    const reader=keys,device=peer?.code
    const active=()=>registered&&!rotating&&!stopped&&keys===reader&&peer?.code===device
    let status
    try{
      if(envelope?.seq)await pause(2250)
      if(!active())return 'off'
      const st=await state()
      if(!active()||!matches(st)||!st.sub)return 'off'
      if(envelope&&envelope.device!==st.code)return 'off'
      if(envelope?.seq&&st.readThrough>=envelope.seq)return 'seen'
      const message=await reader.open(JSON.parse(st.sub))
      if(!active())return 'off'
      const sub=JSON.parse(message.body)
      if(!safeSub(sub))throw Error('Unsupported push provider')
      const payload=approval?{type:'approval',id:approval.id}:envelope?{type:'message',...(envelope.box.length<2450?{envelope}:{})}:{type:'test'}
      const ttl=approval?Math.floor((approval.expires-Date.now())/1000):3600
      if(ttl<1)return 'expired'
      await pushNow(sub,JSON.stringify(payload),{TTL:ttl,urgency:'high',timeout:12000,vapidDetails:{subject:home,...vapid}})
      status='accepted'
    }catch(e){status=[404,410].includes(e.statusCode)?'expired':'failed'}
    try{if(active())await api('push-status',{state:status})}catch{}
    return status
  }
  function receipt(row){
    return {id:row.id,seq:row.seq,at:row.at,queued:!row.seq,stored:!!row.seq,push:row.pushed,opened:!!row.seq&&lastSeen>=row.seq}
  }
  async function drain(){
    if(activeSend)return activeSend
    if(!registered||stopped||rotating||!keys||!peer?.code)return
    const reader=keys,device=peer.code
    const active=()=>registered&&!stopped&&!rotating&&reader===keys&&peer?.code===device
    activeSend=(async()=>{
      for(const row of rows('SELECT * FROM outgoing WHERE device=? AND (seq IS NULL OR pushed IS NULL) ORDER BY rowid LIMIT 12',device)){
        if(!active()||row.device!==device)break
        const env=JSON.parse(row.envelope)
        if(!row.seq){
          const image=get('SELECT box,duration_seconds FROM outgoing_images WHERE id=?',row.id)
          if(image){
            try{
              const message=await reader.open(env)
              if(!active())break
              if(message.note)await recordings.archive(row.device,row.id,row.id,'note',image.box,image.duration_seconds)
              if(!active())break
              await uploadImage(address,desk.token,env,image.box,message.note?'note':'photo')
            }
            catch{lastError='Image delivery pending.';continue}
            if(!active())break
          }
          if(!active())break
          const ack=await api('send',env)
          row.seq=ack.seq
          run('UPDATE outgoing SET seq=?,at=? WHERE k=?',ack.seq,ack.at,row.k)
          if(image)run('DELETE FROM outgoing_images WHERE id=?',row.id)
        }
        // A locally authenticated Jarvis transcript is the owner's own message.
        // Store/relay it normally, but never notify the owner about sending it.
        if(!active())break
        const selfVoice=row.k.startsWith(row.device+':pc-voice.')&&localVoiceReceipt(await reader.open(env),env,row)
        if(!active())break
        const pushed=selfVoice?'self':await notify({...env,seq:row.seq})
        if(!active())break
        run('UPDATE outgoing SET pushed=? WHERE k=?',pushed,row.k)
      }
    })().catch(()=>{if(active())lastError='Delivery pending. Will retry.'}).finally(()=>{activeSend=null})
    return activeSend
  }
  async function send(msg,requestKey,expectDevice,image,voiceSeal){
    must((msg.origin!=='pc-voice'&&!String(requestKey).startsWith('pc-voice.'))||voiceSeal===nativeVoiceSeal,'PC voice is reserved for the locally enabled microphone.')
    must(peer&&keys&&registered,'Pair an iPhone first.')
    const device=peer.code
    must(!expectDevice||device===expectDevice,'The paired device changed. No message sent.')
    must(typeof requestKey==='string'&&/^[\w.:-]{8,150}$/.test(requestKey),'Provide a stable key for the message.')
    must(typeof msg.body==='string'&&msg.body.trim()&&msg.body.length<=8000,'Send 1–8,000 characters at a time.')
    const k=device+':'+requestKey
    const fingerprint=digest(JSON.stringify(msg)+(image?digest(image):''))
    const channel=keys,env=await channel.seal(msg)
    const box=image&&await channel.photoSeal(image,env.id,msg.note?'note':'photo')
    must(registered&&!rotating&&device===peer?.code,'Device changed.')
    db.exec('SAVEPOINT enqueue_message')
    try{
      const insert=run('INSERT OR IGNORE INTO outgoing VALUES(?,?,?,?,?,NULL,?,NULL)',k,device,fingerprint,env.id,JSON.stringify(env),Date.now())
      if(box&&insert.changes)run('INSERT INTO outgoing_images(id,box,duration_seconds) VALUES(?,?,?)',env.id,new Uint8Array(box),msg.note?noteSeconds(image,msg.note):null)
      db.exec('RELEASE enqueue_message')
    }catch(e){db.exec('ROLLBACK TO enqueue_message; RELEASE enqueue_message');throw e}
    const existing=get('SELECT * FROM outgoing WHERE k=?',k)
    must(existing.fingerprint===fingerprint,'This request key was used for a different message.')
    await drain()
    if(!get('SELECT seq FROM outgoing WHERE k=?',k).seq)await drain()
    return receipt(get('SELECT * FROM outgoing WHERE k=?',k))
  }
  function soundtrack(message){
    if(message?.note?.engine!=='THVN'||message.note.music==='external')return message
    const proof=get('SELECT * FROM soundtrack_sources WHERE id=? AND attachment=?',message.id,message.note.sha256)
    if(!proof)return message
    return {...message,note:{...message.note,music:'external',musicRequest:proof.owner,musicUrlHash:proof.urlHash,
      sourceSha256:proof.sha,musicGain:proof.gain}}
  }
  // Only carry a track between verified exports of the same spoken text. Revisions never fetch music.
  async function inheritedTrack(args,prepared,device){
    const channel=keys
    must(prepared?.music==='external'&&!args.musicUrl&&!args.ownerWithoutMusic,'Use an external prepared revision with its previous delivery.')
    const row=get('SELECT seq,box FROM received WHERE device=? AND id=?',device,args.reply)
    const request=row&&await channel.open(JSON.parse(row.box))
    must(request?.author==='you'&&request.id===args.reply&&!request.kind&&request.body===args.pairedMusicRequest,'Use the current paired owner request.')
    const previous=get("SELECT o.envelope,o.seq,r.hash FROM outgoing o JOIN recording_files r ON r.device=o.device AND r.message=o.id AND r.clip=o.id AND r.kind='note' WHERE o.device=? AND o.id=? AND o.seq<?",device,args.musicFrom,row.seq)
    must(previous,'No earlier voice note on this device.')
    if(request.reply!==args.musicFrom){
      const last=get("SELECT o.id FROM outgoing o JOIN recording_files r ON r.device=o.device AND r.message=o.id AND r.clip=o.id AND r.kind='note' WHERE o.device=? AND o.seq<? ORDER BY o.seq DESC LIMIT 1",device,row.seq)
      must(!request.reply&&last?.id===args.musicFrom&&!/https?:\/\//i.test(request.body)&&
        /\b(?:yes|yeah|do it|go ahead|same|again|faster|slower|pace|speed|volume|louder|quieter|brisker|redo|retry|re-?record)\b/i.test(request.body),
        'Use the quoted delivery or a revision of the latest voice note.')
    }
    const original=soundtrack(await channel.open(JSON.parse(previous.envelope)))
    const note=original.note
    must(original.id===args.musicFrom&&original.author===(args.model||'astra')&&note?.music==='external'&&note.sourceSha256===prepared.sourceSha256&&
      note.musicUrlHash===digest(prepared.musicUrl)&&note.voiceName===recordings.info(prepared.profileId)?.name,
      'The selected soundtrack or voice differs from the original delivery.')
    const source=get('SELECT box FROM received WHERE device=? AND id=? AND seq<?',device,note.musicRequest,previous.seq)
    const owner=source&&await channel.open(JSON.parse(source.box))
    must(owner?.author==='you'&&!owner.kind&&owner.id===note.musicRequest,'Original soundtrack request unavailable.')
    const url=requestedTrack(prepared.musicUrl,owner.body,false)
    const box=await recordings.load('note',previous.hash)
    const archived=Buffer.from(await channel.photoOpen(box,args.musicFrom,'pc','note'))
    must(archived.length===note.size&&digest(archived)===note.sha256,'The previous export does not match the delivered note.')
    const {unpack}=await import('../voice-notes/format.mjs')
    const {m}=await unpack(new Blob([archived.subarray(0,note.projectBytes)]))
    const transcript=v=>v.cues.map(c=>c.text).join('').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    must(m.title===prepared.m.title&&transcript(m)&&transcript(m)===transcript(prepared.m)&&keys===channel&&args.active?.(),
      'Use a revision of the same spoken message.')
    return {url,request:note.musicRequest}
  }
  async function recent(limit=12,before){
    if(!keys||!registered)return []
    const reader=keys,device=peer.code
    const end=before?get('SELECT seq FROM received WHERE id=? AND device=?',before,device)?.seq:Number.MAX_SAFE_INTEGER
    if(!end)return []
    const messages=[]
    for(const r of rows('SELECT box FROM received WHERE device=? AND seq<? ORDER BY seq DESC LIMIT ?',device,end,Math.min(40,Math.max(1,Number(limit)||12))).reverse()){
      try{messages.push(soundtrack(await reader.open(JSON.parse(r.box))))}catch{}
    }
    return registered&&reader===keys&&peer?.code===device?messages:[]
  }
  function conversationBoundary(keep=40,device=peer?.code){
    if(!registered||!device||device!==peer?.code)return 0
    if(!Number.isSafeInteger(keep)||keep<1||keep>1000)throw Error('Use a recent conversation window from 1 to 1,000 messages.')
    return get('SELECT seq FROM received WHERE device=? ORDER BY seq DESC LIMIT 1 OFFSET ?',device,keep)?.seq||0
  }
  async function conversationPage(afterSeq=0,throughSeq=Number.MAX_SAFE_INTEGER,limit=100,device=peer?.code){
    if(!registered||!device||device!==peer?.code||!keys)throw Error('Pairing changed before the conversation page was read.')
    if(!Number.isSafeInteger(afterSeq)||afterSeq<0||!Number.isSafeInteger(throughSeq)||throughSeq<0||
      !Number.isSafeInteger(limit)||limit<1||limit>1000)throw Error('Invalid conversation page cursor.')
    const reader=keys,records=rows('SELECT seq,box FROM received WHERE device=? AND seq>? AND seq<=? ORDER BY seq LIMIT ?',device,afterSeq,throughSeq,limit)
    const messages=[]
    for(const record of records){
      if(!registered||rotating||reader!==keys||peer?.code!==device)throw Error('Pairing changed during the conversation read.')
      const message=await reader.open(JSON.parse(record.box))
      messages.push({...message,seq:record.seq})
    }
    return messages
  }
  async function conversationMemory(device=peer?.code){
    if(!registered||!device||device!==peer?.code||!keys)return null
    const reader=keys,row=get('SELECT through_seq,envelope,updated FROM conversation_compaction WHERE device=?',device)
    if(!row)return {device,throughSeq:0,summary:'',sourceHash:'',messageCount:0,model:'qwen4',updated:0}
    const value=await reader.open(JSON.parse(row.envelope))
    if(!registered||rotating||reader!==keys||peer?.code!==device)throw Error('Pairing changed during compaction read.')
    if(value.kind!=='conversationCompaction'||typeof value.body!=='string')throw Error('Saved conversation compaction is invalid.')
    const state=JSON.parse(value.body)
    if(state.device!==device||state.throughSeq!==row.through_seq||typeof state.summary!=='string')throw Error('Saved conversation compaction cursor is inconsistent.')
    return state
  }
  async function saveConversationMemory(device,state,expectedThroughSeq){
    if(!registered||rotating||!device||device!==peer?.code||!keys)throw Error('The paired conversation is not current.')
    if(!state||state.device!==device||!Number.isSafeInteger(expectedThroughSeq)||expectedThroughSeq<0||
      !Number.isSafeInteger(state.throughSeq)||state.throughSeq<=expectedThroughSeq||typeof state.summary!=='string'||
      typeof state.sourceHash!=='string'||!/^([a-f0-9]{64})$/.test(state.sourceHash)||state.model!=='qwen4')
      throw Error('Invalid shared conversation summary state.')
    const reader=keys,current=get('SELECT through_seq FROM conversation_compaction WHERE device=?',device)
    if((current?.through_seq||0)!==expectedThroughSeq)return {saved:false,reason:'changed'}
    const serialized=JSON.stringify(state)
    if(Buffer.byteLength(serialized,'utf8')>20000)throw Error('The conversation summary is too large to store safely.')
    const envelope=await reader.seal({kind:'conversationCompaction',body:serialized})
    if(!registered||rotating||reader!==keys||peer?.code!==device)return {saved:false,reason:'pairing changed'}
    const result=run('INSERT INTO conversation_compaction(device,through_seq,envelope,updated) VALUES(?,?,?,?) '+
      'ON CONFLICT(device) DO UPDATE SET through_seq=excluded.through_seq,envelope=excluded.envelope,updated=excluded.updated '+
      'WHERE conversation_compaction.through_seq=?',device,state.throughSeq,JSON.stringify(envelope),Date.now(),expectedThroughSeq)
    return {saved:result.changes===1,throughSeq:state.throughSeq}
  }
  async function attachment(id,kind='photo',reader=keys,from='phone'){
    must(keys&&registered&&/^[0-9a-f-]{36}$/.test(id),'No paired device or invalid attachment.')
    const r=await fetch(address+'/v1/photo',{method:'POST',credentials:'omit',redirect:'error',headers:{'content-type':'application/json','x-th-key':desk.token},
      body:JSON.stringify({device:peer.code,id,from}),signal:AbortSignal.timeout(30000)})
    must(r.ok,'Attachment unavailable.')
    return await reader.photoOpen(await r.arrayBuffer(),id,from,kind)
  }
  async function transcribePC(audio,{active=()=>true,progress,report}={}){
    const start=Date.now()
    try{
      const result=await transcribeNemotron(audio,{active,progress})
      if(!active())throw Error('Recording cancelled.')
      report?.({computer:'pc',model:nemotronModel,ms:Date.now()-start})
      return result
    }catch(err){
      if(!active())throw err
      return transcribe(audio,progress,{device:peer?.code,active,report})
    }
  }
  async function dictation(row,session,clientStats,rejected=false){
    quickUntil=0
    const current=peer.code
    let body,failed=false
    try{
      if(rejected||speechParked||hibernateBlocked())throw Error('Speech is hibernating.')
      must(Date.now()-row.at<15*60000,'Stale recording')
      const reader=keys
      const active=()=>registered&&!rotating&&!stopped&&peer?.code===current&&keys===reader
      const audio=await attachment(row.id,'voice',reader)
      let last=-5
      const start=Date.now()
      body=await mic.final(session,audio.byteLength)
      if(body&&active()){const metrics=mic.metrics(session);lastTranscription={computer:phoneDecoder.computer,model:nemotronModel,ms:metrics?.finalMs??(Date.now()-start),streaming:true,at:Date.now(),pendingFrames:metrics?.pendingFrames,queueMs:metrics?.queueMs,decoderMs:metrics?.decoderMs,audioMs:metrics?.audioMs,stream:{...mic.diagnostics(session,audio.byteLength),...(!isolatedSpeech?micIngress.stats(session):{})},...(isolatedSpeech?{dedicated:true}:{})}}
      else body=await transcribePC(audio,{progress:value=>{
        if(!session||value<=0||value>=100||value<last+5||peer?.code!==current)return
        last=value
        void keys.seal({kind:'progress',session,value,body:'Transcribing'}).then(env=>api('live',env)).catch(()=>{})
      },active,report:info=>{lastTranscription={...info,streaming:false,fallback:true,stream:mic.diagnostics(session,audio.byteLength),client:micClientStats(clientStats),at:Date.now()}}})
      if(!active())return
    }catch{body=rejected||speechParked||hibernateBlocked()?'Turtle Hares is hibernating. Resume in Settings, then try dictation again.':'Could not transcribe this recording. Try speaking closer to the microphone.';failed=true}
    mic.clear(session)
    if(!registered||peer.code!==current)return
    const response=await keys.seal({kind:'draft',author:'system',body,reply:row.id,failed})
    await api('send',response)
    await api('clear-voice',{id:row.id}).catch(()=>{})
  }
  async function renderPersonal({id,job,device,parts,voiceEngine,conversation,waitSeconds=85},profile){
    const transfer=personalTransfer||((args)=>import('../control/fleet.mjs').then(({fleet})=>fleet('worker_voice',args)))
    const reference=await recordings.sample(profile.clip)
    try{
      const performance={voice:'owner',profileId:profile.clip,referenceHash:digest(reference),parts,voiceEngine}
      return await transfer({computer:'macold',id,job,device,reference,performance,waitSeconds,...(conversation?{conversation}:{})})
    }finally{reference.fill(0)}
  }
  async function directPersonalSpeech(args){
    const {device,id,job,text,conversation,active}=args
    const current=()=>registered&&!rotating&&peer?.code===device&&active()
    must(current(),'The paired speech request is no longer active.')
    const profile=recordings.info(args.profileId)
    must(args.profileId&&profile?.clip===args.profileId,'The selected voice is unavailable.')
    const result=await renderPersonal({id,job,device,parts:[{text,pauseMs:0}],conversation},profile)
    must(current()&&recordings.info(profile.clip)?.clip===profile.clip,'The pairing or selected profile changed.')
    return {...result,voiceName:profile.person==='Cyrus'?profile.name:profile.person+' · '+profile.name}
  }
  async function sendVoices(request){
    const current=keys,device=peer.code
    const reply=async data=>{
      if(!registered||rotating||current!==keys||device!==peer?.code)return
      const env=await current.seal({body:'My voices',reply:request.id,...data})
      if(current===keys&&device===peer?.code)await api('live',env,AbortSignal.timeout(9000))
    }
    if(!request.clip)return reply({kind:'voiceList',profiles:recordings.list()})
    if(!recordings.list().some(v=>v.clip===request.clip))return reply({kind:'voiceList',profiles:recordings.list()})
    // A paired phone which lost its local preview can restore the encrypted copy.
    const bytes=await recordings.reference(request.clip)
    const total=Math.ceil(bytes.length/15500)
    for(let i=0;i<total;i+=5){
      if(!recordings.info(request.clip))return
      await Promise.all(Array.from({length:Math.min(5,total-i)},(_,j)=>reply({
        kind:'voicePart',clip:request.clip,index:i+j,total,chunk:encode(bytes.subarray((i+j)*15500,(i+j+1)*15500))
      })))
    }
  }
  const safety=ingressSafety({db,send})
  async function chatContext(row,msg){
    const reader=keys,device=row.device
    const prior=[]
    for(const r of rows('SELECT box FROM received WHERE device=? AND seq<? ORDER BY seq DESC LIMIT 40',device,row.seq).reverse()){
      try{const p=soundtrack(await reader.open(JSON.parse(r.box)));if(!p.kind)prior.push(p)}catch{}
    }
    const thread=new Map(prior.map(p=>[p.id,p])),visited=new Set()
    for(let id=msg.reply;id&&!visited.has(id)&&visited.size<8;){
      visited.add(id)
      if(!thread.has(id)){
        const record=get('SELECT box FROM received WHERE id=? AND device=? AND seq<?',id,device,row.seq)
        if(!record)break
        const parent=await reader.open(JSON.parse(record.box))
        if(parent.kind)break
        prior.push(parent);thread.set(id,parent)
      }
      id=thread.get(id).reply
    }
    prior.sort((a,b)=>a.seq-b.seq)
    return {prior,reference:thread.get(msg.reply)}
  }
  async function hibernateReceipt(row,msg,active){
    const mode=hibernateAdmission(row.at)
    if(mode==='checking')throw Error('Hibernate mode is being verified; retry durable receipt.')
    if(mode!=='hibernating')return false
    if(!active())throw Error('Pairing changed')
    if(!get('SELECT id FROM received WHERE id=?',row.id)){
      // Retain any already-uploaded owner dictation attachment in the ordinary
      // archive pipeline. No new model, routing or external classifier work.
      if(msg.dictations?.length&&!msg.kind)run('INSERT OR IGNORE INTO recording_archive_pending(device,message) VALUES(?,?)',row.device,row.id)
      await send({author:'system',body:'Turtle Hares is hibernating. Resume in Settings and resend this request.',reply:msg.id},'hibernate-blocked.'+msg.id,row.device)
      if(active())run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,row.device,row.seq,JSON.stringify(row),row.at)
    }
    return true
  }
  async function releaseChat(row,msg,context,active){
    if(hibernateAdmission(row.at)!=='active'||hibernateBlocked())throw Error('Hibernate mode changed before routing.')
    if(!active()||get('SELECT id FROM received WHERE id=? AND device=?',row.id,row.device))throw Error('Ingress no longer active')
    if(msg.voiceProfile?.clip&&recordings.info(msg.voiceProfile.clip)?.clip===msg.voiceProfile.clip)recordings.bind(msg.id,msg.voiceProfile.clip)
    if(msg.dictations?.length&&!msg.kind)run('INSERT OR IGNORE INTO recording_archive_pending(device,message) VALUES(?,?)',row.device,row.id)
    if(!receive||!active())throw Error('Receiver unavailable')
    // This marker can only come from the existing authenticated PC-native
    // receipt, after the existing gate; do not trust a message origin field.
    const nativeJarvis=localVoiceReceipt(msg,row,row.from==='pc'?get('SELECT k,id FROM outgoing WHERE id=? AND device=?',row.id,row.device):null)&&!expiredVoice(msg)
    await receive({message:msg,...context,device:row.device,...(nativeJarvis?{jarvisAt:msg.voiceCapturedAt}:{})})
    if(!active())throw Error('Pairing changed')
    run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,row.device,row.seq,JSON.stringify(row),row.at)
  }
  async function save(row){
    if(!registered||row.device!==peer?.code||!Number.isSafeInteger(row.seq))return
    let msg
    try{msg=await keys.open(row)}catch{throw Error('Undecryptable relay entry.')}
    if(msg.kind==='voice'&&row.from==='phone'){if(hibernateAdmission(row.at)==='checking')throw Error('Hibernate mode is being verified; retry durable dictation.');await dictation(row,msg.session,msg.streamStats,hibernateAdmission(row.at)==='hibernating');return}
    if(msg.kind==='draft'&&row.from==='pc')return
    const reader=keys,active=()=>registered&&!rotating&&!stopped&&row.device===peer?.code&&reader===keys
    if(msg.kind==='safetyDecision'){
      if(row.from==='phone'&&msg.decision?.action!=='decline'&&await hibernateReceipt(row,msg,active))return
      if(row.from==='phone')await safety.decide({row,message:msg,active,release:async original=>{
        if(!active())throw Error('Pairing changed')
        const held=await reader.open(original)
        const native=localVoiceReceipt(held,original,original.from==='pc'?get('SELECT k,id FROM outgoing WHERE id=? AND device=?',original.id,original.device):null)
        if(original.device!==row.device||(original.from!=='phone'&&!native)||held.kind)throw Error('Held message changed')
        if(native&&expiredVoice(held))return false // stale native voice must never replay
        await releaseChat(original,held,await chatContext(original,held),active)
      }})
      // Never put an approval protocol event into an agent's context.
      return
    }
    const pcVoice=localVoiceReceipt(msg,row,row.from==='pc'?get('SELECT k,id FROM outgoing WHERE id=? AND device=?',row.id,row.device):null)
    if(pcVoice&&expiredVoice(msg)&&!get('SELECT id FROM received WHERE id=?',row.id)){
      run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,peer.code,row.seq,JSON.stringify(row),row.at)
      await send({author:'system',body:'This PC voice request expired before it could be routed. Say Hey Jarvis again.',reply:msg.id},'expired-voice.'+msg.id,row.device)
      return
    }
    if((row.from==='phone'||pcVoice)&&!get('SELECT id FROM received WHERE id=?',row.id)){
      // Exact named Pi stop is a deterministic cancellation, never an agent prompt.
      // It must continue working even if the external classifier is offline.
      if(!msg.kind&&!msg.photo&&!msg.tableRefs?.length&&msg.to==='agent'&&piAgents.stopNamed?.(msg.agentKey,msg.body,row.device)){
        run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,row.device,row.seq,JSON.stringify(row),row.at)
        await send({author:'system',body:'Stop requested.',reply:msg.id},'safety-stop.'+msg.id,row.device)
        return
      }
      if(await hibernateReceipt(row,msg,active))return
      if(msg.kind==='voiceProfile'){
        let body,selected,card
        try{
          const sent=msg.reply&&get('SELECT envelope FROM outgoing WHERE id=? AND device=? AND seq IS NOT NULL',msg.reply,row.device)
          const parent=sent&&await keys.open(JSON.parse(sent.envelope))
          if(parent?.voiceEnrollment&&parent.cardType==='action'&&parent.reply)card=parent
          body=await recordings.retain(msg)
          if(card&&['choose','use'].includes(msg.action)){
            selected=msg.action==='choose'?msg.dictations[0].id:msg.profileId
            recordings.bind(card.reply,selected)
          }
        }catch(e){body=e.message==='Voice name in use.'?'This voice name is taken. Pick another name in My voices.':'Could not update My voices. Check the recording and try again.'}
        if(msg.dictations?.[0])await api('clear-voice',{id:msg.id,clip:msg.dictations[0].id}).catch(()=>{})
        if(!registered||row.device!==peer?.code)return
        await send({author:'system',body,reply:msg.id,voiceProfiles:recordings.list()},'voiceprofile.'+msg.id,peer.code)
        run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,peer.code,row.seq,JSON.stringify(row),row.at)
        if(row.from==='phone'&&voiceReady&&selected&&card){
          const current=()=>registered&&!rotating&&peer?.code===row.device&&recordings.picked(card.reply)===selected&&!!recordings.info(selected)
          void voiceReady(row.device,card.reply,card.author,current).catch(()=>{
            if(current())void send({author:'system',body:'Voice saved. Reply in Chat to resume the note.',reply:msg.id},'voice-retry.'+msg.id,row.device).catch(()=>{})
          })
        }
        return
      }
      // All actual conversational routes (auto, local, named, Codex, native Jarvis)
      // pass through this gate before receive() can dispatch or steer anything.
      const context=await chatContext(row,msg)
      if(context.reference?.safetyApproval){
        // An ordinary reply (including a voice reply) cannot substitute for the
        // dedicated authenticated approval protocol, and never reaches an agent.
        await send({author:'system',body:'Use the Approve exact request or Decline button on the safety Card. Chat and voice replies cannot approve it.',reply:msg.id},'safety-reply.'+msg.id,row.device)
        return
      }
      const admission=await safety.check({row,message:msg,...context,previous:context.prior.at(-1),active,authenticatedOwner:row.from==='phone'&&msg.author==='you'&&!msg.kind})
      if(!admission.allow)return // held rows remain in encrypted quarantine, not chat history
      if(await hibernateReceipt(row,msg,active))return
      await releaseChat(row,msg,context,active)
    }
    run('INSERT OR IGNORE INTO received VALUES(?,?,?,?,?)',row.id,peer.code,row.seq,JSON.stringify(row),row.at)
    if(row.from==='pc'&&!pcVoice)void meters.response(msg,peer.code).catch(()=>{})
    else if(msg.photo)void meters.ratePhotos(msg,peer.code).catch(()=>{})
  }
  let spotifyBusy=false,rainWarm=null,rainSnapshot=null,lastSpotifyPush=0,lastSpotifySignature='',lastSpotifyDevice=null,lastMediaTiming=null
  const rainStream=createRainStream()
  db.exec('CREATE TABLE IF NOT EXISTS media_control_receipts(device TEXT NOT NULL,id TEXT NOT NULL,seq INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(device,id))')
  const mediaSeen=new Map()
  let lastMediaMutationSeq=0
  const mediaActive=(reader,device)=>registered&&!rotating&&!stopped&&reader===keys&&peer?.code===device
  async function receiveMediaPacket(packet,decoded,decodedReader,directPush=!decoded){
    const reader=decodedReader||keys,device=peer?.code
    if(!reader||!mediaActive(reader,device)||packet?.from!=='phone'||packet.device!==device||!Number.isSafeInteger(packet.seq)||packet.seq<=0||!Number.isSafeInteger(packet.at))return
    const msg=decoded||await reader.open(packet)
    if(!mediaActive(reader,device)||msg.id!==packet.id||!['nowPlayingControl','nowPlayingStatusRequest'].includes(msg.kind))return
    if(packet.at>Date.now()+5000||Date.now()-packet.at>20000)return
    // Legacy pull remains untouched and can receive the same row later.
    // One exact envelope ID can start only one operation in the current pairing.
    for(const [id,at] of mediaSeen)if(Date.now()-at>30000)mediaSeen.delete(id)
    if(mediaSeen.has(msg.id))return
    if(msg.kind==='nowPlayingControl'){
      const now=Date.now()
      // Record before a physical action, even if the receiver crashes before
      // a reply. It is never safe to automatically replay an uncertain command.
      run('DELETE FROM media_control_receipts WHERE at<?',now-120000)
      const prior=get('SELECT max(seq) AS n FROM media_control_receipts WHERE device=?',device)?.n
      if(!run('INSERT OR IGNORE INTO media_control_receipts VALUES(?,?,?,?)',device,msg.id,packet.seq,now).changes)return
      if(Number.isSafeInteger(prior))lastMediaMutationSeq=Math.max(lastMediaMutationSeq,prior)
    }
    mediaSeen.set(msg.id,Date.now())
    return nowPlayingRequest(msg,packet,device,directPush)
  }
  function mediaReply(reader,device,item,trace,traceStart){
    const began=performance.now()
    if(trace&&mediaActive(reader,device)){trace.replyPending=true;trace.totalMs=Math.round(began-traceStart);if(!lastMediaTiming||trace.receivedAt>=lastMediaTiming.receivedAt)lastMediaTiming={...trace}}
    void(async()=>{
      if(!mediaActive(reader,device))return
      const env=await reader.seal(item),sealed=performance.now()
      if(trace)trace.sealMs=Math.round(sealed-began)
      if(mediaActive(reader,device)){
        await api('live',{...env,mediaLane:true},AbortSignal.timeout(7000))
        if(trace)trace.relayAckMs=Math.round(performance.now()-sealed)
      }
    })().catch(()=>{if(trace)trace.replyFailed=true}).finally(()=>{
      if(trace&&mediaActive(reader,device)){
        trace.replyPending=false;trace.replyMs=Math.round(performance.now()-began);trace.totalMs=Math.round(performance.now()-traceStart)
        if(!lastMediaTiming||trace.receivedAt>=lastMediaTiming.receivedAt)lastMediaTiming={...trace}
      }
    })
  }
  async function sampleSpotify(action,value,device,reader){
    const {rainNowPlaying}=await import('../control/rain-now-playing.mjs')
    const state=await rainNowPlaying(action,value,{stream:rainStream})
    const sampleAt=Date.now(),snapshot={device,state,sampleAt}
    if(registered&&!rotating&&reader===keys&&peer?.code===device)rainSnapshot=snapshot
    return snapshot
  }
  function warmSpotify(){
    if(process.platform!=='win32'||!registered||rotating||stopped||!keys||!peer||spotifyBusy||rainWarm)return
    const reader=keys,device=peer.code
    rainWarm=(async()=>{
      const snapshot=await sampleSpotify('status',undefined,device,reader)
      if(!registered||rotating||reader!==keys||peer?.code!==device||spotifyBusy)return
      const signature=JSON.stringify({...snapshot.state,position:0})
      if(lastSpotifyDevice===device&&signature===lastSpotifySignature&&Date.now()-lastSpotifyPush<8000)return
      const env=await reader.seal({kind:'nowPlayingState',body:'Media on Rain',snapshot:true,state:snapshot.state,sampleAt:snapshot.sampleAt})
      if(mediaActive(reader,device))await api('live',{...env,mediaLane:true},AbortSignal.timeout(2500))
      if(registered&&!rotating&&reader===keys&&peer?.code===device){lastSpotifyDevice=device;lastSpotifySignature=signature;lastSpotifyPush=Date.now()}
    })().catch(()=>{}).finally(()=>{rainWarm=null})
  }
  const warmRain=setInterval(warmSpotify,1500);warmRain.unref?.()
  async function nowPlayingRequest(msg,packet,device,directPush=false){
    if(process.platform!=='win32'||!registered||rotating||!keys||peer?.code!==device)return
    const action=msg.kind==='nowPlayingControl'?msg.action:'status',reader=keys
    const trace=['play','pause'].includes(action)?{action,receivedAt:Date.now(),directPush,realtime:realtime.ready(),relayAgeEstimateMs:Number.isSafeInteger(packet.at)?Date.now()-packet.at:null}:null,traceStart=performance.now()
    let rainStart
    if(spotifyBusy&&action!=='status'){const until=Date.now()+6000;while(spotifyBusy&&Date.now()<until)await pause(15)}
    if(!registered||rotating||keys!==reader||peer?.code!==device)return
    if(!Number.isSafeInteger(packet.at)||packet.at>Date.now()+5000||Date.now()-packet.at>20000){if(trace){trace.failed=true;trace.reason='stale';trace.totalMs=Math.round(performance.now()-traceStart);lastMediaTiming=trace}return}
    if(spotifyBusy){
      if(action==='status'&&rainSnapshot?.device===device&&Date.now()-rainSnapshot.sampleAt<3000){
        mediaReply(reader,device,{kind:'nowPlayingState',body:'Media on Rain',reply:msg.id,state:rainSnapshot.state,sampleAt:rainSnapshot.sampleAt},trace,traceStart)
      }else{
        if(trace){trace.failed=true;trace.reason='busy';trace.lockWaitMs=Math.round(performance.now()-traceStart)}
        mediaReply(reader,device,{kind:'nowPlayingState',body:'Media on Rain',reply:msg.id,failed:true,reason:'busy'},trace,traceStart)
      }
      return
    }
    // A newer committed control cannot be followed by an old delayed control.
    // Existing Companion serializes mutating requests; late obsolete packets
    // are refused rather than applied again after a newer user intent.
    if(action!=='status'&&packet.seq<=lastMediaMutationSeq){
      if(trace){trace.failed=true;trace.reason='stale'}
      mediaReply(reader,device,{kind:'nowPlayingState',body:'Media on Rain',reply:msg.id,failed:true,reason:'stale'},trace,traceStart);return
    }
    if(action!=='status')lastMediaMutationSeq=packet.seq
    spotifyBusy=true
    if(trace)trace.lockWaitMs=Math.round(performance.now()-traceStart)
    try{
      let snapshot,failed=false
      try{
        rainStart=performance.now()
        if(action==='status'&&rainSnapshot?.device===device&&Date.now()-rainSnapshot.sampleAt<2000)snapshot=rainSnapshot
        else snapshot=await sampleSpotify(action,msg.value,device,reader)
      }catch{failed=true}
      if(trace){trace.rainMs=Math.round(performance.now()-rainStart);trace.failed=failed}
      if(mediaActive(reader,device))mediaReply(reader,device,{kind:'nowPlayingState',body:'Media on Rain',reply:msg.id,state:snapshot?.state,sampleAt:snapshot?.sampleAt,failed},trace,traceStart)
    }finally{spotifyBusy=false}
  }
  const archiveRetainEnabled=false // Enable only after deployed phone retrieval is verified.
  let archiving=false
  async function archivePending(){
    if(archiving||!registered||rotating||!keys||!peer)return
    const device=peer.code,reader=keys
    const entry=get('SELECT * FROM recording_archive_pending WHERE device=? AND next<=? ORDER BY next LIMIT 1',device,Date.now())
    if(!entry)return
    archiving=true
    try{
      const stored=get('SELECT box FROM received WHERE device=? AND id=?',device,entry.message)
      if(!stored)throw Error('Message not yet stored')
      const msg=await reader.open(JSON.parse(stored.box))
      if(!registered||peer?.code!==device||keys!==reader||msg.kind||msg.author!=='you')return
      await recordings.retain(msg)
      // Obtain an idempotent receipt only when the live host enables archival cleanup.
      if(archiveRetainEnabled)for(const ref of msg.dictations||[]){
        if(!registered||rotating||peer?.code!==device||keys!==reader)throw Error('Pairing changed')
        const result=await recordings.encryptedOriginal(device,msg.id,ref.id)
        await httpApi('archive-retained',{id:msg.id,clip:ref.id,hash:result.hash},AbortSignal.timeout(5000))
      }
      if(registered&&peer?.code===device&&keys===reader)run('DELETE FROM recording_archive_pending WHERE device=? AND message=?',device,entry.message)
    }catch{run('UPDATE recording_archive_pending SET attempts=attempts+1,next=? WHERE device=? AND message=?',Date.now()+Math.min(60000,2000*2**Math.min(entry.attempts,5)),device,entry.message)}
    finally{archiving=false}
  }
  const durable=durableReceive({save,commit:(row,scope)=>run('UPDATE pairing SET cursor=max(cursor,?) WHERE id=1 AND code=?',row.seq,scope.device),active:scope=>registered&&!rotating&&!stopped&&peer?.code===scope.device&&keys===scope.reader})
  async function loop(){
    if(working||!registered)return
    working=true
    let backoff=1300,nextPortraitCheck=0
    while(registered&&!stopped){
      try{
        if(rotating){await pause(250);continue};realtime.start()
        const durableFailure=durable.takeError();if(durableFailure)throw durableFailure
        // Receive the existing ordered live batch even while independent
        // outgoing attachment/upload/PUSH delivery is awaiting network.
        // drain() already owns its single activeSend; no extra sends.
        void drain()
        const cursor=saved()?.cursor||0
        const startDevice=peer.code
        worker=new AbortController()
        const socketVersion=realtime.version();const batch=await api('messages',{after:cursor,wait:realtime.ready()?0:18,liveAfter,ackLive,quick:Date.now()<quickUntil,appApprovals:true,peerDesk:!!servePeer},worker.signal)
        if(rotating||peer?.code!==startDevice)continue
        lastRelayAt=Date.now()
        if(servePeer)for(const call of batch.calls||[]){
          const connected=()=>registered&&!stopped&&!rotating&&peer?.code===startDevice
          void servePeer(call,{desk,device:startDevice,connected,history:recent,activity,
            send:args=>api('board-peer-answer',args,AbortSignal.timeout(6500))}).catch(()=>{})
        }
        for(const entry of batch.approvals||[]){
          if(signaledApprovals.has(entry.id)||entry.expires<Date.now())continue
          signaledApprovals.add(entry.id)
          if(signaledApprovals.size>100)signaledApprovals.delete(signaledApprovals.values().next().value)
          void notify(null,entry)
        }
        if(confirmedDevice!==startDevice){
          confirmedDevice=startDevice
          connectedReceiver?.(startDevice)
        }
        ackLive=false
        for(const packet of batch.streams||[]){
          if(packet.device!==peer.code||packet.from!=='phone')continue
          try{
            const packetReader=keys,msg=await packetReader.open(packet)
            if(msg.kind==='nowPlayingControl'||msg.kind==='nowPlayingStatusRequest')void receiveMediaPacket(packet,msg,packetReader).catch(()=>{})
            if(msg.kind==='jarvisControl'||msg.kind==='jarvisStatusRequest'){
              const channel=keys,active=()=>nativeWake&&registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice
              if(active()){
                let failed=false
                if(msg.kind==='jarvisControl'){
                  try{
                    if(typeof msg.enabled!=='boolean'||!Number.isSafeInteger(packet.at)||packet.at>Date.now()+5000||Date.now()-packet.at>30000)throw Error('Expired Jarvis control')
                    setPreference(root,msg.enabled,startDevice)
                    if(!msg.enabled){wake.stop();wakePref=null;recordStatus(root,'off')}
                    else{wakeRetry=0;void watchWake().catch(()=>{})}
                  }catch{failed=true}
                }
                const pref=preference(root),enabled=!!(pref&&(!pref.device||pref.device===startDevice))
                const phase=!enabled?'off':speechParked||hibernateBlocked()?'hibernating':!wakeReady()?'waiting':Date.now()<wakeRetry?'error':wake.phase()==='off'?'starting':wake.phase()
                const answer=await channel.seal({kind:'jarvisState',body:'Jarvis',reply:msg.id,enabled,phase,failed})
                if(active())await api('live',answer,AbortSignal.timeout(7000))
              }
            }
            if(msg.kind==='voiceRequest')void sendVoices(msg).catch(()=>{})
            if(msg.kind==='publicToolRequest'){
              const channel=keys,connected=()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice
              void directPublicTools({msg,packet,device:startDevice,connected,deliver:async value=>{
                if(connected())await api('live',await channel.seal(value),AbortSignal.timeout(8000))
              },deliverImage:async (value,id)=>{
                const {default:sharp}=await import('sharp')
                const {data,info}=await sharp(value.data,{limitInputPixels:65000000}).resize(1536,1536,{fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer({resolveWithObject:true})
                if(data.length>3100000||!connected())throw Error('Image delivery unavailable.')
                await send({author:'system',agentLabel:'API image',body:'Generated image',photo:{width:info.width,height:info.height,count:1,captioned:true}},'direct-public-image.'+id,startDevice,data)
              },loadMedia:async selection=>{
                const item=get('SELECT box,device FROM received WHERE id=? AND device=?',selection.message,startDevice)
                const original=item&&await channel.open(JSON.parse(item.box))
                if(!connected()||original?.author!=='you'||original.kind)throw Error('Select your own attachment from the active pairing.')
                if(selection.kind==='dictation'){const clip=await recordings.read(original,selection.index);return {mime:'audio/wav',data:clip.data}}
                if(!original.photo)throw Error('No image selected.')
                const count=original.photo.count??1
                const images=unpackPhotos(await attachment(selection.message,count>1?'album':'photo',channel),count)
                if(!images[selection.index])throw Error('Unknown image.')
                return {mime:'image/jpeg',data:Buffer.from(images[selection.index]).toString('base64')}
              }}).catch(()=>{})
            }
            if(msg.kind==='agentRequest')void sendProfiles(msg).catch(()=>{})
            if(msg.kind==='agentPublicRequest')void receivePublicActivity(packet,msg,packetReader).catch(()=>{})
            if(msg.kind==='agentStopRequest'&&typeof msg.stopToken==='string')void receiveAgentStop(packet,msg,packetReader).catch(()=>{})
            if(msg.kind==='rateReply'&&typeof msg.ref==='string'){
              const row=get("SELECT box FROM received WHERE id=? AND device=?",msg.ref,startDevice)
              const reader=keys
              if(row&&JSON.parse(row.box).from==='pc'){
                void reader.open(JSON.parse(row.box)).then(async m=>{
                  const sent=await meters.response(m,startDevice,true)
                  if(!sent?.stored&&reader===keys&&peer?.code===startDevice){
                    const notice=await reader.seal({kind:'ratingResult',body:'A rating isn’t available for that message.'})
                    if(reader===keys)await api('live',notice)
                  }
                }).catch(()=>{})
              }
            }
            if(msg.kind==='receiptSync'&&receipts&&Date.now()-lastReceipts>1500){
              lastReceipts=Date.now()
              const channel=keys,connected=()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice
              void Promise.resolve(receipts(startDevice)).then(async events=>{
                if(!events?.length||!connected())return
                for(let at=0;at<events.length&&connected();at+=128){
                  const env=await channel.seal({kind:'receiptBatch',reply:msg.id,body:'Delivery history',events:events.slice(at,at+128)})
                  if(connected())await api('live',env,AbortSignal.timeout(7000))
                }
              }).catch(()=>{})
            }
            if(msg.kind==='recallRequest'&&memory){
              const session=keys
              const deliver=env=>registered&&!rotating&&!stopped&&session===keys&&peer.code===startDevice&&api('live',env,AbortSignal.timeout(8000))
              void memory.respond(msg,deliver).catch(async()=>{
                await deliver(await session.seal({kind:'recall',reply:msg.id,body:'Search temporarily unavailable.',failed:true}))
              }).catch(()=>{})
            }
            if(msg.kind==='reader101Request'){
              const channel=keys,connected=()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice
              void import('../control/reader101.mjs').then(({send101})=>send101({message:msg,keys:channel,connected,
                send:env=>api('live',env,AbortSignal.timeout(8000))
              })).catch(()=>{})
            }
            if(msg.kind==='workspaceRequest'&&board){
              const channel=keys,connected=()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice
              void import('../control/board.mjs').then(({sendBoard})=>sendBoard({message:msg,keys:channel,connected,
                load:command=>board(startDevice,command),send:env=>api('live',env,AbortSignal.timeout(8000))
              })).catch(()=>{})
            }
            if(msg.kind==='settingsHealthRequest'&&Date.now()-lastSettings>=2000){
              lastSettings=Date.now()
              const channel=keys
              void sendSettingsReport({id:msg.id,read:()=>readSettings({device:startDevice,realtime:realtime.ready()}),keys:channel,
                connected:()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice,
                send:env=>api('live',env,AbortSignal.timeout(8000))
              }).catch(()=>{})
            }
            if(msg.kind==='pcUsageRequest'&&Date.now()-lastUsage>=1500){
              lastUsage=Date.now()
              const channel=keys
              void sendResourceReport({id:msg.id,read:readUsage,keys:channel,
                connected:()=>registered&&!stopped&&!rotating&&channel===keys&&peer?.code===startDevice,
                send:env=>api('live',env,AbortSignal.timeout(8000))
              }).catch(()=>{})
            }

            if(msg.kind==='micFrames'){
              const wait=frameSummary(msg.wait),expand=frameSummary(msg.expand)
              if(wait&&expand)micFrames={at:Date.now(),worker:msg.worker===true,release:String(msg.release).slice(0,24),wait,expand}
            }
            if(msg.kind==='photoVisible'&&typeof msg.reply==='string'&&get('SELECT id FROM outgoing WHERE id=? AND device=?',msg.reply,peer.code))
              photoVisible={id:msg.reply,at:Date.now(),release:String(msg.release).slice(0,24)}
            if(msg.kind==='recordingReady'&&typeof msg.reply==='string'&&/^[0-9a-f-]{36}$/.test(msg.reply)){
              run('UPDATE recording_archive_pending SET next=0 WHERE device=? AND message=?',startDevice,msg.reply)
              void archivePending()
            }
            if(msg.kind==='mic')await receiveMicPacket(packet,msg,packetReader)
          }catch{}
          liveAfter=Math.max(liveAfter,packet.seq);ackLive=true
        }
        if(Date.now()>=nextPortraitCheck){nextPortraitCheck=Date.now()+20000;void profiles.tick().catch(()=>{})}
        lastSeen=batch.readThrough||0
        if(batch.pushTest)await notify()
        // Persisted cursor only advances as each ordinary durable message finishes
        // its existing authorization/receive path. A busy batch is not requeued.
        durable.offer(batch.items,{device:startDevice,reader:keys})
        if(!durable.busy())void archivePending()
        lastError='';backoff=1300
        if(durable.busy()){if(realtime.ready())await realtime.wait(socketVersion,250);else await pause(100)}
        else if(!batch.more){if(realtime.ready())await realtime.wait(socketVersion,Date.now()<quickUntil?250:20000);else await pause(Date.now()<quickUntil?35:400)}
      }catch(e){
        if(stopped)break
        if(rotating||worker?.signal?.aborted)continue
        if([401,409].includes(e.status)){
          const st=await state().catch(()=>null)
          if(st&&!matches(st)){
            const moved=get('SELECT * FROM replacing WHERE id=1')
            if(moved&&matchesAfter(moved,st)){await finishMove(moved,st.archive);continue}
            if(await adoptCompanion(st))continue
            realtime.stop();if(isolatedSpeech)mic.close();registered=false;run('DELETE FROM pairing WHERE id=1');peer=null;keys=null;lastError='Device disconnected.';break
          }
        }
        lastError='Reconnecting to the message relay.'
        await pause(backoff);backoff=Math.min(backoff*2,45000)
      }
    }
    working=false
  }
  async function activate(p){
    if(peer?.code!==p.code){mediaSeen.clear();lastMediaMutationSeq=0;lastMediaTiming=null;realtime.stop();wake.stop();wakePref=null;lastRelayAt=0;photoVisible=null;micFrames=null;phoneViewport=null;rosterDelivery=null;profileSeen.clear();pendingProfiles=null;mic.clear();micIngress.clear();liveAfter=0;ackLive=false;quickUntil=0}
    keys=await channel(desk,p.pk,'pc',p.code);peer=p;registered=true;realtime.start()
    if(!speechParked&&!hibernateBlocked()){if(isolatedSpeech)mic.configure(p);else mic.warm()}
    run("UPDATE pairing SET state='active' WHERE id=1 AND code=?",p.code)
    if(started)void loop()
    // User-authorized archive duration backfill uses the same paired app identity
    // and authenticated local receipt, never a new API or external data path.
    if(enableRecall&&stateRoot===root){
      const pairedKeys=keys,device=p.code
      void recordings.backfillDurations({active:()=>!stopped&&!rotating&&registered&&keys===pairedKeys&&peer?.code===device,
        noteMetadata:async(s,message)=>{
          const row=get('SELECT envelope FROM outgoing WHERE device=? AND id=?',s.device,message)
          const msg=row&&await s.keys.open(JSON.parse(row.envelope))
          const n=msg?.id===message&&msg.note
          return n?{engine:n.engine,projectBytes:n.projectBytes,size:n.size,sha256:n.sha256}:null
        }}).catch(()=>{})
    }
  }
  // The owner explicitly requested duration indexing. Only already-restored,
  // authenticated pairing readers are used; no Dreaming, media or new route.
  let durationProjection,historyNoteBackfill
  function projectHistoryDurations(){
    if(!enableRecall||stateRoot!==root||!registered||!older.size||durationProjection)return
    const device=peer?.code,reader=keys,history=older
    const owns=()=>registered&&!rotating&&!stopped&&peer?.code===device&&keys===reader&&older===history
    durationProjection=(async()=>{
      await projectRestoredArchiveDurations(db,device,history,owns)
      if(owns()){const result=await recordings.backfillHistoricalNoteDurations({readers:history,active:owns,busy:()=>mic.inFlight()||durable.busy()});if(owns())historyNoteBackfill={...result,at:Date.now()}}
    })().catch(()=>{}).finally(()=>{durationProjection=null})
  }
  async function start(){
    if(started)return
    started=true
    memory?.start()
    if(nativeWake){wakeTimer=setInterval(()=>{void watchWake().catch(()=>{})},2500);wakeTimer.unref?.()}
    const p=saved()
    if(!p)return
    try{
      await boot()
      const moved=get('SELECT * FROM replacing WHERE id=1')
      const st=await state().catch(()=>null)
      if(moved&&st&&matchesAfter(moved,st))await finishMove(moved,st.archive)
      else if(st&&await adoptCompanion(st)){}
      else if(p.state==='active'||(st&&matchesAfter(p,st))){
        await activate(p)
        if(st&&matchesAfter(p,st)&&st.archive){
          older=await pastChannels(keys,st.archive)
          rememberAppearancePredecessor(p.code,older)
          projectHistoryDurations()
        }
      }
    }catch{lastError='Could not restore the paired device.'}
  }
  const matchesAfter=(p,s)=>s.paired&&s.pk===p.pk&&s.code===p.code
  // Only the predecessor from the existing authenticated pairing archive can
  // supply missing visual appearances. No new pairing or archive access is granted.
  function rememberAppearancePredecessor(device,history,previousCode){
    const code=previousCode??[...history.keys()].at(-1),reader=history.get(code)
    appearancePredecessor=code&&code!==device&&reader?{device,previous:{code,reader}}:null
  }
  async function adoptCompanion(st){
    if(!peer||!desk||!st?.paired||!st.archive||matches(st))return false
    try{
      const previous=peer,nextKeys=await channel(desk,st.pk,'pc',st.code)
      const packet=await nextKeys.open(JSON.parse(st.archive)),entries=JSON.parse(packet.body)
      const expected=encode(await agreement(desk,previous.pk))
      if(!Array.isArray(entries)||!entries.some(([code,value])=>code===previous.code&&value===expected))return false
      const history=await pastChannels(nextKeys,st.archive)
      older=history
      rememberAppearancePredecessor(st.code,history,previous.code)
      run("UPDATE pairing SET code=?,pk=?,state='active' WHERE id=1 AND code=?",st.code,st.pk,previous.code)
      await activate({code:st.code,pk:st.pk})
      projectHistoryDurations()
      return true
    }catch{return false}
  }
  async function finishMove(next,archive){
    const nextKeys=await channel(desk,next.pk,'pc',next.code)
    older=await pastChannels(nextKeys,archive)
    rememberAppearancePredecessor(next.code,older,peer?.code)
    run("INSERT OR REPLACE INTO pairing(id,code,pk,state,cursor) VALUES(1,?,?,'active',0)",next.code,next.pk)
    run('DELETE FROM replacing')
    lastSeen=0;lastError=''
    await activate({code:next.code,pk:next.pk})
    projectHistoryDurations()
  }
  async function replacePhone(ticket,claim,current){
    must(matches(current),'Verify the current connection before switching phones.')
    const next=await pending(transport,desk,claim.code)
    must(next.hash===claim.hash&&next.code!==peer.code,'Unexpected pairing claim.')
    rotating=true;if(isolatedSpeech)mic.close();worker?.abort()
    try{
      if(activeSend)await activeSend
      const prior=current.archive?JSON.parse((await keys.open(JSON.parse(current.archive))).body):[]
      const archiveList=new Map(prior)
      archiveList.set(peer.code,encode(await agreement(desk,peer.pk)))
      archiveList.delete(next.code)
      const nextKeys=await channel(desk,next.pk,'pc',next.code)
      const archive=await nextKeys.seal({body:JSON.stringify([...archiveList])},'backlog')
      must(ticket===invitation&&Date.now()<ticket.expires,'QR expired before transfer.')
      run('INSERT OR REPLACE INTO replacing VALUES(1,?,?)',next.code,next.pk)
      await api('replace',{...next,previous:peer.code,link:ticket.link,archive})
      await finishMove(next,JSON.stringify(archive))
    }finally{rotating=false;if(!speechParked&&!hibernateBlocked()&&isolatedSpeech&&registered&&peer)mic.configure(peer)}
  }
  async function pair(provided){
    await boot()
    const st=await state(),candidate=saved()
    if(st.paired){
      must(candidate&&matchesAfter(candidate,st),'Disconnect the existing device before pairing another.')
      must(candidate.code===String(provided).toUpperCase().replace(/[·\s-]/g,''),'A different phone is already paired.')
      await activate(candidate);return {paired:true,existing:true}
    }
    const p=await pending(transport,desk,provided)
    run("INSERT OR REPLACE INTO pairing(id,code,pk,state,cursor) VALUES(1,?,?,'confirming',0)",p.code,p.pk)
    await api('approve',p)
    must(matchesAfter(p,await state()),'Could not confirm the paired phone.')
    await activate(p)
    return {paired:true,existing:false}
  }
  async function scan(ticket){
    while(!stopped&&invitation===ticket&&Date.now()<ticket.expires){
      await pause(2300)
      if(stopped||invitation!==ticket)break
      try{
        const claim=await api('qr-state',{link:ticket.link})
        if(claim.status==='open')continue
        if(claim.status!=='claimed'){ticket.status=claim.status;return}
        const expected=await scanProof(ticket.secret,ticket.link,claim.code)
        const ok=typeof claim.proof==='string'&&Buffer.byteLength(claim.proof)===expected.length&&timingSafeEqual(Buffer.from(expected),Buffer.from(claim.proof))
        let status='invalid'
        if(ok&&invitation===ticket&&Date.now()<ticket.expires){
          const current=await state()
          if(current.paired&&current.code!==claim.code){
            await replacePhone(ticket,claim,current)
            status='paired'
          }
          else{
            await pair(claim.code)
            status='paired'
          }
        }
        await api('qr-finish',{link:ticket.link,code:claim.code,status})
        ticket.status=status;ticket.secret='';return
      }catch(e){if(e.status===410)break}
    }
    ticket.status='expired';ticket.secret=''
  }
  async function issue(){
    await boot()
    const link=random(16),secret=random(32)
    const r=await api('qr-start',{link})
    const png=await qr.toBuffer('TH1.'+link+'.'+secret,{width:456,margin:4,errorCorrectionLevel:'M'})
    invitation={link,secret,expires:r.expires,status:'open'}
    void scan(invitation)
    return {data:png.toString('base64'),expires:r.expires}
  }
  async function status(){
    await boot()
    const s=await state()
    if(!registered&&saved()&&matchesAfter(saved(),s))await activate(saved())
    return {url:home,recall:memory?.stats(),paired:matches(s),listening:working,photoVisible,micFrames,viewport:registered&&matches(s)?phoneViewport:undefined,rosterDelivery:registered&&matches(s)?rosterDelivery:undefined,speech:{...gpuState(),preferred:'pc',decoderComputer:phoneDecoder.computer,lastTranscription,lastJarvisTranscription,hibernating:speechParked,micInFlight:mic.inFlight(),durableBusy:durable.busy(),...(isolatedSpeech?{dedicatedSpeech:mic.status()}:{})},qr:invitation?.status,expires:invitation?.expires,needsReconciliation:!!s.paired&&!matches(s),
      notifications:!!s.push,lastPush:s.lastPush,lastOpenedSequence:lastSeen,queue:peer?get('SELECT count(*) AS n FROM outgoing WHERE device=? AND seq IS NULL',peer.code).n:0,issue:lastError||undefined,
      ...(historyNoteBackfill?{archiveDurationBackfill:historyNoteBackfill}:{}),...(defaultWebcast?{webcast:'enabled',webcastMusicGain,webcastSpeechGainDb}:{}),...(registered&&matches(s)&&lastMediaTiming?{mediaTiming:lastMediaTiming}:{})}
  }
  let readCache
  async function dreamHistory(device,until){
    const reader=keys
    const owns=d=>registered&&!rotating&&!stopped&&d===peer?.code&&keys===reader
    if(!owns(device))throw Error('Pairing changed.')
    const cutoff=until??get('SELECT coalesce(max(rowid),0) AS last FROM received').last
    if(readCache?.reader===reader&&readCache.cutoff===cutoff&&readCache.older===older)return readCache.library
    const library=await conversationSnapshot(db,device,reader,older,owns,cutoff)
    if(!owns(device))throw Error('Pairing changed.')
    readCache={reader,cutoff,library,older}
    return library
  }
  // Called only from the receiver's authenticated owner hibernate
  // coordinator. Keep pairing, management, archives and timers intact.
  async function stopPiForHibernate(){
    const device=peer?.code
    if(!registered||rotating||stopped||!device)return {state:'unavailable'}
    const rows=await piAgents.rows(),requested=[]
    if(!registered||rotating||stopped||peer?.code!==device)return {state:'unavailable'}
    for(const row of rows)if(row.busy&&row.stopToken&&row.key.startsWith('pi/')&&piAgents.stopNamed(row.key,'stop',device,row.stopToken))requested.push(row.key)
    const busy=(await piAgents.rows()).filter(row=>row.busy).length
    return {state:busy?'pending':'ready',requested:requested.length,busy:!!busy,busyCount:busy}
  }
  async function parkSpeechModels(){
    if(mic.inFlight()||durable.busy()||isolatedSpeech&&mic.status().jarvisInFlight||!['ready','off','error'].includes(wake.phase()))return {state:'busy'}
    speechParked=true;wakePref=null;recordStatus(root,'hibernating');micIngress.clear()
    const wakeState=await wake.park()
    legacyMic.clear()
    const speech=isolatedSpeech?await mic.park():phoneDecoder.service.park?await phoneDecoder.service.park():{state:'unavailable'}
    const parent=phoneDecoder.service===nemotron&&!isolatedSpeech?speech:await nemotron.park()
    // A closed TLS connection does not prove the Mac model unloaded.
    const decoder=phoneDecoder.computer==='macold'&&speech.state==='unloaded'?{state:'transport-parked'}:speech
    const state=[wakeState,decoder,parent].every(r=>['unloaded','transport-parked'].includes(r.state))?'unloaded':'pending'
    return {state,wake:wakeState,decoder,parent}
  }
  async function resumeSpeechModels(mode){
    if(mode?.enabled!==false)return {state:'pending'}
    speechParked=false
    if(!registered||rotating||stopped||!peer)return {state:'pending'}
    let speech
    try{
      if(isolatedSpeech){mic.configure(peer);speech=await mic.resume()}else speech=phoneDecoder.service.resume?await phoneDecoder.service.resume():{state:'unavailable'}
      // Parent fallback engine stays lazy, but is no longer gated.
      if(isolatedSpeech||phoneDecoder.service!==nemotron)nemotron.unpark?.()
    }catch{speech={state:'pending'}}
    wakeRetry=0;await watchWake().catch(()=>{})
    const wanted=!!preference(root),wakeState=!wanted?'off':hibernateBlocked()?'pending-admission':wake.phase()
    return {state:speech.state==='ready'?'ready':'pending',decoder:speech,wake:wakeState}
  }
  return {stopPiForOperator,stopPiForHibernate,parkSpeechModels,resumeSpeechModels,recall:memory,dreamHistory,dreams,outgoingReceipt:dreams.receipt,start,send,recent,conversationBoundary,conversationPage,conversationMemory,saveConversationMemory,pair,status,activity,directPersonalSpeech,editProfile:profiles.edit,measure:meters.measure,setReceiver:(fn,ready,chosen)=>{receive=fn;connectedReceiver=ready;voiceReady=chosen},connected:()=>registered,
    setAutomationWake:fn=>{automationWake=fn},
    automationApi:(name,body)=>{must(registered&&!rotating&&!stopped&&peer?.code&&keys,'Pairing unavailable.');return api(name,body,AbortSignal.timeout(8000))},
    automationOpen:envelope=>{must(registered&&!rotating&&!stopped&&peer?.code&&keys,'Pairing unavailable.');return keys.open(envelope)},
    automationSeal:payload=>{must(registered&&!rotating&&!stopped&&peer?.code&&keys,'Pairing unavailable.');return keys.seal({kind:'automation-definition',body:JSON.stringify(payload)})},
    currentDevice:()=>registered&&!rotating?peer?.code:undefined,
    agentAliases:device=>profiles.aliases(device),agentProfileCatalog:(rows,key)=>profiles.catalog(rows,key),
    piAgent:key=>piAgents.profile(key),piRows:()=>piAgents.rows(),wrapUpPi:id=>piAgents.wrapUp(id),runPi:id=>hibernateBlocked()?Promise.reject(Error('Turtle Hares is hibernating.')):piAgents.run(id),dispatchPi:(...args)=>hibernateBlocked()?Promise.reject(Error('Turtle Hares is hibernating.')):piAgents.dispatch(...args),startPiAutomation:(...args)=>hibernateBlocked()?Promise.reject(Error('Turtle Hares is hibernating.')):piAgents.startAutomation(...args),piAutomationActive:(...args)=>piAgents.automationActive(...args),
    recoverPi:(...args)=>hibernateBlocked()?Promise.reject(Error('Turtle Hares is hibernating.')):piAgents.recover(...args),
    piDiagnostic:(id,device)=>piAgents.diagnostic(id,device),
    owns:device=>!!(device&&registered&&!rotating&&peer?.code===device),
    stop(){stopped=true;clearInterval(blobTimer);clearInterval(warmRain);rainStream.close();realtime.stop();clearInterval(wakeTimer);wake.stop();const closing=piAgents.stop();memory?.stop();mic.clear();mic.close();void parkSpeech();worker?.abort();return closing},async run(op,args){
      if(op==='phone_status')return status()

      if(op==='phone_voice_profile'){
        const bound=args?.message&&recordings.picked(args.message)
        const p=recordings.info(bound||args?.profile)
        return {selected:!!p,at:p?.at,name:p?.name,clip:p?.clip,bound:!!bound,profiles:recordings.list()}
      }
      if(op==='phone_create_voice'){
        const device=peer?.code,session=keys
        const active=()=>!!(device&&registered&&!rotating&&!stopped&&peer?.code===device&&session===keys&&args.active?.())
        must(active(),'Use an active voice request on the paired phone.')
        const delivered=async id=>{
          const record=get('SELECT box,seq FROM received WHERE device=? AND id=?',device,id)
          must(record,'Message unavailable on the paired phone.')
          const m=await session.open(JSON.parse(record.box))
          must(active()&&m.id===id,'The paired message changed.')
          return {...m,seq:record.seq}
        }
        const request=await delivered(args.request)
        must(request.author==='you'&&!request.kind&&request.body===args.query,'Use the original owner instruction.')
        const normal=v=>String(v||'').trim().replace(/\s+/g,' ').toLowerCase()
        const instruction=normal(request.body),label=normal(args.name)
        const named=label&&(' '+instruction.replace(/[“”"‘’'.,!?():]+/g,' ').replace(/\s+/g,' ')+' ').includes(' '+label+' ')
        must(named&&/\b(voice|profile|sample|recording|dictation)\b/.test(instruction)&&
          /\b(save|create|make|enroll|add|turn|name|call|use|set|store|keep|capture)\b/.test(instruction)&&
          !/\b(don't|don’t|do not|never|stop|avoid)\s+(?:actually\s+)?(?:save|create|make|enroll|add|turn|use|set|store|keep|capture)\b/.test(instruction),
          'The owner must ask to save a specific named voice.')
        if(args.makeDefault)must(/\bdefault\b/.test(instruction)&&!/\b(?:keep|leave|preserve|don.t|do not|without|never|not)\b.{0,45}\bdefault\b/.test(instruction),
          'Changing the default needs an explicit request.')
        if(args.select)must(/\b(use|apply|select|speak|read|narrate|say|this note|that note)\b/.test(instruction),'Choose a voice for the note only when requested.')
        const m=await delivered(args.source)
        must(m.author==='you'&&!m.kind&&m.dictations?.length&&m.seq<=request.seq,'Choose an original owner dictation.')
        if(request.id!==m.id&&!instruction.includes(m.id)){
          let chosen
          if(request.reply){
            const anchor=await delivered(request.reply)
            chosen=anchor.author==='you'?anchor.id:anchor.note&&anchor.reply
          }else if(/\b(that|previous|last|above|earlier|original|just sent|just dictated|prior)\b/.test(instruction)){
            const prior=await recent(40,request.id)
            chosen=prior.findLast(p=>p.author==='you'&&!p.kind&&p.dictations?.length)?.id
          }
          must(chosen===m.id,'The recording must match the message the owner identified.')
        }else if(request.id===m.id){
          must(!request.reply&&/\b(this|here|current)\b/.test(instruction)&&!/\b(previous|last|earlier|prior)\b/.test(instruction),'Choose the requested original recording.')
        }
        must(active(),'The voice request closed.')
        const saved=await recordings.enroll(m,{...args,active})
        return {clip:saved.clip,name:saved.name,seconds:saved.seconds,bound:saved.bound,preferred:!!saved.preferred,replay:!!saved.replay}
      }
      if(op==='phone_talk_render'){
        const device=peer?.code,reader=keys
        const active=()=>!!(device&&registered&&!rotating&&!stopped&&peer?.code===device&&reader===keys&&args.active?.())
        must(active(),'Use an active paired speech request.')
        const received=get('SELECT box FROM received WHERE device=? AND id=?',device,args.request)
        const sent=get('SELECT envelope FROM outgoing WHERE device=? AND id=? AND seq IS NOT NULL',device,args.request)
        const request=received?await reader.open(JSON.parse(received.box)):sent?await reader.open(JSON.parse(sent.envelope)):null
        must(request?.author==='you'&&(!sent||received||request.origin==='pc-voice')&&active(),'Use the current owner request.')
        must(typeof args.text==='string'&&args.text.trim()&&args.text.length<=220&&!/[\u0000-\u001f\u007f]/.test(args.text),'Use bounded plain text.')
        const parts=[{text:args.text,pauseMs:0}]
        let result,expectedProfile
        if(args.voice==='owner'){
          must(/\b(?:my (?:own )?voice|voice clone|my voice model|cyrus(?:’s|'s)? (?:own )?voice)\b/i.test(request.body||''),'The original owner must explicitly request their own voice.')
          const bound=recordings.picked(args.request),profile=recordings.info(bound||args.profile)
          must(profile?.person==='Cyrus'&&(!bound||!args.profile||recordings.info(args.profile)?.clip===bound),'Select an existing authorized Cyrus voice in Settings → My voices.')
          expectedProfile=profile.clip
          result=await renderPersonal({id:args.id,job:args.job,device,parts},profile)
          must(active()&&recordings.info(profile.clip)?.clip===profile.clip,'The selected voice or pairing changed.')
          if(result.status==='answered')must(result.audio&&result.clip?.voice==='owner'&&result.clip.profileId===profile.clip,'The voice provider returned no verified speech for the selected owner profile.')
        }else throw Error('Stock Talk voices are rendered locally on Rain.')
        must(active(),'The request closed before speech delivery.')
        if(result.status!=='answered')return {id:args.id,status:result.status}
        must(expectedProfile&&result.audio&&result.clip?.voice==='owner'&&result.clip.profileId===expectedProfile,'The voice provider returned no verified speech for the selected owner profile.')
        return {status:result.status,audio:result.audio,collected:result.collected}
      }
      if(op==='phone_timer_audio'){
        const device=peer?.code,reader=keys
        const active=()=>!!(device&&registered&&!rotating&&!stopped&&peer?.code===device&&reader===keys&&args.active?.())
        must(active(),'Use an active paired timer request.')
        const received=get('SELECT box FROM received WHERE device=? AND id=?',device,args.request)
        const sent=get('SELECT envelope FROM outgoing WHERE device=? AND id=? AND seq IS NOT NULL',device,args.request)
        const request=received?await reader.open(JSON.parse(received.box)):sent?await reader.open(JSON.parse(sent.envelope)):null
        must(request?.author==='you'&&(!sent||received||request.origin==='pc-voice')&&active(),'Use the current owner request.')
        if(args.kind==='dictation'){
          must(args.message===request.id||args.message===request.reply,'Attach or quote the original owner recording.')
          const row=get('SELECT box FROM received WHERE id=? AND device=?',args.message,device)
          must(row,'Recording unavailable on this pairing.')
          const m=await reader.open(JSON.parse(row.box))
          const clip=await recordings.read(m,args.index)
          must(active()&&typeof clip.data==='string'&&clip.data.length<=8_000_000,'Recording unavailable or too long.')
          return {bytes:Buffer.from(clip.data,'base64')}
        }
        must(args.kind==='note'&&(args.index??0)===0,'Use a delivered standalone speech note.')
        const source=get("SELECT o.envelope,r.hash FROM outgoing o JOIN recording_files r ON r.device=o.device AND r.message=o.id AND r.clip=o.id AND r.kind='note' WHERE o.device=? AND o.id=? AND o.seq IS NOT NULL",device,args.message)
        must(source,'The selected voice note has no delivered PC archive.')
        const m=await reader.open(JSON.parse(source.envelope)),note=m.note
        must((request.reply===m.id||m.reply===request.id)&&note&&note.engine!=='THVN'&&!note.music&&!note.projectBytes&&
          Number.isSafeInteger(note.size)&&note.size>0&&note.size<=6_000_000&&active(),'Use the voice note quoted by Cyrus or delivered on this request.')
        const box=await recordings.load('note',source.hash)
        const audio=Buffer.from(await reader.photoOpen(box,m.id,'pc','note'))
        must(active()&&audio.length===note.size&&digest(audio)===note.sha256,'Archived speech does not match its receipt.')
        return {bytes:audio}
      }
      if(op==='phone_dictation'){
        const row=get('SELECT box FROM received WHERE id=? AND device=?',args.message,peer?.code)
        must(row&&registered,'Unknown message on this pairing.')
        return recordings.read(await keys.open(JSON.parse(row.box)),args.index)
      }
      if(op==='phone_meter_status')return meters.status()
      if(op==='phone_recaption_animated'){
        const device=peer?.code,channel=keys
        must(device&&registered&&!rotating&&args.active?.(),'The request is no longer active.')
        const request=get('SELECT seq,box FROM received WHERE device=? AND id=?',device,args.reply)
        must(request,'The paired caption request has no receipt on this device.')
        const quoted=await channel.open(JSON.parse(request.box))
        must(quoted.author==='you'&&quoted.reply&&quoted.reply===args.archivedNote,'The paired request must quote this voice note.')
        const source=get("SELECT o.envelope,r.hash FROM outgoing o JOIN recording_files r ON r.device=o.device AND r.message=o.id AND r.clip=o.id AND r.kind='note' WHERE o.device=? AND o.id=? AND o.seq<?",device,quoted.reply,request.seq)
        must(source,'The quoted voice note has no delivered archive on this device.')
        const original=await channel.open(JSON.parse(source.envelope))
        const note=original.note
        must(note?.engine==='THVN'&&Number.isSafeInteger(note.projectBytes)&&note.projectBytes>12&&note.projectBytes<note.size,'The quoted delivery is not an archived animated note.')
        must(!args.ownerWithoutMusic||!note.music,'A caption-only correction preserves the original soundtrack.')
        const box=await recordings.load('note',source.hash)
        const archived=Buffer.from(await channel.photoOpen(box,quoted.reply,'pc','note'))
        must(archived.length===note.size&&digest(archived)===note.sha256,'Archived voice note does not match its receipt.')
        const archivedMovie=archived.subarray(note.projectBytes)
        must(archivedMovie.subarray(4,8).toString()==='ftyp','The archived voice note has no original MP4.')
        const {prepareRecaption}=await import('../voice-notes/agent.mjs')
        const project=await prepareRecaption(archived.subarray(0,note.projectBytes),args.notePath)
        const key='recaption.'+args.job
        const tag=digest(JSON.stringify([args.job,args.reply,quoted.reply,digest(project)]))
        const prior=get('SELECT * FROM outgoing WHERE k=?',device+':'+key)
        if(prior){
          const previous=await channel.open(JSON.parse(prior.envelope))
          must(previous.note?.tag===tag,'This paired request already has a different caption correction.')
          return {...receipt(prior),note:previous.note}
        }
        const {voiceAttachment}=await import('../voice-notes/export.mjs')
        const {attachment,projectBytes}=await voiceAttachment(project,{archivedMovie})
        must(channel===keys&&args.active?.(),'The assignment closed before the caption correction was delivered.')
        const corrected={...note,projectBytes,size:attachment.length,sha256:digest(attachment),tag}
        const delivered=await send({note:corrected,body:original.body,reply:args.reply,author:args.model||original.author,ongoing:true},key,device,attachment)
        return {...delivered,note:corrected}
      }
      if(op==='phone_layer_owner_part'){
        const device=peer?.code
        const profile=recordings.list('Cyrus').slice(0,10).find(p=>p.clip===args.profile)
        const active=()=>device===peer?.code&&registered&&!rotating&&args.active?.()&&recordings.info(profile.clip)?.clip===profile.clip
        must(profile,'Use an available saved Cyrus voice for this mix.')
        must(typeof args.part?.text==='string'&&args.part.text.trim()&&args.part.text.length<=360,'Use one short spoken part.')
        for(;;){
          args.signal?.throwIfAborted()
          must(active(),'The voice assignment or selected profile changed.')
          try{
            const result=await renderPersonal({id:args.id,job:args.job,device,parts:[{text:args.part.text,pauseMs:0}],waitSeconds:600},profile)
            must(active(),'The voice assignment or selected profile changed.')
            must(result?.status==='answered'&&result.audio&&result.clip?.voice==='owner'&&result.clip.profileId===profile.clip,
              'Macold did not finish the selected owner-voice take.')
            await result.collected?.().catch(()=>{})
            return {profile:{id:profile.clip,name:profile.name},audio:Buffer.from(result.audio).toString('base64')}
          }catch(error){
            if(error.message!=='The worker is busy. No extra turn was queued.')throw error
            await pause(2500,undefined,{signal:args.signal})
          }
        }
      }
      if(op==='phone_send_animated'){
        const device=peer?.code
        must(device&&registered&&!rotating&&args.active?.(),'The request is no longer active.')
        const key='animated.'+args.id
        const prior=get('SELECT * FROM outgoing WHERE k=?',device+':'+key)
        const bound=args.boundVoice||recordings.picked(args.reply)
        const preset=bound||args.profile
        if(args.voiceEngine)must(args.voice==='owner'&&args.voiceEngine==='qwen3-tts','This engine needs a personal voice.')
        let prepared,preparedProfile
        if(args.preparedPath){
          must(!args.ownerWithoutMusic&&!args.music&&!args.audioPath&&!args.notePath&&!args.parts&&!args.voice&&!args.profile&&
            !args.backgroundPath&&!args.cues&&!args.title&&!args.aspect&&!args.computer,'Choose only the prepared voice note.')
          const {loadPreparedAttachment}=await import('../voice-notes/agent.mjs')
          prepared=await loadPreparedAttachment(args.preparedPath,args.job)
          preparedProfile=recordings.info(prepared.profileId)
          must(preparedProfile?.clip===prepared.profileId&&(!bound||prepared.profileId===bound),'The prepared voice note uses a different voice.')
        }
        const inherited=args.musicFrom?await inheritedTrack(args,prepared,device):null
        const track=inherited?.url||requestedTrack(args.musicUrl??prepared?.musicUrl,args.pairedMusicRequest,args.ownerWithoutMusic)
        if(prepared)must(track===(prepared.musicUrl||''),'The soundtrack differs from the prepared note.')
        const inputs=[args.job,args.reply,args.body,args.notePath,args.audioPath,args.backgroundPath,args.computer,args.voice,args.title,args.aspect,args.parts,args.cues,...(preset?[preset]:[]),...(args.voiceEngine?[args.voiceEngine]:[])]
        if(prepared)inputs.push(args.preparedPath,prepared.sha256)
        if(track)inputs.push('external',track,prepared?.sourceSha256,args.musicFrom,prepared?.musicGain)
        const tag=digest(JSON.stringify(inputs))
        if(prior){
          const m=await keys.open(JSON.parse(prior.envelope))
          // Older deliveries included the worker's music flag in the retry fingerprint.
          const legacyTag=digest(JSON.stringify([...inputs,'without music']))
          must(m.note?.tag===tag||m.note?.tag===legacyTag,'This note ID is already in use.')
          return {...receipt(prior),note:m.note}
        }
        if(prepared){
          const {attachment,projectBytes,sha256,m}=prepared
          if(track&&!inherited){
            const {sourceSha256}=await externalAudio(track)
            must(sourceSha256===prepared.sourceSha256,'The audio source differs from the prepared note.')
          }
          const note={engine:'THVN',...(track?{...musicMetadata(track,prepared.sourceSha256),musicUrlHash:digest(track),
            musicRequest:inherited?.request||args.reply,musicGain:prepared.musicGain??webcastMusicGain,...(inherited?{musicFrom:args.musicFrom}:{})}:{music:'webcast'}),voiceName:preparedProfile.name,voiceComputer:'macold',voiceEngine:'lux',
            size:attachment.length,projectBytes,sha256,tag,captioned:!!args.body?.trim(),aspect:m.aspect}
          must(args.active?.(),'The assignment closed before delivery.')
          const delivered=await send({note,body:args.body?.trim()||m.title||'Voice note',reply:args.reply,author:args.model||'astra',
            ongoing:true},key,device,attachment)
          return {...delivered,note}
        }
        must([args.notePath,args.audioPath,args.parts].filter(Boolean).length===1,'Choose one voice recording, performance or completed file.')
        let result
        const selected=args.voice==='owner'?recordings.info(preset):null
        if(preset&&args.parts)must(selected&&(!args.profile||recordings.info(args.profile)?.clip===selected.clip),'Use the selected voice for this note.')
        if(args.voice==='owner'){
          must(selected&&args.parts&&!args.audioPath&&!args.notePath,'Choose a reference in Settings → My voices first.')
          must(!args.computer||args.computer==='macold','Personal speech is assigned to macold.')
          await activity('Rendering “'+selected.name+'” on macold',args.reply,'working','Astra')
          result=await renderPersonal({id:args.id,job:args.job,device,parts:args.parts,voiceEngine:args.voiceEngine},selected)
          if(result.status!=='answered')return {id:args.id,status:result.status,computer:'macold',stored:false}
          must(recordings.info(selected.clip)&&(!bound||args.boundVoice||recordings.picked(args.reply)===bound),'The selected voice changed.')
        }else if(args.parts){
          const {fleet}=await import('../control/fleet.mjs')
          result=await fleet('worker_voice',{computer:args.computer,id:args.id,job:args.job,device,performance:performanceSpec(args),waitSeconds:85})
          if(result.status!=='answered')return {id:args.id,status:result.status,stored:false}
        }
        const {prepareNote}=await import('../voice-notes/agent.mjs')
        const {m,bytes}=await prepareNote(args,result?.audio,result?.clip?.cues)
        const {voiceAttachment}=await import('../voice-notes/export.mjs')
        const station=args.ownerWithoutMusic===true?'':defaultWebcast
        let project=bytes,music=station?{music:'webcast'}:{}
        if(track){
          must(args.active?.(),'The assignment closed before adding music.')
          await activity('Mixing the audio link you sent',args.reply,'working',args.model||'astra').catch(()=>{})
          try{
            const mixed=await mixExternal(bytes,track)
            project=mixed.project;music={...mixed.metadata,musicUrlHash:digest(track),musicRequest:args.reply,musicGain:webcastMusicGain}
          }catch(e){throw Error('Could not mix the linked audio. Check that the link opens a supported audio file.',{cause:e})}
        }else if(station){
          must(args.active?.(),'The assignment closed before the Webcast capture.')
          await activity('Capturing live Webcast audio',args.reply,'working',args.model||'astra').catch(()=>{})
          try{project=await mixWebcast(bytes,station)}catch(e){
            throw Error('Could not mix live Webcast audio. '+e.message.split('\n')[0],{cause:e})
          }
        }
        const {attachment,projectBytes}=await voiceAttachment(project)
        const note={engine:'THVN',...music,...(selected?{voiceName:selected.name,voiceComputer:'macold',voiceEngine:result.clip.voiceEngine||'lux'}:{}),size:attachment.length,projectBytes,sha256:digest(attachment),tag,captioned:!!args.body?.trim(),aspect:m.aspect}
        const body=args.body?.trim()||m.title||'Voice note'
        must(args.active?.(),'The assignment closed before delivery.')
        if(selected)must(recordings.info(selected.clip)&&(!bound||args.boundVoice||recordings.picked(args.reply)===bound),'The selected voice changed.')
        const delivered=await send({note,body,reply:args.reply,author:args.model||'astra',ongoing:true},key,device,attachment)
        if(delivered.stored&&result?.collected)await result.collected().catch(()=>{})
        return {...delivered,note,...(selected?{computer:'macold',elapsedMs:result.elapsedMs,profileId:result.clip.profileId}:{} )}
      }
      if(op==='phone_send_voice'){
        const {fleet}=await import('../control/fleet.mjs')
        const device=peer?.code,performance=performanceSpec(args),requestKey='voice.'+args.id
        must(device&&registered&&!rotating,'Pair an iPhone first.')
        const prior=get('SELECT * FROM outgoing WHERE k=?',device+':'+requestKey)
        const caption=args.body?.trim()
        if(args.body!==undefined)must(caption&&caption.length<=8000,'Supply a written message or omit body.')
        const tag=digest(JSON.stringify([args.computer,args.job,args.reply,performance,...(caption?[caption]:[])]))
        if(prior){
          const m=await keys.open(JSON.parse(prior.envelope))
          must(m.note?.tag===tag,'This voice request ID is already in use.')
          return {...receipt(prior),note:m.note}
        }
        const result=await fleet('worker_voice',{computer:args.computer,id:args.id,job:args.job,device,performance,waitSeconds:85})
        if(result.status!=='answered')return {id:args.id,status:result.status,stored:false}
        must(args.active?.(),'The request is no longer active.')
        const note={voice:performance.voice,engine:result.clip.name,...(result.computer?{voiceComputer:result.computer}:{}),tag,sha256:result.clip.sha256,size:result.clip.size}
        const transcript=performance.sample?speechSample:performance.parts.map(p=>p.text).join(' ').replace(/<(?:laugh|sigh|breath)>/gi,'').replace(/\s+/g,' ').trim()||'Voice note'
        if(caption)note.transcript=transcript
        const delivered=await send({author:args.model||'astra',body:caption||transcript,reply:args.reply,note,ongoing:true},requestKey,device,result.audio)
        if(delivered.stored)await result.collected().catch(()=>{})
        return {...delivered,note,elapsedMs:result.elapsedMs,...(result.computer?{computer:result.computer}:{})}
      }
      if(op==='phone_send_layered'){
        const device=peer?.code
        must(device&&registered&&!rotating&&args.active?.(),'Use the assigned open request to deliver layered audio.')
        const directory=resolve(fileURLToPath(new URL('../',import.meta.url)),'work','voice-layer')
        const audioPath=resolve(directory,args.id+'.m4a'),manifestPath=resolve(directory,args.id+'.json')
        must(audioPath.startsWith(directory+'\\')&&manifestPath.startsWith(directory+'\\'),'Invalid layered audio artifact ID.')
        const {readFile}=await import('node:fs/promises')
        const manifest=JSON.parse(await readFile(manifestPath,'utf8'))
        must(!manifest.mode||['stock','cyrus'].includes(manifest.mode),'Render a fresh mix in Standard or Cyrus mode.')
        const ownerProfiles=manifest.mode==='cyrus'?manifest.ownerProfiles:null
        if(manifest.mode==='cyrus')must(Array.isArray(ownerProfiles)&&ownerProfiles.length>=1&&ownerProfiles.length<=10&&
          new Set(ownerProfiles.map(p=>p?.id)).size===ownerProfiles.length&&
          ownerProfiles.every(p=>p?.id&&recordings.info(p.id)?.person==='Cyrus'),'A saved Cyrus voice for this mix is unavailable.')
        const voiceList=ownerProfiles?ownerProfiles.map((_,i)=>'C'+(i+1)).join(','):'F1,F2,F3,F4,F5,M1,M2,M3,M4,M5'
        must(manifest.version===1&&manifest.id===args.id&&manifest.job===args.sourceJob&&manifest.reply===args.sourceReply&&
          manifest.audioPath===audioPath&&manifest.textHash===digest(manifest.text)&&manifest.mimeType==='audio/mp4'&&
          manifest.container==='M4A'&&manifest.codec==='AAC'&&manifest.sampleRate===48000&&manifest.channels===2&&
          Array.isArray(manifest.voices)&&manifest.voices.join(',')===voiceList&&
          Number.isInteger(manifest.sentenceCount)&&manifest.sentenceCount===manifest.sentences?.length&&
          typeof manifest.duration==='number'&&manifest.duration>0&&typeof manifest.text==='string'&&
          manifest.text.length>0&&manifest.text.length<=8000,'The saved audio is not a complete job-bound layered M4A.')
        if(args.boundVoice)must(ownerProfiles?.some(p=>p.id===args.boundVoice),'This mix does not include the voice selected for this note.')
        const audio=Buffer.from(await readFile(audioPath))
        const sha256=digest(audio)
        must(audio.length===manifest.bytes&&audio.length<=19200000&&audio.subarray(4,8).toString('ascii')==='ftyp'&&
          sha256===manifest.sha256,'The layered audio bytes do not match the saved manifest.')
        must(args.active?.(),'The paired request closed before delivery.')
        const requestKey='layered.'+args.id
        const tag=digest(JSON.stringify([args.job,args.reply,args.sourceJob,args.sourceReply,manifest.sha256]))
        const note={voice:'layered',engine:speechEngine,voiceComputer:'macold',tag,sha256,size:audio.length,...(ownerProfiles?{voiceName:'Cyrus'}:{})}
        const delivered=await send({author:args.model||'luna',body:manifest.text,reply:args.reply,note,ongoing:true},requestKey,device,audio)
        let attachmentVerified=false
        if(delivered.stored){
          const downloaded=Buffer.from(await attachment(delivered.id,'note',keys,'pc'))
          must(downloaded.length===audio.length&&digest(downloaded)===sha256,'The paired audio attachment did not round-trip intact.')
          attachmentVerified=true
        }
        return {...delivered,note,attachmentVerified,playbackType:'audio-only M4A',sha256}
      }
      if(op==='phone_activity')return activity(args.summary,args.reply,args.phase,args.agentLabel||({luna:'Luna',terra:'Terra',sol:'Sol',astra:'Astra'})[args.model]||'Astra',Date.now(),false,args.agentKey)
      if(op==='phone_pairing_qr')return issue()
      if(op==='phone_photo'){
        const item=get('SELECT box,device FROM received WHERE id=?',args.message)
        const reader=peer?.code===item?.device?keys:older.get(item?.device)
        const message=item&&reader&&await reader.open(JSON.parse(item.box))
        must(message?.photo,'No photo on this phone message.')
        const count=message.photo.count??1
        const files=unpackPhotos(await attachment(args.message,count>1?'album':'photo',reader),count)
        const images=args.index===undefined?files:[files[args.index]]
        must(images[0],'Unknown photo index.')
        const [data,...additional]=images.map(file=>Buffer.from(file).toString('base64'))
        return {mime:'image/jpeg',data,additional}
      }
      if(op==='phone_pair')return pair(args.code)
      if(op==='phone_messages'){
        if(args.afterSequence!==undefined){
          const delta=await readChatDelta({afterSequence:args.afterSequence,limit:args.limit,before:args.before,
            readPage:(after,limit)=>conversationPage(after,Number.MAX_SAFE_INTEGER,limit),map:soundtrack})
          return {...delta,lastOpenedSequence:lastSeen}
        }
        const reader=keys,device=peer?.code,messages=await recent(args.limit,args.before)
        const tail=messages.at(-1)?.id
        const nextAfterSequence=registered&&reader===keys&&peer?.code===device&&tail?
          get('SELECT seq FROM received WHERE device=? AND id=?',device,tail)?.seq||0:0
        return {messages,nextAfterSequence,lastOpenedSequence:lastSeen}
      }
      if(op==='phone_send_image'){
        must(typeof args.jpeg==='string'&&args.jpeg.length<=4133336&&[args.width,args.height].every(n=>Number.isInteger(n)&&n>0&&n<=2304),'Invalid image.')
        const [image]=unpackPhotos(Buffer.from(args.jpeg,'base64'))
        return send({author:args.model||'astra',agentLabel:args.agentLabel,agentKey:args.agentKey,body:args.body,reply:args.reply,ongoing:args.ongoing||undefined,photo:{width:args.width,height:args.height,count:1,captioned:true}},args.requestKey,args.expectedDevice||peer?.code,image)
      }
      if(op==='phone_send'){
        const cardType=['decision','question','approval','action'].includes(args.cardType)?args.cardType:undefined
        return send({author:args.model||'astra',agentLabel:args.agentLabel,agentKey:args.agentKey,body:args.body,title:args.title,detail:args.detail,ask:args.needsReply===true||!!cardType,reply:args.reply,cardType,voiceEnrollment:args.voiceEnrollment&&cardType==='action'?true:undefined,ongoing:args.ongoing||undefined},args.requestKey,args.expectedDevice)
      }
      if(op==='phone_disconnect'){
        await boot()
        if(!peer)return {paired:false}
        must(args.confirm===true,'Confirm the phone disconnection.')
        await api('disconnect');realtime.stop();if(isolatedSpeech)mic.close();wake.stop();wakePref=null;registered=false;worker?.abort();run('DELETE FROM pairing WHERE id=1');peer=null;keys=null
        return {paired:false}
      }
      throw Error('Unknown phone operation.')
    }}
}







