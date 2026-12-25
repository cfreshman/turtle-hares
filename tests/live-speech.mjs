import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {link} from '../messages/link.mjs'
import {createMobile} from '../messages/desktop.mjs'
import {loadDesk} from '../messages/credentials.mjs'
import {channel,hash,identity,encode} from '../messages/public/keys.mjs'
const root=join(process.env.LOCALAPPDATA,'OrbitLocal'),dir=mkdtempSync(resolve('work/test-live-'))
const address='http://127.0.0.1:8789'
const phone=await identity(),desk=await loadDesk(root)
const api=link(address),status=()=>api('status',{},desk.token)
assert(!(await status()).paired)
const model=createMobile({root,stateRoot:dir,address})
let leaked=false
model.setReceiver(()=>{leaked=true})
const p=await api('join',{pk:phone.pk,hash:await hash(phone.token)})
const k=await channel(phone,desk.pk,'phone',p.code)
const req=(op,data)=>api(op,{device:p.code,...data},phone.token)
const samples=readFileSync('work/phone-sample.wav')
const pcm=samples.subarray(samples.indexOf('data')+8)
const session=crypto.randomUUID()
try{
 await model.start();await model.pair(p.code)
 const start=Date.now(),edits=[]
 let cursor=0
 const receive=async()=>{
  while(Date.now()-start<18000){
    const data=await req('messages',{after:0,liveAfter:cursor,quick:true,ackLive:true,wait:1})
    assert.equal(data.items.length,0)
    for(const row of data.streams){
      const preview=await k.open(row);cursor=row.seq
      assert.equal(preview.session,session);assert.equal(preview.kind,'preview')
      edits.push(preview.body)
      if(edits.length===1)console.log('First draft after',Date.now()-start,'ms')
      if(preview.final){console.log('PASS final packet consumed after End');return true}
    }
  }
 }
 const stream=receive()
 for(let i=0,part=0;i<pcm.length;i+=11200,part++){
   const view=pcm.subarray(i,i+11200)
   const msg=await k.seal({kind:'mic',session,part,body:'Speech',samples:encode(view)})
   await req('live',msg)
   await wait(Math.max(0,start+350*(part+1)-Date.now()))
 }
 await req('live',await k.seal({kind:'mic',session,done:true,body:'Speech'}))
 assert.equal(await stream,true)
 assert(edits.length>=3,'few drafts: '+edits.length)
 assert.match(edits.at(-1),/lazy dog/i)
 assert(!leaked)
 console.log('PASS incremental transcription produced',edits.length,'distinct drafts:',edits.at(-1),'without inserting chat messages.')
}finally{
 await req('disconnect',{})
 model.stop()
}
