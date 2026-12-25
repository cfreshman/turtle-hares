import {createHash,randomUUID} from 'node:crypto'
export function pcBlobRelay({db,bucket,paired,sendToPC,now=Date.now}){
 const pending=new Map(),hash=b=>createHash('sha256').update(b).digest('hex')
 const fail=(status,message)=>Object.assign(Error(message),{status})
 async function owner(token,device){const auth=await paired(token,device);if(auth?.role!=='pc')throw fail(403,'PC archive only');return auth}
 async function request(row,timeout=15000){
   const device=(await db.prepare('SELECT code FROM peer WHERE id=1').first())?.code
   if(!device||pending.size>=3)throw fail(503,'PC archive unavailable')
   const id=randomUUID(),expires=now()+timeout
   return new Promise((resolve,reject)=>{
     const finish=(e,bytes)=>{const item=pending.get(id);if(!item)return;clearTimeout(item.timer);pending.delete(id);e?reject(e):resolve(bytes)}
     const timer=setTimeout(()=>finish(fail(503,'PC archive unavailable')),timeout);timer.unref?.()
     pending.set(id,{device,row,timer,finish,reading:false})
     if(!sendToPC(device,{type:'pcBlob',id,hash:row.etag,size:row.size,expires}))finish(fail(503,'PC archive unavailable'))
   })
 }
 async function receive(token,device,id,collect){
   await owner(token,device);const p=pending.get(id)
   if(!p||p.device!==device||p.reading)throw fail(403,'Invalid PC archive response')
   p.reading=true
   try{const b=await collect(p.row.size);await owner(token,device);if(!pending.has(id)||b.length!==p.row.size||hash(b)!==p.row.etag)throw fail(409,'PC archive hash mismatch');p.finish(null,b);return {ok:true}}catch(e){p.finish(e);throw e}
 }
 async function index(token,data){await owner(token,data.device);return {objects:bucket.unretained()}}
 async function pull(token,data){await owner(token,data.device);const r=await bucket.cloudGet(data.key);if(!r||r.etag!==data.hash)throw fail(404,'Attachment unavailable');return r}
 async function retained(token,data){await owner(token,data.device);if(!Array.isArray(data.objects)||data.objects.length>32)throw fail(400,'Invalid receipt');let count=0;for(const item of data.objects)if(bucket.markRetained(item.key,item.hash,item.size))count++;return {ok:true,count}}
 async function read(row){return row.cloudPresent?null:request(row,20000)}
 async function audit(token,data){await owner(token,data.device);const row=bucket.firstRetained();if(!row)throw fail(409,'Nothing retained');const b=await request(row,20000);console.info('PC blob audit verified bytes='+b.length);return {ok:true,bytes:b.length}}
 return {read,receive,index,pull,retained,audit}
}
