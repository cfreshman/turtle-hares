import {readFile,lstat,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {extname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile,spawn} from 'node:child_process'
import {isDeepStrictEqual,promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {unpack,pack,peaks} from './format.mjs'
import {alignCaptions,verifyRenderedTake} from './captions.mjs'
const limit=19200000
const run=promisify(execFile)
const images={'.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp4':'video/mp4','.webm':'video/webm'}
const sounds={'.wav':['wav','audio/wav'],'.mp3':['mp3','audio/mpeg'],'.m4a':['mov','audio/mp4'],'.ogg':['ogg','audio/ogg'],'.flac':['flac','audio/flac']}
async function load(path){
 const s=await lstat(path)
 if(!s.isFile()||s.size>limit)throw Error('Choose an ordinary media file under 19.2 MB.')
 return readFile(path)
}

async function prependSilence(source,format,ms){
 const dir=await mkdtemp(join(tmpdir(),'th-lead-'))
 try{
   const input=join(dir,'voice'),output=join(dir,'padded.wav')
   await writeFile(input,source)
   await run('ffmpeg',['-v','error','-nostdin','-protocol_whitelist','file,pipe','-f',format,'-i',input,
     '-map','0:a:0','-af','adelay='+ms+':all=1','-c:a','pcm_s16le',output],{windowsHide:true,timeout:90000})
   return new Blob([await readFile(output)],{type:'audio/wav'})
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
export async function prepareRecaption(original,notePath){
 const before=await unpack(new Blob([original]))
 const {bytes}=await prepareNote({notePath})
 const after=await unpack(new Blob([bytes]))
 const {cues:oldCues,...oldManifest}=before.m
 const {cues,...manifest}=after.m
 const script=items=>items.map(cue=>cue.text).join(' ').replace(/\s+/gu,' ').trim()
 const same=async(a,b)=>a&&b?Buffer.from(await a.arrayBuffer()).equals(Buffer.from(await b.arrayBuffer())):a===b
 if(!isDeepStrictEqual(manifest,oldManifest)||!await same(before.audio,after.audio)||!await same(before.visual,after.visual)||script(cues)!==script(oldCues)){
   throw Error('A caption correction must preserve the archived audio, artwork, timing, waveform and script.')
 }
 if(isDeepStrictEqual(cues,oldCues))throw Error('The caption track is unchanged.')
 return bytes
}

export async function loadPreparedAttachment(path,job){
 if(extname(path).toLowerCase()!=='.json')throw Error('Choose a prepared voice-note manifest.')
 const {job:bound,profileId,projectBytes,sha256,music='webcast',musicUrl,sourceSha256,musicGain}=JSON.parse(await load(path))
 if(musicGain!==undefined&&(!Number.isFinite(musicGain)||musicGain<=0||musicGain>1))throw Error('Invalid prepared music gain.')
 if(music==='external'?(!musicUrl||!/^[a-f0-9]{64}$/.test(sourceSha256||'')):music!=='webcast'||musicUrl||sourceSha256)throw Error('Invalid prepared soundtrack metadata.')
 if(bound!==job||!Number.isSafeInteger(projectBytes)||projectBytes<=12||
   !/^[0-9a-f-]{36}$/u.test(profileId??'')||!/^[0-9a-f]{64}$/u.test(sha256??'')){
   throw Error('The prepared note does not match this voice request.')
 }
 const attachment=await load(path.slice(0,-5)+'.attachment')
 if(attachment.subarray(projectBytes+4,projectBytes+8).toString()!=='ftyp'||
   createHash('sha256').update(attachment).digest('hex')!==sha256){
   throw Error('The prepared voice note does not match its manifest.')
 }
 const {m}=await unpack(new Blob([attachment.subarray(0,projectBytes)]))
 return {attachment,projectBytes,sha256,profileId,m,music,musicUrl,sourceSha256,musicGain}
}

export async function prepareNote(args,voice,performanceCues){
 if(args.notePath){
   if(args.audioPath||voice||args.backgroundPath||args.cues||args.title||args.aspect)throw Error('Choose one existing note or build a new one.')
   if(extname(args.notePath).toLowerCase()!=='.thvn')throw Error('Expected a .thvn file.')
   const bytes=await load(args.notePath)
   const {m}=await unpack(new Blob([bytes]))
   return {m,bytes}
 }
 const source=voice?Buffer.from(voice):await load(args.audioPath)
 const format=voice?sounds[source.subarray(0,4).toString()==='RIFF'?'.wav':'.m4a']:sounds[extname(args.audioPath).toLowerCase()]
 if(!format)throw Error('Use a voice recording in WAV, M4A, MP3, FLAC or Ogg.')
 let visual=null
 if(args.backgroundPath){
   const type=images[extname(args.backgroundPath).toLowerCase()]
   if(!type)throw Error('Use a JPEG, PNG, WebP, MP4 or WebM background.')
   visual=new Blob([await load(args.backgroundPath)],{type})
 }
 const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-protocol_whitelist','pipe','-f',format[0],'-i','pipe:0','-t','3601','-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],{windowsHide:true,timeout:90000})
 child.stdin.on('error',()=>{});child.stderr.resume()
 const result=new Promise((ok,no)=>{child.on('error',no);child.on('close',ok)})
 child.stdin.end(source)
 const buf=[]
 for await(const part of child.stdout)buf.push(part)
 if(await result!==0||!buf.length)throw Error('Unable to decode the recording. Use a WAV with a voice track.')
 let pcm=Buffer.concat(buf),seconds=pcm.length/16000
 let recording=new Blob([source],{type:format[1]})
 let cues=args.cues??performanceCues
 if(args.parts?.length){
   const script=args.parts.map(part=>part.text.replace(/<(laugh|sigh|breath)>/ig,'').trim()).filter(Boolean).join(' ')
   if(script){
     let quietBytes=0
     // Ignore only the dry lead-in below -50 dBFS when measuring room for the first caption.
     while(quietBytes<pcm.length&&Math.abs(pcm.readInt16LE(quietBytes))<104)quietBytes+=2
     const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2)
     const verified=await verifyRenderedTake(recording,script,seconds,{
       manualCues:args.cues,leadingSilence:quietBytes/16000,wave:peaks(samples,Math.ceil(seconds*100))
     })
     cues=verified.cues
     if(verified.preRollMs){
       recording=await prependSilence(source,format[0],verified.preRollMs)
       pcm=Buffer.concat([Buffer.alloc(16*verified.preRollMs),pcm])
       seconds=pcm.length/16000
     }
   }
 }else if(!args.cues&&cues?.length)cues=await alignCaptions(recording,cues,seconds)
 const wave=peaks(new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2),Math.max(720,Math.min(8192,Math.round(seconds*12))))
 const m={wave,seconds,aspect:args.aspect||[1,1],title:args.title||'',cues:cues||[]}
 const file=pack(m,recording,visual)
 if(file.size>limit)throw Error('For phone delivery the full note must fit within 19.2 MB.')
 return {m,bytes:Buffer.from(await file.arrayBuffer())}
}
