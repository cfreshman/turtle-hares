import {deploymentProfile} from './deployment-profile.mjs'
import {showPanel,closePanels} from './panels.mjs'
import {encodeRecording,readRecording,wav} from './recording-data.mjs'
import {decode} from './keys.mjs'
import {shareRecordingWav} from './share-recording.mjs'
import {mediaCache,rememberMedia,get,put} from './store.mjs'
import {pcSpeech} from './speech.mjs'

const $=id=>document.getElementById(id)
const uuid=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id)
const maxSampleSeconds=30

function decodePcmWave(bytes){
 const input=new DataView(bytes)
 if(input.byteLength<44||input.getUint32(0)!==0x52494646||input.getUint32(8)!==0x57415645)return
 let format,data
 for(let offset=12;offset+8<=input.byteLength;){
   const kind=input.getUint32(offset),size=input.getUint32(offset+4,true),start=offset+8
   if(start+size>input.byteLength)return
   if(kind===0x666d7420&&size>=16)format=start
   if(kind===0x64617461&&!data)data={start,size}
   offset=start+size+(size%2)
 }
 if(!format||!data||input.getUint16(format,true)!==1||input.getUint16(format+14,true)!==16)return
 const channels=input.getUint16(format+2,true),rate=input.getUint32(format+4,true)
 const stride=input.getUint16(format+12,true)
 if(!channels||stride!==2*channels||rate<8000||rate>48000)return
 const length=Math.floor(data.size/stride),frames=Math.min(length,rate*maxSampleSeconds)
 const pcm=new Uint8Array(frames*2),output=new DataView(pcm.buffer)
 for(let frame=0;frame<frames;frame++){
   let sum=0
   for(let channel=0;channel<channels;channel++)sum+=input.getInt16(data.start+frame*stride+channel*2,true)
   output.setInt16(frame*2,Math.round(sum/channels),true)
 }
 return {pcm,rate,trimmed:length>frames}
}

async function decodeVoiceFile(file){
 const bytes=await file.arrayBuffer()
 const wave=decodePcmWave(bytes)
 if(wave)return wave
 const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext
 if(!Offline)throw Error('Audio decoding is unavailable.')
 const rate=48000
 const context=new Offline(1,1,rate)
 const clip=await context.decodeAudioData(bytes)
 const frames=Math.min(clip.length,rate*maxSampleSeconds)
 const pcm=new Uint8Array(frames*2)
 const output=new DataView(pcm.buffer)
 const channels=Array.from({length:clip.numberOfChannels},(_,i)=>clip.getChannelData(i))
 for(let frame=0;frame<frames;frame++){
   let sample=0
   for(const channel of channels)sample+=channel[frame]
   const value=Math.max(-1,Math.min(1,sample/channels.length))
   output.setInt16(frame*2,Math.round(value*(value<0?32768:32767)),true)
 }
 return {pcm,rate,trimmed:clip.length>frames}
}

export async function capturePart(keys,take,transcript,source){
 const {pcm,rate}=take.pcm?take:{pcm:take,rate:16000}
 const id=crypto.randomUUID()
 const box=await keys.photoSeal(encodeRecording(pcm,transcript,source,rate),id,'dictation')
 return {id,box,seconds:pcm.byteLength/(2*rate),source}
}
// The native capture is already sealed and durably saved. A small local-only
// authenticated transcript annotation lets the verified text be queued without
// re-encrypting the large original recording on the send path.
export async function annotatePart(reader,part,body){
 if(!part||!uuid(part.id)||typeof body!=='string'||!body.trim()||body.length>5200)throw Error('Invalid verified transcript')
 const {box:rawBox,...meta}=part
 return {...meta,rawBox,annotation:await reader.seal({kind:'dictationTranscript',body,clip:part.id})}
}
async function openPart(reader,part){
 const raw=readRecording(await reader.photoOpen(part.annotation?part.rawBox:part.box,part.id,'phone','dictation'))
 if(!part.annotation)return raw
 if(part.annotation.from!=='phone')throw Error('Invalid recording annotation')
 const mark=await reader.open(part.annotation)
 if(mark.kind!=='dictationTranscript'||mark.clip!==part.id||typeof mark.body!=='string'||!mark.body.trim()||mark.body.length>5200||raw.source!==part.source||raw.seconds!==part.seconds||raw.transcript!=='')throw Error('Recording annotation mismatch')
 return {...raw,transcript:mark.body}
}
export async function finalizeRecordingParts(reader,parts){
 const out=[]
 for(const part of parts){
   if(!part.annotation){out.push(part);continue}
   const raw=await openPart(reader,part)
   const box=await reader.photoSeal(encodeRecording(raw.pcm,raw.transcript,raw.source,raw.rate),part.id,'dictation')
   const {annotation,rawBox,...rest}=part
   out.push({...rest,box})
 }
 return out
}
export async function uploadParts(device,item){
 for(const part of item.parts||[]){
   if(part.annotation||!part.box?.byteLength)throw Error('Recording preparation is not committed yet.')
   const r=await fetch('/v1/upload',{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(180000),
     headers:{'content-type':'application/octet-stream','x-th-key':device.token,'x-th-id':item.envelope.id,'x-th-kind':'dictation','x-th-clip':part.id,'x-th-device':device.code},body:part.box})
   if(!r.ok)throw Error('Could not upload the recording.')
   void rememberMedia(device.code,'dictation/'+part.id,part.box).catch(()=>{})
 }
}
export function parallelCapture(sink){
 let end,active=false,closed=false,bytes
 const ready=new Promise(ok=>{end=ok})
 const recorder=pcSpeech({
   phase:s=>{if(s.startsWith('Listening'))active=true},
   upload:async (_,take)=>{bytes=take;return 'Recorded'},
   finished:()=>{closed=true;end(bytes)}
 })
 void recorder.start()
 return {
   cancel(){recorder.cancel();end()},
   async finish(){
     if(!active||closed){recorder.cancel();return bytes}
     recorder.stop()
     try{return await Promise.race([ready,new Promise(resolve=>setTimeout(resolve,1250))])}
     finally{recorder.cancel()}
   }
 }
}
export function recordings({device,keys,reader,notice,items,enqueue,api,chooseForNote,removed,sendSpeech}){
 const sheet=$('messageActions'),player=$('originalAudio'),profile=$('myVoice')
 let temporary,selected,record,timeout,previewUrl,card,epoch=0,shareClip
 const share=$('shareOriginal')
 if(share)share.onclick=async()=>{
   if(!shareClip)return
   try{
     const bytes=shareRecordingWav(shareClip.pcm,shareClip.rate)
     const file=new File([bytes],'recording.wav',{type:'audio/wav'})
     if(navigator.share&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file]})
     else{const a=document.createElement('a'),href=URL.createObjectURL(file);a.href=href;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000)}
   }catch(error){if(error?.name!=='AbortError')notice('Could not share the recording.')}
 }
 const url=(pcm,rate)=>URL.createObjectURL(new Blob([wav(pcm,rate)],{type:'audio/wav'}))
 async function fetchClip(m,ref){
   const self=device(),key=reader(m.device)
   if(!self||!key||!uuid(ref?.id))throw Error()
   const cache='dictation/'+ref.id
   const open=async box=>readRecording(await key.photoOpen(box,ref.id,'phone','dictation'))
   const queued=[...((await get('recordingOut'))||[]),...((await get('recordingPrep'))||[])]
   const pending=queued.find(p=>p.owner===self.code&&p.envelope.id===m.id)?.parts?.find(p=>p.id===ref.id)
   if(pending)return openPart(key,pending)
   const cached=await mediaCache(self.code,cache).catch(()=>null)
   if(cached)try{return await open(cached)}catch{}
   const proof=await keys().seal({kind:'archiveRead',body:'Read retained recording',message:m.id,clip:ref.id,mediaDevice:m.device||self.code,expires:Date.now()+25000})
   const r=await fetch('/v1/photo',{method:'POST',headers:{'content-type':'application/json','x-th-key':self.token},body:JSON.stringify({device:self.code,id:m.id,from:'phone',clip:ref.id,proof}),redirect:'error',credentials:'omit',cache:'no-store'})
   if(!r.ok)throw Error()
   const box=await r.arrayBuffer(),clip=await open(box)
   if(device()!==self)throw Error()
   void rememberMedia(self.code,cache,box).catch(()=>{})
   return clip
 }
 function clearPlayer(){
   ++epoch
   if(temporary)player.pause()
   player.removeAttribute('src');player.hidden=true
   if(temporary)URL.revokeObjectURL(temporary)
   temporary=null;shareClip=null;if(share)share.hidden=true;$('originalWords').textContent=''
 }
 sheet.addEventListener('close',clearPlayer)
 function details(m){
   clearPlayer()
   const available=m.author==='you'&&!m.kind&&m.dictations?.length
   $('messageRecordings').hidden=!available
   const name=m.voiceProfile?.name||m.note?.voiceName
   $('messageVoice').hidden=!name
   $('messageVoice').textContent=name?'Voice · '+name:''
   if(!available)return
   const takes=$('takeNumber')
   takes.hidden=m.dictations.length===1
   takes.replaceChildren(...m.dictations.map((p,i)=>new Option('Take '+(i+1)+' · '+Math.ceil(p.seconds)+'s',String(i))))
   takes.onchange=async()=>{
     clearPlayer()
     const turn=epoch
     $('originalWords').textContent='Opening recording…'
     try{
       const clip=await fetchClip(m,m.dictations[Number(takes.value)||0])
       if(turn!==epoch||!sheet.open)return
       temporary=url(clip.pcm,clip.rate);player.src=temporary;player.hidden=false
       shareClip=clip;if(share)share.hidden=false
       $('originalWords').textContent=clip.transcript.trim()===m.body.trim()?'':clip.transcript
     }catch{if(turn===epoch)$('originalWords').textContent='Recording unavailable.'}
   }
   void takes.onchange()
 }
 const name=$('voiceName'),hint=$('voiceHint'),save=$('voiceChoose'),choices=$('sampleChoices'),audio=$('voicePreview')
 const chooseFile=$('chooseVoiceFile'),sampleFile=$('voiceSampleFile')
 const people=$('voicePeople'),personName=$('voicePersonName'),addPerson=$('addVoicePerson')
 let library=[],current=null,mode,creating,manualCreate=false,loading=0,requestId,transfer,working=false
 let person=deploymentProfile.ownerName,newPerson=false
 const groups=()=>[...new Set([deploymentProfile.ownerName,...library.map(p=>p.person||deploymentProfile.ownerName)])]
 const voicesFor=(which=person)=>library.filter(p=>(p.person||deploymentProfile.ownerName)===which)
 const destination=()=>newPerson?personName.value.trim().replace(/\s+/g,' '):person
 const preferred=items=>items.find(p=>p.preferred)||items[0]
 const keyFor=id=>'voice/'+device()?.code+'/'+id
 function resetPreview(){
   ++loading
   if(transfer){transfer.cancel();transfer=null}
   selected=null;audio.pause();audio.removeAttribute('src');audio.hidden=true
   if(previewUrl)URL.revokeObjectURL(previewUrl)
   previewUrl=null;save.disabled=true;hint.textContent=''
 }
 function refreshSave(){
   const label=name.value.trim().replace(/\s+/g,' ')
   const group=destination()
   const duplicateGroup=newPerson&&groups().some(x=>x.toLowerCase()===group.toLowerCase())
   const collision=creating&&voicesFor(group).some(x=>x.name.toLowerCase()===label.toLowerCase())
   save.disabled=!!(working||record||!selected||creating&&(!label||!group||collision||duplicateGroup))
   updateSpeech()
   if(duplicateGroup)hint.textContent='That profile is already saved. Choose it from the profile list.'
   else if(collision)hint.textContent='That voice name is already used in this profile.'
   else if(selected)hint.textContent=creating?(selected.trimmed?'Preview the first 30 seconds.':
     'Preview your '+(selected.pcm.length/(2*selected.rate)).toFixed(1)+' second sample.'):''
 }
 name.oninput=refreshSave
 personName.oninput=refreshSave
 function preview(clip){
   resetPreview()
   const {pcm,rate}=clip
   const n=Math.min(2*rate*maxSampleSeconds,pcm.byteLength)
   if(n<rate*8){hint.textContent='Choose at least four seconds of clear speech.';return}
   selected={pcm:new Uint8Array(pcm.slice(0,n)),rate,trimmed:clip.trimmed||pcm.byteLength>n}
   previewUrl=url(selected.pcm,rate);audio.src=previewUrl;audio.hidden=false;refreshSave()
 }
 function reset(){
   clearTimeout(timeout)
   const old=record;record=null;old?.cancel();resetPreview()
   $('recordSample').textContent='Record sample';$('recordSample').disabled=false
   $('recordSample').classList.remove('recording')
   chooseFile.disabled=false;sampleFile.value=''
   choices.disabled=false
 }
 chooseFile.onclick=()=>{
   if(!working&&!record&&creating)sampleFile.click()
 }
 sampleFile.onchange=async()=>{
   const [file]=sampleFile.files
   sampleFile.value=''
   const session=keys()
   if(!file||!session||working||record||!creating)return
   manualCreate=true
   choices.value=''
   resetPreview()
   const turn=loading
   hint.textContent='Opening audio file…'
   try{
     const clip=await decodeVoiceFile(file)
     if(turn===loading&&profile.open&&session===keys())preview(clip)
   }catch{
     if(turn===loading&&profile.open&&session===keys())
       hint.textContent='Could not open this audio file. Try a WAV, MP3, or M4A that plays on this device.'
   }
 }
 function updateList(){
   const group=voicesFor()
   people.replaceChildren(...groups().map(value=>new Option(value,value)))
   if(newPerson){
     const pending=new Option('New profile…','',false,true)
     pending.disabled=true
     people.add(pending)
   }else people.value=person
   addPerson.hidden=newPerson
   $('voicePersonEntry').hidden=!creating||!newPerson
   $('voiceLibrary').hidden=creating||!group.length
   $('voiceCreate').hidden=!creating
   $('backVoices').hidden=!creating||!library.length
   $('forgetSample').hidden=creating||!current||mode!=='settings'
   $('voiceDefault').hidden=creating||!current||!!current.preferred||mode!=='settings'
   save.hidden=mode==='speak'&&!creating
   $('ownerSpeechForm').hidden=mode!=='speak'||creating||!current
   updateSpeech()
   $('forgetSample').textContent='Remove this voice'
   $('myVoiceTitle').textContent=creating?'Add a voice':'My voices'
   save.textContent=creating?(mode==='settings'||mode==='speak'?'Save voice':'Save and use for this note'):mode==='settings'?'Use for next note':'Use for this note'
   $('voiceList').replaceChildren(...group.map(p=>{
     const b=document.createElement('button'),label=document.createElement('span'),extra=document.createElement('small')
     b.type='button';b.setAttribute('aria-pressed',String(current?.clip===p.clip))
     b.innerHTML='<svg aria-hidden="true"><use href="/icons.svg#waveform"/></svg>'
     label.textContent=p.name;extra.textContent=[p.preferred?'Default':'',p.seconds?Math.round(p.seconds)+'s':''].filter(Boolean).join(' · ')
     b.append(label,extra);b.onclick=()=>void select(p)
     return b
   }))
 }
 async function request(clip){
   const session=keys(),q=await session.seal({body:'My voices',kind:'voiceRequest',clip})
   if(session!==keys()||!profile.open)return
   if(clip){if(transfer?.clip!==clip)return;transfer.id=q.id}
   else requestId=q.id
   await api('live',q,AbortSignal.timeout(6500))
 }
 function restore(p){
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>end(),24000)
     function end(bytes){
       clearTimeout(timer)
       if(transfer?.clip===p.clip)transfer=null
       if(bytes)resolve(bytes);else reject(Error('No sample.'))
     }
     transfer={clip:p.clip,parts:new Map(),end,cancel:()=>end()}
     request(p.clip).catch(()=>end())
   })
 }
 async function select(p){
   reset();manualCreate=false;creating=false;newPerson=false;person=p.person||deploymentProfile.ownerName;current=p;updateList()
   const turn=loading,session=keys()
   hint.textContent='Opening preview…'
   try{
     let box=await get(keyFor(p.clip))||await mediaCache(device().code,'dictation/'+p.clip)
     if(turn!==loading||session!==keys())return
     if(!box)box=await restore(p)
     const sample=readRecording(await session.photoOpen(box,p.clip,p.fromPC?'pc':'phone','dictation'))
     if(turn!==loading||session!==keys()||sample.source!=='enroll')return
     void put(keyFor(p.clip),box).catch(()=>{})
     preview(sample)
   }catch{if(turn===loading)hint.textContent='Couldn’t open the preview. Reconnect to your PC and tap the voice again.'}
 }
 function create(asNewPerson=false){
   reset();current=null;creating=true;newPerson=asNewPerson
   personName.value=''
   name.value=asNewPerson||!voicesFor().length?'Normal':''
   choices.value='';updateList()
   profile.scrollTop=0
 }
 let previousVoice,voiceOffset=0,listOffset=0
 $('addVoice').onclick=()=>{
   previousVoice=current?.clip;voiceOffset=profile.scrollTop;listOffset=$('voiceList').scrollTop
   manualCreate=true;create()
 }
 addPerson.onclick=()=>{
   if(working||record)return
   manualCreate=true
   if(!creating){
     previousVoice=current?.clip;voiceOffset=profile.scrollTop;listOffset=$('voiceList').scrollTop
     create(true)
   }else{
     newPerson=true;personName.value='';updateList();refreshSave()
   }
   personName.focus()
 }
 people.onchange=()=>{
   if(working||record){people.value=newPerson?'':person;return}
   person=people.value;newPerson=false
   if(creating){updateList();refreshSave();return}
   const next=preferred(voicesFor())
   if(next)void select(next)
   else create()
 }
 $('backVoices').onclick=()=>{
   if(!library.length)return
   void select(preferred(voicesFor())||library.find(p=>p.clip===previousVoice)||library[0])
   profile.scrollTop=voiceOffset;$('voiceList').scrollTop=listOffset
 }
 function receive(msg){
   if(!profile.open)return
   if(msg.kind==='voiceList'&&msg.reply===requestId){
     if(!Array.isArray(msg.profiles))return
     // Keep the pressed row mounted when the PC confirms our cached list.
     if(JSON.stringify(library)===JSON.stringify(msg.profiles))return
     library=msg.profiles
     if(!library.length){if(!creating)create();return}
     if(creating&&(manualCreate||record||selected||document.activeElement===name||!['','Normal'].includes(name.value))){updateList();refreshSave();return}
     if(current&&library.some(p=>p.clip===current.clip)){current=library.find(p=>p.clip===current.clip);updateList();return}
     void select(preferred(voicesFor())||preferred(voicesFor(deploymentProfile.ownerName))||library[0])
   }else if(msg.kind==='voicePart'&&transfer&&msg.reply===transfer.id&&msg.clip===transfer.clip){
     if(!Number.isInteger(msg.total)||msg.total<1||msg.total>200||!Number.isInteger(msg.index)||msg.index<0||msg.index>=msg.total)return
     transfer.parts.set(msg.index,decode(msg.chunk))
     if(transfer.parts.size===msg.total){
       const out=new Blob(Array.from({length:msg.total},(_,i)=>transfer.parts.get(i)))
       const active=transfer
       void out.arrayBuffer().then(v=>{if(transfer===active)active.end(v)})
     }
   }
 }
 function openProfile(m,from='card'){
   reset();card=m;mode=from;requestId=null;manualCreate=false;person=deploymentProfile.ownerName;newPerson=false
   const rows=items().filter(x=>x.device===device()?.code)
   library=rows.filter(x=>x.author==='system'&&Array.isArray(x.voiceProfiles)).at(-1)?.voiceProfiles||[]
   choices.replaceChildren(new Option('Choose a recent dictation…',''))
   const samples=[]
   for(const message of rows.slice().reverse())if(message.author==='you'&&!message.kind)
     for(const ref of message.dictations||[])if(ref.seconds>=4){
       samples.push([message,ref])
       choices.add(new Option(message.body.slice(0,48)+' · '+(ref.seconds>30?'first 30':Math.round(ref.seconds))+'s',String(samples.length)))
     }
   choices.hidden=!samples.length
   choices.onchange=async()=>{
     resetPreview()
     const row=samples[Number(choices.value)-1],turn=loading
     if(!row)return
     try{const clip=await fetchClip(...row);if(turn===loading&&profile.open)preview(clip)}
     catch{if(turn===loading)hint.textContent='Could not open this recording.'}
   }
   if(library.length)void select(preferred(voicesFor(deploymentProfile.ownerName))||library[0])
   else create()
   showPanel(profile,from==='settings'?$('preferences'):from==='speak'?$('agents'):null)
   void request().catch(()=>{})
 }
 $('recordSample').onclick=()=>{
   if(record){record.stop();return}
   resetPreview()
   choices.value='';choices.disabled=true;chooseFile.disabled=true
   const button=$('recordSample')
   button.disabled=true
   let raw
   const session=pcSpeech({
     phase:s=>{
       if(s.startsWith('Listening')){
         button.disabled=false;button.textContent='Stop recording';button.classList.add('recording')
         hint.textContent='Recording · up to 30 seconds'
         timeout=setTimeout(()=>session.stop(),maxSampleSeconds*1000)
       }else if(s.startsWith('Opening'))hint.textContent='Opening microphone…'
     },
     upload:async (_,take)=>{raw=take;return 'Sample'},
     finished:(_,err)=>{
       if(record!==session)return
       clearTimeout(timeout);record=null;button.disabled=false;button.textContent='Record again'
       button.classList.remove('recording');choices.disabled=false;chooseFile.disabled=false
       if(err||!raw)hint.textContent=err||'No audio recorded.'
       else preview(raw)
     }
   })
   record=session;void session.start()
 }
 async function commit(action){
   const session=keys()
   if(!session||record||working||action==='choose'&&save.disabled||!creating&&!current)return
   const label=creating?name.value.trim().replace(/\s+/g,' '):current.name
   const group=creating?destination():current.person||deploymentProfile.ownerName
   const use=action==='choose'||action==='use'
   const reply=use&&mode==='card'?card?.id:null
   working=true;save.disabled=true
   try{
     const parts=action==='choose'?[await capturePart(session,selected,'','enroll')]:[]
     const choice={name:label,clip:parts[0]?.id||current.clip}
     if(action!=='use'||reply){
       const body=action==='forget'?'Remove “'+label+'”.':action==='default'?'Set “'+label+'” as my default.':reply?'Use “'+label+'” for this note.':'Save “'+label+'” to My voices.'
       await enqueue({body,kind:'voiceProfile',action,profileName:label,profilePerson:group,profileId:choice.clip,reply},parts,session)
       if(session!==keys())return
       if(parts.length||action==='forget')void put(keyFor(choice.clip),parts[0]?.box||null).catch(()=>{})
     }
     if(use&&!reply&&(mode==='composer'||action==='use'))chooseForNote(group===deploymentProfile.ownerName?choice:{...choice,name:group+' · '+label})
     if(action==='forget')removed(choice.clip)
     closePanels(profile)
   }catch{hint.textContent='Could not save that change. Try again.'}
   finally{working=false;refreshSave()}
 }
 save.onclick=()=>commit(creating?'choose':'use')
 $('voiceDefault').onclick=()=>commit('default')
 $('forgetSample').onclick=()=>{
   if($('forgetSample').textContent==='Confirm removal')void commit('forget')
   else $('forgetSample').textContent='Confirm removal'
 }
 $('manageVoice').onclick=()=>openProfile(null,'settings')
 const script=$('ownerVoiceText'),speak=$('ownerVoiceSend')
 let speechAgent
 function updateSpeech(){
   $('ownerVoiceSend').disabled=!!(working||record||creating||!current||!$('ownerVoiceText').value.trim())
 }
 script.oninput=updateSpeech
 $('ownerSpeechForm').onsubmit=async e=>{
   e.preventDefault()
   updateSpeech()
   if(speak.disabled||!speechAgent||mode!=='speak')return
   working=true;updateSpeech()
   try{
     await sendSpeech(speechAgent,script.value,current)
     script.value='';closePanels(profile)
   }catch{hint.textContent='Could not queue the voice note. Your text is still here.'}
   finally{working=false;updateSpeech()}
 }
 profile.addEventListener('close',()=>{reset();library=[];current=null;requestId=null})
 return {openProfile,openForSpeech(row){speechAgent=row;openProfile(null,'speak')},details,receive,
   reset(){sheet.close();profile.close();clearPlayer();reset();script.value='';speechAgent=null}}
}
