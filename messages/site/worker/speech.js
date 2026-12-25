// Short-lived encrypted audio. An enrolled receiver may only upload for
// its own running speech order, created by the paired PC on this pairing.
const directory=(device,id)=>device+'/speech/'+id
const ttl=3600000
// The sample is encrypted again to one receiver's ephemeral station key.
// Only the paired PC can stage it, and only that active receiver can fetch it.
const reference=(device,id)=>directory(device,id)+'/input'
export async function stageSpeech({req,env,check,token,validId,hash,hashBytes,now,reply,pcHash,equal}){
 const key=req.headers.get('x-th-key'),id=req.headers.get('x-th-id'),agent=req.headers.get('x-th-agent')
 check(req.method==='POST'&&req.headers.get('content-type')==='application/octet-stream',405)
 check(key&&token.test(key)&&validId(id)&&validId(agent)&&equal(await hash(key),pcHash),403)
 const bound=()=>env.DB.prepare("SELECT p.code,json_extract(w.request,'$.transcription') AS transcription FROM assignments w JOIN stations s ON s.agent=w.agent AND w.pk=s.pk JOIN peer p ON p.id=1 AND json_extract(w.request,'$.speech')=p.code WHERE w.id=? AND w.agent=? AND w.task='chat/'||w.id AND w.revision=0 AND w.status IN ('offered','running') AND (json_extract(w.request,'$.personal')=1 OR json_extract(w.request,'$.transcription')=1) AND w.expires>? AND s.mode='codex' AND s.seen>?").bind(id,agent,now(),now()-60000).first()
 const active=await bound()
 check(active,403)
 const min=active.transcription?6428:64072,max=active.transcription?19200028:2880072
 const declared=req.headers.get('content-length')
 check(req.body&&(declared===null||Number(declared)>=min&&Number(declared)<=max),413)
 const chunks=[]
 let size=0
 for await(const part of req.body){size+=part.byteLength;check(size<=max,413);chunks.push(part)}
 check(size>=min&&(declared===null||Number(declared)===size),413)
 const bytes=await new Blob(chunks).arrayBuffer()
 const path=reference(active.code,id),checksum=await hashBytes(bytes)
 check((await bound())?.code===active.code,403)
 const stored=await env.BUCKET.put(path,bytes,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{checksum}})
 if(!stored)check((await env.BUCKET.head(path))?.customMetadata?.checksum===checksum,409)
 return reply({checksum})
}
export async function readSpeechSource({path,data,h,check,token,validId,hash,now,get,bucket,reply}){
 const {agent,id,session}=data
 check(validId(agent)&&validId(id)&&typeof session==='string'&&token.test(session),403)
 const auth=await hash('station-v1/'+session)
 const active=await get("SELECT p.code,json_extract(w.request,'$.transcription') AS transcription FROM assignments w JOIN stations s ON s.agent=w.agent AND w.pk=s.pk JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 AND json_extract(w.request,'$.speech')=p.code WHERE w.id=? AND w.agent=? AND w.task='chat/'||w.id AND w.revision=0 AND w.status='running' AND (json_extract(w.request,'$.personal')=1 OR json_extract(w.request,'$.transcription')=1) AND w.expires>? AND s.session=? AND s.mode='codex' AND a.auth=? AND s.seen>?",id,agent,now(),auth,h,now()-60000)
 check(active,403)
 const file=reference(active.code,id)
 if(path.endsWith('-clear')){await bucket.delete(file);return reply({ok:true})}
 const obj=await bucket.get(file)
 check(obj,404)
 return new Response(obj.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'}})
}
export async function acceptSpeech({req,env,check,token,validId,hash,hashBytes,now,reply}){
 const header=k=>req.headers.get('x-th-'+k)
 const key=header('key'),session=header('session'),id=header('id'),agent=header('agent')
 check(req.method==='POST'&&req.headers.get('content-type')==='application/octet-stream',405)
 check(key&&token.test(key)&&session&&token.test(session)&&validId(id)&&validId(agent),403)
 const [h,sid]=await Promise.all([hash(key),hash('station-v1/'+session)])
 const bound=()=>env.DB.prepare("SELECT p.code,json_extract(w.request,'$.transcription') AS transcription FROM assignments w JOIN stations s ON s.agent=w.agent AND w.pk=s.pk JOIN board_agents a ON a.id=s.agent JOIN peer p ON p.id=1 AND json_extract(w.request,'$.speech')=p.code WHERE w.id=? AND w.agent=? AND w.task='chat/'||w.id AND w.revision=0 AND w.status='running' AND w.expires>? AND s.session=? AND s.mode='codex' AND a.auth=? AND s.seen>?").bind(id,agent,now(),sid,h,now()-60000).first()
 const phone=await bound()
 check(phone,403,'No matching speech request.')
 const declared=req.headers.get('content-length')
 check(req.body&&(declared===null||Number.isInteger(Number(declared))&&Number(declared)>520&&Number(declared)<=2100028),413)
 const parts=[]
 let length=0
 for await(const part of req.body){
   length+=part.byteLength
   check(length<=2100028,413)
   parts.push(part)
 }
 check(length>520&&(declared===null||length===Number(declared)),413)
 const file=await new Blob(parts).arrayBuffer()
 const checksum=await hashBytes(file),path=directory(phone.code,id)
 check((await bound())?.code===phone.code,403)
 const saved=await env.BUCKET.put(path,file,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{checksum}})
 if(!saved)check((await env.BUCKET.head(path))?.customMetadata?.checksum===checksum,409)
 // A delivery confirmation removes an ordinary transfer. Clean up leftovers
 // from interrupted ones when another request uses the channel.
 const old=await env.DB.prepare("SELECT id FROM assignments WHERE revision=0 AND json_extract(request,'$.speech')=? AND created<? AND created>? ORDER BY created DESC LIMIT 20").bind(phone.code,now()-ttl,now()-604800000).all()
 if(old.results.length)await env.BUCKET.delete(old.results.flatMap(r=>[directory(phone.code,r.id),reference(phone.code,r.id)]))
 return reply({checksum})
}
export async function fetchSpeech({path,pc,data,check,get,bucket,reply,now,validId}){
 check(pc&&validId(data.id),403)
 const voice=await get("SELECT p.code,json_extract(w.request,'$.transcription') AS transcription FROM assignments w JOIN peer p ON p.id=1 AND json_extract(w.request,'$.speech')=p.code WHERE w.id=? AND w.task='chat/'||w.id AND w.revision=0 AND w.status='answered' AND w.created>?",data.id,now()-ttl)
 check(voice,404,'The voice note is no longer available.')
 const file=directory(voice.code,data.id)
 if(path==='/v1/board-speech-collected'){
   await bucket.delete([file,reference(voice.code,data.id)])
   return reply({ok:true})
 }
 const obj=await bucket.get(file)
 check(obj,404)
 return new Response(obj.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store, private','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'}})
}
