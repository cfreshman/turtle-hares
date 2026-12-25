// Single encrypted slot per active pairing. Late art can complete only its
// own text, at the original expiry. It is never a chat turn or a notification.
export async function storeDream({packet,check,get,run,now,validId,pc}){
 const {id,device,iv,box,from,dream}=packet
 const stamp=now()
 check(pc&&from==='pc'&&validId(dream.root),403)
 const {root,observedAt,expiresAt,image}=dream
 check(Number.isSafeInteger(observedAt)&&Number.isSafeInteger(expiresAt)&&observedAt>0&&observedAt<=stamp+60000&&
   expiresAt>stamp&&expiresAt>observedAt&&expiresAt-observedAt<=7200000&&typeof image==='boolean')
 const envelope=JSON.stringify({id,device,iv,box,from,at:observedAt})
 const prior=await get('SELECT id,envelope FROM current_dream WHERE slot=1 AND device=?',device)
 if(prior?.id===id){check(prior.envelope===envelope,409);return false}
 const updated=await run(`INSERT INTO current_dream(slot,device,root,id,observed,expires,image,envelope)
   SELECT 1,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM peer WHERE code=?)
   AND (?=? OR EXISTS(SELECT 1 FROM current_dream WHERE slot=1 AND device=? AND root=?))
   ON CONFLICT(slot) DO UPDATE SET device=excluded.device,root=excluded.root,id=excluded.id,
   observed=excluded.observed,expires=excluded.expires,image=excluded.image,envelope=excluded.envelope,visible=NULL,release=NULL
   WHERE (excluded.id=excluded.root AND (excluded.device<>current_dream.device OR excluded.observed>current_dream.observed))
   OR (excluded.root=current_dream.root AND excluded.device=current_dream.device AND excluded.observed=current_dream.observed
   AND excluded.expires=current_dream.expires AND excluded.image=1 AND current_dream.image=0)`,
   device,root,id,observedAt,expiresAt,image?1:0,envelope,device,id,root,device,root)
 check(updated.meta.changes===1,409,'A newer idea or a different device is active.')
 return true
}
export async function dreamStatus(get,device,now){
 const row=await get('SELECT id,root,observed,expires,image,visible,release FROM current_dream WHERE slot=1 AND device=? AND expires>?',device,now())
 return {current:row||null}
}
export async function dreamEnvelope(get,device,cursor,now){
 if(typeof cursor!=='string'||cursor.length>36)return
 const row=await get("SELECT envelope FROM current_dream WHERE slot=1 AND device=? AND expires>? AND id<>?",device,now(),cursor)
 if(row)return JSON.parse(row.envelope)
}
