import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {kioskArchive} from './kiosk-archive-tool.mjs'
const root=await mkdtemp(join(tmpdir(),'kiosk-local-semantic-'))
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ZkAAAAASUVORK5CYII=','base64')
const base={runId:randomUUID(),at:new Date().toISOString(),generator:'gemma4:latest',imageBase64:bytes.toString('base64'),imageSha256:createHash('sha256').update(bytes).digest('hex')}
const x={...base,id:randomUUID(),iteration:1,notes:'An azure sea beneath a lunar crescent'}
const y={...base,id:randomUUID(),iteration:2,notes:'A crowded city market full of cars'}
const add=iteration=>kioskArchive({operation:'ingest',iteration},{root,authorizedKiosk:true})
await assert.rejects(()=>kioskArchive({operation:'ingest',iteration:x},{root}),/authenticated/)
const one=await add(x)
assert.deepEqual(await add(x),one)
await add(y)
const result=await kioskArchive({operation:'search',query:'A quiet blue ocean with a crescent moon'},{root})
assert.equal(result.dimensions,384)
assert.equal(result.matches[0].id,x.id)
assert(result.matches[0].score>result.matches[1].score+0.15)
console.log(JSON.stringify({dimension:result.dimensions,scores:result.matches.map(r=>r.score),verified:'authenticated gate, immutable retry, real semantic retrieval; no network/model API'}))
