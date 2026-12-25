// App approvals travel only between the paired phone and a live receiver.
// A task, ordinary message, model response or board claim is never approval.
// A phone release invalidates the job's authority immediately, even in the
// interval before the next station poll changes the assignment status.
const currentWork=" AND length(s.session)>0 AND ((w.revision=0 AND w.task='chat/'||w.id) OR (w.revision>0 AND EXISTS (SELECT 1 FROM workspace t WHERE t.id=w.task AND t.machine=w.agent AND t.holder IS NOT NULL AND t.epoch=w.epoch+1 AND t.revision=w.revision+1 AND t.archived=0))) "
const live=" FROM app_requests c JOIN assignments w ON w.id=c.assignment AND w.agent=c.agent AND w.pk=c.pk JOIN stations s ON s.agent=c.agent AND s.pk=c.pk JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 AND p.code=c.device WHERE c.expires>? AND w.status='running' AND w.expires>? AND s.seen>? AND s.mode='codex' "+currentWork
export async function openApprovals(sql,device,now,summary=false){
 const cols=summary?'c.id,c.expires':'c.id,c.assignment,c.agent,a.label AS connectionLabel,c.pk,c.request,c.created,c.expires'
 return (await sql('SELECT '+cols+live+' AND c.device=? AND c.decision IS NULL ORDER BY c.created LIMIT 8',now,now,now-60000,device).all()).results
}
export async function approvalEndpoint({path,data,phone,pc,machine,get,run,sql,db,reply,check,token,validId,validCipher,now,hash,h}){
 const time=now(),{id,agent,order}=data,op=path.slice('/v1/board-'.length)
 if(op==='app-pending'){
   check(phone,403)
   return reply({requests:await openApprovals(sql,data.device,time)})
 }
 check(validId(id)&&validId(order)&&validId(agent))
 const validate=(m,from)=>m?.device==='approval/'+agent+'/'+order&&m?.id===id&&m?.from===from&&validCipher(m?.iv,m?.box,14000)
 if(op==='app-decision'){
   check(phone&&validate(data.decision,'phone'),403)
   const recorded=await run('UPDATE app_requests SET decision=? WHERE id=? AND decision IS NULL AND id IN (SELECT c.id '+live+' AND c.id=? AND c.assignment=? AND c.agent=? AND c.device=? AND p.hash=?)',
     JSON.stringify(data.decision),id,time,time,time-60000,id,order,agent,data.device,h)
   check(recorded.meta.changes===1,409,'This app request expired or was already answered.')
   return reply({ok:true})
 }
 check(!pc&&!phone&&agent===machine&&typeof data.session==='string'&&token.test(data.session),403)
 const session=await hash('station-v1/'+data.session)
 const eligible=" FROM assignments w JOIN stations s ON s.agent=w.agent AND s.pk=w.pk JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 WHERE w.id=? AND w.agent=? AND w.status='running' AND w.expires>? AND s.seen>? AND s.mode='codex' AND s.session=? AND a.auth=?"+currentWork
 const params=[order,agent,time,time-60000,session,h]
 const target=await get('SELECT p.pk,p.code,w.expires'+eligible,...params)
 check(target,410,'No active paired approval channel for this work.')
 if(op==='app-key')return reply({pk:target.pk})
 if(op==='app-request'){
   check(validate(data.request,'pc')&&data.target===await hash(target.pk),403)
   const expires=Math.min(time+240000,target.expires)
   const result=await db.batch([sql('DELETE FROM app_requests WHERE expires<=?',time),
     sql('INSERT OR IGNORE INTO app_requests(id,agent,assignment,pk,device,created,expires,request) SELECT ?,s.agent,w.id,s.pk,p.code,?,?,?'+eligible+
       ' AND p.code=? AND NOT EXISTS (SELECT 1 FROM app_requests WHERE assignment=w.id AND decision IS NULL) AND (SELECT count(*) FROM app_requests WHERE assignment=w.id)<8',
       id,time,expires,JSON.stringify(data.request),...params,target.code)])
   check(result[1].meta.changes===1,409,'An app request is already open.')
   return reply({id,expires})
 }
 if(op==='app-answer'){
   const row=await get('SELECT c.decision,c.expires'+live+' AND length(c.request)>0 AND c.id=? AND c.assignment=? AND c.agent=? AND s.session=? AND a.auth=?',time,time,time-60000,id,order,agent,session,h)
   check(row,410,'This request is no longer active.')
   return reply({decision:row.decision,expires:row.expires})
 }
 if(op==='app-close'){
   // Remove both ciphertexts, but retain the consumed ID until expiry.
   // Otherwise a delayed retry could re-open an already answered card.
   await run("UPDATE app_requests SET request='',decision='' WHERE id=? AND assignment=? AND agent=? AND device=?",id,order,agent,target.code)
   return reply({ok:true})
 }
 return reply({error:'Unknown app approval operation.'},404)
}
