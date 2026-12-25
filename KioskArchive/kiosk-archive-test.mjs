import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {openKioskArchive} from './kiosk-archive.mjs'
// Small known 1x1 PNG fixture, no real capture/inference.
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==','base64')
const dir=await mkdtemp(join(tmpdir(),'th-kiosk-fixture-')),archive=await openKioskArchive(dir)
try{
 const input={id:randomUUID(),runId:randomUUID(),at:1000,generator:'synthetic-gemma',reviewModel:'synthetic-gemma',prompt:'Test visual',generatedSource:'<div>fixture</div>',notes:'Bright simple square',timingMs:{generate:300,render:24,review:40,embed:12},embedding:{model:'fixture-embed',values:[1,0,0]}}
 const first=await archive.append(input,bytes),retry=await archive.append(input,bytes)
 assert(first.created);assert(!retry.created);assert.equal(first.sha256,retry.sha256)
 await assert.rejects(()=>archive.append({...input,notes:'Changed'},bytes),/Immutable iteration/)
 await assert.rejects(()=>archive.append({...input,id:randomUUID(),notes:'api_key=abcdefghijklmnop'},bytes),/sensitive/)
 const next=await archive.append({...input,id:randomUUID(),parentId:input.id,notes:'Another',embedding:{model:'fixture-embed',values:[0,1,0]}},bytes)
 const record=JSON.parse(await readFile(first.path,'utf8'))
 assert.equal(record.frame.width,1);assert.equal(record.frame.height,1);assert.equal(record.frame.sha256,first.imageSha256)
 assert.equal(next.imageSha256,first.imageSha256)
 assert.equal(archive.similar({model:'fixture-embed',values:[1,0,0]})[0].id,input.id)
 assert.equal(archive.similar({model:'other-embed',values:[1,0,0]}).length,0)
 assert.equal((await archive.repairIndex()).repaired,2)
 const file=join(dir,'objects',first.imageSha256.slice(0,2),first.imageSha256+'.png')
 assert.equal((await stat(file)).size,bytes.length);assert.equal((await readdir(join(dir,'objects',first.imageSha256.slice(0,2)))).length,1)
 console.log('PASS immutable records, frame hash, retry, separate embedding model, note search, sensitive text rejection; no model/network calls')
}finally{archive.close()}

