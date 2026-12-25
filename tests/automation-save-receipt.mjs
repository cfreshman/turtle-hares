import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {saveAutomationDefinition,automationOptions,matchesAutomationSave} from '../messages/site/public/automations.mjs';
import {realtimeClient} from '../messages/site/public/socket-client.mjs';
const {createAutomationLane}=await import(pathToFileURL(resolve('hub/hub-lane.mjs')).href);
const device='fixture-owner',auth={device,token:'fixture-token',role:'phone',scope:'general'};
let failWake=false,saveCalls=0;
const lane=createAutomationLane({path:':memory:',paired:async()=>auth,currentOwner:async()=>device,wake:()=>{if(failWake)throw Error('Fixture wake unavailable after commit')}});
const api=async(route,data)=>{if(route==='automation-save')saveCalls++;const result=await lane.request(auth,route,data);if(result.status>=400)throw Object.assign(Error(result.body.reason||result.body.error),{status:result.status});return result.body};
const data={agent:'pi/fixture',schedule:{kind:'interval',everyMs:60000,startAt:1800000000000,count:null},busyPolicy:'discard',queueExpiryMs:900000,enabled:true,envelope:{device,from:'phone',id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',iv:'fixtureiv',box:'fixturebox'}};
try{
 const first=await saveAutomationDefinition(api,data);assert.equal(first.automation.version,1);assert(matchesAutomationSave(first.automation,data));
 const edit={...data,id:first.automation.id,version:1,envelope:{...data.envelope,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',box:'newfixturebox'}};
 failWake=true;const recovered=await saveAutomationDefinition(api,edit);assert.equal(recovered.recovered,true);assert.equal(recovered.automation.version,2);assert.equal(saveCalls,2);
 failWake=false;const stale={...edit,envelope:{...edit.envelope,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',box:'different'}};
 await assert.rejects(saveAutomationDefinition(api,stale),/Automation version conflict/);assert.equal(saveCalls,3);assert.equal((await api('automation-list',{})).automations[0].version,2);
 // A response loss after commit is recovered by exact ciphertext, not a re-save.
 const next={...edit,version:2,envelope:{...edit.envelope,id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',box:'nextfixture'}};
 const disconnected=async(route,data)=>{const result=await api(route,data);if(route==='automation-save')throw Error('Real-time connection closed');return result};
 assert.equal((await saveAutomationDefinition(disconnected,next)).recovered,true);assert.equal(saveCalls,4);
 const never=await api('automation-list',{});assert(!matchesAutomationSave(never.automations[0],stale));
}finally{lane.close()}
const editTarget='pi/neutrino',all=[{key:editTarget,name:'Neutrino',provider:'th-mac-neutrino',localModel:true,offline:true},{key:'pi/turtle',name:'Turtle',provider:'th-local-llama',localModel:true}];
const retained=automationOptions(all,{editing:{agent:editTarget},prior:editTarget});assert.equal(retained.selected,editTarget);assert(retained.entries.some(([key])=>key===editTarget));
const hidden=automationOptions(all,{});assert(!hidden.entries.some(([key])=>key===editTarget));
const blank=automationOptions([],{editing:{agent:editTarget},prior:''});assert.equal(blank.selected,editTarget);assert(blank.entries.some(([key])=>key===editTarget));
class Socket{
 constructor(){this.readyState=1;this.bufferedAmount=0;this.handlers={};Socket.instance=this}
 addEventListener(k,fn){this.handlers[k]=fn}
 send(raw){const msg=JSON.parse(raw);if(msg.type==='request')queueMicrotask(()=>this.handlers.message({data:JSON.stringify({type:'response',id:msg.id,status:409,body:{error:'Automation operation failed',reason:'Automation version conflict'}})}))}
 close(){this.handlers.close?.()}
}
const rt=realtimeClient({url:'ws://fixture',ticket:async()=>({ticket:'fixture'}),WebSocketImpl:Socket});
rt.start();await new Promise(r=>setTimeout(r,0));Socket.instance.handlers.open();Socket.instance.handlers.message({data:'{"type":"ready"}'});
await assert.rejects(rt.request('automation-save',{}),/Automation version conflict/);
await assert.rejects(rt.request('status',{}),/Automation operation failed/);rt.stop();
const app=await readFile(new URL('../messages/site/public/app.mjs',import.meta.url),'utf8'),start=app.indexOf('async function httpApi('),end=app.indexOf('function show(',start);
const http=vm.runInNewContext('('+app.slice(start,end).trim()+')',{self:{code:device,token:'fixture'},fetch:async()=>({ok:false,status:409,json:async()=>({error:'Automation operation failed',reason:'Automation version conflict'})})});
await assert.rejects(http('automation-save',{}),/Automation version conflict/);
console.log('PASS actual scheduler stale conflict and postcommit wake failure, exact readback once/no duplicate mutation, response loss, target preservation and precise WS/HTTP error');
