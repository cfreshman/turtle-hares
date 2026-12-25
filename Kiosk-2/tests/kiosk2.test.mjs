import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import vm from 'node:vm';
import {deflateSync} from 'node:zlib';
import {startKiosk2} from '../server.mjs';
import {hash,WIDTH,HEIGHT} from '../core.mjs';

const source=await readFile(new URL('../artworks/architectural-shoal.js',import.meta.url),'utf8');
const workerSource=await readFile(new URL('../public/render-worker.js',import.meta.url),'utf8');
// Exact verified public Glimmer source, including its trailing newline.
assert.equal(hash(source),'6f32056d678014491b0df11ee03d3ff9228fe890b4320692dd5eb526417c0332');
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(type,body){const t=Buffer.from(type),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(body.length);c.writeUInt32BE(crc32(Buffer.concat([t,body])));return Buffer.concat([n,t,body,c])}
function png(w=WIDTH,h=HEIGHT){const ih=Buffer.alloc(13);ih.writeUInt32BE(w,0);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',deflateSync(Buffer.alloc(h*(1+w*3)))),chunk('IEND',Buffer.alloc(0))]);}

test('original Glimmer code executes using the viewer drawing worker; repeat seed is identical and new seed varies',async()=>{
 async function run(seed){
  const drawOps=[];class Canvas{
   constructor(w,h){assert.equal(w,WIDTH);assert.equal(h,HEIGHT)}
   getContext(){return new Proxy({}, {get:(target,k)=>((...args)=>drawOps.push([k,...args])),set:(target,k,v)=>(drawOps.push([k,v]),true)})}
   async convertToBlob(){return new Blob([JSON.stringify(drawOps)],{type:'image/png'})}
  }
  let result;const ctx={OffscreenCanvas:Canvas,Blob,self:{postMessage:x=>{result=x}}};
  vm.createContext(ctx);vm.runInContext(workerSource,ctx);await ctx.self.onmessage({data:{source,seed}});
  assert.equal(result.ok,true);assert(drawOps.length>500,'Actual Glimmer program contains many drawing operations');
  return {digest:hash(await result.blob.text()),count:drawOps.length};
 }
 const a=await run(41647),repeat=await run(41647),variant=await run(93281);
 assert.deepEqual(a,repeat);assert.notEqual(a.digest,variant.digest);
 console.log('Actual Glimmer worker operations',JSON.stringify({a:a.count,variant:variant.count}));
});

test('isolated local viewer/catalogue/archive preserves both exact source and seed PNG',async t=>{
 const root=await mkdtemp(join(tmpdir(),'th-kiosk2-fixture-')),tempRoot=await realpath(tmpdir());
 t.after(async()=>{const actual=await realpath(root);if(resolve(actual).startsWith(resolve(tempRoot)+sep)&&actual.includes('th-kiosk2-fixture-'))await rm(actual,{recursive:true,force:true})});
 const app=await startKiosk2({root,port:0});t.after(()=>app.close());
 const call=(path,options)=>fetch(app.url+path,options);
 const page=await call('/');assert.equal(page.status,200);assert.match(await page.text(),/Kiosk 2/);
 const worker=await call('/render-worker.js');assert.equal(worker.status,200);assert.match(worker.headers.get('Content-Security-Policy'),/connect-src 'none'/);
 const [item]=await (await call('/api/catalog')).json();assert.equal(item.title,'Architectural shoal');assert.equal(item.defaultSeed,41647);
 assert.equal(await (await call('/api/source/'+item.sourceSha256)).text(),source);
 const frame=png(),request=()=>({method:'POST',headers:{Origin:app.url,'Content-Type':'image/png'},body:frame});
 const url='/api/archive?source='+item.sourceSha256+'&seed=41647';
 const first=await call(url,request());assert.equal(first.status,200);const one=await first.json();assert(one.created);
 const second=await (await call(url,request())).json();assert(!second.created);assert.deepEqual(one.record,second.record);
 assert.equal((await readdir(join(root,'records'))).length,1);assert.equal((await readdir(join(root,'frames'))).length,1);
 assert.equal(hash(await readFile(join(root,'frames',one.record.frameSha256+'.png'))),hash(frame));
 assert.equal(await readFile(join(root,'sources',item.sourceSha256+'.js'),'utf8'),source);
 const prior=await app.gallery.archiveFrame({sourceSha256:item.sourceSha256,seed:93281,bytes:png(1280,720),provenance:'verified-experiment'});assert(prior.created);assert.equal(prior.record.width,1280);assert.equal(prior.record.height,720);assert.equal(prior.record.provenance,'verified-experiment');assert(!Object.hasOwn(prior.record,'displayedAt'));
 const denied=await call(url,{method:'POST',headers:{Origin:'https://other.invalid','Content-Type':'image/png'},body:frame});assert.equal(denied.status,403);
 const wrong=await call('/api/archive?source='+item.sourceSha256+'&seed=oops',request());assert.equal(wrong.status,400);
 const imported=await app.gallery.storeSource('function draw(ctx,W,H,random){ctx.fillRect(0,0,W,H)}',{title:'Synthetic test source',model:'fixture',defaultSeed:42,generatedAt:'2026-01-01T00:00:00Z'});
 const list=await (await call('/api/catalog')).json();assert.equal(list.length,2);assert.equal(list[0].sourceSha256,imported.sourceSha256);assert(list.some(x=>x.sourceSha256===item.sourceSha256));
 console.log('Real loopback viewer, source integrity, isolated archive and duplicate suppression PASS');
});
