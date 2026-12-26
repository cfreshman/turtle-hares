import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Readable} from 'node:stream'
import {createLoadingServer} from '../KioskArchive/LoadingSite/server.mjs'
let now=0,body=Buffer.from('first verified GLB'),id='first-private-id',caption='First factual caption',available=true
const hash=()=>createHash('sha256').update(body).digest('hex')
const archive={async readCurrent(){return {available,current:{id,modelSha256:hash()},record:{model:{sha256:hash()},caption,name:'Verified name',prompt:'private prompt',idea:'private idea',files:['private-data']}}},async artifact(reqId,name){assert.equal(reqId,id);assert.equal(name,'sculpture.glb');return {sha256:hash(),bytes:body.length,stream:()=>Readable.from([body])}}}
const server=await createLoadingServer({archive,clock:()=>now})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
try{
 const url='http://127.0.0.1:'+server.address().port
 const get=path=>fetch(url+path)
 const first=await (await get('/current.json')).json()
 assert.deepEqual(Object.keys(first),['sha256','bytes','name','caption']);assert.equal(first.caption,caption)
 const model=await get('/model/'+first.sha256+'.glb')
 assert.equal(await model.text(),body.toString());assert.match(model.headers.get('cache-control'),/immutable/)
 assert.equal((await get('/')).status,200)
 assert.equal((await get('/three/build/three.module.js')).status,200)
 for(const path of ['/api/status','/kiosk3d_archive','/model/private.glb','/three/package.json','/three/../../server.mjs','/loading.css/','/current.json%00'])assert.equal((await get(path)).status,404,path)
 assert.equal((await fetch(url+'/current.json',{method:'POST'})).status,405)
 body=Buffer.from('second verified GLB');id='second-private-id';caption='Second factual caption';now+=6000
 const second=await (await get('/current.json')).json()
 assert.equal(second.caption,caption);assert.notEqual(second.sha256,first.sha256)
 assert.equal((await get('/model/'+first.sha256+'.glb')).status,404)
 assert.equal(await (await get('/model/'+second.sha256+'.glb')).text(),body.toString())
 available=false;now+=6000
 assert.deepEqual(await (await get('/current.json')).json(),second)
 console.log('Loading Site public projection and model rotation routes PASS')
}finally{await new Promise(ok=>server.close(ok))}
