import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {requestCancelWindDown,requestRestartWrapUp} from '../control/restart-wrapup.mjs';
const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
const begin=server.indexOf('async function cancelOperatorWindDown()'),end=server.indexOf('let lastInitialRecovery',begin);
assert(begin>0&&end>begin);
const bootId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',holdId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let owner='fixture-owner',held=true,stale=false,changed=false;const calls=[];
const mobile={currentDevice:()=>owner,automationApi:async(op,args)=>{
 calls.push([op,args]);
 if(op==='restart-hold-state')return {current:!stale,bootId,held,holdId,heldAt:1};
 if(op==='restart-hold-cancel'){
  assert.equal(args.bootId,bootId);assert.equal(args.holdId,holdId);
  if(changed)throw Error('Hold changed');
  held=false;return {current:true,bootId,held:false,holdId,heldAt:1,cancelled:true}
 }
 throw Error('Unrelated operator action');
}};
const context={registerReceiverBoot:async()=>owner,mobile,receiverBootId:bootId};
vm.createContext(context);vm.runInContext(server.slice(begin,end),context);
const first=await context.cancelOperatorWindDown();assert.equal(first.held,false);assert.equal(first.cancelled,true);assert.equal(first.restart,false);
assert.deepEqual(calls.map(x=>x[0]),['restart-hold-state','restart-hold-cancel']);
const second=await context.cancelOperatorWindDown();assert.equal(second.held,false);assert.equal(second.cancelled,false);assert.equal(calls.at(-1)[0],'restart-hold-state');assert.equal(calls.length,3);
held=true;stale=true;await assert.rejects(context.cancelOperatorWindDown(),/verify/);assert.equal(calls.at(-1)[0],'restart-hold-state');assert(held);
stale=false;changed=true;await assert.rejects(context.cancelOperatorWindDown(),/Hold changed/);assert(held);
const route=server.indexOf("if(request.op==='restart_wrapup_cancel')");
assert(route>server.indexOf("req.headers['x-orbit-key']===key"));assert(route>server.indexOf("path==='/api/bridge'"));
assert(server.slice(route,route+260).includes("k!=='op'"));
const fetchCalls=[];const fetcher=async(url,options)=>{fetchCalls.push([url,options]);return url.endsWith('/ping')?Response.json({app:'orbit-local-v1',key:'fixture-local-key'}):Response.json({held:false,cancelled:true,restart:false})};
const receipt=await requestCancelWindDown({fetcher});assert.equal(receipt.cancelled,true);assert.equal(fetchCalls.length,2);assert.equal(fetchCalls[1][0],'http://127.0.0.1:3210/api/bridge');
assert.deepEqual(JSON.parse(fetchCalls[1][1].body),{op:'restart_wrapup_cancel'});assert.equal(fetchCalls[1][1].headers['X-Orbit-Key'],'fixture-local-key');
await requestRestartWrapUp(holdId,{fetcher});assert.deepEqual(JSON.parse(fetchCalls.at(-1)[1].body),{op:'restart_wrapup',requestId:holdId});
await assert.rejects(requestCancelWindDown({fetcher:async()=>Response.json({app:'wrong',key:'fixture'})}),/Wrong receiver/);
assert(!fetchCalls.some(([url])=>url.includes('/quit')));
console.log('PASS existing operator CLI path and exact authenticated receiver cancel: same boot/current immutable hold ID, repeat no-op, changed/stale hold rejection, no restart/hibernate/advisory mutation');
