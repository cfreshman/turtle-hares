import {channel,fingerprint,hash} from './public/keys.mjs';
import {setTimeout as wait} from 'node:timers/promises';
export function link(address){
  return async(name,data,token,signal)=>{
    const timeout=AbortSignal.timeout(name==='messages'?34000:15500);
    const response=await fetch(address+'/v1/'+name,{
      cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout,
      ...(name==='info'?{}:{method:'POST',headers:{'Content-Type':'application/json',...(token?{'x-th-key':token}:{})},body:JSON.stringify(data||{})})
    });
    let result;try{result=await response.json()}catch{throw Error('Message relay unavailable.')}
    if(!response.ok)throw Object.assign(new Error(result.error||'Message was refused.'),{status:response.status});
    return result;
  }
}
export async function pending(request,desk,provided){
  const code=String(provided).toUpperCase().replace(/[·\s-]/g,'');
  if(!/^[A-HJ-NP-Z2-9]{12}$/.test(code))throw Error('Use the three groups of four characters shown on the phone.');
  const phone=await request('pending',{code},desk.token);
  if(code!==phone.code||await fingerprint(desk.pk,phone.pk,phone.hash)!==code)throw Error('Device fingerprint mismatch. Pairing stopped.');
  await channel(desk,phone.pk,'pc',code);
  return {pk:phone.pk,hash:phone.hash,code}
}
export async function trial(base,desk,report){
  const assert=(await import('node:assert/strict')).default;
  const {identity}=await import('./public/keys.mjs');
  const post=link(base),info=await post('info');
  assert.equal(desk.pk,info.pk);
  assert.equal((await post('status',{},desk.token)).paired,false,'This test only runs on a fresh, unpaired development relay.');
  const phone=await identity(),foreign=await identity();
  const h=await hash(phone.token),ticket=await post('join',{hash:h,pk:phone.pk});
  const code=await fingerprint(desk.pk,phone.pk,h);
  assert.equal(ticket.code,code);
  const peer=await pending(post,desk,code);
  const auth=(name,args={},who=phone)=>post(name,{device:code,...args},who.token);
  await assert.rejects(auth('messages',{after:0}));
  await assert.rejects(auth('approve',peer,foreign));
  await post('approve',peer,desk.token);
  try{
    const a=await channel(phone,desk.pk,'phone',code),b=await channel(desk,phone.pk,'pc',code);
    const f=await a.seal({body:'private phone probe 🌎',to:'codex'});
    const [one,two]=await Promise.all([auth('send',f),auth('send',f)]);
    assert.equal(one.seq,two.seq);
    await assert.rejects(auth('send',{...f,from:'pc'}));
    await assert.rejects(auth('send',{...f,id:crypto.randomUUID()}));
    await assert.rejects(auth('messages',{after:0},foreign));
    const rows=(await auth('messages',{after:0},desk)).items;
    assert.equal(rows.length,1);assert.equal(JSON.stringify(rows).includes('private phone'),false);
    assert.equal((await b.open(rows[0])).body,'private phone probe 🌎');
    await assert.rejects(b.open({...rows[0],id:crypto.randomUUID()}));
    const back=await b.seal({body:'returned answer',author:'codex',reply:f.id,ask:true});
    await auth('send',back,desk);
    const received=await auth('messages',{after:one.seq});
    const answer=await a.open(received.items[0]);
    assert.equal(answer.body,'returned answer');assert.equal(answer.reply,f.id);
    const watch=auth('messages',{after:answer.seq,wait:4},desk);
    await wait(100);
    await auth('send',await a.seal({body:'acknowledged',reply:answer.id}));
    assert.equal((await watch).items.length,1);
    await auth('seen',{seq:answer.seq});assert.equal((await post('status',{},desk.token)).readThrough,answer.seq);
    report('PASS pairing, bidirectional encrypted messages, reply targets, invalid sender, replay, duplicate suppression, read receipt and live updates.');
  }finally{await auth('disconnect',{},desk)}
  await assert.rejects(auth('messages',{after:0}));report('PASS revocation.');
}
