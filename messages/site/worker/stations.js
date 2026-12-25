// Only an authenticated desktop may issue a work order. An ordinary board
// edit never reaches a listener. The relay sees IDs and state, not prompts.
const fresh=60000
export async function stationEndpoint({path,data,pc,phone,machine,actor,db,sql,get,run,reply,check,token,validId,validTag,validCipher,now,hash,h}){
 const stamp=now(),name=path.slice('/v1/board-'.length)
 const packet=(entry,id,side)=>entry?.id===id&&validCipher(entry.iv,entry.box,32700)&&entry.from===side&&entry.device==='station/'+data.agent
 const pkGood=pk=>typeof pk==='string'&&/^B[\w-]{86}$/.test(pk)
 const active="status IN ('offered','running','stopping') AND expires>?"
 if(name==='stations'){
   check(pc,403)
   const hosts=(await sql('SELECT a.id,a.label,a.linked,a.used,s.pk,s.info,s.mode,s.seen,s.version,s.stage,s.stage_at AS stagedAt,s.renderer FROM board_agents a LEFT JOIN stations s ON s.agent=a.id WHERE a.auth IS NOT NULL').all()).results
   const pending=(await sql('SELECT id,task,agent,status,updated,expires,background FROM assignments WHERE '+active+' ORDER BY background ASC',stamp).all()).results
   return reply({hosts,pending,now:stamp,device:(await get('SELECT code FROM peer WHERE id=1'))?.code})
 }
 const {id,task,agent}=data
 if(name==='station-adopt'){
   check(validId(agent)&&typeof data.digest==='string'&&/^[0-9a-f]{64}$/.test(data.digest))
   if(pc){
     // A one-time adoption of an older foreground receiver. The desktop
     // may confirm a locally staged release only after all work has finished.
     const result=await run("UPDATE stations SET session='',seen=0,handover=stage WHERE agent=? AND stage=? AND stage_at>? AND mode='codex' AND access='full' AND version IS NULL AND NOT EXISTS (SELECT 1 FROM assignments WHERE agent=? AND "+active+")",
       agent,data.digest,stamp-15000,agent,stamp)
     check(result.meta.changes===1,409,'No matching staged receiver, or this computer is busy.')
     return reply({ok:true})
   }
   check(!phone&&agent===machine,403)
   check(data.preflight===2,409,'Check Codex and the saved conversation on this computer first.')
   if(data.stage===true){
     const r=await run("UPDATE stations SET stage=?,stage_at=? WHERE agent=? AND mode='codex' AND access='full' AND version IS NULL AND (handover IS NULL OR handover=?) AND EXISTS(SELECT 1 FROM board_agents WHERE id=? AND auth=?)",data.digest,stamp,agent,data.digest,agent,h)
     check(r.meta.changes===1,409,'This computer is not eligible for an in-place upgrade.')
   }else await run("UPDATE stations SET stage_at=? WHERE agent=? AND stage=? AND version IS NULL AND handover IS NULL",stamp,agent,data.digest)
   const row=await get('SELECT stage,handover FROM stations WHERE agent=? AND stage_at>?',agent,stamp-900000)
   check(row?.stage===data.digest,410,'The staged update expired.')
   return reply({approved:row.handover===data.digest})
 }
 if(name==='mailbox'){
   check(pc&&validId(agent),403)
   const entries=(await sql("SELECT id,pk,task,request,result,created,updated,status,expires FROM assignments WHERE agent=? AND revision=0 AND background=0 AND task='chat/'||id AND json_extract(request,'$.speech') IS NULL AND json_extract(request,'$.library') IS NULL ORDER BY created DESC LIMIT ?",agent,Math.max(1,Math.min(20,Number(data.limit)||6))).all()).results
   return reply({entries,now:stamp})
 }
 if(name==='letter'){
   check(pc,403)
   const {pk,request}=data
   check(validId(id)&&validId(agent)&&pkGood(pk)&&packet(request,id,'pc'))
   const utility=request.utility!==undefined
   const background=utility||request.dream!==undefined
   if(utility)check(!!request.utility&&request.utility===(await get('SELECT code FROM peer WHERE id=1'))?.code&&
     !request.dream&&!request.peer&&!request.speech&&!request.library&&!request.personal&&!request.transcription,403)
   if(!utility&&background)check(typeof request.dream==='string'&&request.dream===(await get('SELECT code FROM peer WHERE id=1'))?.code&&
     !request.peer&&!request.personal&&!request.transcription&&!request.library&&(!request.speech||request.speech===request.dream),403)
   if(request.library!==undefined)check(request.library===true&&typeof request.peer==='string'&&request.peer===(await get('SELECT code FROM peer WHERE id=1'))?.code,403)
   if(request.transcription!==undefined)check(request.transcription===true&&!!request.speech&&!request.personal&&!request.library,403)
   if(request.speech!==undefined)check(typeof request.speech==='string'&&request.speech===(await get('SELECT code FROM peer WHERE id=1'))?.code,403)
   const prior=await get('SELECT id,agent,task,status,expires FROM assignments WHERE id=?',id)
   if(prior){check(prior.agent===agent&&prior.task==='chat/'+id,409,'Request ID already used.');return reply(prior)}
   const r=await run("INSERT OR IGNORE INTO assignments(id,agent,pk,task,revision,epoch,status,request,created,updated,expires,background) SELECT ?,?,?,?,0,0,'offered',?,?,?,?,? WHERE EXISTS (SELECT 1 FROM stations s JOIN board_agents a ON a.id=s.agent WHERE s.agent=? AND s.pk=? AND s.mode<>'check' AND s.seen>?) AND NOT EXISTS (SELECT 1 FROM assignments WHERE agent=? AND "+(background?"":"background=0 AND ")+active+")",
     id,agent,pk,'chat/'+id,JSON.stringify(request),stamp,stamp,stamp+60000,Number(background),agent,pk,stamp-fresh,agent,stamp)
   check(r.meta.changes===1,409,'Worker offline or busy. No second turn was queued.')
   if(!background)await run("UPDATE assignments SET status='cancelled',updated=? WHERE agent=? AND background=1 AND "+active,stamp,agent,stamp)
   return reply({id,status:'offered',expires:stamp+60000})
 }
 if(name==='order'){
   check(pc,403)
   const {pk,request,revision,epoch}=data
   check(validId(id)&&validId(task)&&validId(agent)&&pkGood(pk)&&packet(request,id,'pc'))
   check(Number.isSafeInteger(revision)&&revision>=1&&Number.isSafeInteger(epoch)&&epoch>=0)
   const prior=await get('SELECT agent,task,status FROM assignments WHERE id=?',id)
   if(prior){
     check(prior.agent===agent&&prior.task===task,409,'Request ID already used.')
     return reply({id,task,status:prior.status})
   }
   const changed=await run("INSERT OR IGNORE INTO assignments(id,agent,pk,task,revision,epoch,status,request,created,updated,expires) SELECT ?,?,?,?,?,?,'offered',?,?,?,? "+
     "WHERE EXISTS (SELECT 1 FROM stations s JOIN board_agents a ON a.id=s.agent WHERE s.agent=? AND s.pk=? AND s.seen>? AND s.mode<>'check') "+
     "AND EXISTS (SELECT 1 FROM workspace w WHERE id=? AND revision=? AND epoch=? AND holder IS NULL AND kind='card' AND finished=0 AND archived=0 AND NOT EXISTS (SELECT 1 FROM json_each(w.waiting) d LEFT JOIN workspace b ON b.id=d.value WHERE b.finished<>1 OR b.archived<>0 OR b.id IS NULL)) "+
     'AND NOT EXISTS (SELECT 1 FROM assignments WHERE (agent=? OR task=?) AND background=0 AND '+active+')',
     id,agent,pk,task,revision,epoch,JSON.stringify(request),stamp,stamp,stamp+90000,agent,pk,stamp-fresh,task,revision,epoch,agent,task,stamp)
   check(changed.meta.changes===1,409,'Worker offline or busy, or the task is no longer ready.')
   await run("UPDATE assignments SET status='cancelled',updated=? WHERE agent=? AND background=1 AND "+active,stamp,agent,stamp)
   return reply({id,task,status:'offered',expires:stamp+90000})
 }
 if(name==='order-status'||name==='order-cancel'){
   check(pc&&validId(id),403)
   if(name==='order-cancel')await run("UPDATE assignments SET status=CASE WHEN status='offered' THEN 'cancelled' ELSE 'stopping' END,updated=? WHERE id=? AND status IN ('offered','running')",stamp,id)
   const row=await get('SELECT id,agent,pk,task,status,result,created,updated,expires FROM assignments WHERE id=?',id)
   check(row,404,'Unknown assignment.')
   if(row.expires<=stamp&&['offered','running','stopping'].includes(row.status))row.status='expired'
   return reply(row)
 }
 check(!pc&&!phone&&agent===machine&&typeof data.session==='string'&&token.test(data.session),403)
 const session=await hash('station-v1/'+data.session)
 const current='EXISTS (SELECT 1 FROM stations s JOIN board_agents a ON a.id=s.agent WHERE s.agent=? AND s.session=? AND a.auth=?)'
 const auth=[agent,session,h]
 if(name==='station-open'){
   const {pk,info,mode,access}=data
   check(!access||mode==='codex'&&['full','workspace-write'].includes(access))
   check(pkGood(pk)&&['check','codex','local','codex-local'].includes(mode)&&validId(info?.id)&&packet(info,info.id,'phone'))
   const version=data.version||null
   check(!version||typeof version==='string'&&/^\d{4}\.\d\d\.\d\d\.\d{1,8}$/.test(version))
   const renderer=data.renderer||null
   check(!renderer||renderer==='ming-image-0.2-design'&&mode!=='check')
   const r=await run('INSERT INTO stations(agent,pk,seen,info,mode,session,access,version,renderer) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM board_agents WHERE id=? AND auth=?) ON CONFLICT(agent) DO UPDATE SET pk=excluded.pk,seen=excluded.seen,info=excluded.info,mode=excluded.mode,session=excluded.session,access=excluded.access,version=excluded.version,renderer=excluded.renderer,stage=NULL,stage_at=NULL,handover=NULL WHERE stations.seen<? OR stations.session=? OR length(stations.session)=0',
     agent,pk,stamp,JSON.stringify(info),mode,session,access||null,version,renderer,agent,h,stamp-fresh,session)
   check(r.meta.changes===1,409,'A receiver is already running on this computer.')
   await run('DELETE FROM assignments WHERE revision>=0 AND updated<? AND expires<?',stamp-604800000,stamp)
   return reply({ok:true})
 }
 if(name==='station-close'&&data.update===true){
   const receipt=await get("SELECT 1 FROM stations WHERE agent=? AND session='' AND handover=? AND stage_at>?",agent,'closed-'+session,stamp-300000)
   if(receipt)return reply({closed:true})
 }
 const station=await get('SELECT pk,seen FROM stations WHERE agent=? AND session=?',agent,session)
 check(station,403,'This receiver is no longer connected.')
 if(name==='station-close'){
   if(data.update===true){
     const r=await run("UPDATE stations SET seen=0,session='',handover=?,stage_at=? WHERE agent=? AND session=? AND NOT EXISTS(SELECT 1 FROM assignments WHERE agent=? AND "+active+")",'closed-'+session,stamp,agent,session,agent,stamp)
     return reply({closed:r.meta.changes===1})
   }
   await run("UPDATE stations SET seen=CASE WHEN mode='check' THEN seen ELSE 0 END,session=? WHERE agent=? AND session=?",'',agent,session)
   return reply({ok:true})
 }
 if(name==='station-poll'){
   if(stamp-station.seen>=15000){
     const renderer=data.renderer==='ming-image-0.2-design'?data.renderer:null
     await run("UPDATE stations SET seen=?,renderer=CASE WHEN mode='check' THEN NULL ELSE ? END WHERE agent=? AND session=?",stamp,renderer,agent,session)
   }
   const offer=await get('SELECT id,task,revision,epoch,status,expires,request,background FROM assignments WHERE agent=? AND pk=? AND '+active+' AND '+current+' ORDER BY background,created LIMIT 1',agent,station.pk,stamp,...auth)
   if(offer?.background&&offer.revision===0&&(JSON.parse(offer.request).utility||JSON.parse(offer.request).dream)!==(await get('SELECT code FROM peer WHERE id=1'))?.code){
     await run("UPDATE assignments SET status='cancelled',updated=? WHERE id=? AND "+active,stamp,offer.id,stamp)
     return reply({offer:null,now:stamp})
   }
   if(offer?.revision===-1){
     const peer=await get("SELECT pk,code FROM peer WHERE id=1 AND 'image/'||code=?",offer.task)
     if(!peer){
       await run("UPDATE assignments SET status='cancelled',updated=? WHERE id=? AND status IN ('offered','running','stopping')",stamp,offer.id)
       return reply({offer:null,now:stamp})
     }
     offer.recipient=peer.pk
   }
   if(offer&&offer.status!=='offered'&&offer.revision>0){
     const valid=await get('SELECT 1 FROM workspace WHERE id=? AND holder=? AND machine=? AND epoch=? AND revision=?',offer.task,actor,agent,offer.epoch+1,offer.revision+1)
     if(!valid){
       await run("UPDATE assignments SET status='cancelled',updated=? WHERE id=? AND status IN ('running','stopping')",stamp,offer.id)
       offer.status='revoked'
     }
   }
   return reply({offer:offer||null,now:stamp})
 }
 check(validId(id)&&validId(data.op))
 const order=await get('SELECT * FROM assignments WHERE id=? AND agent=? AND pk=?',id,agent,station.pk)
 check(order,404,'No order for this computer.')
 if(name==='station-decline'){
   await run("UPDATE assignments SET status='declined',updated=? WHERE id=? AND status='offered' AND "+current,stamp,id,...auth)
   return reply({ok:true})
 }
 check(order.revision>=0,409)
 if(order.revision===0){
   check(order.task==='chat/'+id,409)
   if(name==='station-read'){
     const ack=await run("UPDATE assignments SET status='running',updated=?,expires=? WHERE id=? AND status='offered' AND expires>? AND "+current,stamp,stamp+900000,id,stamp,...auth)
     check(ack.meta.changes===1,409,'This message was already received or expired.')
     return reply({ok:true,status:'running'})
   }
   check(name==='station-reply',400)
   const {status,result}=data
   check(packet(result,id,'phone')&&['answered','question','failed','cancelled'].includes(status))
   if(order.status===status&&order.result===JSON.stringify(result))return reply({ok:true,status})
   const expected=status==='cancelled'?"('running','stopping')":"('running')"
   const wrote=await run('UPDATE assignments SET status=?,result=?,updated=? WHERE id=? AND status IN '+expected+' AND expires>? AND '+current,status,JSON.stringify(result),stamp,id,stamp,...auth)
   check(wrote.meta.changes===1,409,'This message was cancelled or expired.')
   return reply({ok:true,status})
 }
 const {op,box,iv}=data
 check(validCipher(iv,box,15000))
 const ticket=order.task,base=order.revision,epoch=order.epoch
 if(name==='station-take'){
   check(validTag(data.tag))
   const matches="EXISTS (SELECT 1 FROM assignments WHERE id=? AND status='offered' AND expires>?) AND "+current
   const result=await db.batch([
     sql("UPDATE workspace SET revision=revision+1,box=?,iv=?,op=?,writer=?,updated=?,holder=?,claimed=?,held_at=?,machine=?,epoch=epoch+1,claim_op=?,changed_by=? WHERE id=? AND revision=? AND epoch=? AND holder IS NULL AND finished=0 AND archived=0 AND kind='card' AND NOT EXISTS (SELECT 1 FROM json_each(workspace.waiting) d LEFT JOIN workspace b ON b.id=d.value WHERE b.finished<>1 OR b.archived<>0 OR b.id IS NULL) AND "+matches,
        box,iv,op,actor,stamp,actor,data.tag,stamp,agent,op,actor,ticket,base,epoch,id,stamp,...auth),
     sql("UPDATE assignments SET status='running',updated=?,expires=? WHERE id=? AND status='offered' AND expires>? AND EXISTS (SELECT 1 FROM workspace WHERE id=? AND op=? AND holder=? AND epoch=?) AND "+current,
        stamp,stamp+900000,id,stamp,ticket,op,actor,epoch+1,...auth)
   ])
   check(result[1].meta.changes===1,409,'This offer is no longer available.')
   return reply({ok:true,status:'running',revision:base+1,epoch:epoch+1})
 }
 if(name==='station-finish'){
   const {result,status}=data
   check(packet(result,id,'phone')&&['review','failed','cancelled'].includes(status))
   if(order.status===status&&order.result===JSON.stringify(result))return reply({ok:true,status})
   const expected=status==='cancelled'?"('running','stopping')":"('running')"
   const results=await db.batch([
     sql('UPDATE workspace SET revision=revision+1,box=?,iv=?,op=?,writer=?,updated=?,holder=NULL,claimed=NULL,held_at=NULL,machine=NULL,claim_op=NULL,changed_by=NULL,epoch=epoch+1 WHERE id=? AND holder=? AND machine=? AND revision=? AND epoch=? AND EXISTS (SELECT 1 FROM assignments WHERE id=? AND status IN '+expected+' AND expires>?) AND '+current,
        box,iv,op,actor,stamp,ticket,actor,agent,base+1,epoch+1,id,stamp,...auth),
     sql('UPDATE assignments SET status=?,result=?,updated=? WHERE id=? AND status IN '+expected+' AND EXISTS (SELECT 1 FROM workspace WHERE id=? AND op=? AND writer=? AND epoch=?) AND '+current,
        status,JSON.stringify(result),stamp,id,ticket,op,actor,epoch+2,...auth)
   ])
   check(results[1].meta.changes===1,409,'The original claim is no longer valid.')
   return reply({ok:true,status})
 }
 return reply({error:'Unknown station operation.'},404)
}
