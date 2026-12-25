import {createBridge} from '../bridge.mjs';
import {runIsolated} from '../sandbox.mjs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
const root=mkdtempSync(resolve('work/project-test-'));
const signal=new AbortController().signal;
let notifications=[];
let problems=[];
const edit=(path,content)=>({path,operation:'write',content,find:''});
async function execute(body,signal,send,runtime){
  try{
    const prompt=structuredClone(body);
    const local=runtime.prepare(prompt);
    assert(!JSON.stringify(prompt).includes('undisclosed'));
    assert(prompt.routingBrief.includes('one.js')||prompt.routingBrief.includes('two.js'));
    assert(!prompt.routingBrief.includes('module.exports='));
    assert(prompt.messages.at(-1).content.includes('module.exports='));
    if(!local){send({text:'read-only',done:true});return}
    const verify=async()=>send({test:await runtime.test(signal)});
    await verify();
    const apply=changes=>runtime.apply(local,JSON.stringify({message:'task',changes}),'worker');
    for(const p of ['test.js','../other.txt','reference.txt','secret.txt','C:\\x'])assert.throws(()=>apply([edit(p,'invalid')]));
    assert.throws(()=>apply([edit('one.js','earlier'),edit('test.js','invalid')]));
    const result=apply([edit('one.js','module.exports=2;\n'),edit('two.js','module.exports=3;\n')]);
    send({changes:result.changes,diff:result.diff});
    await verify();
    send({text:'changed',done:true});
  }catch(e){problems.push(e);throw e}
}
execute.ready=()=>true;
const bridge=createBridge({execute,models:()=>[{id:'spark4',installed:true,windows:[65536]}],root,notify:async s=>notifications.push(s)});
const op=(op,args={})=>bridge({op,...args},signal);
const key=()=>({requestKey:randomUUID()});
const action=(name,args)=>op(name,{...key(),...args});
for(const path of ['../other.js','C:\\data.txt','one/../other.js','node_modules/x.js','/one.js','.env','AUX.txt','code/credentials.json','.git/config','file.bin']){
  await assert.rejects(action('project_create',{title:'deny',files:[{path,content:'denied'}]}));
}
await assert.rejects(action('project_create',{title:'empty',seal:true}));
const file=(path,content)=>({path,content});
const files=[file('one.js','module.exports=1;\n'),file('reference.txt','snow ☃\nthree\nfour'),file('excluded.py','undisclosed')];
const initial={...key(),title:'Test copy',files};
const state=await op('project_create',initial);
const pid={project:state.project};
assert.deepEqual(await op('project_create',initial),state);
assert.equal((await op('project_list')).total,1);
assert.equal((await op('operation_receipt',{requestKey:initial.requestKey})).result.project,pid.project);
await assert.rejects(op('project_create',{...initial,title:'changed'}),/different action/);
await assert.rejects(action('project_add',{...pid,version:1,files:[file('a.js','a'),file('ONE.js','bad')]}));
await assert.rejects(action('project_add',{...pid,version:1,files:[file('test.txt','a'),file('test.txt/foo.py','bad')]}));
assert.equal((await op('project_files',pid)).total,3);
const more=await action('project_add',{...pid,version:1,files:[file('sub/file with space.txt','text\n')]});
await assert.rejects(action('project_add',{...pid,version:1,files:[file('later.js','x')]}));
await assert.rejects(action('project_seal',{...pid,version:2,count:3}));
const sealed=await action('project_seal',{...pid,version:2,digest:more.digest,count:4});
assert(sealed.sealed);
await assert.rejects(action('project_add',{...pid,version:3,files:[file('new.js','x')]}));
assert.deepEqual((await op('project_search',{...pid,query:'THREE'})).items.map(x=>x.line),[2]);
assert.equal((await op('project_read',{...pid,path:'reference.txt',start:2,lines:1})).content,'three\n');
assert.equal((await op('project_files',{...pid,limit:1})).nextOffset,1);
const prompt={...pid,...key(),title:'update two',prompt:'Make 2 and 3',quiet:true,edit:['one.js','two.js'],read:['reference.txt'],
 tests:[{path:'test.js',content:'if(require("./one")!==2||require("./two")!==3)throw Error("bad");console.log("ok")'},
 {path:'verify.py',content:'assert "2" in open("one.js").read();print("ok")'}]};
await assert.rejects(action('submit_project_task',{...prompt,edit:['test.js']}));
const job=await op('submit_project_task',prompt);const id=job.id;
assert.equal((await op('submit_project_task',prompt)).id,id);
async function wait(id){
  for(let n=0;n<150;n++){
    const item=await op('read',{id});if(item.status==='awaiting_review')return item;
    if(problems.length)throw problems[0];if(item.status==='failed')throw Error(item.stage);
    await pause(100);
  }
  throw Error('timed out');
}
const result=await wait(id);
assert.equal(result.candidate.revision,1);
assert.deepEqual(result.tests.map(t=>t.ok),[false,true]);
assert.equal(result.candidate.verification.passed,2);
assert.deepEqual(result.candidate.changedPaths,['one.js','two.js']);
assert.equal((await op('project_read',{...pid,path:'one.js'})).content,files[0].content);
const get=revision=>op('project_read',{...pid,path:'one.js',task:id,revision});
assert.equal((await get(0)).content,files[0].content);assert.equal((await get(1)).content,'module.exports=2;\n');
await assert.rejects(action('candidate_edit',{id,revision:0,reason:'stale',changes:[edit('one.js','invalid')]}));
await assert.rejects(action('candidate_edit',{id,revision:1,reason:'no',changes:[edit('reference.txt','invalid')]}));
await assert.rejects(action('candidate_edit',{id,revision:1,reason:'bad syntax',changes:[edit('one.js','const x = ;')]}),/Syntax error/);
assert.equal((await op('task_summary',{id})).revision,1);
const next=await action('candidate_edit',{id,revision:1,reason:'exercise controller revision',changes:[edit('one.js','module.exports=7;')]});
assert.equal(next.revision,2);
const approve=(revision)=>action('review',{id,revision,verdict:'ready',feedback:'ok'});
await assert.rejects(approve(2),/checks/);
assert.equal((await op('candidate_verify',{id,revision:2})).ok,false);
await assert.rejects(approve(2),/checks/);
const restore=await action('candidate_restore',{id,revision:2,restore:1,reason:'undo'});
assert.equal(restore.revision,3);
await assert.rejects(approve(1),/revision/);
assert.equal((await op('candidate_verify',{id,revision:3})).ok,true);
const hist=await op('candidate_history',{id});
assert.equal(hist.head,3);assert.equal(hist.total,4);
const diff=await op('candidate_diff',{id});
assert.equal(diff.paths.length,2);
let patch='',offset=0;
do{const piece=await op('candidate_diff',{id,offset,chars:89});patch+=piece.patch;offset=piece.nextOffset}while(offset!==null);
assert.equal(patch,diff.patch);
const base=join(root,'apply');mkdirSync(base);
// A fixture nested under a Git checkout needs its own apply root.
execFileSync('git',['init','-q'],{cwd:base,windowsHide:true});
for(const f of files){mkdirSync(dirname(join(base,f.path)),{recursive:true});writeFileSync(join(base,f.path),f.content)}
const git=(args,s)=>execFileSync('git',['-c','core.autocrlf=false','apply',...args,'-'],{input:s,cwd:base});
git(['--check'],patch);git([],patch);
assert.equal(readFileSync(join(base,'two.js'),'utf8'),'module.exports=3;\n');
git(['-R'],patch);
assert.equal(readFileSync(join(base,'one.js'),'utf8'),files[0].content);
const review={id,revision:3,verdict:'ready',feedback:'ok',...key()};
const final=await op('review',review);assert.equal(final.status,'completed');
assert.deepEqual(await op('review',review),final);
await assert.rejects(action('candidate_restore',{id,revision:3,restore:0,reason:'frozen'}),/frozen/);
const fork=await action('submit_project_task',{...pid,fromTask:id,fromRevision:3,read:['two.js'],prompt:'read',title:'fork',quiet:true});
await wait(fork.id);
assert.equal((await op('project_read',{...pid,task:fork.id,path:'two.js'})).content,'module.exports=3;\n');
assert.equal((await op('candidate_diff',{id:fork.id,against:0})).patch,'');
await action('project_note',{...pid,kind:'verification',task:id,text:'verified'});
assert.equal((await op('project_info',pid)).notes[0].text,'verified');
assert((await op('queue_activity')).events.length>0);
assert.deepEqual(notifications,[]);
console.log('PASS immutable copies, atomic imports, receipts, distinct candidates, scope, find/read, real WASM checks, review gates, restore, fork, notes, pagination and git apply + reverse.');
for(const [code,ok] of [['module.exports=Promise.resolve().then(()=>{throw Error("fail")})',false],['module.exports=new Promise(()=>{})',false],['module.exports=Promise.resolve().then(()=>{if(readProjectFile("./doc.txt")!=="ok")throw Error()})',true]]){
  const out=await runIsolated('test.js',{'test.js':code,'doc.txt':'ok'},signal);assert.equal(out.ok,ok,JSON.stringify(out));
}
console.log('PASS async module exports, unresolved promise rejection, scoped text reads.');
