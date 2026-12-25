import {readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'

const sampleMs=15000,hour=3600000,day=24*hour
const validStates=new Set(['online','independent-probe-failed','turtle-hares-probe-failed','internet-unreachable-router-unmeasured','internet-unreachable','router-and-internet-unreachable'])
const utcDay=at=>new Date(at).toISOString().slice(0,10)
const down=state=>state.startsWith('internet-unreachable')||state==='router-and-internet-unreachable'
const siteDown=state=>state==='turtle-hares-probe-failed'
const maxFile=3*1024*1024

// Fixed, bounded monitor source only. Never expose probe URLs, errors, paths or raw records.
export async function networkSummary(now=Date.now(),readDay=async date=>{
 const root=process.env.LOCALAPPDATA
 if(!root)return ''
 const path=join(root,'OrbitLocal','home-network',date+'.jsonl')
 const info=await stat(path)
 if(!info.isFile()||info.size>maxFile)return ''
 return (await readFile(path,'utf8')).slice(0,maxFile)
}){
 const end=(Math.floor(now/sampleMs)+1)*sampleMs,start=end-7*day
 const seen=new Map()
 for(let date=Math.floor(start/day)*day;date<end;date+=day){
   let source
   try{source=await readDay(utcDay(date))}catch{continue}
   if(typeof source!=='string'||source.length>maxFile)continue
   for(const line of source.split('\n')){
     if(!line||line.length>4096)continue
     try{
       const {at,state}=JSON.parse(line)
       if(!Number.isFinite(at)||at<start||at>now||!validStates.has(state))continue
       const slot=Math.floor(at/sampleMs)*sampleMs,last=seen.get(slot)
       if(!last||at>last.at)seen.set(slot,{at,state})
     }catch{}
   }
 }
 if(!seen.size)return null
 const ordered=[...seen.values()].sort((a,b)=>a.at-b.at)
 const ranges={}
 for(const [hours,binMs] of [[24,15*60000],[168,hour]]){
   const from=end-hours*hour,n=hours*hour/binMs
   const bins=Array.from({length:n},()=>[0,0,0])
   let outages=0,previous
   for(const row of ordered){
     if(row.at<from)continue
     const index=Math.floor((row.at-from)/binMs)
     if(index<0||index>=n)continue
     const b=bins[index]
     b[0]++
     if(down(row.state)){
       b[1]++
       if(!previous||!down(previous.state)||row.at-previous.at>sampleMs*2)outages++
     }
     if(siteDown(row.state))b[2]++
     previous=row
   }
   ranges[hours]={from,end,binMs,bins,outages}
 }
 return {latest:ordered.at(-1),intervalSeconds:15,ranges}
}
let cache,inFlight,cachedAt=0
export async function recentNetworkSummary(){
 const now=Date.now()
 if(now-cachedAt<30000)return cache
 if(!inFlight)inFlight=networkSummary(now).then(result=>{cache=result;cachedAt=Date.now();return result}).catch(()=>null).finally(()=>{inFlight=null})
 return inFlight
}
