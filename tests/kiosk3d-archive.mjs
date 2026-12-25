import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,rm,realpath,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {makeKiosk3DArchive} from '../KioskArchive/kiosk3d-archive.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),fixture=Buffer.from('fixture archive only');
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'dot-kiosk3d-test-')),temp=await realpath(tmpdir()),route=makeKiosk3DArchive(dir);
 t.after(async()=>{const actual=await realpath(dir);if(resolve(actual).startsWith(resolve(temp)+sep)&&actual.includes('dot-kiosk3d-test-'))await rm(actual,{recursive:true,force:true})});
 const id='run-'+randomUUID();
 async function call({url='/kiosk3d_archive/'+id,method='POST',payload=fixture,hash=sha(payload),size=payload.length,midstream}={}){
  const req={url,method,headers:{'content-type':'application/x-tar','content-length':String(size),'x-archive-sha256':hash},async *[Symbol.asyncIterator](){yield payload.subarray(0,3);if(midstream)await midstream();yield payload.subarray(3)}};
  let response;const handled=await route(req,(status,value)=>{response={status,value}});return {handled,...response};
 }
 return {dir,id,call};
}
test('scoped authenticated archive route preserves bytes and idempotent receipt',async t=>{
 const {dir,id,call}=await setup(t);
 assert.equal((await call({url:'/kiosk_archive'})).handled,false);
 assert.equal((await call({url:'/kiosk3d_archive/..'})).status,400);
 assert.equal((await call({hash:'0'.repeat(64)})).status,422);
 assert.equal((await call({size:fixture.length+1})).status,422);
 const accepted=await call();assert.equal(accepted.status,200);assert.equal(accepted.value.sha256,sha(fixture));
 assert.deepEqual(await readFile(join(dir,id,id+'-archive.tar')),fixture);
 assert.equal((await call()).value.existing,true);
 assert.equal((await call({payload:Buffer.from('different')})).status,409);
 assert.deepEqual(await readFile(join(dir,id,id+'-archive.tar')),fixture);
});
test('atomic publication cannot overwrite an independent final file appearing while streaming',async t=>{
 const {dir,call}=await setup(t);
 const external=Buffer.from('independent exact existing archive'),id='run-'+randomUUID(),final=join(dir,id,id+'-archive.tar');
 const result=await call({url:'/kiosk3d_archive/'+id,midstream:async()=>{await mkdir(join(dir,id),{recursive:true});await writeFile(final,external,{flag:'wx'})}});
 assert.equal(result.status,409);assert.deepEqual(await readFile(final),external);
 assert(!(await readdir(join(dir,id))).some(x=>x.startsWith('.incoming-')));
 const sameId='run-'+randomUUID(),sameFinal=join(dir,sameId,sameId+'-archive.tar');
 const same=await call({url:'/kiosk3d_archive/'+sameId,midstream:async()=>{await mkdir(join(dir,sameId),{recursive:true});await writeFile(sameFinal,fixture,{flag:'wx'})}});
 assert.equal(same.status,200);assert.equal(same.value.existing,true);assert.deepEqual(await readFile(sameFinal),fixture);
 assert(!(await readdir(join(dir,sameId))).some(x=>x.startsWith('.incoming-')));
});
test('combined archive server keeps certificate gate before both relay and 3D archive',async()=>{
 const src=await readFile(new URL('../KioskArchive/kiosk-archive-server.mjs',import.meta.url),'utf8');
 const gate=src.indexOf('if(!req.socket.authorized||req.socket.getPeerCertificate()?.fingerprint256!==pin)');
 const relay=src.indexOf('if(relay&&await relay.handle(req,res))return');
 const archive=src.indexOf('if(await archive3d(req,reply))return');
 const old=src.indexOf('if(await handleArtworkRoute(req,reply))return');
 assert(gate>=0&&relay>gate&&archive>relay&&old>archive);
 assert.match(src,/makeKiosk3DArchive\(process\.env\.TH_KIOSK3D_ARCHIVE_ROOT/);
});
