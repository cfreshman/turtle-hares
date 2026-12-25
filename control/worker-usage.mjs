// Provider counts are local inference only. Do not treat a missing counter
// as zero, or display the preceding attempt as a live measurement.
const n=value=>Number.isSafeInteger(value)&&value>=0?value:undefined
export function startWorkerRun(job){
 const last=job.workerUsage||fromFinal(job.stats)
 if(last){
   const before=job.earlierLocalUsage||{attempts:0,input:0,output:0,turns:0,seconds:0}
   const next={attempts:before.attempts+1,partial:before.partial||!job.stats?.done||undefined}
   for(const key of ['input','output','turns','seconds']){
     if(Number.isFinite(last[key])&&Number.isFinite(before[key]))next[key]=Math.round((before[key]+last[key])*10)/10
   }
   job.earlierLocalUsage=next
 }
 delete job.stats
 delete job.workerUsage
}
function fromFinal(stats){
 if(!stats?.done)return
 return {input:n(stats.inputTokens),output:n(stats.tokens),turns:n(stats.steps),seconds:Number.isFinite(stats.seconds)?Math.round(stats.seconds*10)/10:undefined}
}
export function recordWorkerUsage(job,event){
 if(!job.body?.toolWorker)return
 const current=event.workerUsage||event
 if(event.workerUsage||event.done){
   const value=fromFinal({...current,done:true})
   if(event.done||!job.workerUsage||value.turns>job.workerUsage.turns)job.workerUsage=value
 }
}
export function showWorkerUsage(job){
 const current=job.workerUsage||(!['running','queued'].includes(job.status)&&fromFinal(job.stats))
 return {...(current?{localUsage:current}:{}),...(job.earlierLocalUsage?{earlierLocalUsage:job.earlierLocalUsage}:{})}
}
