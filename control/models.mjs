// Use comparable measurements only within a role. Without a full benchmark
// set, use the installed roster's curated preference, then its declared order.
export function selectLocal(roster,{worker=false,requested='auto',context}={}){
  if(requested&&requested!=='auto')return roster.find(m=>m.installed&&m.id===requested&&(!worker||m.worker))
  const ready=roster.filter(m=>m.installed&&!m.retired)
  const pool=ready.filter(m=>!!m.worker===worker&&(!context||m.windows?.includes(context)))
  const measured=pool.every(m=>Number.isFinite(m.quality)&&Number.isFinite(m.tokensPerSecond)&&Number.isFinite(m.size))
  const better=(a,b)=>a.quality>=b.quality&&a.tokensPerSecond>=b.tokensPerSecond&&a.size<=b.size&&
    (a.quality>b.quality||a.tokensPerSecond>b.tokensPerSecond||a.size<b.size)
  const frontier=measured?pool.filter(b=>!pool.some(a=>better(a,b))):pool
  return frontier.find(m=>m.preferred)??frontier[0]
}

export const isLunaLight=p=>p?.model==='gpt-6-luna'&&p.slot==='low'&&['low','medium','max'].includes(p.thinking)
export const isSolLight=p=>p?.model==='gpt-6.2-sol'&&p.slot==='default'&&['low','medium'].includes(p.thinking)
export const secondAstra=p=>p?.slot==='repo-discovery'&&p?.model?.endsWith('-astra')
export const workerName=p=>secondAstra(p)?'Repo Scout':isLunaLight(p)?({low:'Luna Light',medium:'Luna Medium',max:'Luna Max'}[p.thinking]):isSolLight(p)?(p.thinking==='medium'?'Horse':'Sol Light'):p?.actor||desktopLabel(p?.model)

export const localAgentName=(id,name)=>id==='qwen4'?'Qwen4':id==='spark4'?'Hares':id==='glimmer'?'Turtle':name?.split(' ')[0]||id

export function desktopLabel(model){
  const label=model?.split('-').at(-1)
  return label?label[0].toUpperCase()+label.slice(1):'Desktop'
}
