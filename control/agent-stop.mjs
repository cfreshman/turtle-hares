// Local administrative Stop uses the same active Pi run identity as Companion.
import {pathToFileURL} from 'node:url';
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const normalize=s=>String(s||'').trim().replace(/^@/,'').toLowerCase();
const summary=row=>({key:row.key,name:row.name,busy:!!row.busy});
export async function stopCurrentPiAgent({rows,active,stop},{selector,stopToken}={}){
 const query=normalize(selector);
 if(!query||stopToken!==undefined&&!uuid(stopToken))throw Error('Provide an agent name or stable key and, optionally, an exact active run token.');
 if(!active())throw Error('Active pairing required.');
 const all=await rows();if(!active())throw Error('Pairing changed.');
 const exact=all.filter(r=>normalize(r.key)===query||normalize(r.name)===query);
 const alias=all.filter(r=>(r.monikers||[]).some(s=>normalize(s)===query));
 const matches=exact.length?exact:alias.length?alias:all.filter(r=>[r.name,...(r.monikers||[])].some(s=>normalize(s).startsWith(query)));
 if(matches.length!==1)return {accepted:false,state:matches.length?'ambiguous':'unsupported-or-not-found',matches:matches.map(summary),message:matches.length?'Choose an exact agent key.':'No matching Pi agent. Companion Stop currently supports only Pi profiles.'};
 const row=matches[0],agent=summary(row),token=stopToken??row.stopToken;
 if(!row.busy)return {accepted:false,state:'idle',agent,...(stopToken?{stopToken}:{})};
 if(!uuid(token)||token!==row.stopToken)return {accepted:false,state:'no-matching-active-run',agent,...(stopToken?{stopToken}:{})};
 if(!active())throw Error('Pairing changed.');
 if(!stop(row.key,token))return {accepted:false,state:'no-matching-active-run',agent,stopToken:token};
 // Acceptance is real; a later status error must not imply it failed or
 // cause a retry. The underlying normal abort settles asynchronously.
 try{
  const current=(await rows()).find(r=>r.key===row.key);
  if(active()&&current)return {accepted:true,state:current.busy?'stop-requested':'stopped',agent:summary(current),stopToken:token};
 }catch{}
 return {accepted:true,state:'stop-requested',agent,stopToken:token};
}
export async function requestAgentStop(selector,stopToken,{fetcher=fetch,base='http://127.0.0.1:3210'}={}){
 if(!normalize(selector)||stopToken!==undefined&&!uuid(stopToken))throw Error('Usage: node control/agent-stop.mjs AGENT [ACTIVE-RUN-TOKEN]');
 const ping=await fetcher(base+'/api/ping',{signal:AbortSignal.timeout(5000),redirect:'error'});if(!ping.ok)throw Error('Receiver unavailable.');
 const info=await ping.json();if(info.app!=='orbit-local-v1'||typeof info.key!=='string')throw Error('Wrong receiver.');
 const response=await fetcher(base+'/api/bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':info.key},body:JSON.stringify({op:'operator_agent_stop',selector,...(stopToken?{stopToken}:{})}),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!response.ok)throw Error('Stop was not confirmed; check the active run before retrying.');
 return response.json();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 requestAgentStop(process.argv[2],process.argv[3]).then(result=>console.log(JSON.stringify(result,null,2)),error=>{console.error(error.message);process.exitCode=1});
}
