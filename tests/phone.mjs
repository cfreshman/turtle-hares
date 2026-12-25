import {loadDesk} from '../messages/credentials.mjs'
import {createMobile} from '../messages/desktop.mjs'
import {createBridge} from '../bridge.mjs'
import {link} from '../messages/link.mjs'
import {identity,fingerprint,hash,channel,random} from '../messages/public/keys.mjs'
import {generateRequestDetails} from '../messages/node_modules/web-push/src/index.js'
import {mkdtempSync,readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=join(process.env.LOCALAPPDATA,'OrbitLocal')
const stateRoot=mkdtempSync(resolve('work/check-phone-'))
const address='http://127.0.0.1:8789'
const desk=await loadDesk(root)
const request=link(address)
const pushes=[]
const relay=await request('status',{},desk.token)
assert(!relay.paired,'This check must use an empty development relay')
const mobile=createMobile({root,stateRoot,address,pushNow:async(sub,data,opts)=>{
  const signed=generateRequestDetails(sub,data,opts)
  assert(signed.body.length>0);pushes.push(JSON.parse(data))
}})
const ctrl=new AbortController()
let real=process.argv.includes('--real')
async function execute(body,signal,send){
  assert.equal(body.files,false);assert.equal(body.allowResearch,false);assert.equal(body.team,false)
  if(!real){send({text:'verified local reply',done:true});return}
  const local='http://127.0.0.1:3210/api/'
  const {key}=await (await fetch(local+'ping')).json()
  const r=await fetch(local+'chat',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},
    body:JSON.stringify({...body,comparing:true}),signal})
  if(!r.ok)throw Error('Local engine unavailable '+r.status)
  for(const line of (await r.text()).trim().split('\n')){
    const event=JSON.parse(line)
    if(event.error)throw Error(event.error)
    send(event)
  }
}
execute.ready=()=>true
const roster=real?(await (await fetch('http://127.0.0.1:3210/api/status')).json()).models:[{id:'spark4',installed:true,think:true,windows:[65536]}]
const bridge=createBridge({root:stateRoot,execute,models:()=>roster,mobile,notify:async()=>assert.fail('unexpected alert')})
const call=(op,args={})=>bridge({op,...args},ctrl.signal)
const phone=await identity(),h=await hash(phone.token)
const info=await request('info'),code=await fingerprint(desk.pk,phone.pk,h)
const api=(name,data={})=>request(name,{device:code,...data},phone.token)
const keys=await channel(phone,info.pk,'phone',code)
const send=async(body,to='auto',reply)=>api('send',await keys.seal({body,to,reply}))
const receive=async (n)=>{
  const start=Date.now()
  while(Date.now()-start<55000){
    const r=await api('messages',{after:0})
    const pc=r.items.filter(x=>x.from==='pc')
    if(pc.length>=n)return await keys.open(pc[n-1])
    await wait(420)
  }
  throw Error('No response '+n)
}
try{
  const t=await request('join',{pk:phone.pk,hash:h});assert.equal(t.code,code)
  await mobile.start()
  await call('phone_pair',{code})
  const sub={endpoint:'https://web.push.apple.com/TEST-ONLY',keys:{p256dh:phone.pk,auth:random(16)}}
  await api('subscribe',{subscription:await keys.seal({body:JSON.stringify(sub)},'subscription')})
  const first={body:'Local test only',title:'Review',detail:'One fixture',needsReply:true,requestKey:'integration-card-v1'}
  const out=await call('phone_send',first)
  assert(out.stored);assert.equal(out.push,'accepted')
  assert.equal((await call('phone_send',first)).id,out.id)
  const card=await receive(1);assert(card.ask)
  await send('Check this sample, please','codex',card.id)
  let inbox
  for(let i=0;i<50;i++){inbox=(await call('controller_inbox')).requests[0];if(inbox)break;await wait(230)}
  assert.equal(inbox.phone.quote,first.body)
  await call('controller_reply',{id:inbox.id,answer:'This is the reply'})
  assert.equal((await receive(2)).reply,inbox.phone.message)
  assert.equal((await call('attention')).items.length,0)
  await send('status')
  assert.match((await receive(3)).body,/waiting for review/)
  await send('What is 41 plus 17? Give only the numeral.','spark4')
  const local=await receive(4);assert.equal(local.author,'spark4')
  if(real)assert.match(local.body,/58/);else assert.equal(local.body,'verified local reply')
  const history=await mobile.conversationPage(0,Number.MAX_SAFE_INTEGER,100,code)
  assert(history.some(m=>m.author==='you'&&m.body==='Check this sample, please'))
  assert(history.some(m=>m.author==='spark4'&&m.body==='verified local reply'))
  assert(history.every((m,i)=>!i||history[i-1].seq<m.seq),'conversation pages remain chronological')
  const compaction={version:1,device:code,throughSeq:history.at(-1).seq,summary:'A compacted test conversation.',
    sourceHash:'a'.repeat(64),messageCount:history.length,model:'qwen4',updated:Date.now()}
  assert((await mobile.saveConversationMemory(code,compaction,0)).saved)
  assert.equal((await mobile.conversationMemory(code)).summary,compaction.summary,'summary state round-trips encrypted')
  assert.equal((await mobile.saveConversationMemory(code,{...compaction,throughSeq:compaction.throughSeq+1},0)).saved,false,
    'stale compaction cursors cannot overwrite newer summaries')
  assert(pushes.some(x=>x.envelope&&x.envelope.box&&!JSON.stringify(x).includes('Local test only')))
  console.log('PASS local-only QA relay, authenticated pairing, encrypted subscription, signed and encrypted Web Push generation (delivery stubbed), review card, reply quote, controller queue, PC status, '+(real?'live Spark':'mock local')+' response.')
  if(process.argv.includes('--media')){
    const upload=async(kind,env,raw)=>{
      const bytes=await keys.photoSeal(raw,env.id,kind)
      const r=await fetch(address+'/v1/upload',{method:'POST',body:bytes,headers:{'x-th-key':phone.token,'x-th-id':env.id,'x-th-device':code,'x-th-kind':kind,'content-type':'application/octet-stream'}})
      assert.equal(r.status,200,await r.text())
      await api('send',env)
    }
    const jpg=readFileSync('work/phone-photo-sample.jpg')
    const p=await keys.seal({body:'photo test',to:'codex',photo:{width:40,height:40}})
    await upload('photo',p,jpg)
    let message
    for(let x=0;x<48&&!message;x++){await wait(250);message=(await call('controller_inbox')).requests[0]}
    assert(message?.phone?.photo)
    assert.deepEqual(Buffer.from((await call('phone_photo',{message:p.id})).data,'base64'),jpg)
    const wav=readFileSync('work/phone-sample.wav')
    const voice=await keys.seal({kind:'voice',body:'Dictation'})
    await upload('voice',voice,wav.subarray(wav.indexOf('data')+8))
    const draft=await receive(5)
    assert.equal(draft.kind,'draft');assert.match(draft.body,/microphone/i)
    assert.equal((await call('controller_inbox')).requests.length,1)
    await api('clear-draft',{request:voice.id,response:draft.id})
    console.log('PASS encrypted photo round trip, local Whisper draft, audio isolation and draft deletion.')
  }
}finally{
  if((await request('status',{},desk.token)).code===code)await api('disconnect')
  mobile.stop();ctrl.abort()
}
