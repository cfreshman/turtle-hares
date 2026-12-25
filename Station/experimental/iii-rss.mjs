/** Fixed public III RSS URL (Unspam off), bounded in-memory cache, no link following. */
const URL='https://iii.social/rss.xml?unspam=0',MAX=256*1024,INTERVAL=300000;
// Official III only supplies references; these are never fetched by the relay.
export function iiiImageReference(value){
 if(typeof value!=='string'||value.length>1200||/[\x00-\x20\x7f\\]/.test(value)||!/^https?:\/\//i.test(value))return null;
 try{const u=new globalThis.URL(value);return ['http:','https:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u.href:null}catch{return null}
}
export function iiiRSS(fetcher=fetch){
 let current=null,running=false;
 async function read(){
  if(running)return;running=true;
  try{
   const r=await fetcher(URL,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/rss+xml, application/xml'}});
   if(!r.ok||!/(?:rss|xml)/i.test(r.headers.get('content-type')||''))throw Error('RSS unavailable');
   const reader=r.body.getReader(),chunks=[];let bytes=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX)throw Error('RSS too large');chunks.push(Buffer.from(value))}}finally{await reader.cancel().catch(()=>{})}
   const xml=Buffer.concat(chunks).toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(xml)||!/<rss\b/i.test(xml))throw Error('Invalid RSS');
   let metadata=null;
   try{
    const meta=await fetcher('https://iii.social/api/index?sort=new&limit=1&unspam=0',{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
    if(meta.ok&&/json/i.test(meta.headers.get('content-type')||'')){
     const rr=meta.body.getReader(),cc=[];let n=0;
     try{for(;;){const {done,value}=await rr.read();if(done)break;n+=value.byteLength;if(n>65536)throw Error('Metadata too large');cc.push(Buffer.from(value));}}finally{await rr.cancel().catch(()=>{})}
     const item=JSON.parse(Buffer.concat(cc).toString('utf8')).items?.[0];
     if(item&&/^[a-zA-Z0-9_-]{1,60}$/.test(item.submissionId)&&/^[a-zA-Z0-9_-]{1,60}$/.test(item.pageId)&&typeof item.url==='string'){
      const site=new globalThis.URL(item.url);metadata={id:item.submissionId,pageId:item.pageId,url:site.href,icon:iiiImageReference(item.iconUrl),image:iiiImageReference(item.ogImage),unspam:item.spamCheckStatus==='checked'&&typeof item.likelyNotSpam==='boolean'?item.likelyNotSpam:null};
     }
    }
   }catch{}
   current={xml,at:Date.now(),metadata};
  }catch{}finally{running=false}
 }
 void read();setInterval(read,INTERVAL).unref();
 return ()=>current;
}
