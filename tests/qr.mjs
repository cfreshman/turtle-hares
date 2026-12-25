import {createMobile} from '../messages/desktop.mjs'
import {loadDesk} from '../messages/credentials.mjs'
import {link} from '../messages/link.mjs'
import {identity,hash,scanProof,channel,pastChannels} from '../messages/public/keys.mjs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdtempSync} from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
const root=join(process.env.LOCALAPPDATA,'OrbitLocal')
const temp=mkdtempSync(resolve('work/qr-test-'))
const require=createRequire(join(root,'bridge','package.json'))
const {PNG}=require('pngjs')
const jsQR=createRequire(import.meta.url)('../work/pwa-build/node_modules/jsqr')
const address='http://127.0.0.1:8789'
const request=link(address)
const desk=await loadDesk(root)
const device=await identity(),other=await identity()
const mobile=createMobile({root,stateRoot:temp,address})
const status=()=>request('status',{},desk.token)
assert(!(await status()).paired)
async function scan(who,result,corrupt=false){
 const r=await mobile.run('phone_pairing_qr',{})
 const img=PNG.sync.read(Buffer.from(r.data,'base64'))
 const val=jsQR(new Uint8ClampedArray(img.data),img.width,img.height)
 assert(val)
 const [ver,id,s]=val.data.split('.');assert.equal(ver,'TH1')
 const {code}=await request('join',{pk:who.pk,hash:await hash(who.token)})
 const proof=await scanProof(corrupt?await hash('invalid'):s,id,code)
 const submit=()=>request('qr-claim',{link:id,code,proof},who.token)
 await submit()
 await assert.rejects(submit(),/already scanned/)
 for(let i=0;i<20;i++){
   const response=await request('qr-state',{link:id},who.token)
   if(response.status!=='claimed'){
     assert.equal(response.status,result)
     console.log('PASS QR decoded once, replay refused, expected state',result)
     return
   }
   await pause(350)
 }
 throw Error('QR timed out')
}
try{
 await mobile.start()
 await scan(other,'invalid',true);assert(!(await status()).paired)
 await scan(device,'paired');const paired=await status();assert.equal(paired.pk,device.pk)
 const first=await channel(device,desk.pk,'phone',paired.code)
 const original=await first.seal({body:'Hello from the original phone.'})
 await request('send',original,device.token)
 const inbox=(who,code)=>request('messages',{after:0,device:code},who.token)
 await scan(other,'paired')
 const second=await request('status',{},other.token)
 assert(second.paired&&!second.push)
 await assert.rejects(inbox(device,paired.code))
 await assert.rejects(request('send',await first.seal({body:'revoked device'}),device.token))
 const fresh=await channel(other,desk.pk,'phone',second.code)
 const past=await pastChannels(fresh,second.archive)
 const history=(await inbox(other,second.code)).items
 assert.equal((await past.get(paired.code).open(history[0])).body,'Hello from the original phone.')
 const update=await fresh.seal({body:'Private after replacement.'})
 await request('send',update,other.token)
 await assert.rejects(first.open({...update,device:paired.code}))
 assert.equal((await inbox(other,second.code)).items.length,2)
 console.log('PASS earlier messages recoverable. Old phone cannot read, write, or decrypt new messages.')
 await scan(other,'paired');assert.equal((await status()).pk,other.pk)
}finally{
 const d=await status();if(d.paired)await request('disconnect',{device:d.code},desk.token)
 mobile.stop()
}
