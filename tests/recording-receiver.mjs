// Exercise the PC receiver, including the encrypted media round trip, on an isolated relay.
import {createMobile} from '../messages/desktop.mjs'
import {loadDesk} from '../messages/credentials.mjs'
import {identity,channel,encode} from '../messages/public/keys.mjs'
import {encodeRecording} from '../messages/public/recording-data.mjs'
import {randomUUID as id} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {digest} from '../messages/local-speech.mjs'
import {pack,unpack} from '../voice-notes/format.mjs'
import {cyrusWebcast} from '../voice-notes/webcast.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
const liveWebcast=process.argv.includes('--live-webcast')
const checkWebcast=liveWebcast||process.argv.includes('--webcast')
const root=join(process.env.LOCALAPPDATA,'OrbitLocal'),stateRoot=mkdtempSync(resolve('work/recordings-receiver-'))
const phone=await identity(),device='TESTPHONE101',desk=await loadDesk(root),keys=await channel(phone,desk.pk,'phone',device)
const media=new Map(),items=[],received=[],choices=[]
const streamed=[],previews=[]
const post=row=>{const entry={...row,seq:items.length+1,at:Date.now()};items.push(entry);return entry}
const transport=async(name,data)=>{
 if(name==='status')return {paired:true,pk:phone.pk,code:device}
 if(name==='send')return post(data)
 if(name==='messages'){await wait(24);return {items:items.filter(x=>x.seq>data.after),streams:streamed.splice(0)}}
 if(name==='clear-voice'){media.delete(data.id+'/'+data.clip);return {}}
 if(name==='live'){
   if(process.argv.includes('--pc-dictation')){
     const msg=await keys.open(data)
     if(msg.kind==='preview')previews.push(msg)
   }
   return {}
 }
 throw Error('Unexpected operation '+name)
}
const address='https://isolated.invalid'
const original=globalThis.fetch
const webcastRequests=[]
const segment=checkWebcast&&!liveWebcast?execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=220:sample_rate=48000','-t','2','-c:a','aac','-f','mpegts','pipe:1'],{windowsHide:true}):null
globalThis.fetch=async(url,options)=>{
 if(checkWebcast&&new URL(url).origin===new URL(cyrusWebcast).origin){
   webcastRequests.push(url)
   if(liveWebcast)return original(url,options)
   if(url===cyrusWebcast)return new Response('#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:12\n#EXTINF:2.0,\n/hls/cyrus/fixture/segment-12.ts\n')
   assert.equal(url,'https://webcast.social/hls/cyrus/fixture/segment-12.ts')
   return new Response(segment)
 }
 const {body,headers}=options
 if(url===address+'/v1/upload'){
   assert.equal(headers['x-th-kind'],'note')
   media.set(headers['x-th-id'],body)
   return Response.json({ok:true})
 }
 assert.equal(url,address+'/v1/photo')
 const q=JSON.parse(body)
 assert.equal(q.device,device);assert.equal(q.from,'phone')
 const bytes=media.get(q.id+'/'+q.clip)
 return bytes?new Response(bytes):new Response(null,{status:404})
}
// Test dispatch, not speech synthesis. Never contact a real receiver during this test.
const transfers=[]
const mobile=createMobile({root,stateRoot,address,transport,defaultWebcast:checkWebcast?cyrusWebcast:'',personalTransfer:async args=>{
 assert.equal(args.computer,'macold')
 const {profileId,referenceHash,parts}=args.performance
 assert.equal(referenceHash,digest(args.reference))
 assert.equal(args.performance.voice,'owner')
 transfers.push({profileId,job:args.job,id:args.id,source:digest(args.reference.subarray(44))})
 const audio=Buffer.from(args.reference)
 return {audio,elapsedMs:90,status:'answered',clip:{voice:'owner',profileId,referenceHash,cues:[{start:0,end:(audio.length-44)/96000,text:parts[0].text}]}}
}})
const db=new DatabaseSync(join(stateRoot,'phone-messages.sqlite'))
db.prepare("INSERT INTO pairing(id,code,pk,state,cursor) VALUES(1,?,?,'active',0)").run(device,phone.pk)
mobile.setReceiver(async data=>{received.push(data.message)},undefined,async (dev,reply,model,current)=>{assert(current());choices.push([dev,reply,model])})
const until=async predicate=>{for(let i=0;i<170;i++){if(await predicate())return;await wait(100)}throw Error('Receiver timeout')}
const pcm=crypto.getRandomValues(new Uint8Array(64000))
const audio=Buffer.concat([pcm,pcm,pcm])
async function submit(enroll,reply,profileName,pcm=audio,rate=16000){
 const clip=id(),source=enroll?'enroll':'pc'
 const msg=await keys.seal({body:'Edited',dictations:[{id:clip,source}],reply,...(enroll?{kind:'voiceProfile',action:'choose',profileName}:{})})
 media.set(msg.id+'/'+clip,await keys.photoSeal(encodeRecording(pcm,'As spoken',source,rate),clip,'dictation'))
 post(msg);return msg.id
}
try{
 await mobile.start()
 await until(()=>mobile.connected())
 if(process.argv.includes('--pc-dictation')){
   const source=readFileSync('work/phone-sample.wav')
   const pcm=source.subarray(source.indexOf('data')+8)
   const session=id()
   const stream=async data=>streamed.push({...await keys.seal({kind:'mic',session,body:'Speech',...data}),seq:data.part+1,at:Date.now()})
   const began=Date.now()
   let part=0
   for(let i=0;i<pcm.length;i+=11200){
     await stream({part:part++,samples:encode(pcm.subarray(i,i+11200))})
     await wait(Math.max(0,began+part*350-Date.now()))
   }
   await stream({part,done:true})
   await until(()=>previews.some(p=>p.final))
   assert(previews.length>=3&&previews.every(p=>p.session===session))
   assert.match(previews.at(-1).body,/lazy dog/i)
   assert.equal(received.length,0)
   console.log('PASS encrypted live microphone stream with',previews.length,'PC previews, including final tail')
   const voice=await keys.seal({kind:'voice',session,body:'Dictation'})
   const clip=voice.id+'/undefined'
   media.set(clip,await keys.photoSeal(pcm,voice.id,'voice'))
   const start=Date.now()
   post(voice)
   await until(()=>!media.has(clip)&&items.some(x=>x.from==='pc'))
   const reply=await keys.open(items.find(x=>x.from==='pc'))
   assert.equal(reply.kind,'draft')
   assert.equal(reply.reply,voice.id)
   assert.equal(reply.failed,false)
   assert.match(reply.body,/microphone.*lazy dog/i)
   assert.equal(received.length,0)
   assert.equal(transfers.length,0)
   const posted=post(await keys.seal({body:reply.body,reply:voice.id}))
   await until(()=>received.some(r=>r.id===posted.id))
   assert.equal(received.filter(r=>r.id===posted.id).length,1)
   assert.equal(received[0].body,reply.body)
   console.log('PASS encrypted phone dictation, actual PC Whisper, recording cleared and transcript delivered once in',Date.now()-start,'ms')
   received.length=0
 }
 const message=await submit(false)
 await until(()=>received.length===1)
 media.clear()
 const read=await mobile.run('phone_dictation',{message,index:0})
 assert.equal(read.transcript,'As spoken');assert.equal(received[0].body,'Edited')
 assert.deepEqual(Buffer.from(read.data,'base64').subarray(44),audio)
 assert.equal((await mobile.run('phone_voice_profile')).selected,false)
 const card=await mobile.run('phone_send',{requestKey:'choose-fixture-voice',voiceEnrollment:true,cardType:'action',body:'Choose a sample',model:'astra',reply:message})
 assert(card.stored)
 const choice=await submit(true,card.id)
 await until(()=>choices.length>0)
 assert.deepEqual(choices,[[device,message,'astra']])
 assert.equal((await mobile.run('phone_voice_profile')).selected,true)
 await assert.rejects(mobile.run('phone_dictation',{message:choice,index:0}))
 assert.equal(media.size,0)
 post(await keys.seal({body:'Remove',kind:'voiceProfile',action:'forget',reply:card.id}))
 await until(async()=>!(await mobile.run('phone_voice_profile')).selected)
 const preference=await submit(true)
 await until(()=>db.prepare('SELECT id FROM received WHERE id=?').get(preference))
 assert.equal(choices.length,1)
 assert.equal(received.length,1)
 assert.equal((await mobile.run('phone_voice_profile')).selected,true)
 assert.deepEqual(Buffer.from((await mobile.run('phone_dictation',{message})).data,'base64').subarray(44),audio)
 console.log('PASS PC reception, recording from disk without relay, encrypted card choice, removal, preference-only selection and no extra work request')
 if(!checkWebcast&&!process.argv.includes('--render')){
   const query='Can you actually use the original recording for that message? Can you turn that into an impassioned voice? And use that as the voice?'
   const originalPCM=execFileSync('ffmpeg',['-v','error','-i','work/artifacts/Supertonic-F4.wav','-ac','1','-ar','48000','-f','s16le','pipe:1'],{windowsHide:true})
   const earlier=await submit(false,null,null,originalPCM,48000)
   await until(()=>received.some(x=>x.id===earlier))
   const ask=post(await keys.seal({body:query,to:'cloud'}))
   await until(()=>db.prepare('SELECT seq FROM received WHERE id=?').get(ask.id))
   media.clear()
   const args={job:id(),request:ask.id,query,source:earlier,name:'Impassioned',select:true,active:()=>true}
   const enroll=patch=>mobile.run('phone_create_voice',{...args,...patch})
   const originalDefault=await mobile.run('phone_voice_profile')
   await assert.rejects(enroll({source:id()}),/unavailable/)
   await assert.rejects(enroll({source:message}),/match/)
   await assert.rejects(enroll({source:card.id}),/owner dictation/)
   await assert.rejects(enroll({source:choice}),/owner dictation/)
   await assert.rejects(enroll({active:()=>false}),/active/)
   await assert.rejects(enroll({name:'Different'}),/owner/)
   await assert.rejects(enroll({query:'Edited instruction'}),/original owner/)
   await assert.rejects(enroll({makeDefault:true}),/default/)
   await assert.rejects(enroll({seconds:3}),/4–30/)
   await assert.rejects(enroll({startSeconds:6,seconds:4}),/exceeds/)
   const saved=await enroll({})
   assert.equal(saved.name,'Impassioned');assert.equal(saved.bound,true);assert.equal(saved.seconds,originalPCM.length/96000)
   assert(!saved.preferred);assert.equal((await enroll({})).clip,saved.clip)
   assert.equal((await mobile.run('phone_voice_profile',{message:ask.id})).clip,saved.clip)
   assert.equal((await mobile.run('phone_voice_profile')).clip,originalDefault.clip)
   assert.equal((await mobile.run('phone_voice_profile')).profiles.length,2)
   assert.equal((await mobile.run('phone_voice_profile',{profile:'impassioned'})).clip,saved.clip)
   const ownerPart={id:id(),job:args.job,reply:ask.id,profile:saved.clip,active:()=>true,part:{text:'A Cyrus take.'}}
   await assert.rejects(mobile.run('phone_layer_owner_part',{...ownerPart,profile:id()}),/available saved Cyrus voice/)
   await assert.rejects(mobile.run('phone_layer_owner_part',{...ownerPart,active:()=>false}),/changed/)
   const take=await mobile.run('phone_layer_owner_part',ownerPart)
   assert.deepEqual(take.profile,{id:saved.clip,name:saved.name})
   assert.deepEqual(Buffer.from(take.audio,'base64').subarray(44),originalPCM)
   assert.equal(transfers.at(-1).profileId,saved.clip)
   const speechArgs={id:id(),job:args.job,device,profileId:saved.clip,text:'A direct voice note.',conversation:'current-link',active:()=>true}
   await assert.rejects(mobile.directPersonalSpeech({...speechArgs,active:()=>false}),/no longer active/)
   const solo=await mobile.directPersonalSpeech(speechArgs)
   assert.equal(solo.voiceName,saved.name)
   assert.deepEqual(solo.audio.subarray(44),originalPCM)
   assert.equal(transfers.at(-1).job,args.job)
   const bound={id:id(),job:args.job,reply:ask.id,active:args.active,model:'sol',voice:'owner',computer:'macold',parts:[{text:'We have an update on the tortoise. He has passed the sign. The sign is appealing the result.'}],ownerWithoutMusic:true}
   const delivered=await mobile.run('phone_send_animated',bound)
   assert.equal(delivered.profileId,saved.clip);assert.equal(delivered.note.voiceName,saved.name)
   assert.equal(transfers.at(-1).source,digest(originalPCM))
   const remove=post(await keys.seal({body:'Remove',kind:'voiceProfile',action:'forget',profileId:saved.clip}))
   await until(()=>db.prepare('SELECT seq FROM received WHERE id=?').get(remove.id))
   await assert.rejects(enroll({}),/removed/)
   assert.equal((await mobile.run('phone_voice_profile',{message:ask.id})).selected,false)
   assert.equal((await mobile.run('phone_voice_profile')).clip,originalDefault.clip)
   const decline=post(await keys.seal({body:'Do not make a voice called Quiet.',reply:earlier}))
   await until(()=>db.prepare('SELECT seq FROM received WHERE id=?').get(decline.id))
   await assert.rejects(enroll({request:decline.id,query:'Do not make a voice called Quiet.',name:'Quiet',select:false}),/owner/)
   console.log('PASS Impassioned from previous owner dictation through pinned synthetic Mac transfer, wrong source, removed, default preserved and no manual enrollment')
 }
 if(checkWebcast){
   const speech=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','1.25','-f','wav','pipe:1'],{windowsHide:true})
   const notePath=join(stateRoot,'dry-fixture.thvn')
   const m={title:'Dry fixture',seconds:1.25,wave:Array(16).fill(100),aspect:[1,1],cues:[{start:0,end:1,text:'Caption mentions without music.'}]}
   const dryProject=Buffer.from(await pack(m,new Blob([speech],{type:'audio/wav'})).arrayBuffer())
   writeFileSync(notePath,dryProject)
   const body='Keep this exact caption: without music.'
   for(const ownerWithoutMusic of [false,true]){
     const count=webcastRequests.length
     const args={id:id(),job:id(),reply:message,notePath,body,model:'sol',ownerWithoutMusic,music:false,active:()=>true}
     const result=await mobile.run('phone_send_animated',args)
     assert.equal(result.stored,true)
     assert.equal(result.note.music,ownerWithoutMusic?undefined:'webcast')
     const attachment=Buffer.from(await keys.photoOpen(media.get(result.id),result.id,'pc','note'))
     assert.equal(digest(attachment),result.note.sha256)
     const project=attachment.subarray(0,result.note.projectBytes)
     const {m:manifest,audio}=await unpack(new Blob([project]))
     assert.equal(manifest.seconds,m.seconds)
     assert.deepEqual(manifest.cues,m.cues)
     const delivered=await keys.open(items.find(row=>row.id===result.id))
     assert.equal(delivered.body,body)
     assert.equal(delivered.author,'sol')
     assert.equal(audio.type,ownerWithoutMusic?'audio/wav':'audio/mp4')
     assert.equal(attachment.subarray(result.note.projectBytes+4,result.note.projectBytes+8).toString(),'ftyp')
     if(ownerWithoutMusic){
       assert.deepEqual(project,dryProject)
       assert.equal(webcastRequests.length,count)
     }else{
       assert.equal(webcastRequests[count],cyrusWebcast)
       const originalNote={...result.note,voiceName:'Normal',voiceComputer:'macold',voiceEngine:'lux'}
       const archived=await mobile.send({note:originalNote,body,author:'sol'},'fixture.recaption.anchor',device,attachment)
       assert(archived.stored)
       const correction=post(await keys.seal({body:'Fix the captions',reply:archived.id}))
       await until(()=>received.some(m=>m.id===correction.id))
       const recaptionPath=join(stateRoot,'recaption.thvn')
       const cues=[{start:0,end:.5,text:'Caption mentions'},{start:.5,end:1,text:'without music.'}]
       const recaptioned=pack({...manifest,cues},audio)
       const recaptionBytes=Buffer.from(await recaptioned.arrayBuffer())
       const fix={job:id(),reply:correction.id,notePath:recaptionPath,archivedNote:archived.id,model:'sol',active:()=>true}
       writeFileSync(recaptionPath,Buffer.from(await pack({...manifest,cues,wave:manifest.wave.map(v=>v+1)},audio).arrayBuffer()))
       await assert.rejects(mobile.run('phone_recaption_animated',fix),/preserve the archived/)
       writeFileSync(recaptionPath,recaptionBytes)
       await assert.rejects(mobile.run('phone_recaption_animated',{...fix,archivedNote:result.id}),/must quote/)
       const requests=webcastRequests.length
       const corrected=await mobile.run('phone_recaption_animated',fix)
       assert(corrected.stored)
       assert.equal(corrected.note.music,'webcast')
       assert.equal(corrected.note.voiceName,'Normal')
       assert.equal(corrected.note.voiceComputer,'macold')
       assert.equal(corrected.note.voiceEngine,'lux')
       const fixedBytes=Buffer.from(await keys.photoOpen(media.get(corrected.id),corrected.id,'pc','note'))
       assert.deepEqual(fixedBytes.subarray(0,corrected.note.projectBytes),recaptionBytes)
       const packets=bytes=>execFileSync('ffmpeg',['-v','error','-i','pipe:0','-map','0:a:0','-c','copy','-f','adts','pipe:1'],{input:bytes,windowsHide:true})
       assert.deepEqual(packets(fixedBytes.subarray(corrected.note.projectBytes)),packets(attachment.subarray(result.note.projectBytes)))
       assert.equal((await mobile.run('phone_recaption_animated',fix)).id,corrected.id)
       assert.equal(webcastRequests.length,requests)
       assert.equal(transfers.length,0)
       console.log('PASS archive-bound recaption preserves AAC packets, THVN media and voice metadata without Webcast or TTS')

       const {clip}=await mobile.run('phone_voice_profile')
       const preparedPath=join(stateRoot,'ready.json')
       const prepared={id:id(),job:id(),reply:correction.id,model:'sol',preparedPath,active:()=>true}
       writeFileSync(join(stateRoot,'ready.attachment'),fixedBytes)
       writeFileSync(preparedPath,JSON.stringify({job:prepared.job,profileId:clip,
         projectBytes:corrected.note.projectBytes,sha256:digest(fixedBytes)}))
       await assert.rejects(mobile.run('phone_send_animated',{...prepared,job:id()}),/does not match this voice request/)
       await assert.rejects(mobile.run('phone_send_animated',{...prepared,ownerWithoutMusic:true}),/prepared voice note/)
       const musicUrl='https://example.org/song.mp3'
       const linked=post(await keys.seal({body:musicUrl+' use this instead'}))
       await until(()=>received.some(m=>m.id===linked.id))
       const ready=await mobile.run('phone_send_animated',prepared)
       assert(ready.stored)
       assert.deepEqual(Buffer.from(await keys.photoOpen(media.get(ready.id),ready.id,'pc','note')),fixedBytes)
       assert.equal((await keys.open(items.find(row=>row.id===ready.id))).author,'sol')
       assert.equal(ready.note.music,'webcast')
       assert.equal(ready.note.voiceEngine,'lux')
       const external={...prepared,id:id(),job:id(),pairedMusicRequest:musicUrl+' use this instead'}
       const externalManifest={job:external.job,profileId:clip,projectBytes:corrected.note.projectBytes,
         sha256:digest(fixedBytes),music:'external',musicUrl,sourceSha256:'f'.repeat(64)}
       const originalManifest=readFileSync(preparedPath)
       writeFileSync(preparedPath,JSON.stringify(externalManifest))
       try{
         await assert.rejects(mobile.run('phone_send_animated',{...external,pairedMusicRequest:'other song'}),/exact audio link/)
         await assert.rejects(mobile.run('phone_send_animated',{...external,ownerWithoutMusic:true}),/prepared voice note/)
         const revision=post(await keys.seal({body:'Yeah, do it.'}))
         await until(()=>received.some(m=>m.id===revision.id))
         const brisk={...external,pairedMusicRequest:'Yeah, do it.',musicFrom:ready.id,reply:revision.id}
         await assert.rejects(mobile.run('phone_send_animated',brisk),/soundtrack or voice/)
         db.prepare('INSERT INTO soundtrack_sources VALUES(?,?,?,?,?,?)').run(ready.id,ready.note.sha256,linked.id,digest(musicUrl),externalManifest.sourceSha256,.0875)
         writeFileSync(preparedPath,JSON.stringify({...externalManifest,musicUrl:'https://other.example.org/song.mp3'}))
         await assert.rejects(mobile.run('phone_send_animated',brisk),/soundtrack or voice/)
         writeFileSync(preparedPath,JSON.stringify({...externalManifest,musicGain:.0875}))
         const revised=await mobile.run('phone_send_animated',brisk)
         assert.equal(revised.note.music,'external')
         assert.equal(revised.note.musicGain,.0875)
         assert.equal(revised.note.musicRequest,linked.id)
         assert.equal(revised.note.musicFrom,ready.id)
         assert.equal(revised.note.sourceSha256,externalManifest.sourceSha256)
         assert.equal((await mobile.run('phone_send_animated',brisk)).id,revised.id)
         console.log('PASS verified volume/pace revision binds owner, exact previous delivery, audio hash and script with no download')
         writeFileSync(preparedPath,JSON.stringify({...externalManifest,sourceSha256:undefined}))
         await assert.rejects(mobile.run('phone_send_animated',external),/soundtrack metadata/)
       }finally{writeFileSync(preparedPath,originalManifest)}
       await assert.rejects(mobile.run('phone_send_animated',{...args,id:id(),musicUrl,pairedMusicRequest:'different'}),/exact audio link/)
       assert.equal((await mobile.run('phone_send_animated',prepared)).id,ready.id)
       assert.equal(webcastRequests.length,requests)
       assert.equal(transfers.length,0)
       console.log('PASS prepared export sends the verified bytes once with the assigned author and original voice metadata')
     }
     const after=webcastRequests.length
     assert.equal((await mobile.run('phone_send_animated',{...args,music:undefined})).id,result.id)
     assert.equal(webcastRequests.length,after)
   }
   console.log('PASS dry THVN plus worker music:false captures '+(liveWebcast?'live':'fixture')+' Webcast, exports encrypted THVN and MP4 with caption intact, honors owner opt-out, and reuses send ID')
 }
 if(process.argv.includes('--render')){
   const dir=join(stateRoot,'checked')
   mkdirSync(dir,{recursive:true})
   // Only synthetic fixtures enter this isolated pairing.
   const selected=await mobile.run('phone_voice_profile')
   post(await keys.seal({body:'Remove',kind:'voiceProfile',action:'forget',profileId:selected.clip}))
   await until(async()=>!(await mobile.run('phone_voice_profile')).selected)
   const clips=[]
   for(const [label,stock] of [['Normal','F4'],['Low voice','M3']]){
     const raw=execFileSync('ffmpeg',['-v','error','-i','work/artifacts/Supertonic-'+stock+'.wav','-ac','1','-ar','48000','-t','7','-f','s16le','pipe:1'],{windowsHide:true})
     const msgId=await submit(true,null,label,raw,48000)
     await until(()=>db.prepare('SELECT id FROM received WHERE id=?').get(msgId))
     const p=await mobile.run('phone_voice_profile',{profile:label})
     assert.equal(p.name,label)
     const req=post(await keys.seal({body:'Make a voice note '+clips.length,voiceProfile:{name:p.name,clip:p.clip}}))
     await until(()=>received.some(m=>m.id===req.id))
     clips.push({profile:p.clip,reply:req.id,label,sourceHash:digest(raw)})
   }
   assert.equal((await mobile.run('phone_voice_profile')).profiles.length,2)
   assert.notEqual(clips[0].profile,clips[1].profile)
   for(const [index,c] of clips.entries()){
     const seen=await mobile.run('phone_voice_profile',{message:c.reply})
     assert.equal(seen.bound,true);assert.equal(seen.clip,c.profile)
     const line='This is the local playback check, from an ordinary rock on a trail.'
     const args={id:id(),job:id(),reply:c.reply,voice:'owner',model:'astra',active:()=>true,parts:[{text:line,speed:.93,pauseMs:250}],backgroundPath:'work/forest-rock.png'}
     await assert.rejects(mobile.run('phone_send_animated',{...args,profile:clips[1-index].label}),/selected voice/)
     await assert.rejects(mobile.run('phone_send_animated',{...args,computer:'pc'}),/macold/)
     const result=await mobile.run('phone_send_animated',args)
     assert.equal(result.computer,'macold')
     assert.equal(result.profileId,c.profile)
     assert.equal(result.note.voiceComputer,'macold')
     assert.equal(transfers.length,index+1)
     assert.deepEqual(transfers.at(-1),{job:args.job,id:args.id,profileId:c.profile,source:c.sourceHash})
     assert.equal((await mobile.run('phone_send_animated',{...args,cues:undefined})).id,result.id)
     assert.equal(transfers.length,index+1)
     assert(result.stored);assert.equal(result.note.voiceName,c.label)
     const bytes=Buffer.from(await keys.photoOpen(media.get(result.id),result.id,'pc','note'))
     assert.equal(digest(bytes),result.note.sha256)
     const {m,audio}=await unpack(new Blob([bytes.subarray(0,result.note.projectBytes)]))
     assert.equal(m.cues[0].text,line)
     assert(m.seconds>1.55&&m.seconds<15,'Unusable duration '+m.seconds)
     const wav=Buffer.from(await audio.arrayBuffer())
     assert.equal(wav.readUInt32LE(24),48000)
     const path=join(dir,String(index))
     writeFileSync(path+'.wav',wav)
     writeFileSync(path+'.dat',bytes)
     writeFileSync(path+'.json',JSON.stringify({sourceHash:c.sourceHash,note:result.note}))
     console.log('PASS selected '+c.label+' for '+m.seconds.toFixed(2)+'s. WAV and encrypted THVN/MP4 checked.')
   }
 }
}finally{mobile.stop();db.close();globalThis.fetch=original}
