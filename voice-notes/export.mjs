import {createCanvas,GlobalFonts} from '@napi-rs/canvas'
import {readFile,writeFile,mkdtemp,rm,copyFile} from 'node:fs/promises'
import {constants} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {unpack,dimensions} from './format.mjs'
import {paint} from './paint.mjs'
import {voiceFrameRate} from './captions.mjs'
const run=promisify(execFile)
GlobalFonts.registerFromPath(fileURLToPath(new URL('../public/vendor/noto-sans-mono.ttf',import.meta.url)),'Noto')
const formats={'audio/wav':'wav','audio/mpeg':'mp3','audio/mp4':'mov','audio/flac':'flac','audio/webm':'matroska','audio/ogg':'ogg','video/mp4':'mov','video/webm':'matroska','image/jpeg':'jpeg_pipe','image/png':'png_pipe','image/webp':'webp_pipe'}
const restricted=['-protocol_whitelist','file,pipe','-threads','2']
async function probe(path,type,signal){
 const {stdout}=await run('ffprobe',['-v','error',...restricted,'-f',formats[type],'-show_entries','format=duration:stream=codec_type,width,height','-of','json',path],{windowsHide:true,timeout:20000,signal})
 return JSON.parse(stdout)
}
export async function voiceAttachment(bytes,{archivedMovie}={}){
 const dir=await mkdtemp(join(tmpdir(),'th-attachment-'))
 const path=join(dir,'message.mp4')
 try{
   const archivedAudioPath=archivedMovie?join(dir,'archived.mp4'):undefined
   if(archivedAudioPath)await writeFile(archivedAudioPath,archivedMovie)
   await exportNote(new Blob([bytes]),path,{archivedAudioPath})
   const movie=await readFile(path)
   const attachment=Buffer.concat([bytes,movie])
   if(attachment.length>19200000)throw Error('The animated note and MP4 together exceed the phone attachment limit. Use a shorter recording or smaller background.')
   return {attachment,projectBytes:bytes.length}
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
export async function exportNote(file,destination,{signal,progress=()=>{},archivedAudioPath}={}){
 const {m,audio,visual}=await unpack(file)
 const [w,h]=dimensions(...m.aspect)
 const root=await mkdtemp(join(tmpdir(),'turtle-voice-'))
 try{
   const voice=join(root,'recording'),back=join(root,'background'),output=join(root,'render.mp4')
   await Promise.all([writeFile(voice,new Uint8Array(await audio.arrayBuffer())),visual?writeFile(back,new Uint8Array(await visual.arrayBuffer())):null])
   const [a,b]=await Promise.all([probe(voice,audio.type,signal),visual?probe(back,visual.type,signal):null])
   const length=Number(a.format?.duration)
   if(!a.streams.some(s=>s.codec_type==='audio')||Number.isFinite(length)&&Math.abs(length-m.seconds)>.35)throw Error('Check the duration and contents of your recording.')
   const track=b?.streams.find(s=>s.codec_type==='video')
   if(b&&(!track||!track.width||track.width*track.height>40000000))throw Error('The selected background is unavailable or too large.')
   const fps=voiceFrameRate,total=Math.ceil(m.seconds*fps)
   const canvas=createCanvas(w,h),ctx=canvas.getContext('2d')
   const args=['-hide_banner','-loglevel','error','-nostdin','-filter_complex_threads','2','-f','rawvideo','-pixel_format','rgba','-video_size',w+'x'+h,'-framerate',String(fps),'-i','pipe:0',...restricted,'-f',formats[audio.type],'-i',voice]
   if(visual){
     const still=visual.type.startsWith('image/')
     const repeat=still?['-loop','1','-framerate',String(fps)]:['-stream_loop','-1']
     args.push(...restricted,...repeat,'-f',formats[visual.type],'-i',back,'-filter_complex','[2:v:0]fps='+fps+',scale='+w+':'+h+':force_original_aspect_ratio=increase:flags=lanczos,crop='+w+':'+h+',setsar=1,format=rgba[base];[base][0:v:0]overlay=shortest=1:format=auto,format=yuv420p[out]')
   }
   if(archivedAudioPath)args.push(...restricted,'-f','mov','-i',archivedAudioPath)
   const audioTrack=archivedAudioPath?(visual?'3:a:0':'2:a:0'):'1:a:0'
   const audioCodec=archivedAudioPath?['-c:a','copy']:['-c:a','aac','-b:a','192k','-ar','48000']
   args.push('-map',visual?'[out]':'0:v:0','-map',audioTrack,'-map_metadata','-1','-t',String(m.seconds),'-c:v','libx264','-threads','3','-preset','veryfast','-crf','17','-pix_fmt','yuv420p',...audioCodec,'-movflags','+faststart',output)
   const encoder=spawn('ffmpeg',args,{stdio:['pipe','ignore','pipe'],windowsHide:true,signal})
   let diagnostic='',fault
   encoder.stderr.on('data',b=>{diagnostic=(diagnostic+b.toString()).slice(-850)})
   encoder.stdin.on('error',e=>{fault=e})
   const closed=new Promise(resolve=>{
     encoder.on('error',error=>{fault=error})
     encoder.on('close',resolve)
   })
   try{
     for(let i=0;i<total;i++){
       signal?.throwIfAborted()
       if(fault)throw fault
       paint(ctx,m,i/fps,visual?undefined:null)
       const {data}=ctx.getImageData(0,0,w,h)
       await new Promise((resolve,reject)=>encoder.stdin.write(Buffer.from(data.buffer,data.byteOffset,data.byteLength),error=>error?reject(error):resolve()))
       if(i%15===0)progress((i+1)/total)
     }
     encoder.stdin.end()
     if(await closed!==0)throw Error('Encoder stopped.')
   }catch(err){encoder.kill();await closed;throw Error(diagnostic||err.message)}
   const meta=await probe(output,'video/mp4',signal)
   if(!meta.streams.some(s=>s.codec_type==='video'&&s.width===w&&s.height===h)||!meta.streams.some(s=>s.codec_type==='audio')||Math.abs(Number(meta.format?.duration)-m.seconds)>.12)throw Error('The MP4 did not match the note.')
   await copyFile(output,destination,constants.COPYFILE_EXCL)
   progress(1)
   return {width:w,height:h,frames:total,seconds:m.seconds}
 }finally{await rm(root,{recursive:true,force:true,maxRetries:3})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [, ,input,dest]=process.argv
 if(!input||!dest?.endsWith('.mp4'))throw Error('Usage: node export.mjs input.thvn output.mp4')
 console.log(await exportNote(new Blob([await readFile(input)]),dest))
}
