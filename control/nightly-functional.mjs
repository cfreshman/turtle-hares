// Fixed, local browser fixture suite; no release commands, provider calls or remote jobs.
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'

const browserCases=[
 [
  "meter-browser.mjs"
 ],
 [
  "meter-browser.mjs",
  "--pca",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--history",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--outputs",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--trail",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--reading-position",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--footer",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--animated",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--progress",
  "--iphone15pro"
 ],
 [
  "meter-browser.mjs",
  "--recordings",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--thinking",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--photos",
  "--iphone15pro",
  "--screens"
 ],
 [
  "image-browser.mjs"
 ],
 [
  "document-browser.mjs"
 ],
 [
  "reload-browser.mjs"
 ],
 [
  "app-approval-browser.mjs"
 ],
 [
  "app-approval-browser.mjs",
  "--board-change"
 ],
 [
  "connect-browser.mjs",
  "--screens"
 ],
 [
  "board-browser.mjs",
  "--webkit"
 ],
 [
  "image-browser.mjs",
  "--webkit"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--history",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--outputs",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--trail",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--reading-position",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--footer",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--animated",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--recordings",
  "--iphone15pro",
  "--screens"
 ],
 [
  "meter-browser.mjs",
  "--webkit",
  "--photos",
  "--iphone15pro",
  "--screens"
 ],
 [
  "reload-browser.mjs",
  "--webkit"
 ],
 [
  "document-browser.mjs",
  "--webkit"
 ],
 [
  "app-approval-browser.mjs",
  "--webkit"
 ],
 [
  "handoff-browser.mjs",
  "--webkit"
 ],
 [
  "phone-browser.mjs",
  "--usage"
 ],
 [
  "phone-browser.mjs",
  "--reply-mic"
 ],
 [
  "phone-browser.mjs",
  "--landscape"
 ],
 [
  "phone-browser.mjs",
  "--inline"
 ],
 [
  "phone-browser.mjs",
  "--inline",
  "--cloud-layout"
 ],
 [
  "phone-browser.mjs",
  "--inline",
  "--cloud-layout",
  "--webkit"
 ],
 [
  "phone-browser.mjs",
  "--inline",
  "--cloud-layout",
  "--fold"
 ],
 [
  "phone-browser.mjs",
  "--inline",
  "--cloud-layout",
  "--fold",
  "--webkit"
 ],
 [
  "phone-browser.mjs",
  "--bubble-scroll"
 ],
 [
  "phone-browser.mjs",
  "--pc-motion"
 ],
 [
  "phone-browser.mjs",
  "--worker-motion"
 ],
 [
  "board-browser.mjs"
 ],
 [
  "handoff-browser.mjs"
 ],
 [
  "phone-browser.mjs"
 ],
 [
  "companion-browser.mjs"
 ]
]
export function functionalCases(root){
 const webkit=existsSync(join(root,'work','pwa-browser-check','browsers'))
 return browserCases.filter(args=>webkit||!args.includes('--webkit')).map(args=>[...args])
}
export function nightlyDate(now){
 const day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
 return now.getHours()>=4&&now.getHours()<6?day:null
}
function reportStore(folder){
 const path=join(folder,'nightly-functional.json')
 return {
   read(){try{return JSON.parse(readFileSync(path,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}},
   write(report){const temporary=path+'.'+randomUUID()+'.tmp';writeFileSync(temporary,JSON.stringify(report)+'\n',{flag:'wx'});renameSync(temporary,path)}
 }
}
// Only the compile-time cases above are executable. Each uses the ordinary
// local fixture flags; there is no external/remote command input.
export function runFunctionalCase(root,args,signal){
 if(!browserCases.some(c=>JSON.stringify(c)===JSON.stringify(args)))throw Error('Unknown functional case.')
 return new Promise(resolve=>{
   if(signal.aborted)return resolve({status:'interrupted'})
   const started=Date.now()
   let child,timer,done=false,timeout=false,failed=false
   const settle=(status,code)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);resolve({status,code,durationMs:Date.now()-started})}
   const abort=()=>{try{child?.kill()}catch{}}
   try{
     child=spawn(process.execPath,['tests/'+args[0],...args.slice(1)],{cwd:root,windowsHide:true,stdio:'ignore'})
     child.once('error',()=>{failed=true;settle(signal.aborted?'interrupted':'failed',null)})
     child.once('close',code=>settle(signal.aborted?'interrupted':timeout?'timeout':!failed&&code===0?'passed':'failed',code))
     timer=setTimeout(()=>{timeout=true;abort()},180000);timer.unref()
     signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort()
   }catch{settle(signal.aborted?'interrupted':'failed',null)}
 })
}
export function nightlyFunctional({folder,root,whenIdle,clock=()=>new Date(),store=reportStore(folder),cases=()=>functionalCases(root),runCase=(args,signal)=>runFunctionalCase(root,args,signal),isSuspended=()=>false}){
 let timer=null,checking=false,stopped=false
 async function tick(){
   if(stopped||checking||isSuspended())return false
   const day=nightlyDate(clock())
   if(!day)return false
   checking=true
   try{
     // A recorded attempt (even an interrupted one) is not repeated after restart.
     if(store.read()?.day===day)return false
     return await whenIdle(async signal=>{
       if(stopped||signal.aborted||nightlyDate(clock())!==day||store.read()?.day===day)return
       const plan=cases(),report={day,state:'running',started:clock().toISOString(),cases:[]}
       store.write(report)
       try{
         for(const args of plan){
           if(stopped||signal.aborted)break
           let result
           try{result=await runCase(args,signal)}catch{result={status:'failed'}}
           report.cases.push({test:args[0],flags:args.slice(1),...result})
           store.write(report)
           if(result.status==='interrupted')break
         }
       }finally{
         report.state=stopped||signal.aborted||report.cases.length<plan.length?'interrupted':
           report.cases.every(c=>c.status==='passed')?'passed':'failed'
         report.ended=clock().toISOString()
         store.write(report)
       }
     })
   }finally{checking=false}
 }
 return {tick,start(){if(timer||stopped)return;timer=setInterval(()=>void tick().catch(()=>console.warn('Nightly functional check could not run.')),60000);timer.unref();void tick().catch(()=>console.warn('Nightly functional check could not run.'))},stop(){stopped=true;clearInterval(timer);timer=null}}
}
