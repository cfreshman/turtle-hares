import {machine as thMachineConfig} from "../config/machines.mjs"
import {appendFile, mkdir, readFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {promisify} from 'node:util'

const exec=promisify(execFile)
const dir=join(process.env.LOCALAPPDATA,'OrbitLocal','home-network')
const period=15000
const endpoints=[
 ['cloudflare','https://cp.cloudflare.com/generate_204',204],
 ['google','https://connectivitycheck.gstatic.com/generate_204',204],
 ['turtleHares',(thMachineConfig.hubOrigin+"/release.json"),200]
]
const day=at=>new Date(at).toISOString().slice(0,10)
const file=at=>join(dir,day(at)+'.jsonl')

async function gateway(){
 try{
   const {stdout}=await exec('route.exe',['print','-4','0.0.0.0'],{windowsHide:true,timeout:3000})
   const routes=[...stdout.matchAll(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+((?:\d+\.){3}\d+)\s+(?:\d+\.){3}\d+\s+(\d+)\s*$/gm)]
   return routes.sort((a,b)=>Number(a[2])-Number(b[2]))[0]?.[1]??null
 }catch{return null}
}

async function ping(address){
 if(!address)return null
 try{
   const {stdout}=await exec('ping.exe',['-n','1','-w','1800',address],{windowsHide:true,timeout:2700})
   return /\bTTL=\d+/i.test(stdout)
 }catch{return false}
}

async function https(url,expected){
 const start=performance.now()
 try{
   const response=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)})
   await response.body?.cancel()
   return {ok:response.status===expected,ms:Math.round(performance.now()-start),status:response.status}
 }catch(error){
   return {ok:false,ms:Math.round(performance.now()-start),error:error.cause?.code||error.name}
 }
}

function classify(router,cloudflare,google,site){
 if(!cloudflare.ok&&!google.ok&&!site.ok){
   if(router===null)return 'internet-unreachable-router-unmeasured'
   return router?'internet-unreachable':'router-and-internet-unreachable'
 }
 if(!site.ok)return 'turtle-hares-probe-failed'
 if(!cloudflare.ok||!google.ok)return 'independent-probe-failed'
 return 'online'
}

async function monitor(){
 await mkdir(dir,{recursive:true})
 let address,nextRoute=0
 for(;;){
   const at=Date.now()
   if(at>=nextRoute){
     address=await gateway()
     nextRoute=at+60000
   }
   const [router,cloudflare,google,turtleHares]=await Promise.all([
     ping(address),...endpoints.map(([,url,status])=>https(url,status))
   ])
   const sample={at,state:classify(router,cloudflare,google,turtleHares),router,cloudflare,google,turtleHares}
   await appendFile(file(at),JSON.stringify(sample)+'\n')
   await delay(Math.max(0,period-(Date.now()-at)))
 }
}

async function report(date=day(Date.now())){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Use a UTC date in YYYY-MM-DD format.')
 const path=join(dir,date+'.jsonl')
 const source=await readFile(path,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;return ''})
 const rows=source.split('\n').filter(Boolean).map(line=>JSON.parse(line))
 const changes=[]
 let routerSamples=0
 const misses={router:0,cloudflare:0,google:0,turtleHares:0}
 let previous
 for(const row of rows){
   if(previous&&row.at-previous.at>period*2)changes.push({at:new Date(previous.at+period).toISOString(),state:'sampling-gap'})
   if(!previous||previous.state!==row.state||row.at-previous.at>period*2)changes.push({at:new Date(row.at).toISOString(),state:row.state})
   if(row.router!==null)routerSamples++
   if(row.router===false)misses.router++
   for(const [key] of endpoints)if(!row[key].ok)misses[key]++
   previous=row
 }
 console.log(JSON.stringify({date,path,intervalSeconds:period/1000,samples:rows.length,routerSamples,misses,changes,latest:previous},null,2))
}

const [operation,date]=process.argv.slice(2)
if(operation==='monitor')await monitor()
else if(!operation||operation==='status')await report(date)
else throw Error('Use monitor or status [YYYY-MM-DD].')

