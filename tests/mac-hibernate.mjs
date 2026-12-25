import assert from 'node:assert/strict'
import http from 'node:http'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {macbrokeModeFiles} from '../KioskArchive/neutrino-hibernate.mjs'
import {makeNeutrinoRelay,loadRelayToken} from '../KioskArchive/neutrino-relay.mjs'
import {reconcileMacHosts} from '../control/hibernate-mac-hosts.mjs'
const root=mkdtempSync(join(tmpdir(),'th-hibernate-mac-fixture-')),keyFile=join(root,'relay-key')
let clock=1000
const now=()=>clock,files=macbrokeModeFiles(root,now)
const relay=makeNeutrinoRelay({keyFile,port:0,clock:now,managementRoot:root})
const endpoint=http.createServer((req,res)=>relay.handle(req,res));endpoint.listen(0,'127.0.0.1');await once(endpoint,'listening')
while(!relay.address())await new Promise(r=>setTimeout(r,10))
const base='http://127.0.0.1:'+endpoint.address().port,proxy='http://127.0.0.1:'+relay.address().port
const worker=randomUUID(),auth={'Authorization':'Bearer '+loadRelayToken(keyFile)}
const post=async(path,value)=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});assert.equal(r.status,200);return r.json()}
const health=async()=>(await fetch(proxy+'/health',{headers:auth})).json()
const poll=()=>post('/neutrino_poll',{worker,model:'neutrino-2',context:131072})
try{
 await poll();assert.equal((await health()).available,true)
 let result=await reconcileMacHosts({enabled:true,version:1},{root,clock:now,macold:async mode=>({...mode,state:'hibernated'})})
 assert.equal(result[0].state,'pending');assert.equal(result[1].state,'hibernated')
 assert.equal((await health()).available,false);assert.equal((await poll()).job,null)
 let r=await post('/neutrino_management',{worker,ack:null});assert.deepEqual(r.mode,{enabled:true,version:1})
 await post('/neutrino_management',{worker,ack:{enabled:false,version:0,state:'active'}})
 assert.equal(files.status({enabled:true,version:1}).state,'pending')
 await post('/neutrino_management',{worker,ack:{enabled:true,version:1,state:'hibernated'}})
 assert.equal(macbrokeModeFiles(root,now).status({enabled:true,version:1}).state,'hibernated')
 assert.equal(files.publish({enabled:false,version:0}).enabled,true)
 assert.throws(()=>files.publish({enabled:false,version:1}),/Conflicting/)
 result=await reconcileMacHosts({enabled:false,version:2},{root,clock:now,macold:async mode=>({...mode,state:'resuming'})})
 assert.equal(result[0].state,'pending');assert.equal(result[1].state,'resuming')
 assert.equal((await health()).available,false);await poll()
 assert.equal((await health()).available,false)
 await post('/neutrino_management',{worker,ack:{enabled:false,version:2,state:'active'}})
 assert.equal((await health()).available,true)
 clock+=46000;assert.equal(files.status({enabled:false,version:2}).state,'offline');assert.equal((await health()).available,false)
 const invalid=await fetch(base+'/neutrino_management',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({worker,ack:{enabled:false,version:2,state:'arbitrary command'}})})
 assert.equal(invalid.status,422)
 console.log('PASS persisted per-host versions, stale/conflicting mode rejection, actual relay management HTTP path while model poll disabled, explicit Wake ack before availability, stale ack offline, fixed receipt vocabulary.')
}finally{relay.close();endpoint.close()}
