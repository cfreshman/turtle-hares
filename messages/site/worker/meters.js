// The body, scores, operator summary and color are authenticated ciphertext.
export async function meterEndpoint({data,path,get,sql,run,db,check,reply,pc,phone,d,h,validId,validBox,now}){
 const {kind,ref,packet}=data,device=d.code
 if(path==='/v1/meter-preference'){
   if(pc){
     const row=await get("SELECT packet FROM meters WHERE device=? AND kind='preference' AND ref='ratings'",device)
     return reply({packet:row?.packet||null})
   }
   check(phone&&packet?.from==='phone'&&packet.device===device&&validId(packet.id)&&validBox(packet)&&packet.box.length<1300,403)
   const saved=await run("INSERT INTO meters(device,kind,ref,stamp,packet) SELECT ?,'preference','ratings',?,? WHERE EXISTS (SELECT 1 FROM peer WHERE code=? AND hash=?) ON CONFLICT(device,kind,ref) DO UPDATE SET stamp=excluded.stamp,packet=excluded.packet",device,now(),JSON.stringify(packet),device,h)
   check(saved.meta.changes===1,403)
   return reply({saved:true})
 }
 if(path==='/v1/meter-read'){
   check(phone&&Number.isSafeInteger(data.after)&&data.after>=0,403)
   if(data.before!==undefined){
     check(data.after===0&&Number.isSafeInteger(data.before)&&data.before>0)
     const rows=(await sql("SELECT r.seq,r.ref,r.kind,r.packet FROM meters r JOIN msgs m ON m.device=r.device AND m.id=r.ref JOIN peer p ON p.code=r.device AND p.hash=? WHERE r.device=? AND r.kind='reading' AND r.seq<? ORDER BY r.seq DESC LIMIT 65",h,device,data.before).all()).results
     const records=rows.slice(0,64)
     return reply({records,olderBefore:rows.length>64?records.at(-1).seq:0})
   }
   const first=!data.after,limit=first?90:48
   const records=(await sql("SELECT seq,ref,kind,packet FROM meters WHERE device=? AND seq>? AND (kind<>'activity' OR stamp>?) AND EXISTS (SELECT 1 FROM peer WHERE code=? AND hash=?) ORDER BY seq "+(first?'DESC':'ASC')+' LIMIT ?',device,data.after,now()-120000,device,h,limit).all()).results
   const olderBefore=first&&records.length===limit?records.at(-1).seq:0
   if(first){
     records.reverse()
     for(const type of ['fleet']){
       if(records.some(x=>x.kind===type))continue
       const row=await get("SELECT seq,ref,kind,packet FROM meters WHERE device=? AND kind=? AND EXISTS(SELECT 1 FROM peer WHERE code=? AND hash=?) ORDER BY seq DESC LIMIT 1",device,type,device,h)
       if(row)records.unshift(row)
     }
   }
   return reply({records,olderBefore,more:!first&&records.length===limit})
 }
 if(path==='/v1/meter-seen'){
   check(phone&&Number.isSafeInteger(data.seq)&&data.seq>0,403)
   const ok=await run('UPDATE meters SET visible=COALESCE(visible,?) WHERE device=? AND seq=? AND EXISTS(SELECT 1 FROM peer WHERE code=? AND hash=?)',now(),device,data.seq,device,h)
   return reply({seen:!!ok.meta.changes})
 }
 check(pc,403)
 if(path==='/v1/meter-state'){
   const rows=(await sql("SELECT seq,kind,ref,stamp,visible,CASE WHEN kind='reading' THEN packet END AS reading FROM meters WHERE device=? AND kind<>'preference' ORDER BY seq DESC LIMIT 50",device).all()).results
   return reply({rows})
 }
 check(path==='/v1/meter-write'&&['reading','activity','fleet'].includes(kind))
 check(validId(ref)||kind==='fleet'&&ref==='machines')
 check(packet?.from==='pc'&&packet.device===device&&validId(packet.id)&&validBox(packet)&&packet.box.length<=15000)
 const stamp=data.stamp
 check(Number.isSafeInteger(stamp)&&stamp>=now()-600000&&stamp<=now()+60000)
 const matches="EXISTS(SELECT 1 FROM peer WHERE code=?)"+(['reading','activity'].includes(kind)?" AND EXISTS(SELECT 1 FROM msgs WHERE device=? AND id=?)":"")
 const args=[device,...(['reading','activity'].includes(kind)?[device,ref]:[])]
 const result=await db.batch([
   sql('DELETE FROM meters WHERE device=? AND kind=? AND ref=? AND stamp<? AND '+matches,device,kind,ref,stamp,...args),
   sql('INSERT OR IGNORE INTO meters(device,kind,ref,stamp,packet) SELECT ?,?,?,?,? WHERE '+matches,device,kind,ref,stamp,JSON.stringify(packet),...args),
   sql("DELETE FROM meters WHERE device=? AND kind IN ('reading','activity') AND seq IN (SELECT seq FROM meters WHERE device=? AND kind IN ('reading','activity') ORDER BY seq DESC LIMIT -1 OFFSET 800)",device,device)
 ])
 const row=await get('SELECT seq,stamp FROM meters WHERE device=? AND kind=? AND ref=?',device,kind,ref)
 check(row,409,'The paired message is no longer available.')
 return reply({seq:row.seq,stored:row.stamp===stamp,inserted:!!result[1].meta.changes})
}
