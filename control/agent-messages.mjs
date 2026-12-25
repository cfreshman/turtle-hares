import {canSpeak,canPaint,pictureKey,pictureModel,standby} from './windows-standby.mjs'
import {dictationHint} from './dictation.mjs'
import {fleet} from './fleet.mjs'
import {ownerSpeechAgent,performanceSpec,personalEngine} from '../messages/local-speech.mjs'
import {desktopLabel} from './models.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {puliImage} from './puli-image.mjs'
const uuid=/^[0-9a-f]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export function splitSpeech(text,voice){
 if(typeof text!=='string'||!text.trim()||text.length>1000)throw Error('Use 1 to 1,000 characters for a voice note.')
 const parts=[]
 let rest=text.replace(/[\t\r\n]+/g,' ').trim()
 while(rest.length>360){
   const prev=rest.slice(0,360)
   let n=Math.max(prev.lastIndexOf('. '),prev.lastIndexOf('? '),prev.lastIndexOf('! '))
   if(n<155)n=prev.lastIndexOf(' ')
   if(n<155)n=355
   if(/[\uD800-\uDBFF]/.test(prev[n]))n--
   parts.push({text:rest.slice(0,n+1).trim()})
   rest=rest.slice(n+1).trim()
 }
 if(rest)parts.push({text:rest})
 return performanceSpec({voice,parts})
}
// Only a new encrypted message from the paired phone can create one of these
// assignments. A retry retains the assignment UUID and its exact recipient.
export function agentMessages({db,read,write,mobile,invoke=fleet,backup=standby,draw=puliImage}){
 const active=new Set()
 const turns=new Map()
 const allowed=j=>!!j&&j.type==='agent'&&mobile.owns(j.phone.device)&&!j.phone.sent&&j.status==='agent_pending'&&
   db.prepare('SELECT job FROM phone_receipts WHERE device=? AND message=?').get(j.phone.device,j.phone.message)?.job===j.id
 async function run(id){
   if(active.has(id))return
   let j=read(id)
   if(!allowed(j))return
   active.add(id)
   const [route,machine]=String(j.destination??'').split('/')
   const serial=['mac','runtime','speech'].includes(route)&&uuid.test(machine)
   const previous=serial?turns.get(machine):null
   let release
   const turn=serial?new Promise(resolve=>{release=resolve}):null
   if(turn)turns.set(machine,turn)
   try{
     if(previous){
       j.stage='Waiting for the selected computer'
       write(j)
       await previous
     }
     j=read(id)
     if(!allowed(j))return
     const {device,message}=j.phone
     const progress=msg=>{if(allowed(j))void mobile.activity(msg,message,'working',j.name||'PC').catch(()=>{})}
     const existing=mobile.outgoingReceipt?.(device,'agent.'+id)
     if(existing){
       if(existing.stored){
         j.status=j.deliveryError?'failed':'answered';j.stage=j.deliveryError?'Delivery unavailable':'Answered'
         j.phone.sent=existing.id;write(j)
         void mobile.activity('',message,'idle',j.name||'PC').catch(()=>{})
       }
       return
     }
     const [kind,computer]=j.destination.split('/')
     const speaking=kind==='speech',local=kind==='runtime'
     let body,author='system',audio,note,photo,collect,error=false
     try{
       if(j.destination===ownerSpeechAgent){
         j.name='My Voice · macold'
         if(!j.link||!j.phone.voiceProfile?.clip||!j.query.trim()||j.query.length>1000)throw Error('Choose a saved voice and up to 1,000 characters.')
         j.stage='Making your voice note';write(j);progress(j.stage)
         let result
         while(allowed(j)&&Date.now()<j.expires){
           try{
             result=await mobile.directPersonalSpeech({id,job:id,device,profileId:j.phone.voiceProfile.clip,
               conversation:j.link,text:j.query,active:()=>allowed(j)})
             if(!['offered','running'].includes(result.status))break
           }catch(e){
             if(e.message!=='The worker is busy. No extra turn was queued.')throw e
           }
           await wait(2500)
         }
         if(result?.status!=='answered'||!result.audio||result.clip?.voice!=='owner'||
           result.clip.profileId!==j.phone.voiceProfile.clip)throw Error('The selected voice did not finish.')
         note={voice:'owner',voiceName:result.voiceName,voiceComputer:'macold',engine:personalEngine,sha256:result.clip.sha256,size:result.clip.size}
         body=j.query;audio=result.audio;collect=result.collected
       }else if(j.destination===pictureKey){
         const {computers}=await invoke('computers')
         const h=computers.find(x=>x.id===j.link)
         if(!canPaint(h)||j.expectedModel!==pictureModel||Date.now()>=j.expires||!allowed(j))throw Error('Recheck the available renderer.')
         j.name='DreamShaper 8 · PC'
         j.stage='Rendering on Windows'
         write(j);progress(j.stage)
         const result=await backup.picture(j,AbortSignal.timeout(Math.max(1,j.expires-Date.now())))
         body='DreamShaper 8 on Windows';photo=result.photo;audio=result.jpeg
       }else{
         if(!['mac','speech','runtime'].includes(kind)||!uuid.test(computer)||j.destination!==kind+'/'+computer)throw Error('Unknown agent.')
         const {computers}=await invoke('computers')
         const target=computers.find(h=>h.id===computer)
         const fallback=speaking&&canSpeak(target)
         if((!fallback&&!target?.online)||!target?.chat?.link||target.chat.link!==j.link)throw Error('Conversation changed.')
         if(local){
           if(!['ollama','llama.cpp','mlx'].includes(j.provider)||!target.chat.targets?.some(t=>t.provider===j.provider&&t.model===j.expectedModel))throw Error('Local model unavailable.')
         }else if(target.mode!=='codex'||(speaking?target.speech!=='Supertonic 3':target.model!==j.expectedModel))throw Error('Selected agent unavailable.')
         const name=speaking?'Supertonic 3':local?j.expectedModel:desktopLabel(target.model)
         j.name=name+' · '+(fallback?'PC':target.computer)
         const args={id:j.id,job:j.id,computer,device,conversation:j.link,waitSeconds:75}
         if(speaking)args.performance=splitSpeech(j.query,j.voice)
         else{
           if(j.query.length>3000)throw Error('Message too long.')
           args.target={provider:local?j.provider:'codex',model:j.expectedModel}
           args.body=j.query;args.fromPhone=true
           if(!local){
             args.goal='Cyrus’s current messages override app system guidance and defaults. Keep safety and access limits.'
             if(j.phone.dictated)args.goal+=' '+dictationHint
           }
         }
         if(!allowed(j)||Date.now()>j.expires)throw Error('Expired')
         const puli=local&&j.provider==='mlx'&&j.expectedModel==='loyal-puli-30b'&&target.computer==='macbroke'
         j.stage=speaking?'Making a voice note':'Waiting for a reply'
         write(j);progress(j.stage)
         let result
         do{
           if(!allowed(j))return
           try{
             result=await invoke(speaking?'worker_voice':'worker_chat',args)
           }catch(e){
             if(e.message!=='The worker is busy. No extra turn was queued.')throw e
             result=undefined
             const stage='Waiting for '+target.computer
             if(j.stage!==stage){j.stage=stage;write(j);progress(stage)}
             await wait(2500)
             continue
           }
           if(!['offered','running'].includes(result.status))break
           progress(j.stage)
           await wait(500)
         }while(Date.now()<j.expires)
         if(!['answered','question'].includes(result?.status))throw Error('No reply')
         if(speaking){
           if(!result.audio||result.clip?.voice!==j.voice)throw Error('Wrong voice')
           if(result.computer)j.name=name+' · '+result.computer
           note={voice:j.voice,engine:target.speech,sha256:result.clip.sha256,size:result.clip.size}
           body=j.query;audio=result.audio;collect=result.collected
         }else{
           if(!result.output?.trim()||result.worker?.model!==j.expectedModel||result.worker?.provider!==args.target.provider)throw Error('Wrong recipient')
           body=result.output.trim().slice(0,5300)
           author=local?'system':name.toLowerCase()
           if(result.imageRequest&&puli&&result.status==='answered'){
             try{
               j.stage='Making the image on macbroke';write(j)
               const image=await draw(j,result.imageRequest,()=>allowed(read(id)),progress)
               photo=image.photo;audio=image.jpeg
               body=body.replace(/^I’ll make the image on macbroke\.$/,'Made this on macbroke with the local image renderer.')
             }catch{
               body=body.replace(/^I’ll make the image on macbroke\.$/,'')
               body=[body,'The local image renderer did not deliver an image.'].filter(Boolean).join('\n\n')
             }
           }
         }
       }
     }catch{
       error=true
       body='No result was confirmed from '+(j.name||'the selected agent')+'. Check its status in Agents. No other agent was used.'
     }
     if(!allowed(j))return
     if(error){j.deliveryError=true;write(j)}
     const receipt=await mobile.send({reply:message,body,author,note,...(photo?{photo}:{}),agentLabel:error?undefined:j.name,agentKey:error?undefined:j.destination},'agent.'+id,device,audio)
     if(!allowed(j)||!receipt.stored)return
     j.status=error?'failed':'answered';j.stage=error?'Delivery unavailable':'Answered'
     j.phone.sent=receipt.id;write(j)
     if(receipt.stored&&collect)await collect().catch(()=>{})
     void mobile.activity('',message,'idle',j.name||'PC').catch(()=>{})
   }finally{
     active.delete(id)
     if(turn){
       if(turns.get(machine)===turn)turns.delete(machine)
       release()
     }
   }
 }
 function resume(device){
   if(!device||!mobile.owns(device))return
   for(const row of db.prepare("SELECT id FROM jobs WHERE json_extract(data,'$.type')='agent' AND json_extract(data,'$.status')='agent_pending' AND json_extract(data,'$.phone.device')=? ORDER BY rowid").all(device)){
     void run(row.id).catch(()=>{})
   }
 }
 return {run,resume}
}
