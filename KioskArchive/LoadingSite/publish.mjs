// Static production publisher. Only the explicitly public projection and
// allowlisted renderer assets leave the PC; no archive tar or other source.
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {loadingAssets} from './assets.mjs'
import {makeLoadingProjection,publicLoadingManifest} from './projection.mjs'
const host='root@147.182.210.208',root='/var/www/loading.freshman.dev',sha=/^[a-f0-9]{64}$/
const options=['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8',host]
const exec=promisify(execFile)
const shell=async command=>(await exec('ssh.exe',[...options,command],{windowsHide:true,timeout:30000,maxBuffer:65536})).stdout
// Paths are generated from a hardcoded static allowlist or a verified SHA.
async function put(relative,body){
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.\/-]*$/.test(relative)||relative.includes('..'))throw Error('Unexpected public path')
 const path=root+'/'+relative,digest=createHash('sha256').update(body).digest('hex'),dir=path.slice(0,path.lastIndexOf('/'))
 const command="set -eu; umask 022; mkdir -p '"+dir+"'; test \"$(readlink -f '"+root+"')\" = '"+root+"'; tmp=$(mktemp '"+dir+"/.publish-XXXXXX'); trap 'rm -f -- \"$tmp\"' EXIT; cat > \"$tmp\"; test \"$(sha256sum \"$tmp\" | cut -d ' ' -f1)\" = '"+digest+"'; chmod 644 \"$tmp\"; mv -f -- \"$tmp\" '"+path+"'"
 await new Promise((ok,fail)=>{
  const child=spawn('ssh.exe',[...options,command],{windowsHide:true,stdio:['pipe','ignore','ignore'],timeout:120000})
  child.once('error',fail);child.once('exit',code=>code===0?ok():fail(Error('Static upload failed')))
  child.stdin.on('error',fail);child.stdin.end(body)
 })
}
export async function publishLoadingPublication({current,remote,previous=null}){
 const record=await current()
 if(!record||record.sha256===previous)return previous
 if(!sha.test(record.sha256)||record.body.length!==record.bytes||createHash('sha256').update(record.body).digest('hex')!==record.sha256)throw Error('Invalid verified publication')
 await remote.put('model/'+record.sha256+'.glb',record.body)
 await remote.put('current.json',Buffer.from(JSON.stringify(publicLoadingManifest(record))+'\n'))
 return record.sha256
}
async function remoteCurrent(){
 try{
  const x=JSON.parse(await shell("cat '"+root+"/current.json'"))
  if(!sha.test(x?.sha256||'')||!Number.isSafeInteger(x.bytes)||x.bytes<1)return null
  const confirmed=(await shell("sha256sum '"+root+"/model/"+x.sha256+".glb'")).trim().split(/\s+/)[0]
  return confirmed===x.sha256?confirmed:null
 }catch{return null}
}
export async function installLoadingFrontend(urls){
 const identity=(await shell('hostname')).trim()
 if(identity!=='turtle-hares')throw Error('Unexpected production host')
 const assets=await loadingAssets()
 for(const [url,asset] of assets)if(!urls||urls.includes(url))await put(url==='/'?'index.html':url.slice(1),asset.body)
 console.log('Loading static frontend installed on turtle-hares')
}
async function run(){
 const args=new Set(process.argv.slice(2))
 if(!args.has('--install')&&!args.has('--watch')&&!args.has('--once'))throw Error('Use --install, --once or --watch')
 if(args.has('--install'))await installLoadingFrontend()
 const current=makeLoadingProjection()
 let previous=await remoteCurrent()
 async function sync(){
  const next=await publishLoadingPublication({current,remote:{put},previous})
  if(next!==previous){previous=next;console.log(new Date().toISOString(),'Loading publication',next)}
  if(!previous)throw Error('No verified display available')
 }
 if(!args.has('--watch'))return sync()
 async function loop(){
  try{await sync()}catch{console.error(new Date().toISOString(),'Loading publication deferred; remote site preserves prior manifest')}
  setTimeout(loop,30000)
 }
 await loop()
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run()
