import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {identity,channel,hash,fingerprint} from '../messages/site/public/keys.mjs'
const require=createRequire(new URL('../work/pwa-test/package.json',import.meta.url))
const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb')
const {window}=new JSDOM(readFileSync(new URL('../messages/site/shell.html',import.meta.url),'utf8'),{url:'https://example.test/',pretendToBeVisual:true})
const $=id=>window.document.getElementById(id)
Object.assign(globalThis,{window,document:window.document,matchMedia:()=>({matches:false}),indexedDB,sessionStorage:window.sessionStorage,Image:window.Image})
Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator})
window.HTMLDialogElement.prototype.close=function(){this.open=false}
const pc=await identity(),phone=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
const desk=await channel(pc,phone.pk,'pc',code),dev=await channel(phone,pc.pk,'phone',code)
const {put,get}=await import('../messages/site/public/store.mjs')
await put('device',{...phone,code,desk:pc.pk,paired:true,archive:null})
const bytes=crypto.getRandomValues(new Uint8Array(32000))
const envelope=await dev.seal({kind:'voice',body:'Dictation'})
const photo=await dev.photoSeal(bytes,envelope.id,'voice')
await put('voicePending',{kind:'voice',envelope,photo,meta:await dev.seal({body:'Voice draft',base:'existing',send:true,to:'codex'})})
const sent=[];let rows=[],attempts=0,uploadedOK=false
globalThis.fetch=async(url,init={})=>{
 if(url==='/v1/upload'){
    if(!attempts++)throw Error('simulated network failure')
    const audio=await desk.photoOpen(init.body,envelope.id,'phone','voice')
    assert.deepEqual(audio,bytes);uploadedOK=true;return Response.json({ok:true})
 }
 const data=JSON.parse(init.body||'{}')
 if(url==='/v1/send'){
    const m=await desk.open(data)
    if(m.kind==='voice'){
      const draft=await desk.seal({kind:'draft',body:'a complete final transcript',reply:data.id})
      rows=[{...draft,seq:3,at:Date.now()}]
    }else sent.push(m)
    return Response.json({seq:4,at:Date.now()})
 }
 if(url.includes('messages'))return Response.json({items:rows.filter(x=>x.seq>data.after)})
 if(url.includes('release'))return Response.json({version:JSON.parse(readFileSync(new URL('../messages/site/public/release.json',import.meta.url))).version})
 return Response.json({ok:true})
}
try{
 await import('../messages/site/public/app.mjs')
 await wait(220)
 assert.equal(sent.length,0);assert((await get('voicePending')).photo.length>bytes.length)
 assert.equal($('retryVoice').hidden,false)
 $('retryVoice').click()
 await wait(420)
 assert.equal(uploadedOK,true)
 assert.equal(sent.length,1);assert.equal(sent[0].body,'existing a complete final transcript')
 assert.equal(await get('voicePending'),undefined)
 console.log('PASS offline reload, upload failure, identical decrypted audio on retry, exactly one final message, removal of completed recording.')
 process.exit(0)
}catch(e){console.error(e.message,e.stack?.split('\n').slice(1,3));process.exit(1)}
