import assert from 'node:assert/strict'
import {generateKeyPairSync,createHash,sign,randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {readFile,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {relay} from './board-relay.mjs'
import {packRow,issueInvite} from '../messages/public/board-data.mjs'
import {receiver} from '../messages/station.mjs'
import {pair} from '../messages/board-worker.mjs'
import {fleet} from '../control/fleet.mjs'
import {checkRelease,canonical,prepareUpdate,supervise} from '../messages/receiver-updates.mjs'

const folder=await mkdtemp(resolve('work/test-update-'))
const {publicKey,privateKey}=generateKeyPairSync('ed25519')
const trust=publicKey.export({type:'spki',format:'der'}).toString('base64url')
const version='2026.12.19.76',body=Buffer.from('// Fixture for a signed software update.\n'+'// harmless data\n'.repeat(120))
const meta={product:'turtle-hares-receiver',version:'2026.12.19.77',size:body.length,sha256:createHash('sha256').update(body).digest('hex')}
const manifest={...meta,signature:sign(null,canonical(meta),privateKey).toString('base64url')}
const client=async url=>url.endsWith('receiver.json')?Response.json(manifest):new Response(body)
assert.equal(checkRelease(manifest,trust,body),manifest)
assert.throws(()=>checkRelease({...manifest,version:'2026.12.19.100'},trust,body))
assert.throws(()=>checkRelease(manifest,trust,Buffer.alloc(body.length)))
assert.equal(await prepareUpdate(folder,trust,manifest.version,client),null)
const next=await prepareUpdate(folder,trust,version,client)
assert.deepEqual(await readFile(next.path),body)
const file=join(folder,'base.mjs');await writeFile(file,'// version one')
const launchHistory=[],opts=[]
function child(path,args){
 const result=new EventEmitter();result.connected=true
 launchHistory.push(path);opts.push(args)
 result.send=msg=>{if(msg.type==='update')queueMicrotask(()=>result.emit('exit',42))}
 queueMicrotask(()=>{
   if(path===next.path)result.emit('exit',1)
   else{
     result.emit('message',{type:'ready',version})
     if(launchHistory.length===3)setTimeout(()=>result.emit('exit',0),10)
   }
 })
 return result
}
await supervise({folder,file,trust,version,args:['codex','--choose','--full-access'],launch:child,prepare:async()=>next,log:()=>{}})
assert.deepEqual(launchHistory,[file,next.path,file])
assert.deepEqual(opts[1],['serve','codex','--full-access'])
console.log('PASS Ed25519 signature, digest, downgrade rejection, preserved permissions, no repeated picker and fallback after failed startup')
const env=await relay({d1:process.argv.includes('--d1')})
try{
 const invite=await issueInvite(env.secret,'Test')
 await env.mobile('board-invite',invite.request)
 const device=await pair(invite.code,env.client),agent=env.post(device.token)
 const profile={mode:'codex',model:'fixture',chat:{link:randomUUID(),access:'full'}}
 const legacy=await receiver(device,profile,{},{publicKey:env.pc.pk,client:env.client})
 await legacy.open()
 const args={agent:device.id,digest:meta.sha256,preflight:2}
 await assert.rejects(agent('board-station-adopt',{...args,preflight:1,stage:true}),e=>e.status===409)
 await assert.rejects(env.desk('board-station-adopt',args),e=>e.status===409)
 await assert.rejects(env.mobile('board-station-adopt',args),e=>e.status===403)
 assert.equal((await agent('board-station-adopt',{...args,stage:true})).approved,false)
 await assert.rejects(env.desk('board-station-adopt',{...args,digest:'a'.repeat(64)}),e=>e.status===409)
 const task=randomUUID(),id=randomUUID()
 await env.desk('board-write',await packRow(env.secret,{kind:'card',title:'Check',version:0,id:task}))
 await fleet('send_to_computer',{kind:'check',id,computer:device.id,mode:'codex',task},env)
 await assert.rejects(env.desk('board-station-adopt',args),e=>e.status===409)
 assert.equal((await legacy.close(true)).closed,false)
 const {offer,now}=await legacy.poll()
 await legacy.handle(offer,now)
 await env.desk('board-station-adopt',args)
 await assert.rejects(legacy.poll(),e=>e.status===403)
 assert.equal((await agent('board-station-adopt',args)).approved,true)
 const replacement=await receiver(device,{...profile,version},{},{publicKey:env.pc.pk,client:env.client})
 await replacement.open()
 const current=(await fleet('computers',{},env)).computers[0]
 assert.equal(current.version,version)
 assert.equal(current.chat.link,profile.chat.link)
 await assert.rejects(env.desk('board-station-adopt',args))
 assert.equal((await replacement.close(true)).closed,true)
 assert.equal((await replacement.close(true)).closed,true)
 console.log('PASS live session transfer requires both local staging and desktop approval, waits for idle and preserves chat identity')
}finally{await env.close()}
