import test from 'node:test';
import assert from 'node:assert/strict';
import ownerCliTools from '../control/owner-cli.cjs';
import {timerAction} from '../control/rain-timers.mjs';
const {ownerCliContext,cliEnvironment,jobless}=ownerCliTools;
test('explicit trusted local owner mode preserves normal agent attribution and active pairing',()=>{
 let device='fixture-device',paired=true;
 const mobile={currentDevice:()=>device,owns:d=>paired&&d===device};
 assert.equal(ownerCliContext(undefined,{},mobile),null);
 assert.throws(()=>ownerCliContext(true,{caller:'agent'},mobile),/Choose either/);
 assert.throws(()=>ownerCliContext(true,{automationRun:'run'},mobile),/Choose either/);
 const owner=ownerCliContext(true,{},mobile);
 assert.equal(owner.label,'PC owner CLI');assert(owner.active());
 const ownerEnv=cliEnvironment({CODEX_THREAD_ID:'agent',TURTLE_HARES_AUTOMATION_RUN_ID:'run'},true);
 assert.equal(ownerEnv.TH_LOCAL_OWNER_CLI,'1');assert.equal(ownerEnv.CODEX_THREAD_ID,'');assert.equal(ownerEnv.TURTLE_HARES_AUTOMATION_RUN_ID,'');
 const agentEnv=cliEnvironment({CODEX_THREAD_ID:'agent',TH_LOCAL_OWNER_CLI:'1'},false);
 assert.equal(agentEnv.TH_LOCAL_OWNER_CLI,'');assert.equal(agentEnv.CODEX_THREAD_ID,'agent');
 assert(jobless.has('talk')&&!jobless.has('kiosk_publish_artwork'));
 device='other';assert(!owner.active());paired=false;
 assert.throws(()=>ownerCliContext(true,{},mobile),/active phone pairing/);
});
test('typed owner Talk uses the same idempotent timer handler and agent intent gate remains enforced',async()=>{
 const calls=[],projections=[],call=async message=>{
  calls.push(message);
  return message.op==='list'?{timers:[]}:{timer:{id:message.id,kind:'speak',status:'pending'}};
 };
 const input={id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',text:'Offline fixture only.',voice:'M5'};
 await assert.rejects(timerAction('talk',input,{connected:()=>true,call}),/explicit owner/);
 await timerAction('talk',input,{connected:()=>true,ownerOperator:true,call,projectTalk:async row=>projections.push(row)});
 assert.deepEqual(calls.map(r=>r.op),['list','speak']);
 assert.equal(calls[1].voice,'M5');assert.equal(calls[1].text,input.text);
 assert.deepEqual(projections.map(r=>r.phase),['begin','accepted']);
});
