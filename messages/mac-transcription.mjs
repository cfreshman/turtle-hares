import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {access,mkdir,mkdtemp,rename,rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'
const run=promisify(execFile)
export const asrModel='sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8'
const version='2.0.4'
const dir=join(homedir(),'.turtle-hares','transcription',version)
const packages=[
 ['sherpa-onnx-node','VAwp1vsgjFH7k9OyLiAldKujzEGW7fUqXxBLgYfxIA4nQoJL5sHbpuMA+xfT0bo6XIIlOMPQUMTHaVR96++BhA=='],
 ['sherpa-onnx-darwin-arm64','s4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q==']
]
const artifacts=['encoder.int8.onnx','decoder.int8.onnx','joiner.int8.onnx','tokens.txt']
const available=async path=>{try{await access(path);return true}catch{return false}}
async function download(url,path,digest,algorithm='sha512'){
 await run('/usr/bin/curl',['--disable','--proto','=https','--proto-redir','=https','--fail','--silent','--show-error','--location','--retry','2','--connect-timeout','12','--max-time','480','-o',path,url],{timeout:600000})
 const h=createHash(algorithm)
 for await(const part of createReadStream(path))h.update(part)
 if(h.digest(algorithm==='sha512'?'base64':'hex')!==digest)throw Error('ASR download mismatch')
}
async function install(){
 const parent=join(dir,'..')
 await mkdir(parent,{recursive:true,mode:0o700})
 if(await available(join(dir,asrModel,'tokens.txt')))return
 const tmp=await mkdtemp(join(parent,'asr-'))
 try{
   const archive=join(tmp,'source.tar')
   for(const [name,expected] of packages){
     const target=join(tmp,'node_modules',name)
     await mkdir(target,{recursive:true,mode:0o700})
     await download('https://registry.npmjs.org/'+name+'/-/'+name+'-'+version+'.tgz',archive,expected)
     await run('/usr/bin/tar',['-xzf',archive,'--strip-components','1','-C',target],{timeout:45000})
   }
   await download('https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'+asrModel+'.tar.bz2',archive,
     '6fc4426b54aa549a0019b8a75b8dea59164e71790a37ac56a045ad57f915f714','sha256')
   await run('/usr/bin/tar',['-xjf',archive,'-C',tmp,...artifacts.map(f=>asrModel+'/'+f)],{timeout:140000})
   await rm(archive);await rename(tmp,dir)
 }finally{await rm(tmp,{recursive:true,force:true})}
}
export function localRecognizer(folder,load){
 const {OfflineRecognizer}=load('sherpa-onnx-node')
 const [encoder,decoder,joiner,tokens]=artifacts.map(f=>join(folder,f))
 const engine=new OfflineRecognizer({featConfig:{sampleRate:16000,featureDim:80},modelConfig:{
   transducer:{encoder,decoder,joiner},tokens,numThreads:4,provider:'cpu',debug:0,modelType:'nemo_transducer'},decodingMethod:'greedy_search'})
 return pcm=>{
   if(!Buffer.isBuffer(pcm)||pcm.length%2||pcm.length<6400||pcm.length>19200000)throw Error('Invalid dictation')
   const out=[]
   for(let start=0;start<pcm.length;){
     let end=Math.min(pcm.length,start+32000*30)
     if(end<pcm.length){
       // Split longer takes at the quietest 100 ms in the last five seconds.
       let best=Infinity
       for(let i=end-160000,limit=end;i<limit;i+=3200){
         let level=0
         for(let k=i;k<i+3200;k+=2)level+=Math.abs(pcm.readInt16LE(k))
         if(level<=best){end=i+1600;best=level}
       }
     }
     const stream=engine.createStream(),samples=new Float32Array((end-start)/2)
     try{
       for(let i=0;i<samples.length;i++)samples[i]=pcm.readInt16LE(start+2*i)/32768
       stream.acceptWaveform({sampleRate:16000,samples})
       engine.decode(stream)
       out.push(engine.getResult(stream).text.trim())
     }finally{samples.fill(0);stream.free?.()}
     start=end
   }
   return out.join(' ').replace(/\s+/g,' ').trim().slice(0,19000)
 }
}
let loading
export async function transcribeOnMac(pcm){
 if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('Apple silicon receiver required.')
 const fn=await (loading??=install().then(()=>localRecognizer(join(dir,asrModel),createRequire(join(dir,'runtime.cjs')))).catch(error=>{loading=null;throw error}))
 return pcm?fn(pcm):'ready'
}
