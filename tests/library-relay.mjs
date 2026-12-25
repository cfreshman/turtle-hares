import {strict as assert} from 'node:assert'
import {randomUUID as id} from 'node:crypto'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {relay} from './board-relay.mjs'
import {issueInvite} from '../messages/public/board-data.mjs'
import {pair} from '../messages/board-worker.mjs'
import {receiver} from '../messages/station.mjs'
import {fleet} from '../control/fleet.mjs'
import {filesAt,sha,chunkSize} from '../messages/library-files.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
const folder=await mkdtemp(resolve('work/test-library-')),store=filesAt(folder)
const invite=await issueInvite(env.secret,'macbroke')
await env.mobile('board-invite',invite.request)
const login=await pair(invite.code,env.client)
const link=id(),grant={agent:login.id,conversation:link,device:env.device,name:'macbroke'}
let allowed=true
env.registry=async()=>allowed?[grant]:[]
const profile={mode:'codex',model:'test',chat:{link,access:'full',nativeTools:true}}
const station=await receiver(login,profile,{},{client:env.client,publicKey:env.pc.pk,nativePeer:{},libraryRoot:folder,generate:()=>assert.fail('No model call for a file')})
const send=file=>fleet('library_file',{computer:'macbroke',file,id:id()},env)
const deliver=async file=>{
 const pending=send(file).then(result=>({result}),err=>({err}))
 let offered=false
 for(let i=0;i<50;i++){
   const {offer,now}=await station.poll()
   if(offer){
     offered=true;assert(!offer.request.includes('draft.md'))
     await station.handle(offer,now)
     break
   }
   await delay(30)
 }
 const {result,err}=await pending
 if(err)throw err
 assert(offered)
 return result
}
try{
 await station.open()
 const source=Buffer.from('Example text for a test. '.repeat(731))
 const file={edition:'1gb',path:'chapter/draft.md'}
 const order={...file,op:'put',expected:null,hash:sha(source),bytes:source.length}
 assert.equal((await deliver({...file,op:'stat'})).hash,null)
 for(let offset=0;offset<source.length;offset+=chunkSize){
   const data=source.subarray(offset,offset+chunkSize).toString('base64')
   await deliver({...order,data,offset})
 }
 assert.equal((await deliver({...file,op:'stat'})).hash,order.hash)
 assert.deepEqual(await readFile(join(folder,'1gb','chapter','draft.md')),source)
 assert.equal((await store.stat('100gb/chapter/draft.md')).hash,null)
 const first=await deliver({...file,op:'read',count:22})
 assert.equal(first.data,source.subarray(0,22).toString('base64'))
 const changed=Buffer.from('Later version')
 const args={...file,op:'put',data:changed.toString('base64'),hash:sha(changed),expected:null,bytes:changed.length}
 await assert.rejects(deliver(args));assert.equal((await store.stat('1gb/chapter/draft.md')).hash,order.hash)
 await assert.rejects(deliver({...file,op:'stat',path:'../escape.md'}))
 allowed=false;await assert.rejects(send({...file,op:'stat'}))
 console.log('PASS authenticated file transfer, private payload, two chunks, direct disk readback, stale edit, traversal, grant revocation and isolated editions')
}finally{await station.close();await env.close()}
