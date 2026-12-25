// Transient, sealed input/output for paired local utilities. A slot belongs
// to one signed receiver order. Recheck the pairing at every transfer.
export async function utilityTransfer({req,env,token,hash,validId,now,check,pcHash,equal,reply}){
 const id=req.headers.get('x-th-id'),agent=req.headers.get('x-th-agent'),key=req.headers.get('x-th-key')
 const session=req.headers.get('x-th-session'),op=req.headers.get('x-th-operation')
 check(req.method==='POST'&&validId(id)&&validId(agent)&&token.test(key||''),403)
 const h=await hash(key),pc=equal(h,pcHash)
 if(!pc)check(token.test(session||''),403)
 const ss=pc?'':await hash('station-v1/'+session)
 const lookup=()=>env.DB.prepare(`SELECT p.code,w.status,w.expires,w.updated,s.session,a.auth FROM assignments w
 JOIN peer p ON p.id=1 AND json_extract(w.request,'$.utility')=p.code
 JOIN stations s ON s.agent=w.agent AND s.pk=w.pk
 JOIN board_agents a ON a.id=w.agent AND a.auth IS NOT NULL
 WHERE w.id=? AND w.agent=? AND w.revision=0 AND w.task='chat/'||w.id AND w.background=1 AND s.mode='codex' AND s.access='full'`).bind(id,agent).first()
 const row=await lookup()
 check(row&&(pc||row.session===ss&&row.auth===h),403)
 const base=row.code+'/utility/'+agent+'/'+id
 if(pc&&op==='clear'){await env.BUCKET.delete([base+'/in',base+'/out']);return reply({ok:true})}
 const upload=op==='put'
 check(upload||op==='get')
 const input=upload===pc
 const allowed=x=>x&&(pc||x.session===ss&&x.auth===h)&&x.code===row.code&&
   (pc&&!upload?x.status==='answered'&&x.updated>now()-600000:
   (x.status==='running'||pc&&x.status==='offered')&&x.expires>now())
 check(allowed(row),409)
 const path=base+(input?'/in':'/out')
 if(upload){
   const limit=19200028
   check(req.body&&Number(req.headers.get('content-length')||0)<=limit,413)
   const chunks=[];let n=0
   for await(const part of req.body){n+=part.byteLength;check(n<=limit,413);chunks.push(part)}
   check(n>=32&&allowed(await lookup()),409)
   await env.BUCKET.put(path,await new Blob(chunks).arrayBuffer(),{})
   return reply({ok:true})
 }
 const object=await env.BUCKET.get(path);check(object,404)
 return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'}})
}
