import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Readable} from 'node:stream'
import {externalAudio,requestedTrack} from '../voice-notes/external-music.mjs'
import {mixExternal,cyrusWebcast,clipWebcast,mixWebcast,webcastURL,requestsNoMusic} from '../voice-notes/webcast.mjs'
import {pack,unpack} from '../voice-notes/format.mjs'

const ffmpeg=promisify(execFile)
const synthetic=async(frequency,duration,format,codec,filter)=>{
 const {stdout}=await ffmpeg('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi',
   '-i','sine=sample_rate=48000:frequency='+frequency,...(filter?['-af',filter]:[]),'-t',String(duration),'-f',format,'-c:a',codec,'pipe:1'],
   {encoding:'buffer',windowsHide:true,maxBuffer:2000000,timeout:15000})
 return stdout
}
const [tone,voice]=await Promise.all([synthetic(220,1,'mpegts','aac'),synthetic(440,1.25,'wav','pcm_s16le')])
const entry=seq=>'#EXT-X-DISCONTINUITY\n#EXTINF:1.0,\n/hls/cyrus/fixture/segment-'+seq+'.ts\n'
const playlist=(first,next)=>'#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:'+first+'\n'+entry(first)+entry(next)
function fixture(){
 const seen=[]
 let count=0
 return {seen,sleep:async()=>{},fetcher:async(url,options)=>{
   assert.equal(options.redirect,'error')
   assert.equal(options.credentials,'omit')
   if(url===cyrusWebcast){
     const first=11+count++
     return new Response(playlist(first,first+1))
   }
   seen.push(url)
   return new Response(tone)
 }}
}
assert.equal(webcastURL(' '+cyrusWebcast+' '),cyrusWebcast)
for(const url of ['file:///tmp/x','https://webcast.social.evil/@cyrus.m3u8',
 'https://webcast.social@elsewhere.example/@cyrus.m3u8','https://webcast.social/@cyrus.m3u8?test=1'])assert.throws(()=>webcastURL(url))
assert.equal(requestsNoMusic('Without music this time'),true)
assert.equal(requestsNoMusic('No music on this one'),true)
assert.equal(requestsNoMusic('Make a voice note with no background music'),true)
assert.equal(requestsNoMusic('Make a note'),false)
assert.equal(requestsNoMusic(),false)

const capture=fixture()
const clip=await clipWebcast(cyrusWebcast,1.25,capture)
assert.equal(clip.subarray(0,4).toString(),'RIFF')
assert.equal(clip.length,48000*2*2*1.25+78)
assert.deepEqual(capture.seen,['https://webcast.social/hls/cyrus/fixture/segment-12.ts','https://webcast.social/hls/cyrus/fixture/segment-13.ts'])

const visual=new Blob([Buffer.from('artwork')],{type:'image/png'})
const manifest={title:'Test',seconds:1.25,aspect:[1,1],wave:Array(16).fill(100),cues:[{text:'A take',start:.1,end:1}]}
const source=pack(manifest,new Blob([voice],{type:'audio/wav'}),visual)
const mixed=await mixWebcast(Buffer.from(await source.arrayBuffer()),cyrusWebcast,fixture())
const {m,audio,visual:background}=await unpack(new Blob([mixed]))
assert.deepEqual(m.cues,manifest.cues)
assert.deepEqual(m.wave,manifest.wave)
assert.deepEqual(m.aspect,manifest.aspect)
assert.equal(m.seconds,manifest.seconds)
assert.equal(await background.text(),'artwork')
assert.equal(audio.type,'audio/mp4')
const decode=async(input,format,seconds=1.25)=>{
 const child=execFile('ffmpeg',['-hide_banner','-loglevel','error','-f',format,'-i','pipe:0',
   '-t',String(seconds),'-ac','2','-ar','48000','-f','s16le','pipe:1'],{encoding:'buffer',windowsHide:true,maxBuffer:1000000})
 const output=new Promise((resolve,reject)=>{
   const chunks=[]
   child.stdout.on('data',bytes=>chunks.push(bytes))
   child.on('error',reject)
   child.on('close',code=>code?reject(Error('Cannot decode test audio: '+code)):resolve(Buffer.concat(chunks)))
 })
 child.stdin.on('error',()=>{})
 child.stdin.end(input)
 return output
}
function amplitude(pcm,hz,start=.25,end=.75){
 let x=0,y=0
 const first=Math.round(start*48000),last=Math.round(end*48000)
 for(let i=first;i<last;i++){
   // Compare the left channel after converting each input to the same layout.
   const angle=2*Math.PI*hz*i/48000,sample=pcm.readInt16LE(i*4)
   x+=sample*Math.cos(angle);y+=sample*Math.sin(angle)
 }
 return Math.hypot(x,y)*2/(last-first)
}
const decoded=await decode(Buffer.from(await audio.arrayBuffer()),'mov')
const dry=await decode(voice,'wav')
const bed=await decode(clip,'wav')
assert.equal(decoded.length,dry.length)
const speechGain=amplitude(decoded,440)/amplitude(dry,440)
const speechGainDb=20*Math.log10(speechGain)
assert.ok(Math.abs(speechGainDb-1.5)<.15,'Expected +1.5 dB speech gain, measured '+speechGainDb)
const bedGain=amplitude(decoded,220)/amplitude(bed,220)
assert.ok(Math.abs(bedGain-.05)<.005,'Expected 5% bed gain, measured '+bedGain)

const gapSeconds=4.4
const gapVoice=await synthetic(440,gapSeconds,'wav','pcm_s16le',"volume='1-between(t,1,1.22)-between(t,2,3.5)':eval=frame")
const gapManifest={...manifest,seconds:gapSeconds,cues:[...manifest.cues,{text:'The next line',start:3.53,end:4.2}]}
const gapProject=pack(gapManifest,new Blob([gapVoice],{type:'audio/wav'}),visual)
const gapInput=Buffer.from(await gapProject.arrayBuffer())
const gapMixed=await mixWebcast(gapInput,cyrusWebcast,fixture())
assert.deepEqual(gapInput,Buffer.from(await gapProject.arrayBuffer()))
const gap=await unpack(new Blob([gapMixed]))
assert.equal(gap.m.seconds,gapSeconds)
assert.deepEqual(gap.m.cues,gapManifest.cues)
assert.equal(await gap.visual.text(),'artwork')
const gapBed=await clipWebcast(cyrusWebcast,gapSeconds,fixture())
const [gapPcm,gapDry,gapBedPcm]=await Promise.all([
 decode(Buffer.from(await gap.audio.arrayBuffer()),'mov',gapSeconds),decode(gapVoice,'wav',gapSeconds),decode(gapBed,'wav',gapSeconds)])
assert.equal(gapPcm.length,gapDry.length)
const gainBetween=(start,end)=>amplitude(gapPcm,220,start,end)/amplitude(gapBedPcm,220,start,end)
for(const [start,end] of [[1.07,1.17],[2.08,2.19],[2.38,2.47],[2.54,2.64],[2.85,3.1],[3.35,3.42],[3.45,3.49],[3.6,3.8]]){
 const gain=gainBetween(start,end)
 assert.ok(Math.abs(gain-.05)<.008,'Expected a steady 5% bed at '+start+'s, measured '+gain)
}
let peak=0
for(let i=0;i<gapPcm.length;i+=2)peak=Math.max(peak,Math.abs(gapPcm.readInt16LE(i)))
assert.ok(peak<32700,'Mix clipped')
console.log('PASS steady bed through short gap '+(gainBetween(1.07,1.17)*100).toFixed(2)+'% and long gap '+(gainBetween(2.85,3.1)*100).toFixed(2)+'%, unchanged source and unclipped mix.')

for(const url of ['https://elsewhere.example/segment-12.ts','/hls/other/fixture/segment-12.ts']){
 await assert.rejects(clipWebcast(cyrusWebcast,1,{fetcher:async target=>{
   assert.equal(target,cyrusWebcast)
   return new Response(playlist(11,12).replace('/hls/cyrus/fixture/segment-12.ts',url))
 }}),/unsupported audio segment/)
}
await assert.rejects(clipWebcast(cyrusWebcast,1,{fetcher:async()=>new Response(playlist(11,12)+'#EXT-X-KEY:METHOD=EXAMPLE\n')}),/playlist format is unsupported/)
console.log('PASS Webcast live edge, bounded clip, timing, captions, artwork and opt-out.')
console.log('Measured '+(bedGain*100).toFixed(2)+'% music gain and +'+speechGainDb.toFixed(2)+' dB speech gain relative to the dry inputs.')

const song=await synthetic(330,.88,'mp3','libmp3lame')
const supplied='https://p057.co/:bzr28mvmsd1v.mp3'
const transfer='https://postco-media.s3.us-east-1.amazonaws.com/song.mp3?signature=fixture'
const text=supplied+'\nuse this instead. if u dont have the capability to layer external music yet, build that'
assert.equal(requestedTrack(supplied,text,false),supplied)
assert.equal(requestedTrack(undefined,text,false),'')
assert.throws(()=>requestedTrack(supplied,text,true))
assert.throws(()=>requestedTrack(supplied,supplied+'other',false))
assert.throws(()=>requestedTrack(supplied,'Use any other song.',false))
const stream=(data,statusCode=200,headers={})=>Object.assign(Readable.from([data]),{headers:{'content-type':'audio/mpeg',...headers},statusCode})
const resolve=async()=>[{address:'1.1.1.1'}]
const hops=[]
const request=async(url,ip)=>{
 assert.equal(ip,'1.1.1.1')
 hops.push(url.href)
 return url.href===supplied?stream(Buffer.alloc(0),307,{location:transfer}):stream(song)
}
const mixedLink=await mixExternal(Buffer.from(await source.arrayBuffer()),supplied,{resolve,request})
assert.deepEqual(hops,[supplied,transfer])
assert.equal(mixedLink.metadata.music,'external')
assert.equal(mixedLink.metadata.musicUrl,supplied)
assert.equal(mixedLink.metadata.sourceSha256.length,64)
assert(!JSON.stringify(mixedLink.metadata).includes('signature'))
const checkLink=await unpack(new Blob([mixedLink.project]))
assert.deepEqual(checkLink.m.cues,manifest.cues)
assert.equal(await checkLink.visual.text(),'artwork')
const linkPCM=await decode(Buffer.from(await checkLink.audio.arrayBuffer()),'mov')
assert.equal(linkPCM.length,dry.length)
const gain=amplitude(linkPCM,330)/amplitude(await decode(song,'mp3'),330)
assert(Math.abs(gain-.05)<.004,gain)
assert(amplitude(linkPCM,330,.97,1.08)>40)
assert(Math.abs(20*Math.log10(amplitude(linkPCM,440)/amplitude(dry,440))-1.5)<.2)
for(const address of ['0.0.0.0','127.0.0.1','192.168.1.2','10.0.0.2','169.254.169.254','::1','::ffff:7f00:1','fc00::2','2002:7f00:1::']){
 await assert.rejects(externalAudio(supplied,{resolve:async()=>[{address}],request}),/publicly reachable/)
}
for(const redirect of ['http://example.org/a','https://127.0.0.1/','https://[::1]/','https://a:b@example.org/a']){
 await assert.rejects(externalAudio(supplied,{resolve,request:async()=>stream(song,307,{location:redirect})}),/public HTTPS/)
}
await assert.rejects(externalAudio(supplied,{resolve,request:async()=>stream(song,200,{'content-length':33554433})}),/exceeds/)
await assert.rejects(externalAudio(supplied,{resolve,request:async()=>stream(song,200,{'content-type':'text/html'})}),/audio file/)
await assert.rejects(externalAudio(supplied,{resolve,request:async()=>stream(Buffer.from('#EXTM3U'))}),/Unsupported/)
await assert.rejects(mixExternal(Buffer.from(await source.arrayBuffer()),supplied,{resolve,request:async()=>stream(Buffer.from('ID3broken-file'))}))
console.log('PASS paired external MP3, 307, source metadata, bounded audio-only decode, repeated short bed and '+(gain*100).toFixed(2)+'% gain.')
