// Separate encrypted records for local images. An image request has no chat,
// board claim or command rights. The relay never receives the prompt in clear.
const renderer='ming-image-0.2-design'
const lifetime=30*86400000
const directory=(code,id)=>code+'/images/'+id
const active="status IN ('offered','running','stopping') AND expires>?"
const bound=" FROM assignments w JOIN stations s ON s.agent=w.agent AND s.pk=w.pk JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 AND w.task='image/'||p.code WHERE w.revision=-1 AND w.id=? AND w.agent=? AND s.session=? AND a.auth=? AND s.seen>? AND w.expires>? AND s.renderer=?"
const liveValues=(id,agent,session,h,at)=>[id,agent,session,h,at-60000,at,renderer]
const contentHeaders={'Content-Type':'application/octet-stream','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}

export async function uploadRender({req,env,check,token,validId,hash,hashBytes,now,reply}){
 const read=k=>req.headers.get('x-th-'+k)
 const key=read('key'),id=read('id'),agent=read('agent'),secret=read('session')
 check(req.method==='POST'&&req.headers.get('content-type')==='application/octet-stream',405)
 const copy=read('copy')==='desktop',restore=copy&&!secret
 check(key&&token.test(key)&&validId(id)&&validId(agent)&&(restore||secret&&token.test(secret)),403)
 const declared=req.headers.get('content-length')
 check(declared===null||Number.isInteger(Number(declared))&&Number(declared)>32&&Number(declared)<=5000028,413)
 const [session,h]=await Promise.all([hash('station-v1/'+secret),hash(key)])
 const valid=()=>restore
   ?env.DB.prepare("SELECT p.code FROM peer p JOIN assignments w ON w.task='image/'||p.code WHERE p.id=1 AND p.hash=? AND p.code=? AND w.id=? AND w.agent=? AND w.revision=-1 AND w.status='answered' AND w.created>?").bind(h,read('device'),id,agent,now()-lifetime).first()
   :env.DB.prepare("SELECT p.code"+bound+" AND w.status='running'").bind(...liveValues(id,agent,session,h,now())).first()
 const peer=await valid()
 check(peer,403,'No active image request.')
 check(req.body)
 const chunks=[]
 let length=0
 for await(const chunk of req.body){
   length+=chunk.byteLength
   check(length<=5000028,413)
   chunks.push(chunk)
 }
 check(length>32&&(declared===null||Number(declared)===length),413)
 const bytes=await new Blob(chunks).arrayBuffer()
 const checksum=await hashBytes(bytes)
 const path=directory(peer.code,id)+(copy?'/desktop':'')
 const previous=await env.BUCKET.head(path)
 if(previous)check(restore||previous.customMetadata?.checksum===checksum,409,'Image already stored.')
 else{
   const wrote=await env.BUCKET.put(path,bytes,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{checksum,issuer:restore?'phone':'mac'}})
   if(!wrote)check((await env.BUCKET.head(path))?.customMetadata?.checksum===checksum,409)
 }
 check((await valid())?.code===peer.code,409,'The request is no longer active.')
 if(restore)await env.DB.prepare("UPDATE assignments SET copy=1 WHERE task=? AND id=? AND status='answered'").bind('image/'+peer.code,id).run()
 return reply({ok:true,checksum})
}

export async function imageEndpoint({path,data,pc,phone,machine,sql,get,run,reply,check,token,validId,validCipher,now,hash,h,bucket}){
 const at=now(),op=path.slice('/v1/board-image-'.length),{agent,id}=data
 const peer=await get('SELECT code,pk FROM peer WHERE id=1')
 check(peer,410,'Pair your phone first.')
 const task='image/'+peer.code
 const phase=row=>row.expires<=at&&['offered','running','stopping'].includes(row.status)?'expired':row.status
 const packet=(p,from,name)=>p?.id===id&&p.from===from&&p.device===name+'/'+agent+'/'+id&&validCipher(p.iv,p.box,15000)
 if(op==='sources'){
   check(phone||pc,403)
   const machines=(await sql("SELECT s.agent,s.pk,s.seen,a.label,s.renderer,EXISTS(SELECT 1 FROM assignments w WHERE w.agent=s.agent AND w.background=0 AND w."+active+") AS busy FROM stations s JOIN board_agents a ON s.agent=a.id WHERE s.renderer=? AND s.mode<>'check' AND length(s.session)>0 AND s.seen>?",at,renderer,at-60000).all()).results
   return reply({machines,device:peer.code,now:at})
 }
 if(op==='list'){
   check(phone,403)
   const rows=(await sql('SELECT w.id,w.agent,w.pk,w.status,w.created,w.updated,w.expires,w.result,w.viewed,w.copy,w.step,w.total_steps AS totalSteps,w.render_phase AS renderPhase,a.label FROM assignments w LEFT JOIN board_agents a ON a.id=w.agent WHERE w.revision=-1 AND w.background=0 AND w.task=? AND w.created>? ORDER BY w.created DESC LIMIT 32',task,at-lifetime).all()).results
   return reply({rows:rows.map(row=>({...row,status:phase(row)}))})
 }
 if(op==='library'){
   check(pc,403)
   const rows=(await sql("SELECT id,agent,created,updated,viewed,copy FROM assignments WHERE revision=-1 AND background=0 AND status='answered' AND task=? AND created>? ORDER BY updated DESC LIMIT 32",task,at-lifetime).all()).results
   return reply({rows})
 }
 check(validId(id))
 if(op==='desktop'){
   check(pc,403)
   const row=await get("SELECT agent,pk FROM assignments WHERE id=? AND task=? AND status='answered' AND revision=-1 AND created>?",id,task,at-lifetime)
   check(row,404)
   const file=await bucket.get(directory(peer.code,id)+'/desktop')
   check(file,409,'Waiting for the paired app to sync this earlier photo.')
   const fromPhone=file.customMetadata?.issuer==='phone'
   return new Response(file.body,{headers:{...contentHeaders,'x-th-key-public':fromPhone?peer.pk:row.pk,'x-th-agent':row.agent,'x-th-copy-source':fromPhone?'phone':'mac'}})
 }
 if(op==='status'||op==='stop'||op==='photo'||op==='seen'){
   check(phone||pc&&['status','stop'].includes(op),403)
   const matches=" WHERE id=? AND revision=-1 AND task=? AND created>?"+(phone?' AND background=0':'')
   const args=[id,task,at-lifetime]
   if(op==='stop')await run("UPDATE assignments SET status='cancelled',updated=?"+matches+" AND status IN ('offered','running')",at,...args)
   const row=await get('SELECT id,agent,status,created,updated,expires,viewed,step,total_steps AS totalSteps,render_phase AS renderPhase FROM assignments'+matches,...args)
   check(row,404)
   if(op==='photo'||op==='seen'){
     check(row.status==='answered',409)
     if(op==='seen'){
       await run('UPDATE assignments SET viewed=COALESCE(viewed,?)'+matches+' AND EXISTS (SELECT 1 FROM peer WHERE code=? AND hash=?)',at,...args,peer.code,h)
       return reply({ok:true})
     }
     const object=await bucket.get(directory(peer.code,id))
     check(object,404,'The picture is unavailable.')
     return new Response(object.body,{headers:contentHeaders})
   }
   if(pc&&['answered','failed','cancelled'].includes(row.status)){
     const result=await get('SELECT pk,result FROM assignments'+matches,...args)
     if(result?.result)row.receipt={pk:result.pk,proof:JSON.parse(result.result).proof}
   }
   return reply({...row,status:phase(row)})
 }
 check(validId(agent))
 if(op==='start'){
   check((phone||pc)&&data.device===peer.code,403)
   const background=data.background===true
   check(!background||pc,403)
   const {pk,request}=data
   check(typeof pk==='string'&&/^B[\w-]{86}$/.test(pk)&&packet(request,phone?'phone':'pc','draw'))
   const prior=await get('SELECT id,agent,task,status,pk,expires,request,background FROM assignments WHERE id=?',id)
   if(prior){
     check(!!prior.background===background&&prior.agent===agent&&prior.pk===pk&&prior.task===task&&prior.request===JSON.stringify(request),409,'Different request already used this ID.')
     return reply({id,status:phase(prior),expires:prior.expires})
   }
   const expires=at+90000
   const gate=phone?' AND p.hash=?':''
   const availability=background?'':'background=0 AND '
   const inserted=await run("INSERT OR IGNORE INTO assignments(id,agent,pk,task,revision,epoch,status,request,created,updated,expires,background) SELECT ?,?,?,?,-1,0,'offered',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM stations s JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 WHERE s.agent=? AND s.pk=? AND s.renderer=? AND s.seen>? AND length(s.session)>0 AND p.code=?"+gate+') AND NOT EXISTS(SELECT 1 FROM assignments WHERE agent=? AND '+availability+active+')',
     id,agent,pk,task,JSON.stringify(request),at,at,expires,background?1:0,agent,pk,renderer,at-60000,peer.code,...(phone?[h]:[]),agent,at)
   check(inserted.meta.changes===1,409,'The Mac is busy or changed. Nothing else was started.')
   if(!background)await run("UPDATE assignments SET status='cancelled',updated=? WHERE agent=? AND background=1 AND "+active,at,agent,at)
   // Collect old images separately from the text mailbox. Never touch Chat.
   const expired=(await sql("SELECT id,task FROM assignments WHERE revision=-1 AND created<? LIMIT 16",at-lifetime).all()).results
   if(expired.length){
     const files=expired.filter(v=>/^image\/[A-HJ-NP-Z2-9]{12}$/.test(v.task)&&validId(v.id)).map(v=>directory(v.task.slice(6),v.id))
     if(files.length)await bucket.delete(files.flatMap(f=>[f,f+'/desktop']))
     await run("DELETE FROM assignments WHERE revision=-1 AND created<? AND id IN (SELECT value FROM json_each(?))",at-lifetime,JSON.stringify(expired.map(v=>v.id)))
   }
   return reply({id,status:'offered',expires})
 }
 check(!phone&&!pc&&agent===machine&&typeof data.session==='string'&&token.test(data.session),403)
 const key=await hash('station-v1/'+data.session),args=liveValues(id,agent,key,h,at)
 const live=await get('SELECT w.status,w.result'+bound,...args)
 check(live,403,'Image request is no longer active.')
 if(op==='take'){
   const changed=await run("UPDATE assignments SET status='running',updated=?,expires=? WHERE id IN (SELECT w.id"+bound+" AND w.status='offered')",at,at+900000,...args)
   check(changed.meta.changes===1,409)
   return reply({status:'running'})
 }
 if(op==='progress'){
   const {step,total,phase}=data
   const position=['encode','denoise','decode','transfer'].indexOf(phase)
   check(position>=0&&Number.isInteger(step)&&step>=0&&step<=12&&total===12)
   check(position===0?step===0:position===1||step===total)
   check(live.status==='running',409)
   const changed=await run("UPDATE assignments SET step=?,total_steps=?,render_phase=?,updated=MAX(updated,?) WHERE id IN (SELECT w.id"+bound+
     " AND w.status='running' AND COALESCE(w.step,-1)<=? AND (CASE w.render_phase WHEN 'encode' THEN 0 WHEN 'denoise' THEN 1 WHEN 'decode' THEN 2 WHEN 'transfer' THEN 3 ELSE -1 END)<=? AND (w.step IS NULL OR w.step<>? OR w.render_phase<>?))",
     step,total,phase,at,...args,step,position,step,phase)
   return reply({stored:changed.meta.changes===1})
 }
 check(op==='finish')
 const {status,result}=data
 check(['answered','failed','cancelled'].includes(status)&&packet(result,'pc','picture'))
 if(status===live.status&&JSON.stringify(result)===live.result)return reply({ok:true})
 if(status==='answered'){
   const file=await bucket.head(directory(peer.code,id))
   check(file&&file.customMetadata?.checksum===data.checksum,409,'An encrypted picture is required.')
 }
 const copy=status==='answered'&&!!data.desktopChecksum&&(await bucket.head(directory(peer.code,id)+'/desktop'))?.customMetadata?.checksum===data.desktopChecksum
 const changed=await run("UPDATE assignments SET status=?,updated=?,result=?,copy=? WHERE id IN (SELECT w.id"+bound+" AND w.status='running')",
   status,at,JSON.stringify(result),copy?1:0,...liveValues(id,agent,key,h,now()))
 check(changed.meta.changes===1,409,'The image request was cancelled or expired.')
 return reply({ok:true})
}
