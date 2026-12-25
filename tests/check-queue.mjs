import {strict as assert} from 'node:assert';
import {createBridge} from '../bridge.mjs';
import {mkdtempSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
globalThis.fetch=async()=>{throw Error('no network')};
const root=mkdtempSync(resolve('work/queue-test-'));
let revision=0;
async function execute(body,signal,send){
  revision++;
  send({text:'test revision '+revision});
  send({done:true});
}
execute.ready=()=>true;
const signal=new AbortController().signal;
const bridge=createBridge({execute,root,models:()=>[{id:'spark4',installed:true,windows:[65536]}],notify:async()=>{}});
const invoke=(op,obj={})=>bridge({op,...obj},signal);
const pending=async()=> (await invoke('attention')).items;
const q=await invoke('question',{query:'example only'});
const j=await invoke('submit',{prompt:'example draft',review:true});
const m=await invoke('contact',{query:'private test question'});
async function untilReview(){
  for(let i=0;i<30;i++){
    if((await pending()).some(t=>t.status==='awaiting_review'))return;
    await delay(100);
  }
  throw Error('Review timed out');
}
await untilReview();
let p=await pending();
assert.equal(p.length,3);
assert(p.every(item=>Object.keys(item).sort().join()=='id,status'));
assert.deepEqual(p.map(item=>item.status).sort(),['awaiting_review','needs_controller','needs_research']);
await invoke('answer',{id:q.id,answer:'synthetic answer'});
await invoke('controller_reply',{id:m.id,answer:'synthetic reply'});
await invoke('review',{id:j.id,verdict:'revise',feedback:'add a check'});
await untilReview();
assert.equal(revision,2);
assert.equal((await pending()).length,1);
await invoke('review',{id:j.id,verdict:'ready',feedback:'verified'});
assert.equal((await pending()).length,0);
assert.equal((await invoke('read',{id:j.id})).reviews.length,2);
for(let i=0;i<26;i++)await invoke('contact',{query:'private example '+i});
assert.equal((await pending()).length,20);
for(const t of await pending())await invoke('controller_reply',{id:t.id,answer:'ok'});
assert.equal((await pending()).length,6);
console.log('Isolated queue tests passed for three request types, revision, completion, minimal fields, and batching.');
