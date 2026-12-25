// Content store only. The parent board endpoint authenticates the existing
// board identity and supplies the same revocation-aware SQL guard as Board.
export async function tableEndpoint({path,data,phone,actor,current,auth,sql,get,run,reply,check,validId,validCipher,now}){
 check(data.collection===undefined||data.collection==='metadata')
 const metadata=data.collection==='metadata',collection=metadata?'table_metadata':'table_items'
 const recordId=id=>validId(id)||metadata&&id==='table'
 if(path==='/v1/board-table-read'){
   check(data.after===undefined||recordId(data.after))
   const rows=(await sql('SELECT id,revision,op,box,iv,updated FROM '+collection+' WHERE id>? AND '+current+' ORDER BY id LIMIT 13',data.after||'',...auth).all()).results
   return reply({rows:rows.slice(0,12),...(rows.length>12?{after:rows[11].id}:{})})
 }
 if(path==='/v1/board-table-write'){
   check(!phone,403,'The paired viewer is read-only.')
   const {id,op,base,iv,box}=data
   check(recordId(id)&&validId(op)&&Number.isSafeInteger(base)&&base>=0&&base<2147483646&&validCipher(iv,box,100000))
   const at=now()
   const changed=base===0?
     await run('INSERT OR IGNORE INTO '+collection+'(id,revision,op,box,iv,updated,writer) SELECT ?,1,?,?,?,?,? WHERE '+current,id,op,box,iv,at,actor,...auth):
     await run('UPDATE '+collection+' SET revision=revision+1,op=?,box=?,iv=?,updated=?,writer=? WHERE id=? AND revision=? AND '+current,op,box,iv,at,actor,id,base,...auth)
   if(changed.meta.changes!==1){
     const latest=await get('SELECT revision,op,box,iv,writer FROM '+collection+' WHERE id=? AND '+current,id,...auth)
     if(latest?.revision===base+1&&latest.op===op&&latest.box===box&&latest.iv===iv&&latest.writer===actor)return reply({ok:true,revision:latest.revision})
     check(false,409,'Refresh the Table item and check its revision.')
   }
   return reply({ok:true,revision:base+1})
 }
 return reply({error:'Unknown Table operation.'},404)
}
