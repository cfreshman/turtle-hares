// Explicit local operator advisory. No cancellation, new phone job, or restart.
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
export const RESTART_WRAP_UP='Turtle Hares operator notice: wrap up now so the system can restart or hibernate. Immediately abandon all noncritical work that can safely be abandoned. Do not start new work or try to finish the entire run. Continue only the minimum necessary steps to avoid damage, data loss, or leaving your changes in an inconsistent state. If a dependent edit or rollback is necessary, complete only that. Stop as soon as it is safe to stop. If you genuinely cannot stop safely yet, send a concise message in the existing paired Chat explaining why and exactly what critical steps must finish. This is a cooperative request, not a forced cancellation or authorization for any new action.'
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)
export function createRestartWrapUp({folder,native,pi,unsupported=async()=>[],clock=Date.now,open=path=>new DatabaseSync(path)}){
 const inFlight=new Map();let db,read,insert,finish
 function ledger(){if(db)return;db=open(join(folder,'restart-wrapup.sqlite'));db.exec('CREATE TABLE IF NOT EXISTS restart_wrapups(id TEXT PRIMARY KEY,at INTEGER NOT NULL,state TEXT NOT NULL,result TEXT)');read=db.prepare('SELECT state,result FROM restart_wrapups WHERE id=?');insert=db.prepare("INSERT OR IGNORE INTO restart_wrapups VALUES(?,?,'started',NULL)");finish=db.prepare("UPDATE restart_wrapups SET state='reported',result=? WHERE id=?")}
 const outcome=async (name,fn,id)=>{try{const rows=await fn(id);return Array.isArray(rows)?rows:[{agent:name,state:'unavailable'}]}catch{return [{agent:name,state:'unavailable'}]}}
 return async function signal(id){if(!uuid(id))throw Error('A stable operator request UUID is required.');if(inFlight.has(id))return inFlight.get(id);ledger();const old=read.get(id);if(old?.result)return {...JSON.parse(old.result),duplicate:true};if(old||!insert.run(id,clock()).changes)return {requestId:id,state:'uncertain',reason:'Prior dispatch started; not replayed.',results:[]};
  const pending=(async()=>{const results=(await Promise.all([outcome('Native desktop',native,id),outcome('Pi',pi,id),outcome('Other active work',unsupported,id)])).flat();const result={requestId:id,state:'reported',restart:false,results};finish.run(JSON.stringify(result),id);return result})().finally(()=>inFlight.delete(id));inFlight.set(id,pending);return pending
 }
}
export async function requestRestartWrapUp(id=randomUUID(),{fetcher=fetch,base='http://127.0.0.1:3210'}={}){
 if(!uuid(id))throw Error('A stable operator request UUID is required.');const ping=await fetcher(base+'/api/ping',{signal:AbortSignal.timeout(5000),redirect:'error'});if(!ping.ok)throw Error('Receiver unavailable.');const info=await ping.json();if(info.app!=='orbit-local-v1'||typeof info.key!=='string')throw Error('Wrong receiver.');const r=await fetcher(base+'/api/bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':info.key},body:JSON.stringify({op:'restart_wrapup',requestId:id}),redirect:'error'});if(!r.ok)throw Error('Wrap-up dispatch unavailable or unconfirmed; retry with the same request ID '+id+'.');return r.json()
}
/** Explicit operator reversal of admissions hold only; no advisory is recalled. */
export async function requestCancelWindDown({fetcher=fetch,base='http://127.0.0.1:3210'}={}){
 const ping=await fetcher(base+'/api/ping',{signal:AbortSignal.timeout(5000),redirect:'error'});if(!ping.ok)throw Error('Receiver unavailable.');
 const info=await ping.json();if(info.app!=='orbit-local-v1'||typeof info.key!=='string')throw Error('Wrong receiver.');
 const r=await fetcher(base+'/api/bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':info.key},body:JSON.stringify({op:'restart_wrapup_cancel'}),redirect:'error'});
 if(!r.ok)throw Error('Wind-down cancellation unavailable or unconfirmed. Check receiver status.');
 return r.json()
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const arg=process.argv[2],cancel=arg==='cancel',id=arg||randomUUID();
 const call=cancel?requestCancelWindDown():requestRestartWrapUp(id);
 call.then(result=>console.log(JSON.stringify(result,null,2)),error=>{console.error((cancel?'Wind-down cancellation':'Wrap-up request '+id)+' unconfirmed: '+error.message);process.exitCode=1})
}
