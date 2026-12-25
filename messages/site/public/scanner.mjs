import {scanProof} from './keys.mjs'
const $=id=>document.getElementById(id)
let active=0,camera,decoder
function stop(){
  active++
  if(camera)camera.getTracks().forEach(t=>t.stop())
  camera=null;$('finder').srcObject=null
}
function jsDecoder(){
  if(window.jsQR)return Promise.resolve(window.jsQR)
  if(!decoder)decoder=new Promise((ok,no)=>{
    const script=document.createElement('script')
    script.src='/jsQR.js';script.onload=()=>ok(window.jsQR);script.onerror=()=>{decoder=null;no(Error('The QR reader is unavailable.'))}
    document.head.append(script)
  })
  return decoder
}
const pause=ms=>new Promise(r=>setTimeout(r,ms))
async function read(stream,serial){
 const video=$('finder');video.srcObject=stream
 await video.play()
 const detector=window.BarcodeDetector?new BarcodeDetector({formats:['qr_code']}):null
 const js=detector?null:await jsDecoder()
 const cv=document.createElement('canvas'),ctx=cv.getContext('2d',{willReadFrequently:true})
 cv.width=cv.height=540
 while(active===serial){
   await pause(120)
   if(active!==serial)break
   if(video.readyState<2||!video.videoWidth)continue
   const size=Math.min(video.videoWidth,video.videoHeight)
   ctx.drawImage(video,(video.videoWidth-size)/2,(video.videoHeight-size)/2,size,size,0,0,540,540)
   const raw=detector?(await detector.detect(cv))[0]?.rawValue:js(ctx.getImageData(0,0,540,540).data,540,540,{inversionAttempts:'dontInvert'})?.data
   if(/^THC1\.[a-zA-Z0-9_-]+$/.test(raw||''))return {companion:raw}
   const code=/^TH1\.([a-zA-Z0-9_-]{22})\.([a-zA-Z0-9_-]{43})$/.exec(raw||'')
   if(code)return {link:code[1],secret:code[2]}
 }
}
export function scanner({enroll,api,success,companion=false}){
 const panel=$('reader'),state=$('scanStatus')
 panel.onclose=stop
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&camera)panel.close()})
 async function run(){
   if(panel.open)return
   panel.showModal()
   $('finder').hidden=false
   const serial=++active
   state.textContent=companion?'Scan the companion QR shown on your desktop.':'Scan the QR from your own Codex conversation. This replaces any other connected device.'
   try{
     const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
     if(active!==serial){stream.getTracks().forEach(t=>t.stop());return}
     camera=stream
     const match=await read(stream,serial)
     stream.getTracks().forEach(t=>t.stop());camera=null
     if(!match||active!==serial)return
     if(companion){
       if(!match.companion)throw Error('Scan a Turtle Hares companion link.')
       $('finder').hidden=true;state.textContent='Authorizing this companion…'
       await success(match.companion);return
     }
     $('finder').hidden=true;state.textContent='Checking with your PC…'
     const {code}=await enroll(),proof=await scanProof(match.secret,match.link,code)
     const link=match.link
     if(!panel.open||active!==serial)return
     await api('qr-claim',{link,code,proof})
     for(let i=0;i<30&&panel.open&&active===serial;i++){
       await pause(1400)
       const r=await api('qr-state',{link})
       if(r.status==='other')throw Error('Another device is already paired. It is still connected. Ask Codex before switching devices.')
       if(r.status==='invalid')throw Error('That code did not match. Request a new QR.')
       if(r.status==='paired'){
         state.textContent='Paired with your PC.'
         await success();return
       }
     }
     if(panel.open)state.textContent='Waiting for the PC. Reopen the app to check the connection.'
   }catch(e){
     if(camera)camera.getTracks().forEach(t=>t.stop())
     camera=null;$('finder').hidden=true
     state.textContent=e.name==='NotAllowedError'?'Allow camera access in Settings, or use the text code.':e.message||'Could not scan. Try the text code.'
   }
 }
 if(companion)$('linkDevice').onclick=run
 else $('scan').onclick=$('scanAgain').onclick=run
}
