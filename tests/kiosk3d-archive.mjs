import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,rm,realpath,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {deflateSync} from 'node:zlib';
import {makeKiosk3DArchive,openKiosk3DArchive} from '../KioskArchive/kiosk3d-archive.mjs';
import {downloadKiosk3D,kiosk3DArchive} from '../KioskArchive/kiosk3d-archive-tool.mjs';
import {makeStationObjects} from '../Station/experimental/station-object-read.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function pngChunk(type,body){const t=Buffer.from(type),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(body.length);c.writeUInt32BE(crc32(Buffer.concat([t,body])));return Buffer.concat([n,t,body,c])}
function tinyPNG(){const ih=Buffer.alloc(13);ih.writeUInt32BE(1,0);ih.writeUInt32BE(1,4);ih[8]=8;ih[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ih),pngChunk('IDAT',deflateSync(Buffer.from([0,0,0,0]))),pngChunk('IEND',Buffer.alloc(0))])}
function fixtureGLB(){
 const json=Buffer.from(JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[{attributes:{POSITION:0}}]}]}));const padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
 const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(20+padded.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);return Buffer.concat([header,padded]);
}
function entry(name,b,type='0'){
 const h=Buffer.alloc(512);
 h.write(name,0);h.write('0000644\0',100,'ascii');h.write('0000000\0',108,'ascii');h.write('0000000\0',116,'ascii');
 h.write(b.length.toString(8).padStart(11,'0')+'\0',124,'ascii');h.write('00000000000\0',136,'ascii');h.fill(32,148,156);h.write(type,156);h.write('ustar\0',257,'ascii');h.write('00',263,'ascii');
 const sum=h.reduce((s,x)=>s+x,0);h.write(sum.toString(8).padStart(6,'0')+'\0 ',148,'ascii');
 return [h,b,Buffer.alloc((512-b.length%512)%512)];
}
function makeTar(id,{extra,manifestMismatch=false,badModel=false,name,nameText=name,metadataName=name,captionName=name,omitNameFile=false,badNameHash=false}={}){
 const files=new Map([['sculpture.glb',badModel?Buffer.from('invalid'):fixtureGLB()],['ming.png',tinyPNG()],['opposite.png',tinyPNG()],['prompt.txt',Buffer.from('Synthetic 3D fixture prompt.')],['caption.json',Buffer.from(JSON.stringify({caption:'A synthetic visual fixture.',source:'Synthetic test only.'}))],['idea.txt',Buffer.from('Test idea')],['reconstruction/metadata.json',Buffer.from('{}')]]);
 if(name!==undefined){files.set('caption.json',Buffer.from(JSON.stringify({caption:'A synthetic visual fixture.',source:'Synthetic test only.',name:captionName})));if(!omitNameFile)files.set('name.txt',Buffer.from(nameText+'\n'));files.set('idea-metadata.json',Buffer.from(JSON.stringify({name:metadataName,model:'fixture-idea'})))}
 const manifest={id,...(name!==undefined?{name}:{}),at:'2026-12-25T12:00:00Z',imageModel:'fixture-ming',reconstruction:'fixture-reconstruction',timingsSeconds:{ming:1},files:Array.from(files,([name,b])=>({name,bytes:b.length,sha256:sha(b)}))};
 if(manifestMismatch)manifest.files[0].sha256='0'.repeat(64);
 if(badNameHash)manifest.files.find(f=>f.name==='name.txt').sha256='0'.repeat(64);
 const chunks=[];for(const [name,b] of files){const payload=Buffer.from('17 mtime=1234567\n');chunks.push(...entry('././@PaxHeader',payload,'x'),...entry(name,b))}
 if(extra)chunks.push(...entry(extra,Buffer.from('undeclared')));
 chunks.push(...entry('archive-manifest.json',Buffer.from(JSON.stringify(manifest))),Buffer.alloc(1024));
 return {body:Buffer.concat(chunks),modelSha:sha(files.get('sculpture.glb')),model:files.get('sculpture.glb')};
}
async function setup(t,options){
 const dir=await mkdtemp(join(tmpdir(),'dot-kiosk3d-test-')),temp=await realpath(tmpdir()),route=makeKiosk3DArchive(dir,options);
 t.after(async()=>{const actual=await realpath(dir);if(resolve(actual).startsWith(resolve(temp)+sep)&&actual.includes('dot-kiosk3d-test-'))await rm(actual,{recursive:true,force:true})});
 const id='run-'+randomUUID(),fixture=makeTar(id),rootArchive=openKiosk3DArchive(dir);
 async function call({url='/kiosk3d_archive/'+id,method='POST',payload=fixture.body,hash=sha(payload),size=payload.length,contentType='application/x-tar',midstream}={}){
  const req={url,method,headers:{'content-type':contentType,'content-length':String(size),'x-archive-sha256':hash},async *[Symbol.asyncIterator](){yield payload.subarray(0,3);if(midstream)await midstream();yield payload.subarray(3)}};
  let response;const handled=await route(req,(status,value)=>{response={status,value}},async item=>{const chunks=[];for await(const c of item.stream())chunks.push(c);response={status:200,item,bytes:Buffer.concat(chunks)}});
  return {handled,...response};
 }
 return {dir,id,fixture,call,rootArchive};
}
test('completed archive validates exact manifest files, immutable receipt, and catalogue/read/download',async t=>{
 const {dir,id,fixture,call,rootArchive}=await setup(t);
 assert.equal((await call({url:'/kiosk_archive'})).handled,false);
 assert.equal((await call({url:'/kiosk3d_archive/..'})).status,400);
 assert.equal((await call({hash:'0'.repeat(64)})).status,422);assert.equal((await call({size:fixture.body.length+1})).status,422);
 const accepted=await call();assert.equal(accepted.status,200);assert.equal(accepted.value.sha256,sha(fixture.body));
 assert.deepEqual(await readFile(join(dir,id,id+'-archive.tar')),fixture.body);
 assert.equal((await call()).value.existing,true);
 assert.equal((await call({payload:Buffer.from('different')})).status,409);
 const list=await call({method:'GET',url:'/kiosk3d_archive?query=fixture'});assert.equal(list.value.items.length,1);
 const detail=(await call({method:'GET',url:'/kiosk3d_archive/'+id})).value;assert.equal(detail.caption,'A synthetic visual fixture.');assert.equal(detail.captionSource,'Synthetic test only.');assert.equal(detail.prompt,'Synthetic 3D fixture prompt.');assert.equal(detail.name,null);assert.equal(detail.sourceImages.length,2);assert.equal(detail.model.sha256,fixture.modelSha);
 const file=await call({method:'GET',url:'/kiosk3d_archive/'+id+'/file?name=sculpture.glb'});assert.equal(file.item.sha256,fixture.modelSha);assert.deepEqual(file.bytes,fixture.model);
 const bundle=await call({method:'GET',url:'/kiosk3d_archive/'+id+'/download'});assert.deepEqual(bundle.bytes,fixture.body);
 assert.equal((await call({method:'GET',url:'/kiosk3d_archive/'+id+'/file?name=../other'})).status,404);
 const manifest=await call({method:'GET',url:'/kiosk3d_archive/'+id+'/file?name=archive-manifest.json'});assert.equal(JSON.parse(manifest.bytes.toString()).id,id);
 const output=join(dir,'downloaded.glb');await downloadKiosk3D(id,'sculpture.glb',output,{root:dir});
 assert.deepEqual(await readFile(output),fixture.model);await assert.rejects(downloadKiosk3D(id,'sculpture.glb',output,{root:dir}));
 assert.equal((await kiosk3DArchive({operation:'read',id},{root:dir})).model.sha256,fixture.modelSha);
});
test('only complete manifest-verified models publish, and independent final files are never overwritten',async t=>{
 const {dir,id,call,fixture}=await setup(t);
 for(const opts of [{manifestMismatch:true},{extra:'../unsafe'},{extra:'undeclared.txt'},{badModel:true}]){
  const bad=makeTar(id,opts);assert.equal((await call({payload:bad.body})).status,422)
 }
 const external=Buffer.from('independent exact existing archive'),race='run-'+randomUUID(),raceTar=makeTar(race),final=join(dir,race,race+'-archive.tar');
 const result=await call({url:'/kiosk3d_archive/'+race,payload:raceTar.body,midstream:async()=>{await mkdir(join(dir,race),{recursive:true});await writeFile(final,external,{flag:'wx'})}});
 assert.equal(result.status,409);assert.deepEqual(await readFile(final),external);assert(!(await readdir(join(dir,race))).some(x=>x.startsWith('.incoming-')));
 const same='run-'+randomUUID(),sameTar=makeTar(same),sameFinal=join(dir,same,same+'-archive.tar');
 const receipt=await call({url:'/kiosk3d_archive/'+same,payload:sameTar.body,midstream:async()=>{await mkdir(join(dir,same),{recursive:true});await writeFile(sameFinal,sameTar.body,{flag:'wx'})}});
 assert.equal(receipt.status,200);assert.equal(receipt.value.existing,true);assert.deepEqual(await readFile(sameFinal),sameTar.body);
});
test('actual display receipt precedes upload and suppresses older available model without fallback',async t=>{
 const {id,fixture,call,rootArchive}=await setup(t);
 const current=(run,hash)=>call({url:'/kiosk3d_archive/current',method:'POST',payload:Buffer.from(JSON.stringify({id:run,modelSha256:hash})),contentType:'application/json'});
 let state=await rootArchive.readCurrent();assert.equal(state.available,false);assert.equal(state.current,null);
 const pending=await current(id,fixture.modelSha);assert.deepEqual(pending.value,{ok:true,id,modelSha256:fixture.modelSha,archived:false});
 state=await rootArchive.readCurrent();assert.equal(state.available,false);assert.equal(state.current.id,id);
 assert.equal((await call()).status,200);
 state=await rootArchive.readCurrent();assert.equal(state.available,true);assert.equal(state.record.model.sha256,fixture.modelSha);
 assert.equal((await current(id,'0'.repeat(64))).status,409);
 assert.equal((await rootArchive.readCurrent()).current.modelSha256,fixture.modelSha);
 const next='run-'+randomUUID();assert.equal((await current(next,fixture.modelSha)).value.archived,false);
 state=await rootArchive.readCurrent();assert.equal(state.current.id,next);assert.equal(state.available,false);assert.equal(state.record,undefined);
 assert.equal((await call({method:'GET',url:'/kiosk3d_archive/current'})).value.current.id,next);
});
test('existing pinned certificate gate precedes relay and 3D archive routes',async()=>{
 const src=await readFile(new URL('../KioskArchive/kiosk-archive-server.mjs',import.meta.url),'utf8');
 const gate=src.indexOf('if(!req.socket.authorized||req.socket.getPeerCertificate()?.fingerprint256!==pin)'),relay=src.indexOf('if(relay&&await relay.handle(req,res))return'),archive=src.indexOf('if(await archive3d(req,reply,item=>'),old=src.indexOf('if(await handleArtworkRoute(req,reply))return');
 assert(gate>=0&&relay>gate&&archive>relay&&old>archive);
 assert.match(src,/const archive3d=makeKiosk3DArchive\(undefined,\{autoIndex:true\}\)/);
 const reader=await readFile(new URL('../KioskArchive/kiosk3d-reader.mjs',import.meta.url),'utf8');
 assert.match(reader,/process\.env\.TH_KIOSK3D_ARCHIVE_ROOT\|\|'E:\/turtle-hares\/kiosk3d-archive'/);
});

test('pinned semantic routes and archive receipt trigger use the same dedicated index',async t=>{
 const calls=[],searches=[];
 const {call}=await setup(t,{autoIndex:true,semanticFactory:({archive})=>({async index(options){calls.push({options,count:(await archive.list()).items.length});return {indexed:1,failed:[]}},async search(options){searches.push(options);return {matches:[{id:'fixture'}]}}})});
 assert.equal((await call({url:'/kiosk3d_archive/semantic?query=fish&limit=2',method:'GET'})).status,200);
 assert.deepEqual(searches,[{query:'fish',limit:2}]);assert.equal((await call({url:'/kiosk3d_archive/semantic?query=fish&limit=0',method:'GET'})).status,400);
 assert.equal((await call()).status,200);
 const indexed=await call({url:'/kiosk3d_archive/semantic/index',method:'POST',payload:Buffer.from(JSON.stringify({limit:1})),contentType:'application/json'});
 assert.equal(indexed.status,200);assert(calls.some(x=>x.count===1&&x.options.limit===20));assert(calls.some(x=>x.count===1&&x.options.limit===1));
 assert.equal((await call({url:'/kiosk3d_archive/semantic/index',method:'POST',payload:Buffer.from(JSON.stringify({path:'arbitrary'})),contentType:'application/json'})).status,400);
});

test('producer name is manifest-declared, exact, verified and searchable through Station',async t=>{
 const {id,call,rootArchive}=await setup(t);
 for(const options of [{name:'Fixture name',nameText:'Incorrect name'},{name:'Fixture name',metadataName:'Incorrect name'},{name:'Fixture name',captionName:'Incorrect name'},{name:'Fixture name',omitNameFile:true},{name:'Fixture name',badNameHash:true},{name:'   '}]){
  assert.equal((await call({payload:makeTar(id,options).body})).status,422)
 }
 const fixture=makeTar(id,{name:'Golden apple'});
 assert.equal((await call({payload:fixture.body})).status,200);
 const item=(await rootArchive.list({query:'Golden apple'})).items[0];
 assert.equal(item.name,'Golden apple');assert.equal((await rootArchive.read(id)).name,'Golden apple');
 const search=(await call({url:'/kiosk3d_archive?query=Golden%20apple',method:'GET'})).value;
 assert.equal(search.items[0].name,'Golden apple');
 let observed;
 const objects=makeStationObjects(rootArchive,{search:async options=>{observed=options;return {indexed:1,matches:[{id}]}}});
 assert.equal((await objects.catalogue('apple')).items[0].title,'Golden apple');
 assert.deepEqual(observed,{query:'apple',limit:50});
 assert.equal((await objects.detail(id)).name,'Golden apple');
 assert.equal((await objects.detail(id)).title,'Golden apple');
});
