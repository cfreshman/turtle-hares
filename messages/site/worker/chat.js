import {utilityTransfer} from './utility.js'
import config from './desktop.json'
import {boardEndpoint} from './board.js'
import {openApprovals} from './approvals.js'
import {uploadRender} from './renders.js'
import {acceptSpeech,stageSpeech} from './speech.js'
import {meterEndpoint} from './meters.js'
import {inbox} from './peer-calls.js'
import {viewerResponse,readDocument,writeDocument} from './documents.js'
import {fingerprint,hash,publicKey,decode} from '../public/keys.mjs'
const now=()=>Date.now()
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'}})
const check=(valid,status=400,message='Invalid request.')=>{if(!valid)throw Object.assign(new Error(message),{status})}
const equal=(a,b)=>{
  if(!a||typeof b!=='string'||a.length!==b.length)return false
  let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i)
  return d===0
}
const code=/^[A-HJ-NP-Z2-9]{12}$/
const token=/^[\w-]{43}$/
const validBox=data=>typeof data.iv==='string'&&/^[\w-]{16}$/.test(data.iv)&&typeof data.box==='string'&&data.box.length<=33000&&data.box.length>=36&&/^[\w-]+$/.test(data.box)
const rate=new Map()
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
async function eraseMedia(bucket,device){
  let cursor
  do{
    const page=await bucket.list({prefix:device+'/',limit:500,cursor})
    if(page.objects.length)await bucket.delete(page.objects.map(o=>o.key))
    cursor=page.truncated?page.cursor:null
  }while(cursor)
}
async function handle(req,env,path){
  if(path==='/healthz')return reply({ok:true})
  if(path==='/v1/info'&&req.method==='GET')return reply({pk:config.pk,vapid:config.vapid,version:1})
  const origin=req.headers.get('origin')
  check(!origin||origin===new URL(req.url).origin||String(env.TURTLE_ALLOWED_ORIGINS||'').split(',').includes(origin),403)
  if(path==='/v1/board-utility')return utilityTransfer({req,env,check,token,validId,hash,now,reply,pcHash:config.hash,equal})
  if(path==='/v1/board-image-put')return uploadRender({req,env,check,token,validId,hash,hashBytes,now,reply})
  if(path==='/v1/board-speech-source-put')return stageSpeech({req,env,check,token,validId,hash,hashBytes,now,reply,pcHash:config.hash,equal})
  if(path==='/v1/board-speech-put')return acceptSpeech({req,env,check,token,validId,hash,hashBytes,now,reply})
  if(path==='/v1/reader-frame'&&req.method==='GET')return viewerResponse(true)
  if(path==='/v1/document-frame'&&req.method==='GET')return viewerResponse()
  if(path==='/v1/document-write')return writeDocument(req,env,{check,token,hash,equal,config,reply})
  if(path==='/v1/upload'){
    const id=req.headers.get('x-th-id'),t=req.headers.get('x-th-key')
    check(req.method==='POST'&&req.headers.get('content-type')==='application/octet-stream',405)
    check(t&&token.test(t)&&validId(id),403)
    const p=await env.DB.prepare('SELECT code,hash FROM peer WHERE id=1').first()
    const sender=await hash(t)
    const desktop=equal(sender,config.hash)&&['photo','note'].includes(req.headers.get('x-th-kind'))
    check(p&&p.code===req.headers.get('x-th-device')&&(desktop||equal(sender,p.hash)),403)
    const n=Number(req.headers.get('content-length'))
    const clip=req.headers.get('x-th-clip')
    const dictation=req.headers.get('x-th-kind')==='dictation'
    if(dictation)check(!desktop&&validId(clip)&&equal(sender,p.hash),403)
    const ceiling=dictation?57800028:['voice','album','note'].includes(req.headers.get('x-th-kind'))?19200028:3100028
    check(n>32&&n<=ceiling,413,'Attachment too large.')
    const buf=await req.arrayBuffer();check(buf.byteLength===n)
    const key=p.code+'/'+id+(dictation?'/dictation/'+clip:'')
    const prior=await env.BUCKET.head(key)
    if(prior){
      const checksum=await hashBytes(buf)
      check(prior.customMetadata?.checksum===checksum,409,'Duplicate attachment ID.')
    }else await env.BUCKET.put(key,buf,{customMetadata:{checksum:await hashBytes(buf),kind:dictation?'dictation':desktop&&req.headers.get('x-th-kind')==='note'?'note':req.headers.get('x-th-kind')==='voice'?'voice':'photo'}})
    return reply({ok:true})
  }
  check(req.method==='POST'&&req.headers.get('content-type')?.split(';')[0]==='application/json',405)
  const limit=path==='/v1/board-write'?380000:45000
  check(Number(req.headers.get('content-length')||0)<=limit,413)
  const raw=await req.text()
  check(raw.length<=limit,413)
  let data;try{data=JSON.parse(raw)}catch{}
  check(data&&typeof data==='object')
  const db=env.DB
  const sql=(q,...args)=>args.length?db.prepare(q).bind(...args):db.prepare(q)
  const get=(q,...args)=>sql(q,...args).first()
  const run=(q,...args)=>sql(q,...args).run()
  const peek=()=>get('SELECT * FROM peer WHERE id=1')
  if(path==='/v1/join'){
    check(typeof data.pk==='string'&&/^B[\w-]{86}$/.test(data.pk)&&typeof data.hash==='string'&&token.test(data.hash))
    const ip=req.headers.get('cf-connecting-ip')||'unknown'
    if(rate.size>1500)for(const [k,t] of rate)if(t<now())rate.delete(k)
    check(rate.size<3000&&(!rate.has(ip)||now()>=rate.get(ip)),429,'Wait briefly before requesting a new code.')
    rate.set(ip,now()+2000)
    try{await publicKey(data.pk)}catch{check(false)}
    const id=await fingerprint(config.pk,data.pk,data.hash)
    const expires=now()+900000
    await db.batch([sql('DELETE FROM requests WHERE expires<=?',now()),sql('INSERT OR REPLACE INTO requests(code,pk,hash,expires) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM requests)<400',id,data.pk,data.hash,expires)])
    check(!!(await get('SELECT code FROM requests WHERE code=?',id)),429,'Please try again later.')
    return reply({code:id,expires})
  }
  const bearer=req.headers.get('x-th-key')
  check(bearer&&token.test(bearer),401,'Pair this device.')
  const h=await hash(bearer),pc=equal(h,config.hash),d=await peek()
  const phone=!!d&&equal(h,d.hash)
  if(path.startsWith('/v1/board-'))return boardEndpoint({path,data,pc,phone:phone&&data.device===d.code,h,db,sql,get,run,reply,check,token,validId,now,hash,bucket:env.BUCKET})
  if(path.startsWith('/v1/qr-')){
    check(typeof data.link==='string'&&/^[\w-]{22}$/.test(data.link))
    if(path==='/v1/qr-start'){
      check(pc,403)
      const expires=now()+600000
      await db.batch([sql("DELETE FROM scans WHERE status='open' OR expires<?",now()),sql("INSERT INTO scans(id,expires,status) VALUES(?,?,'open')",data.link,expires)])
      return reply({expires})
    }
    const scan=await get('SELECT * FROM scans WHERE id=? AND expires>?',data.link,now())
    check(scan,410,'That QR is no longer active. Ask Codex for another.')
    if(path==='/v1/qr-claim'){
      check(code.test(data.code)&&token.test(data.proof))
      const waiting=await get('SELECT hash FROM requests WHERE code=? AND expires>?',data.code,now())
      check(waiting&&equal(h,waiting.hash),403)
      const ok=await run("UPDATE scans SET status='claimed',hash=?,code=?,proof=? WHERE id=? AND status='open'",h,data.code,data.proof,data.link)
      check(ok.meta.changes===1,409,'That QR was already scanned.')
      return reply({ok:true})
    }
    if(path==='/v1/qr-state'){
      check(pc||equal(h,scan.hash),403)
      return reply(pc?scan:{status:scan.status})
    }
    if(path==='/v1/qr-finish'){
      check(pc&&['paired','other','invalid'].includes(data.status)&&data.code===scan.code,403)
      await run("UPDATE scans SET status=?,proof=NULL WHERE id=? AND status='claimed'",data.status,data.link)
      return reply({ok:true})
    }
    check(false,404)
  }
  if(path==='/v1/status'){
    if(!pc&&!phone)return reply({paired:false,waiting:!!(await get('SELECT code FROM requests WHERE hash=? AND expires>?',h,now()))})
    return reply({paired:!!d,code:d?.code,pk:pc?d?.pk:config.pk,archive:d?.archive,push:!!d?.subscription,sub:pc?d?.subscription:undefined,
      lastPush:d?.lastpush,readThrough:d?.seen||0,at:d?.at})
  }
  if(path==='/v1/replace'){
    const companion=phone&&data.companion===true
    check((pc||companion)&&d&&data.previous===d.code,409,'Paired device changed.')
    check(data.code!==d.code&&validBox(data.archive)&&data.archive.device===data.code&&data.archive.from==='pc'&&data.archive.id==='backlog',400)
    const p=companion?await get('SELECT * FROM requests WHERE code=? AND expires>?',data.code,now()):
      await get("SELECT r.* FROM requests r JOIN scans s ON s.code=r.code AND s.hash=r.hash WHERE s.id=? AND s.status='claimed' AND s.expires>? AND r.expires>?",data.link,now(),now())
    check(p&&p.pk===data.pk&&p.hash===data.hash&&p.code===data.code,409,'Expired or different pairing request.')
    const r=companion?await run('UPDATE peer SET code=?,pk=?,hash=?,at=?,archive=? WHERE id=1 AND code=? AND pk=?',
      p.code,p.pk,p.hash,now(),JSON.stringify(data.archive),d.code,d.pk):
      await run('UPDATE peer SET code=?,pk=?,hash=?,at=?,subscription=NULL,lastpush=NULL,seen=0,archive=? WHERE id=1 AND code=? AND pk=?',
      p.code,p.pk,p.hash,now(),JSON.stringify(data.archive),d.code,d.pk)
    check(r.meta.changes===1,409,'Device changed.')
    await run('DELETE FROM requests WHERE code=?',p.code)
    return reply({ok:true,code:p.code,companion})
  }
  if(path==='/v1/pending'||path==='/v1/approve'){
    check(pc,403);check(typeof data.code==='string'&&code.test(data.code))
    const p=await get('SELECT * FROM requests WHERE code=? AND expires>?',data.code,now())
    check(!!p,404,'Code expired or not found.')
    if(path==='/v1/pending')return reply(p)
    check(p.pk===data.pk&&p.hash===data.hash,409)
    check(!d||d.code===p.code,409,'Disconnect the other device first.')
    await db.batch([sql('INSERT OR IGNORE INTO peer(id,code,pk,hash,at) SELECT 1,code,pk,hash,? FROM requests WHERE code=? AND pk=? AND expires>?',now(),p.code,p.pk,now()),sql('DELETE FROM requests WHERE code=?',p.code)])
    check((await peek())?.pk===p.pk,409,'Another device is already paired.')
    return reply({ok:true,code:p.code})
  }
  check(d&&(pc||phone),401,'Device disconnected.')
  check(data.device===d.code,409,'Device changed.')
  if(path==='/v1/document')return readDocument({data,phone,token,validId,check,env,get,d})
  if(path.startsWith('/v1/meter-'))return meterEndpoint({data,path,get,sql,run,db,check,reply,pc,phone,d,h,validId,validBox,now})
  if(path==='/v1/disconnect'){
    await run('DELETE FROM live WHERE device=?',d.code)
    await run('DELETE FROM meters WHERE device=?',d.code)
    await run('DELETE FROM peer_calls WHERE device=?',d.code)
    const old=(await sql('SELECT DISTINCT device FROM msgs').all()).results
    const removed=await db.batch([sql('DELETE FROM msgs WHERE EXISTS (SELECT 1 FROM peer WHERE code=?)',d.code),sql('DELETE FROM peer WHERE code=?',d.code),sql('DELETE FROM requests WHERE code=?',d.code)])
    check(removed[1].meta.changes===1,409)
    for(const device of new Set([d.code,...old.map(x=>x.device)]))await eraseMedia(env.BUCKET,device)
    return reply({ok:true})
  }
  if(path==='/v1/photo'){
    check(validId(data.id))
    const media=await get('SELECT device FROM msgs WHERE id=? AND sender=? AND EXISTS (SELECT 1 FROM peer WHERE code=?)',data.id,data.from==='pc'?'pc':'phone',d.code)
    check(media,404)
    if(data.clip!==undefined)check(data.from==='phone'&&validId(data.clip))
    const object=await env.BUCKET.get(media.device+'/'+data.id+(data.clip?'/dictation/'+data.clip:''))
    check(object,404,'Attachment unavailable.')
    return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
  }
  if(path==='/v1/clear-voice'){
    check(pc&&validId(data.id),403)
    if(data.clip!==undefined)check(validId(data.clip))
    const key=d.code+'/'+data.id+(data.clip?'/dictation/'+data.clip:''),item=await env.BUCKET.head(key)
    if(item){check(item.customMetadata?.kind===(data.clip?'dictation':'voice'));await env.BUCKET.delete(key)}
    return reply({ok:true})
  }
  if(path==='/v1/clear-draft'){
    check(phone&&validId(data.request)&&validId(data.response),403)
    await db.batch([sql("DELETE FROM msgs WHERE device=? AND id=? AND sender='phone'",d.code,data.request),sql("DELETE FROM msgs WHERE device=? AND id=? AND sender='pc'",d.code,data.response)])
    return reply({ok:true})
  }
  if(path==='/v1/subscribe'){
    check(phone,403)
    const s=data.subscription
    check(s===null||(validBox(s)&&s.box.length<6000&&s.from==='phone'&&s.device===d.code&&s.id==='subscription'))
    await run('UPDATE peer SET subscription=?,lastpush=? WHERE code=?',s?JSON.stringify(s):null,s?'test':null,d.code)
    return reply({ok:true})
  }
  if(path==='/v1/push-test'){
    check(phone&&d.subscription,409,'Turn notifications on first.')
    await run("UPDATE peer SET lastpush='test' WHERE code=? AND lastpush IS NOT 'test'",d.code)
    return reply({ok:true})
  }
  if(path==='/v1/push-status'){
    check(pc&&['accepted','failed','expired'].includes(data.state),403)
    await run("UPDATE peer SET lastpush=?,subscription=CASE WHEN ?='expired' THEN NULL ELSE subscription END WHERE code=?",data.state,data.state,d.code)
    return reply({ok:true})
  }
  const row='SELECT id,seq,device,sender AS "from",iv,box,at FROM msgs '
  if(path==='/v1/live'){
    const {id,from,device,iv,box}=data
    check(validId(id)&&from===(pc?'pc':'phone')&&validBox(data))
    check(!data.dream,410,'Retired operation.')
    await db.batch([sql('INSERT OR IGNORE INTO live(id,sender,device,iv,box,at) SELECT ?,?,?,?,?,? FROM peer WHERE code=?',id,from,device,iv,box,now(),device),
      sql('DELETE FROM live WHERE at<?',now()-60000)])
    return reply({ok:true})
  }
  if(path==='/v1/send'){
    const {device,id,from,iv,box}=data
    check(typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)&&from===(pc?'pc':'phone')&&validBox(data))
    try{check(decode(iv).length===12&&decode(box).length>=17)}catch{check(false)}
    const at=now()
    await run('INSERT OR IGNORE INTO msgs(id,device,sender,iv,box,at) SELECT ?,?,?,?,?,? FROM peer WHERE code=?',id,device,from,iv,box,at,device)
    const msg=await get(row+'WHERE id=?',id)
    check(msg&&msg.device===device&&msg.from===from&&msg.iv===iv&&msg.box===box,409,'Message ID already used.')
    if(msg.seq>2000){
      const expired=(await sql('DELETE FROM msgs WHERE seq<=? RETURNING id,device',msg.seq-2000).all()).results
      if(expired.length){
        await env.BUCKET.delete(expired.map(x=>x.device+'/'+x.id))
        for(const x of expired)await eraseMedia(env.BUCKET,x.device+'/'+x.id+'/dictation')
      }
    }
    return reply({ok:true,seq:msg.seq,at:msg.at})
  }
  if(path==='/v1/seen'){
    check(phone&&Number.isSafeInteger(data.seq)&&data.seq>0)
    await run('UPDATE peer SET seen=max(seen,?) WHERE code=? AND EXISTS(SELECT 1 FROM msgs WHERE seq=?)',data.seq,d.code,data.seq)
    return reply({ok:true})
  }
  if(path==='/v1/messages'){
    check(Number.isSafeInteger(data.after)&&data.after>=0)
    // Older pages never advance the cursor or acknowledge new activity.
    if(data.before!==undefined||data.recent===true){
      check(phone&&data.after===0,403)
      const first=data.recent===true
      check(first?data.before===undefined:Number.isSafeInteger(data.before)&&data.before>0)
      const limit=first?48:144
      const page=(await sql(row+'WHERE seq<? AND EXISTS (SELECT 1 FROM peer WHERE code=? AND hash=?) ORDER BY seq DESC LIMIT ?',first?Number.MAX_SAFE_INTEGER:data.before,d.code,h,limit+1).all()).results
      const items=page.slice(0,limit).reverse()
      const result={items,more:false,olderBefore:page.length>limit?items[0].seq:0,streams:[]}
      if(first){
        const [events,approvals,pictures]=await Promise.all([
          sql("SELECT id,seq,device,sender AS \"from\",iv,box,at FROM live WHERE device=? AND sender='pc' AND at>? ORDER BY seq LIMIT 12",d.code,now()-30000).all(),
          data.appApprovals?openApprovals(sql,d.code,now()):undefined,
          data.localPictures?get("SELECT max(updated) AS changed,count(*) AS n FROM assignments WHERE revision=-1 AND background=0 AND task=?", 'image/'+d.code):undefined
        ])
        Object.assign(result,{streams:events.results,approvals,pictures,readThrough:d.seen||0})
        if(data.meters)result.meterSeq=(await get('SELECT MAX(seq) n FROM meters WHERE device=?',d.code))?.n||0
      }
      check((await peek())?.code===d.code,401,'Device disconnected.')
      return reply(result)
    }
    const wait=Math.max(0,Math.min(20,Number(data.wait)||0))
    const until=now()+wait*1000
    let items=[],streams=[],calls
    const wantLive=Number.isSafeInteger(data.liveAfter)&&data.liveAfter>=0
    const sender=pc?'phone':'pc'
    if(wantLive&&data.liveAfter&&data.ackLive)await run('DELETE FROM live WHERE device=? AND sender=? AND seq<=?',d.code,sender,data.liveAfter)
    for(let i=0;i<12;i++){
      const normal=sql(row+'WHERE seq>? AND EXISTS (SELECT 1 FROM peer WHERE code=?) ORDER BY seq LIMIT 48',data.after,d.code)
      if(wantLive){
        const batch=[normal,sql('SELECT id,seq,device,sender AS "from",iv,box,at FROM live WHERE device=? AND sender=? AND seq>? AND at>? ORDER BY seq LIMIT 12',d.code,sender,data.liveAfter,now()-30000)]
        if(pc&&data.peerDesk&&!data.quick)batch.push(inbox(sql,d.code,now()))
        const [r,v,pending]=await db.batch(batch)
        calls=pending?.results
        items=r.results;streams=v.results
      }else items=(await normal.all()).results
      if(items.length||streams.length||calls?.length||now()>=until||req.signal.aborted)break
      await new Promise(r=>setTimeout(r,Math.min(data.quick?280:phone?950:1900,Math.max(0,until-now()))))
    }
    const active=await peek();check(active?.code===d.code,401,'Device disconnected.')
    const approvals=data.appApprovals?await openApprovals(sql,d.code,now(),pc):undefined
    const pictures=data.localPictures&&phone?await get("SELECT max(updated) AS changed,count(*) AS n FROM assignments WHERE revision=-1 AND background=0 AND task=?", 'image/'+d.code):undefined
    const meterSeq=phone&&data.meters?(await get('SELECT MAX(seq) n FROM meters WHERE device=?',d.code))?.n||0:undefined
    return reply({items,streams,calls,meterSeq,more:items.length===48||streams.length===12,readThrough:active.seen||0,pushTest:pc&&active.lastpush==='test',approvals,pictures})
  }
  return reply({error:'Unavailable.'},404)
}
export async function chat(req,env,path){
  try{return await handle(req,env,path)}
  catch(err){return reply({error:err.status?err.message:'Could not complete this request.'},err.status||500)}
}
async function hashBytes(data){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('')
}
