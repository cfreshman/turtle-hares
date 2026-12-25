// Only a confirmed loopback refusal means offline; timeout and malformed responses are unknown.
export async function receiverProbe({read,wait,attempts=3,timeout=4000}){
 let refused=0;
 for(let i=0;i<attempts;i++){
  try{
   const current=await read(timeout);
   if(current?.app==='orbit-local-v1'&&typeof current.key==='string'&&current.key)return {state:'online',current};
   return {state:'unknown'};
  }catch(error){
   refused=(error?.cause?.code==='ECONNREFUSED'||error?.code==='ECONNREFUSED')?refused+1:0;
   if(refused>=2)return {state:'offline'};
  }
  if(i+1<attempts)await wait(250);
 }
 return {state:'unknown'};
}
// One graceful quit, never retry an effect; verify listener absence read-only.
export async function stopReceiver({current,quit,probe,wait}){
 const response=await quit(current.key);
 if(!response.ok)throw Error((await response.json()).error||'Receiver refused graceful shutdown.');
 for(let i=0;i<4;i++){
  const result=await probe();
  if(result.state==='offline')return;
  if(i<3)await wait(300);
 }
 throw Error('Graceful shutdown was requested, but the receiver is not confirmed stopped. No retry was made.');
}
