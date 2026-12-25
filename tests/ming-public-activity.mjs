import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,realpath,rm,readFile} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import {mingActivityFiles,MING_ACTIVITY_MAX_AGE_MS} from '../KioskArchive/ming-activity.mjs';
import {makeNeutrinoRelay} from '../KioskArchive/neutrino-relay.mjs';
import {mingEntry,agentRoster} from '../control/agent-panel.mjs';
import {readAgentRoster} from '../Station/experimental/agent-roster-read.mjs';
const mac={id:'fixture-mac',computer:'macbroke',online:true,renderer:'ming-image-0.2-design',running:null,rendering:null};
const busyAssignment={...mac,running:{task:'image/fixture'},rendering:{id:'fixture',status:'running'}};
test('actual image status overrides idle assignments, while legacy fallback still works',()=>{
 const busy=mingEntry(mac,{state:'rendering'});
 assert.equal(busy.key,'image/fixture-mac');assert.equal(busy.role,'Image');assert.equal(busy.name,'Ming');
 assert.equal(busy.busy,true);assert.equal(busy.status,'Rendering');assert.equal(busy.imageActivity,'rendering');
 const idle=mingEntry(busyAssignment,{state:'idle'});assert.equal(idle.busy,false);assert.equal(idle.imageActivity,undefined);
 const fallback=mingEntry(busyAssignment,{state:'unknown'});assert.equal(fallback.busy,true);assert.equal(fallback.status,'Rendering');assert.equal(fallback.imageActivity,undefined);
 assert.equal(mingEntry(busyAssignment).busy,true);
 const noAssignment=mingEntry(mac,{state:'unknown'});assert.equal(noAssignment.busy,false);
 const offline=mingEntry({...busyAssignment,online:false},{state:'unknown'});assert.equal(offline.busy,false);assert.equal(offline.status,'Offline');
 const actualStandalone=mingEntry({...mac,online:false},{state:'rendering'});assert.equal(actualStandalone.busy,true);assert.equal(actualStandalone.disabled,true);assert.equal(actualStandalone.status,'Rendering');
});
test('existing pinned heartbeat handler accepts state only, and stale receipts do not report actual work',async t=>{
 const root=await mkdtemp(join(tmpdir(),'th-ming-activity-')),temp=await realpath(tmpdir());let now=100000;
 const relay=makeNeutrinoRelay({keyFile:join(root,'relay.key'),port:0,clock:()=>now,managementRoot:root});
 const srv=http.createServer(async(req,res)=>{if(!await relay.handle(req,res)){res.writeHead(404);res.end()}});
 await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
 t.after(async()=>{relay.close();await new Promise(ok=>srv.close(ok));const r=await realpath(root);if(resolve(r).startsWith(resolve(temp)+sep)&&r.includes('th-ming-activity-'))await rm(r,{recursive:true,force:true})});
 const endpoint='http://127.0.0.1:'+srv.address().port+'/neutrino_management',worker=randomUUID();
 const receipt=mingActivityFiles(root,()=>now);
 const post=async ming=>{
  const body={worker,ack:null,...(ming===undefined?{}:{ming})};
  const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json()
 };
 assert.equal(receipt.read().state,'unknown');
 await post({state:'rendering'});assert.deepEqual(receipt.read(),{state:'rendering'});
 const persisted=JSON.parse(await readFile(join(root,'macbroke-ming-activity.json'),'utf8'));assert.deepEqual(persisted,{state:'rendering',at:now});
 now+=MING_ACTIVITY_MAX_AGE_MS-1;assert.equal(receipt.read().state,'rendering');
 await post();now+=1;assert.equal(receipt.read().state,'unknown','Legacy heartbeat cannot renew stale actual status');
 await post({state:'idle'});assert.equal(receipt.read().state,'idle');
 await post({state:'rendering',extra:'synthetic-unallowed'});assert.equal(receipt.read().state,'unknown','Malformed optional observation cannot fabricate status');
 await post({state:'rendering'});now-=1;assert.equal(receipt.read().state,'unknown','Future observation is not current');
 console.log('Actual existing relay management handler: active, idle, absent, invalid, stale/future all PASS');
});
test('real agent roster and Station projection show only fresh actual Ming as active',async()=>{
 const db={prepare:()=>({all:()=>[],get:()=>null})},pool={primary:()=>null,profiles:()=>[],coordinatorName:()=> 'Fixture'};
 const roster=state=>agentRoster({db,device:'synthetic',models:()=>[],pool,inventory:async()=>({computers:[mac]}),backup:{ready:async()=>({})},mingActivity:()=>({state})});
 const rows=await roster('rendering'),ming=rows.find(r=>r.name==='Ming');assert(ming);assert.equal(rows.filter(r=>r.name==='Ming').length,1);assert.equal(ming.imageActivity,'rendering');assert.equal(ming.role,'Image');
 async function station(input){
  const request=async(url)=>({ok:true,json:async()=>url.endsWith('/ping')?{key:'synthetic',app:'orbit-local-v1'}:input});
  return readAgentRoster(request,async()=>new Map());
 }
 const actual=await station(rows);assert.equal(actual.find(x=>x.name==='Ming').state,'active');assert.equal(actual.find(x=>x.name==='Ming').status,'Rendering');
 const idle=await station(await roster('idle'));assert.equal(idle.find(x=>x.name==='Ming').state,'idle');
 const legacy=await station([mingEntry(busyAssignment,{state:'unknown'})]);assert.equal(legacy[0].state,'open','Assignment fallback is not actual running process');
 const stale=await station([mingEntry(mac,{state:'unknown'})]);assert.equal(stale[0].state,'idle');
 const offline=await station([mingEntry({...mac,online:false},{state:'unknown'})]);assert.equal(offline[0].state,'offline');
});
