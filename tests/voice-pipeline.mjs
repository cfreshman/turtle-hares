import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {unpack,dimensions,parseCues} from '../voice-notes/format.mjs'
import {voiceFrameRate} from '../voice-notes/captions.mjs'
import {activeCue} from '../voice-notes/paint.mjs'
import {exportNote} from '../voice-notes/export.mjs'
import {prepareNote} from '../voice-notes/agent.mjs'
const dir=await mkdtemp(resolve('work/voice-tool-test-'))
const run=(cmd,args)=>execFileSync(cmd,args,{windowsHide:true})
const original=await prepareNote({notePath:'voice-notes/sample.thvn'})
const {audio}=await unpack(new Blob([original.bytes]))
const script=original.m.cues.map(cue=>cue.text).join(' ')
const bridged=await prepareNote({parts:[{text:script}]},new Uint8Array(await audio.arrayBuffer()))
assert.equal(bridged.m.cues.map(cue=>cue.text).join(' '),script)
assert(bridged.m.cues.length>1)
assert.equal(bridged.m.wave.length,720)
assert.equal(original.m.cues.length,3)
const ready=await unpack(new Blob([bridged.bytes]))
assert(ready.m.cues[0].start>0)
// This take already has almost 400 ms of dry lead-in. Do not add more silence.
assert.deepEqual(Buffer.from(await ready.audio.arrayBuffer()),Buffer.from(await audio.arrayBuffer()))
assert.deepEqual(dimensions(1,1),[1080,1080])
assert.deepEqual(dimensions(16,9),[1920,1080])
assert.deepEqual(dimensions(9,16),[1080,1920])
assert.equal(parseCues('1\n00:00:00,010 --> 00:00:02,500\nA sentence',4)[0].end,2.5)
await assert.rejects(unpack(new Blob([original.bytes.subarray(0,222)])))
const wav=join(dir,'input.wav'),short=join(dir,'short.wav'),video=join(dir,'loop.webm'),mp4=join(dir,'out.mp4')
await writeFile(wav,new Uint8Array(await audio.arrayBuffer()))
const ff=args=>run('ffmpeg',['-loglevel','error','-threads','2',...args])
ff(['-i',wav,'-t','1.65',short])
ff(['-f','lavfi','-i','testsrc2=size=256x144:rate=15','-t','0.6','-an','-c:v','libvpx-vp9','-threads','2',video])
const {bytes,m}=await prepareNote({audioPath:short,backgroundPath:video,title:'Preview',cues:[{start:.3,end:1.6,text:'A short test'}],aspect:[4,3]})
const file=new Blob([bytes]),project=await unpack(file)
assert.deepEqual(Buffer.from(await project.audio.arrayBuffer()),await readFile(short))
assert.deepEqual(Buffer.from(await project.visual.arrayBuffer()),await readFile(video))
await exportNote(file,mp4)
const info=JSON.parse(run('ffprobe',['-v','error','-show_streams','-of','json',mp4]))
const v=info.streams.find(x=>x.codec_type==='video'),a=info.streams.find(x=>x.codec_type==='audio')
assert(v.codec_name==='h264'&&v.width===1440&&v.height===1080&&a.codec_name==='aac')
assert(Math.abs(v.duration-m.seconds)<.06)
console.log('PASS agent builds animated note with looping video, custom ratio, preserved media and captions, verified MP4 export')

const early=join(dir,'early.wav'),padded=join(dir,'padded.wav'),leadMovie=join(dir,'caption-lead.mp4')
ff(['-ss','0.35','-i',wav,'-c:a','pcm_s16le',early])
const adjusted=await prepareNote({parts:[{text:script}],cues:original.m.cues},await readFile(early))
const adjustedNote=await unpack(new Blob([adjusted.bytes]))
assert.deepEqual(adjustedNote.m.cues.map(cue=>cue.text),original.m.cues.map(cue=>cue.text))
await writeFile(padded,new Uint8Array(await adjustedNote.audio.arrayBuffer()))
const pcm=path=>ff(['-i',path,'-map','0:a:0','-ac','1','-ar','44100','-f','s16le','pipe:1'])
const before=pcm(early),after=pcm(padded),shift=after.length-before.length
assert(shift>0&&shift<.07*44100*2)
assert.deepEqual(after.subarray(shift),before)
assert(after.subarray(0,shift).equals(Buffer.alloc(shift)))
const onset=buffer=>{
 for(let i=0;i<buffer.length;i+=2)if(Math.abs(buffer.readInt16LE(i))>=104)return i/(2*44100)
 throw Error('The speech fixture is silent.')
}
const firstLead=onset(after)
assert(firstLead>=.068&&firstLead<.105,'Expected about 70–100 ms of dry lead, measured '+firstLead)
assert(Math.abs(shift/(2*44100)-Math.max(0,.07-onset(before)))<.003,'Pre-roll was more than the onset required')
await exportNote(new Blob([adjusted.bytes]),leadMovie)
const mp4Lead=onset(pcm(leadMovie))
assert(Math.abs(mp4Lead-firstLead)<.025,'MP4 moved the speech onset')
const fixedFrame=n=>ff(['-i',leadMovie,'-vf','select=eq(n\\,'+n+'),crop=1080:200:0:700,format=gray','-frames:v','1','-f','rawvideo','pipe:1'])
const firstFrame=fixedFrame(0)
assert(firstFrame.length===1080*200&&firstFrame.some(value=>value>220),'First MP4 frame has no visible caption')
assert.equal(activeCue(adjustedNote.m.cues,0)?.text,original.m.cues[0].text)
const secondFrame=Math.round(adjustedNote.m.cues[1].start*voiceFrameRate)
const previous=fixedFrame(secondFrame-1),changed=fixedFrame(secondFrame)
let captionPixels=0
for(let i=0;i<changed.length;i++)if(Math.abs(changed[i]-previous[i])>40)captionPixels++
assert(captionPixels>150,'No caption change on the scheduled MP4 frame')
assert.equal(activeCue(adjustedNote.m.cues,secondFrame/voiceFrameRate)?.text,original.m.cues[1].text)
console.log('PASS first MP4 frame and cue change at frame '+secondFrame+', '+(mp4Lead*1000).toFixed(1)+' ms MP4 lead, byte-identical dry speech after '+(shift/88.2).toFixed(1)+' ms pre-roll')
