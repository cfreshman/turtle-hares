import {execFile} from 'node:child_process'
import {mkdtemp,writeFile,readFile,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {pack,unpack} from './format.mjs'
import {externalAudio,musicMetadata} from './external-music.mjs'

const ffmpeg=promisify(execFile)
const origin='https://webcast.social'
export const cyrusWebcast=origin+'/@cyrus.m3u8'
export const webcastMusicGain=0.05
export const webcastSpeechGainDb=1.5
const formats={'audio/wav':'wav','audio/mpeg':'mp3','audio/mp4':'mov','audio/webm':'matroska','audio/ogg':'ogg','audio/flac':'flac'}
const noMusic=/(?:\bwithout\s+music\b|\bno\s+(?:background\s+)?music\b)/i

export function webcastURL(text){
 if(typeof text!=='string'||text.length>160)throw Error('Enter a Webcast station playlist URL.')
 const value=text.trim()
 if(!value)return ''
 if(!/^https:\/\/webcast\.social\/@[\w.-]+\.m3u8$/i.test(value))throw Error('Use a Webcast URL like https://webcast.social/@cyrus.m3u8.')
 return new URL(value).href
}

export function requestsNoMusic(request){
 return noMusic.test(request||'')
}

// Only consume the station's MPEG-TS media playlist. Other URI-bearing HLS
// directives never reach FFmpeg. In particular, this tool does not fetch keys.
function readPlaylist(text,station){
 const lines=text.trim().split(/\r?\n/).map(s=>s.trim())
 if(lines[0]!=='#EXTM3U')throw Error('Webcast did not return a playlist.')
 const number=tag=>Number(lines.find(s=>s.startsWith(tag))?.slice(tag.length))
 const first=number('#EXT-X-MEDIA-SEQUENCE:'),target=number('#EXT-X-TARGETDURATION:')
 if(!Number.isSafeInteger(first)||first<0||!Number.isInteger(target)||target<1||target>60)throw Error('Webcast did not return a live media playlist.')
 const segments=[]
 let duration,discontinuity=false
 const prefix='/hls/'+new URL(station).pathname.slice(2,-5)+'/'
 for(const line of lines){
   if(line.startsWith('#EXTINF:'))duration=Number(line.slice(8).split(',')[0])
   else if(line==='#EXT-X-DISCONTINUITY')discontinuity=true
   else if(/^#EXT-X-(?:KEY|SESSION-KEY|MAP|BYTERANGE):/.test(line))throw Error('This Webcast playlist format is unsupported.')
   else if(line&&!line.startsWith('#')){
     const url=new URL(line,origin)
     const path=url.pathname
     if(url.origin!==origin||url.username||url.password||url.search||url.hash||!path.startsWith(prefix)||
       !/^[\w-]+\/segment-\d+\.ts$/.test(path.slice(prefix.length))||!(duration>0&&duration<=target+1)){
       throw Error('Webcast returned an unsupported audio segment.')
     }
     segments.push({seq:first+segments.length,url:url.href,duration,discontinuity})
     duration=undefined;discontinuity=false
   }
 }
 return {target,segments,ended:lines.includes('#EXT-X-ENDLIST')}
}

async function boundedRead(fetcher,url,max,signal){
 const response=await fetcher(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(8500)])})
 if(!response.ok||!response.body)throw Error('Webcast returned HTTP '+response.status+'.')
 const reader=response.body.getReader(),chunks=[]
 let size=0
 try{
   while(true){
     const {value,done}=await reader.read()
     if(done)return Buffer.concat(chunks,size)
     size+=value.length
     if(size>max)throw Error('The Webcast response exceeded its size limit.')
     chunks.push(value)
   }
 }finally{await reader.cancel().catch(()=>{})}
}

async function capture(station,seconds,dir,{fetcher=fetch,sleep=wait}={}){
 station=webcastURL(station)
 if(!station||!Number.isFinite(seconds)||seconds<.05||seconds>3600)throw Error('Choose a station and a duration between 0.05 seconds and one hour.')
 const signal=AbortSignal.timeout(Math.ceil(seconds*1000)+25000)
 let next,available=0,total=0
 const list=['#EXTM3U','#EXT-X-VERSION:3','#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-PLAYLIST-TYPE:VOD']
 while(available<seconds+.25){
   const data=await boundedRead(fetcher,station,131072,signal)
   const {target,segments,ended}=readPlaylist(data.toString(),station)
   if(ended||!segments.length)throw Error('Webcast is not playing live.')
   if(next===undefined){
     next=segments.at(-1).seq
     list.push('#EXT-X-TARGETDURATION:'+target)
   }
   if(segments[0].seq>next)throw Error('Webcast skipped part of the live clip. Try again.')
   for(const entry of segments){
     if(entry.seq<next)continue
     const name='segment-'+entry.seq+'.ts'
     const media=await boundedRead(fetcher,entry.url,8388608,signal)
     total+=media.length
     if(total>134217728)throw Error('The Webcast clip is too large.')
     await writeFile(join(dir,name),media,{flag:'wx'})
     if(entry.discontinuity)list.push('#EXT-X-DISCONTINUITY')
     list.push('#EXTINF:'+entry.duration+',',name)
     available+=entry.duration;next=entry.seq+1
     if(available>=seconds+.25)break
   }
   if(available<seconds+.25)await sleep(Math.min(target*500,3000),undefined,{signal})
 }
 const playlist='clip.m3u8'
 await writeFile(join(dir,playlist),list.concat('#EXT-X-ENDLIST','').join('\n'))
 return playlist
}

const base=['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','file,pipe']
const hls=['-f','hls','-allowed_extensions','ts']
async function withClip(station,seconds,options,encode){
 const dir=await mkdtemp(join(tmpdir(),'th-webcast-'))
 try{
   const playlist=await capture(station,seconds,dir,options)
   return await encode(playlist,dir)
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
export function clipWebcast(station,seconds,options){
 return withClip(station,seconds,options,async(playlist,dir)=>{
   const out=join(dir,'clip.wav')
   await ffmpeg('ffmpeg',[...base,...hls,'-i',playlist,'-map','0:a:0','-t',String(seconds),'-ac','2','-ar','48000','-c:a','pcm_s16le',out],
     {cwd:dir,windowsHide:true,timeout:90000})
   return readFile(out)
 })
}
export async function mixWebcast(bytes,station,options){
 const {m,audio,visual}=await unpack(new Blob([bytes]))
 return withClip(station,m.seconds,options,(playlist,dir)=>mixTracks({m,audio,visual},dir,[...hls,'-i',playlist]))
}

export async function mixExternal(bytes,url,options){
 const note=await unpack(new Blob([bytes]))
 if(!Number.isFinite(note.m.seconds)||note.m.seconds<.05||note.m.seconds>3600)throw Error('Unsupported voice note duration.')
 const {data,format,sourceSha256}=await externalAudio(url,options)
 const dir=await mkdtemp(join(tmpdir(),'th-soundtrack-'))
 try{
   await writeFile(join(dir,'music'),data,{flag:'wx'})
   // Decode only a forced, local audio container. Reject silent failures instead of sending a dry note.
   const duration=String(note.m.seconds)
   await ffmpeg('ffmpeg',[...base,'-xerror','-f',format,'-i','music','-map','0:a:0','-vn','-sn','-dn','-t',duration,
     '-ac','2','-ar','48000','-c:a','pcm_s16le','-map_metadata','-1','bed.wav'],{cwd:dir,windowsHide:true,timeout:90000})
   if((await stat(join(dir,'bed.wav'))).size<4096)throw Error('Empty soundtrack.')
   const project=await mixTracks(note,dir,['-stream_loop','-1','-t',duration,'-f','wav','-i','bed.wav'])
   return {project,metadata:musicMetadata(url,sourceSha256)}
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}

async function mixTracks({m,audio,visual},dir,bed){
   const speech=join(dir,'voice'),out=join(dir,'mix.m4a'),duration=String(m.seconds)
   await writeFile(speech,new Uint8Array(await audio.arrayBuffer()))
   const fade=Math.min(.12,m.seconds/4)
   const filter='[0:a]aresample=48000,volume='+webcastSpeechGainDb+'dB,apad,atrim=duration='+duration+'[speech];'+
     '[1:a]aresample=48000,volume='+webcastMusicGain+',atrim=duration='+duration+',afade=d='+fade+
     ',afade=t=out:st='+(m.seconds-fade)+':d='+fade+'[bed];'+
     '[speech][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[out]'
   await ffmpeg('ffmpeg',[...base,'-f',formats[audio.type],'-i',speech,'-protocol_whitelist','file,pipe',...bed,
     '-filter_complex',filter,'-map','[out]','-map_metadata','-1','-t',duration,'-ac','2','-c:a','aac','-b:a','160k','-movflags','+faststart',out],
     {cwd:dir,windowsHide:true,timeout:90000})
   const mix=await readFile(out)
   const project=pack(m,new Blob([mix],{type:'audio/mp4'}),visual)
   return Buffer.from(await project.arrayBuffer())
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [, ,station,duration,output]=process.argv
 if(!output?.endsWith('.wav'))throw Error('Usage: node webcast.mjs https://webcast.social/@station.m3u8 seconds output.wav')
 await writeFile(output,await clipWebcast(station,Number(duration)),{flag:'wx'})
}
