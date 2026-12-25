import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createMobile} from '../messages/desktop.mjs'
import {identity,hash,fingerprint,channel,agreement,encode} from '../messages/public/keys.mjs'

const root=join(process.env.LOCALAPPDATA,'OrbitLocal'),stateRoot=mkdtempSync(join(tmpdir(),'th-companion-desktop-'))
const old=await identity(true),next=await identity(true)
// The fixture fingerprint must match the real desktop public key, so join uses the same path as production.
const {loadDesk}=await import('../messages/credentials.mjs')
const desk=await loadDesk(root)
const code=await fingerprint(desk.pk,old.pk,await hash(old.token)),nextCode=await fingerprint(desk.pk,next.pk,await hash(next.token))
let state={paired:false,waiting:true}
const transport=async(name,data={})=>{
 if(name==='pending')return{code,pk:old.pk,hash:await hash(old.token)}
 if(name==='approve'){state={paired:true,code,pk:old.pk,seen:0};return{ok:true}}
 if(name==='status')return state
 if(name==='messages'){if(data.device!==state.code)throw Object.assign(Error('Device changed.'),{status:409});return{items:[],streams:[],readThrough:0}}
 if(name==='live')return{ok:true}
 if(name==='send')return{seq:1,at:Date.now()}
 throw Error('Unexpected transport '+name)
}
const mobile=createMobile({root,stateRoot,transport,pushNow:async()=>{}})
try{
 await mobile.run('phone_pair',{code})
 await mobile.start()
 assert.equal((await mobile.status()).paired,true)
 const nextKeys=await channel(next,desk.pk,'pc',nextCode)
 const archive=await nextKeys.seal({body:JSON.stringify([[code,encode(await agreement(old,desk.pk))]])},'backlog')
 const proof=await nextKeys.open(JSON.parse(JSON.stringify(archive)))
 assert.deepEqual(JSON.parse(proof.body),[[code,encode(await agreement(desk,old.pk))]])
 state={...state,code:nextCode,pk:next.pk,archive:JSON.stringify(archive)}
 for(let i=0;i<80&&mobile.currentDevice()!==nextCode;i++)await new Promise(resolve=>setTimeout(resolve,25))
 assert.equal((await mobile.status()).listening,true)
 assert.equal(mobile.currentDevice(),nextCode,'PC adopts the phone-approved companion without dropping the listener')
 assert.equal((await mobile.status()).paired,true)
 console.log('PASS PC validates prior pairing secret and adopts synchronized companion identity')
}finally{await mobile.stop()}
