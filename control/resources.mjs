import {DatabaseSync} from 'node:sqlite'
import {cpus} from 'node:os'
import {recentNetworkSummary} from './network-summary.mjs'

export const period=30000
const hour=3600000,week=168*hour,bins=120
const percent=(n,d)=>Number.isFinite(n)&&Number.isFinite(d)&&d>0?Math.min(100,Math.max(0,Math.round(n/d*100))):null

// The idle and total counters are cumulative milliseconds across logical CPUs.
export function cpuMeter(list=cpus){
  function totals(){
    const items=list()
    let idle=0,total=0
    for(const {times:t} of items){
      idle+=t.idle
      total+=t.user+t.nice+t.sys+t.irq+t.idle
    }
    return {total,idle,n:items.length}
  }
  let prev=totals()
  return ()=>{
    const last=prev
    prev=totals()
    const duration=prev.total-last.total,idle=prev.idle-last.idle
    return last.n===prev.n&&idle>=0&&idle<=duration?percent(duration-idle,duration):null
  }
}

export function resourceHistory(path,read,local,now=Date.now){
  const db=new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS usage(slot INTEGER PRIMARY KEY,at INTEGER NOT NULL,cpu INTEGER,ram INTEGER,gpu INTEGER,vram INTEGER)')
  const insert=db.prepare('INSERT OR REPLACE INTO usage VALUES (?,?,?,?,?,?)')
  const trim=db.prepare('DELETE FROM usage WHERE slot<=? OR slot>?')
  const rows=db.prepare('SELECT CAST((at-?)/? AS INTEGER) AS i,round(avg(cpu)) AS cpu,round(avg(ram)) AS ram,round(avg(gpu)) AS gpu,round(avg(vram)) AS vram FROM usage WHERE at>=? AND at<=? GROUP BY i ORDER BY i')
  let timer,first,closing=false,inFlight
  function sample(){
    if(closing)return
    if(inFlight)return inFlight
    inFlight=(async()=>{
      const r=await read()
      if(closing)return
      const time=now(),slot=Math.floor(time/period)
      insert.run(slot,time,r.cpu??null,percent(r.ram?.used,r.ram?.total),r.gpu??null,percent(r.vram?.used,r.vram?.total))
      trim.run(slot-week/period,slot)
    })().finally(()=>{inFlight=null})
    return inFlight
  }
  async function report(){
    const current=await read()
    if(closing)return
    const at=now(),ranges={}
    for(const hours of [1,24,168]){
      const span=hours*hour,step=span/bins,start=at-span+1
      const values=Array(bins).fill(null)
      for(const row of rows.all(start,step,start,at))values[row.i]=[row.cpu,row.ram,row.gpu,row.vram]
      ranges[hours]=values
    }
    const {cpu,ram,gpu,vram}=current
    return {at,measured:current.at??at,cpu,ram,gpu,vram,local:local(),ranges}
  }
  function start(){
    if(timer||closing)return
    const tick=()=>void sample().catch(()=>console.warn('PC resource sample unavailable.'))
    first=setTimeout(tick,1000);first.unref()
    timer=setInterval(tick,period);timer.unref()
  }
  function stop(){
    if(closing)return
    closing=true
    clearTimeout(first);clearInterval(timer);db.close()
  }
  return {sample,report,start,stop}
}

// The phone supplies only a correlation ID. It cannot choose arbitrary
// queries, paths or commands. Discard late work after pairing changes.
export async function sendResourceReport({id,read,keys,connected,send,readNetwork=recentNetworkSummary}){
  if(!connected()||!read||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return
  const metrics=await read()
  if(!metrics||!connected())return
  const network=await Promise.resolve().then(readNetwork).catch(()=>null)
  if(!connected())return
  const box=await keys.seal({kind:'pcUsage',reply:id,body:'PC usage',metrics:{...metrics,network}})
  if(connected())await send(box)
}
