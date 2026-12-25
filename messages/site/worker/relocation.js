import {hash,encode} from '../public/keys.mjs'
export const tables=['app_requests','assignments','board_agents','current_dream','live','meters','msgs','peer','peer_calls','requests','scans','stations','table_items','table_metadata','task_notes','workspace','sqlite_sequence']
const token=/^[\w-]{43}$/,ttl=15*60*1000
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&a.split('').reduce((m,c,i)=>m|(c.charCodeAt(0)^b.charCodeAt(i)),0)===0
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function relocationBlocked(env,now=Date.now()){
 const row=await env.DB.prepare('SELECT expires,sealed FROM relocation_lease WHERE id=1').first()
 return !!row&&(row.sealed===1||row.expires>now)
}
export async function relocation(req,env,pcHash,now=Date.now()){
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'Invalid request'},405)
 const bearer=req.headers.get('x-th-key')
 if(!bearer||!token.test(bearer)||!equal(await hash(bearer),pcHash))return reply({error:'Unauthorized'},403)
 const raw=await req.text()
 if(raw.length>4096)return reply({error:'Invalid request'},413)
 let data;try{data=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
 if(!data||!token.test(data.lease||''))return reply({error:'Invalid lease'},400)
 const db=env.DB,peer=await db.prepare('SELECT code FROM peer WHERE id=1').first()
 if(!peer||peer.code!==data.device)return reply({error:'Device changed'},409)
 const owner=await hash(data.lease),op=data.op
 if(op==='begin'){
   await db.prepare('INSERT INTO relocation_lease VALUES(1,?,?,0) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires,sealed=0 WHERE relocation_lease.sealed=0 AND (relocation_lease.expires<=? OR relocation_lease.owner=excluded.owner)').bind(owner,now+ttl,now).run()
 }
 let lease=await db.prepare('SELECT owner,expires,sealed FROM relocation_lease WHERE id=1').first()
 if(!lease||!equal(owner,lease.owner)||(lease.sealed!==1&&lease.expires<=now))return reply({error:'Lease inactive'},409)
 if(op==='begin'||op==='renew'){
   await db.prepare('UPDATE relocation_lease SET expires=? WHERE id=1 AND owner=?').bind(now+ttl,owner).run()
   return reply({ok:true,expires:now+ttl,sealed:lease.sealed===1})
 }
 if(op==='end'){
   await db.prepare('DELETE FROM relocation_lease WHERE id=1 AND owner=?').bind(owner).run()
   return reply({ok:true})
 }
 if(op==='seal'){
   await db.prepare('UPDATE relocation_lease SET sealed=1 WHERE id=1 AND owner=?').bind(owner).run()
   return reply({ok:true,sealed:true})
 }
 if(op==='manifest'){
   const counts={}
   for(const table of tables)counts[table]=(await db.prepare('SELECT count(*) AS n FROM '+table).first()).n
   return reply({counts})
 }
 if(op==='rows'){
   if(!tables.includes(data.table)||!Number.isSafeInteger(data.offset)||data.offset<0)return reply({error:'Invalid table/page'},400)
   const limit=Number.isSafeInteger(data.limit)?Math.max(1,Math.min(20,data.limit)):10
   const rows=(await db.prepare('SELECT * FROM '+data.table+' ORDER BY rowid LIMIT ? OFFSET ?').bind(limit,data.offset).all()).results
   return reply({rows})
 }
 if(op==='objects'){
   if(data.cursor!==undefined&&typeof data.cursor!=='string')return reply({error:'Invalid cursor'},400)
   const page=await env.BUCKET.list({limit:100,...(data.cursor?{cursor:data.cursor}:{})})
   return reply({objects:page.objects.map(x=>({key:x.key,size:x.size,etag:x.etag})),truncated:page.truncated,cursor:page.cursor})
 }
 if(op==='object'){
   if(typeof data.key!=='string'||!data.key.length||data.key.length>1000)return reply({error:'Invalid key'},400)
   const object=await env.BUCKET.get(data.key)
   if(!object)return reply({error:'Missing object'},404)
   const meta=encode(new TextEncoder().encode(JSON.stringify(object.customMetadata||{})))
   return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-TH-Object-Metadata':meta,'X-TH-Object-Size':String(object.size)}})
 }
 return reply({error:'Unsupported'},400)
}
