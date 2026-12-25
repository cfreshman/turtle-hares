import modelPaths from '../config/model-paths.cjs'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {gpuSpeech} from './gpu-speech.mjs'
const dir=join(process.env.LOCALAPPDATA,'OrbitLocal','speech')
export async function transcribe(data,progress,{device,active=()=>true,report}={}){
  const pcm=Buffer.from(data)
  if(pcm.length<6400||pcm.length>19200000||pcm.length%2)throw Error('Invalid recording length.')
  let peak=0
  for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)))
  if(peak<180)throw Error('No speech detected.')
  // Both the preview and the final phone transcript stay on this PC.
  // CPU decoding leaves the shared GPU available to local models.
  if(!active())throw Error('Pairing changed.')
  const started=Date.now()
  const read=device?decodeCPU:decode
  const transcript=await read(pcm,progress)
  if(!active())throw Error('Pairing changed.')
  const text=await checkSignOff(pcm,transcript,read)
  if(!active())throw Error('Pairing changed.')
  if(device)report?.({computer:'pc',model:'Whisper CPU',ms:Date.now()-started})
  return text
}
// The last Whisper window can add an unsupported closing sentence. Re-read
// two overlapping tails from the same recording, without preceding context.
// Only remove the isolated sentence if both recover the exact preceding end.
export async function checkSignOff(pcm,transcript,decodeTail){
  const candidate=transcript.match(/^(.+[.!?…])\s+thank you[.!]?$/iu)
  if(!candidate||pcm.length<8*32000)return transcript
  const words=text=>text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
  const anchor=words(candidate[1]).slice(-4)
  if(anchor.length<4||anchor.slice(-2).join(' ')==='thank you')return transcript
  const windows=[6,Math.min(11,Math.floor(pcm.length/32000)-1)]
  for(const seconds of windows){
    try{
      const tail=words(await decodeTail(pcm.subarray(-seconds*32000)))
      if(tail.slice(-4).join(' ')!==anchor.join(' '))return transcript
    }catch{return transcript}
  }
  return candidate[1]
}
async function decode(pcm,progress){
  const accelerated=await gpuSpeech(pcm,progress)
  if(accelerated)return accelerated
  return decodeCPU(pcm,progress)
}
async function decodeCPU(pcm,progress){
  const wav=Buffer.alloc(44)
  wav.write('RIFF');wav.writeUInt32LE(36+pcm.length,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16)
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28)
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40)
  return await new Promise((resolve,reject)=>{
    const p=spawn(join(dir,'b5907','Release','whisper-cli.exe'),['-m',join(modelPaths().speech,'ggml-small.en-q5_1.bin'),'-np','-nt','-ng','-l','en','-t','4','-bs','1','-bo','1','-nf','-pp','-otxt','-of','-','-f','-'],{
      windowsHide:true,cwd:dir,timeout:660000,stdio:['pipe','pipe','pipe'],env:{SystemRoot:process.env.SystemRoot,Path:join(process.env.SystemRoot,'System32')}})
    p.stderr.on('data',d=>{for(const m of String(d).matchAll(/progress\s*=\s*(\d+)%/g))progress?.(+m[1])})
    let output=''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data',s=>{output+=s;if(output.length>24000)p.kill()})
    p.once('error',reject)
    p.once('close',code=>{
      const transcript=output.trim().replace(/\s+/g,' ')
      if(code!==0||!transcript||/^\[.*\]$/.test(transcript))return reject(Error('No transcript.'))
      resolve(transcript.slice(0,20000))
    })
    p.stdin.on('error',()=>{});p.stdin.end(Buffer.concat([wav,pcm]))
  })
}
