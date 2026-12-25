// A recognizer can emit a better hypothesis after stop(), even after its end event.
export function browserSpeech(Recognizer,{publish,phase,finished,language,grace=1500,finalDelay=250,deadline=7000}){
 const recognizer=new Recognizer()
 let last='',closed=false,stopping=false,ended=false,quiet,expire,warning=''
 recognizer.lang=language||'en-US'
 recognizer.continuous=true;recognizer.interimResults=true
 let running=false,startup
 const heard=()=>{
   if(!running&&!closed&&!ended&&!stopping){running=true;clearTimeout(startup);phase('Listening…')}
 }
 if(!('onaudiostart' in recognizer))recognizer.onstart=heard
 recognizer.onaudiostart=heard
 function done(error=''){
   if(closed)return
   closed=true;clearTimeout(startup);clearTimeout(quiet);clearTimeout(expire)
   recognizer.onstart=recognizer.onaudiostart=recognizer.onresult=recognizer.onend=recognizer.onerror=null
   try{recognizer.abort()}catch{}
   finished(last,error||warning)
 }
 function settle(ms){
   clearTimeout(quiet);quiet=setTimeout(()=>done(),ms)
 }
 function finishing(){
   phase('Finishing…')
   if(!expire)expire=setTimeout(()=>done('Speech did not finish. Check your draft before sending.'),deadline)
 }
 recognizer.onresult=event=>{
   if(closed)return
   heard()
   const parts=Array.from(event.results)
   const text=parts.map(r=>r[0]?.transcript?.trim()||'').filter(Boolean).join(' ').replace(/\s+([.,!?;:])/g,'$1').trim()
   if(text){last=text;publish(last)}
   if(ended)settle(parts.length&&parts.every(r=>r.isFinal)?finalDelay:grace)
 }
 recognizer.onerror=event=>{
   if(closed)return
   stopping=true
   if(event.error==='not-allowed'||event.error==='service-not-allowed')return done('Allow dictation in browser settings or select PC in Settings.')
   if(event.error==='no-speech'&&!last)warning='No words detected. Try speaking again.'
   else if(!['aborted','no-speech'].includes(event.error))warning='Browser dictation stopped. Try PC dictation in Settings.'
   finishing()
 }
 recognizer.onend=()=>{if(!closed&&!ended){ended=true;finishing();settle(grace)}}
 return {
   start(){
     phase('Opening mic…')
     startup=setTimeout(()=>{if(!running)done('Speech recognition did not start. Try Whisper on my PC in Settings.')},9000)
     try{recognizer.start()}catch(e){clearTimeout(startup);throw e}
   },
   stop(){
     if(closed||ended||stopping)return
     stopping=true;finishing()
     try{recognizer.stop()}catch{if(!ended){ended=true;settle(grace)}}
   },
   cancel(){if(closed)return;closed=true;clearTimeout(startup);clearTimeout(quiet);clearTimeout(expire);try{recognizer.abort()}catch{}}
 }
}
export function toPCM(frames,rate,partial=false){
 const total=frames.reduce((n,a)=>n+a.length,0)
 if(!Number.isFinite(rate)||rate<8000||!total)throw Error('No samples.')
 const raw=new Float32Array(total)
 let at=0,peak=0
 for(const frame of frames){
   raw.set(frame,at);at+=frame.length
   for(const x of frame)peak=Math.max(peak,Math.abs(x))
 }
 if(!partial&&total/rate<.2)throw Error('Recording was too short. Try a longer phrase.')
 if(!partial&&peak<.002)throw Error('The microphone opened but picked up no sound. Check your input device.')
 const ratio=rate/16000
 const inputStart=partial?.input||0,outputStart=partial?.output||0
 const n=Math.min(9600000,Math.floor((total+inputStart)*16000/rate))-outputStart
 const pcm=new Int16Array(n),gain=partial?1:Math.max(1,Math.min(7,.75/peak))
 for(let i=0;i<n;i++){
   const a=Math.floor((i+outputStart)*ratio)-inputStart,b=Math.min(raw.length,Math.max(a+1,Math.floor((i+outputStart+1)*ratio)-inputStart))
   let sum=0
   for(let j=a;j<b;j++)sum+=raw[j]
   pcm[i]=Math.round(Math.max(-1,Math.min(1,gain*sum/(b-a)))*32767)
 }
 if(partial&&typeof partial==='object'){
   partial.output=outputStart+n
   partial.input=Math.floor(partial.output*ratio)
   partial.rest=raw.slice(partial.input-inputStart)
 }
 return pcm.buffer
}
export function pcSpeech({phase,finished,upload,level,chunk}){
 let stream,processor,source,context,mute,closed=false,stopped=false,clock,timer,since=0,count=0,ready=false,active=false
 let queue=[],partial=[],pending=0
 // Only transcription uses Whisper's 16 kHz and normalized gain. Preserve
 // one discrete input channel at its original level for playback and speech.
 let original=[],frames=0
 const progress={input:0,output:0}
 function release(){
   clearTimeout(clock);clearTimeout(timer)
   if(processor?.port)processor.port.onmessage=null
   if(processor)processor.onaudioprocess=null
   for(const n of [source,processor,mute])try{n?.disconnect()}catch{}
   stream?.getTracks().forEach(t=>{t.onended=null;t.stop()})
   if(context&&context.state!=='closed')context.close().catch(()=>{})
 }
 function fail(reason){
   if(closed)return
   closed=true;release();queue=[];finished('',reason)
 }
 function flushPartial(final){
   if(!pending)return
   const pcm=new Uint8Array(toPCM(partial,context.sampleRate,progress))
   queue.push(pcm)
   if(chunk)for(let i=0;i<pcm.length;i+=15500)chunk(pcm.slice(i,i+15500),final)
   partial=progress.rest.length?[progress.rest]:[];pending=0
 }
 function samples(data){
   if(closed||!data?.length)return
   if(!ready){ready=true;clearTimeout(timer);if(!stopped)phase('Listening · PC')}
   const n=Math.min(data.length,context.sampleRate*600-frames)
   if(n>0&&context.sampleRate<=48000){
     const copy=new Int16Array(n)
     for(let i=0;i<n;i++)copy[i]=Math.max(-32768,Math.min(32767,Math.round(data[i]*32768)))
     original.push(copy);frames+=n
   }
   count+=data.length;partial.push(data);pending+=data.length
   if(pending>=context.sampleRate*.32)flushPartial(stopped)
   if(Date.now()-since>50){
     let sum=0;for(const sample of data)sum+=sample*sample
     const rms=Math.sqrt(sum/data.length)
     level?.(Math.max(0,Math.min(1,(20*Math.log10(rms+0.000001)+62)/50)))
     since=Date.now()
   }
   if(!stopped&&count/context.sampleRate>=600)stop()
 }
 async function finish(){
   if(closed||active)return
   active=true
   flushPartial(true)
   release()
   let bytes
   try{
     const total=queue.reduce((n,data)=>n+data.byteLength,0)
     if(total<6400)throw Error('Recording was too short. Try a longer phrase.')
     const recording=new Uint8Array(total)
     let pos=0;for(const pcm of queue){recording.set(pcm,pos);pos+=pcm.byteLength}
     const samples=new Int16Array(recording.buffer);let peak=0
     for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]))
     if(peak<66)throw Error('The microphone opened but picked up no sound. Check your input device.')
     const gain=Math.max(1,Math.min(7,24575/peak))
     if(gain>1)for(let i=0;i<samples.length;i++)samples[i]=Math.round(samples[i]*gain)
     bytes=recording.buffer
   }catch(e){fail(e.message);return}finally{queue=[];partial=[]}
   phase('Transcribing on PC…')
   try{
     const rate=context.sampleRate
     let take
     if(frames){
       const raw=new Int16Array(frames)
       let at=0
       for(const part of original){raw.set(part,at);at+=part.length}
       take={pcm:new Uint8Array(raw.buffer),rate}
     }
     original=[]
     const text=await upload(bytes,take||{pcm:new Uint8Array(bytes),rate:16000})
     if(!closed){closed=true;finished(text,'')}
   }catch(e){fail(e?.friendly||'Audio captured. Could not transfer it to the PC. Check your connection.')}
 }
 function stop(){
   if(stopped||closed||!ready)return
   stopped=true;phase('Finishing…')
   if(processor.port){
     processor.port.postMessage('finish')
     timer=setTimeout(finish,450)
   }else timer=setTimeout(finish,95)
 }
 return {
  async start(){
   try{
     phase('Opening mic…')
     if(!navigator.mediaDevices?.getUserMedia)return fail('Microphone access is unavailable in this browser. Open the Home Screen app.')
     const Audio=window.AudioContext||window.webkitAudioContext
     if(!Audio)return fail('This browser cannot record audio. Try browser dictation.')
     context=new Audio()
     const request=navigator.mediaDevices.getUserMedia({audio:{
       echoCancellation:false,noiseSuppression:false,autoGainControl:false
     },video:false})
     context.resume().catch(()=>{})
     timer=setTimeout(()=>fail('The microphone did not open. Allow microphone access and try again.'),25000)
     stream=await request
     if(closed){release();return}
     clearTimeout(timer)
     const track=stream.getAudioTracks()[0]
     if(!track)return fail('No audio input found.')
     track.onended=()=>{if(ready)stop();else fail('The microphone stopped before recording. Tap the mic to retry.')}
     if(context.state!=='running')context.resume().catch(()=>{})
     source=context.createMediaStreamSource(stream)
     mute=context.createGain();mute.gain.value=0
     if(context.audioWorklet&&window.AudioWorkletNode)try{
       await context.audioWorklet.addModule('/pcm.js')
       if(closed)return
       processor=new AudioWorkletNode(context,'th-mic',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit',channelInterpretation:'discrete'})
       processor.port.onmessage=e=>e.data==='finished'?finish():samples(e.data)
     }catch{processor=null}
     if(!processor){
       processor=context.createScriptProcessor(2048,1,1)
       processor.onaudioprocess=e=>samples(e.inputBuffer.getChannelData(0).slice())
     }
     // As in Post Co, take channel zero directly. A mono WAV routes to both ears.
     if(context.createChannelSplitter){
       const splitter=context.createChannelSplitter(1)
       source.connect(splitter);splitter.connect(processor,0,0)
     }else source.connect(processor)
     processor.connect(mute);mute.connect(context.destination)
     timer=setTimeout(()=>{if(!ready)fail('Mic opened but returned no audio. Check microphone permissions and reopen the app.')},5000)
     clock=setTimeout(stop,600000)
   }catch(e){
     const causes={'NotAllowedError':'Microphone blocked. Allow microphone access for this site in iPhone Settings.','NotFoundError':'No microphone found.','NotReadableError':'The microphone is in use by another app.'}
     fail(causes[e?.name]||'The microphone did not start ('+(e?.name||'unknown')+'). Try browser dictation in Settings.')
   }
  },
  stop,cancel(){closed=true;release();queue=[];original=[]}
 }
}
