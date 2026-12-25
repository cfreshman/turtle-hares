import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {createHash} from 'node:crypto'
import {makeStationKiosk3d} from '../Station/experimental/station-kiosk3d-read.mjs'
const body=Buffer.from('fixture bytes for archive consumer'),sha=createHash('sha256').update(body).digest('hex')
const id='run-12345678-1234-4234-8234-123456789abc',other='run-12345678-1234-4234-8234-123456789abd'
const valid={available:true,current:{id,modelSha256:sha}}
let status=valid,reads=[]
const reader=makeStationKiosk3d({
 readCurrent:async()=>status,
 artifact:async(i,name)=>{reads.push([i,name]);return {sha256:sha,bytes:body.length,stream:()=>Readable.from([body])}}
})
assert.deepEqual(await reader.current(),{id,sha256:sha,bytes:body.length})
assert.deepEqual(await reader.model(id,sha),body)
assert.equal(await reader.model(other,sha),null)
assert.deepEqual(reads,[[id,'sculpture.glb']])
status={available:false,current:{id,modelSha256:sha}}
assert.equal(await reader.current(),null)
assert.equal(await reader.model(id,sha),null)
const wrong=makeStationKiosk3d({readCurrent:async()=>valid,artifact:async()=>({sha256:'a'.repeat(64),bytes:body.length,stream:()=>Readable.from([body])})})
assert.equal(await wrong.current(),null)
let n=0
const moving=makeStationKiosk3d({readCurrent:async()=>++n===1?valid:{available:true,current:{id:other,modelSha256:sha}},artifact:async()=>({sha256:sha,bytes:body.length,stream:()=>Readable.from([body])})})
assert.equal(await moving.current(),null)
const corrupt=makeStationKiosk3d({readCurrent:async()=>valid,artifact:async()=>({sha256:sha,bytes:body.length,stream:()=>Readable.from([Buffer.alloc(body.length)])})})
assert.equal(await corrupt.current(),null)
console.log('PASS Station reads only exact current acknowledged GLB, verifies bytes/hash, rejects stale identity and absent receipt')

