// Open only self-contained HTML in an isolated browsing context.
// The parent sends bytes to a one-use port. This frame has no login or keys.
const frame=`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Document</title></head>
<body><script>
(()=>{
 const link=new MessageChannel(),port=link.port1;
 port.onmessage=event=>{
   port.onmessage=null;
   if(typeof event.data!=='string')return;
   const close=document.close.bind(document);
   document.open();
   document.write(event.data);
   close();
   port.postMessage('opened');
   port.close();
 };
 window.parent.postMessage('th-viewer-ready',new URL(location.href).origin,[link.port2]);
})();
</script></body></html>`
export function viewerResponse(reader=false){
 // The opaque reader runs only its bootstrap and the paired PC's app.
 const nonce=reader?crypto.randomUUID():''
 const page=reader?frame.replace('th-viewer-ready','101:boot')
   .replace('<script>','<script nonce="'+nonce+'">')
   .replace('document.write(event.data);','document.write(event.data.replaceAll("<script ","<script nonce='+nonce+' ").replaceAll("<script>","<script nonce='+nonce+'>"));'):frame
 return new Response(page,{headers:{
   'Content-Type':'text/html;charset=UTF-8','Cache-Control':'private, no-store',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(), clipboard-write=()',
   'Content-Security-Policy':"sandbox allow-scripts"+(reader?" allow-popups allow-popups-to-escape-sandbox":"")+"; default-src 'none'; base-uri 'none'; frame-ancestors 'self'; script-src "+(reader?"'nonce-"+nonce+"'":"'unsafe-inline'")+"; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; object-src 'none'; worker-src 'none'"
 }})
}
export async function writeDocument(req,env,{check,token,hash,equal,config,reply}){
 const key=req.headers.get('x-th-key'),id=req.headers.get('x-th-id'),device=req.headers.get('x-th-device')
 check(req.method==='POST'&&req.headers.get('content-type')==='application/octet-stream',405)
 check(key&&token.test(key)&&id&&token.test(id)&&equal(await hash(key),config.hash),403)
 const current=()=>env.DB.prepare('SELECT 1 FROM peer WHERE id=1 AND code=?').bind(device).first()
 check(device&&await current(),409,'No matching phone.')
 const path=device+'/reports/'+id
 const chunks=[]
 let size=0
 check(req.body,400)
 for await(const part of req.body){
   size+=part.byteLength;check(size<=3100028,413)
   chunks.push(part)
 }
 check(size>32,400)
 // The sender uses a unique content-derived address for each sealed file.
 const old=await env.BUCKET.head(path)
 if(!old)await env.BUCKET.put(path,await new Blob(chunks).arrayBuffer(),{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{kind:'document'}})
 check(await current(),409)
 return reply({ok:true})
}
export async function readDocument({data,phone,token,validId,check,env,get,d}){
 check(phone&&validId(data.message)&&typeof data.id==='string'&&token.test(data.id),403)
 const msg=await get("SELECT device FROM msgs WHERE id=? AND sender='pc' AND EXISTS (SELECT 1 FROM peer WHERE id=1 AND code=?)",data.message,d.code)
 check(msg,404,'Message unavailable.')
 const obj=await env.BUCKET.get(msg.device+'/reports/'+data.id)
 check(obj?.customMetadata?.kind==='document',404,'Document unavailable.')
 return new Response(obj.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}})
}
