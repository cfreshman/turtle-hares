import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {dirname,join} from 'node:path'
const folder=dirname(fileURLToPath(import.meta.url))
const python=join(folder,'embed-env','Scripts','python.exe')
const MODEL='sentence-transformers/all-MiniLM-L6-v2@826711e54e001c83835913827a843d8dd0a1def9:onnx-mean-l2-v1'
export function localEmbedding(notes){
 if(typeof notes!=='string'||!notes.trim()||notes.length>3000)throw Error('Invalid visual note/query')
 return new Promise((resolve,reject)=>{
  const child=spawn(python,[join(folder,'kiosk-embed.py')],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  let out='';const timer=setTimeout(()=>{child.kill();reject(Error('Local embedding timed out'))},45000)
  child.stdout.on('data',b=>{out+=b;if(out.length>100000)child.kill()})
  child.on('error',()=>{clearTimeout(timer);reject(Error('Local embedding unavailable'))})
  child.on('close',code=>{clearTimeout(timer);try{const [v]=JSON.parse(out);if(code||v.model!==MODEL||v.values.length!==384||!v.values.every(Number.isFinite))throw Error();resolve(v)}catch{reject(Error('Local embedding failed'))}})
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify([notes]))
 })
}
