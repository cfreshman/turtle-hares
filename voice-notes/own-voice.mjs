import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {performanceSpec} from '../messages/local-speech.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
export async function speakAsOwner(sample,parts){
 const checked=performanceSpec({voice:'M1',parts}).parts
 const folder=await mkdtemp(join(tmpdir(),'th-own-'))
 try{
   const ref=join(folder,'sample.wav'),out=join(folder,'output.wav')
   await writeFile(ref,sample,{mode:0o600})
   const python=join(root,'work','lux-tts','env','Scripts','python.exe')
   const child=spawn(python,[join(root,'voice-notes','owner.py'),ref,out],{cwd:root,windowsHide:true,timeout:210000,env:{...process.env,PYTHONUTF8:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}})
   const completion=new Promise((ok,no)=>{child.on('error',no);child.on('close',ok)})
   child.stdin.on('error',()=>{});child.stderr.resume()
   child.stdin.end(JSON.stringify(checked))
   let report=''
   for await(const piece of child.stdout)report+=piece
   if(await completion!==0)throw Error('Local voice synthesis failed. No substitute was sent.')
   const cues=JSON.parse(report),audio=await readFile(out)
   if(cues.length!==checked.length||cues.some((q,i)=>q.text!==checked[i].text))throw Error('Voice segments did not match.')
   return {audio,cues}
 }finally{await rm(folder,{recursive:true,force:true,maxRetries:3})}
}
