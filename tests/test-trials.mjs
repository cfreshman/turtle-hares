import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
const tmp=mkdtempSync(resolve('work/tests-copy-'));
const dir=join(tmp,'server');
mkdirSync(dir);mkdirSync(join(tmp,'OrbitLocal'));
mkdirSync(join(dir,'control'));
for(const name of ['models.mjs','recall.mjs','continuity.mjs'])copyFileSync(resolve('control',name),join(dir,'control',name));
for(const m of ['bridge.mjs','workspace.mjs','sandbox.mjs','js_guest.cjs','python_guest.py','project-store.mjs','project-files.mjs'])copyFileSync(resolve(m),join(dir,m));
writeFileSync(join(dir,'project-tools.cjs'),readFileSync(resolve('project-tools.cjs'),'utf8').replace('process.env.LOCALAPPDATA',JSON.stringify(process.env.LOCALAPPDATA)));
writeFileSync(join(dir,'alerts.mjs'),'export const alertPhone=async()=>{throw Error("No alerts in test")};');
const real=process.env.LOCALAPPDATA;
process.env.LOCALAPPDATA=tmp;
const moduleFile=m=>import(pathToFileURL(join(dir,m)).href);
const [files,sandbox,server]=await Promise.all(['workspace.mjs','sandbox.mjs','bridge.mjs'].map(moduleFile));
process.env.LOCALAPPDATA=real;
const signal=new AbortController().signal;
const seed={filename:'greet.txt',language:'python',content:'hi',test:'assert open("greet.txt").read()=="hello"\nprint("greeting verified")'};
const trial=files.createTrial(seed);
for(const filename of ['../other.txt','x/other.txt','con.txt','C:\\fail.txt','.env','verify.py','verify.PY','NUL.txt'])assert.throws(()=>files.createTrial({...seed,filename}));
const other='demo/note.txt';
files.fileCommand({op:'write',path:other,content:'not in a trial',hash:null});
const trialBody={files:true,trial,selectedFiles:[other],messages:[{role:'user',content:'read demo/note.txt'}]};
const ctx=files.prepareWorkspace(trialBody);
assert.deepEqual(ctx.inventory,[trial.target]);assert(!trialBody.messages[0].content.includes('not in a trial'));
const edit=(path,content)=>JSON.stringify({message:'Trial',changes:[{path,operation:'write',find:'',content}]});
for(const path of [other,trial.entry,'other.txt',trial.target.toUpperCase(),'../file.txt'])assert.throws(()=>files.applyEdits(ctx,edit(path,'do not save'),'Spark'));
assert.equal((await sandbox.runTests(trial.entry,signal,trial)).ok,false);
files.applyEdits(ctx,edit(trial.target,'hello'),'Spark');
assert.equal((await sandbox.runTests(trial.entry,signal,trial)).ok,true);
assert.equal(files.fileCommand({op:'read',path:other}).content,'not in a trial');
files.fileCommand({op:'write',path:trial.entry,content:'print(1)',hash:trial.testHash});
assert.throws(()=>files.verifyTrial(trial));
await assert.rejects(sandbox.runTests(trial.entry,signal,trial));
const js=files.createTrial({filename:'source.js',language:'javascript',content:'module.exports=1',test:'if(require("./source.js")!==1)throw Error("bad"); console.log("yes")'});
assert.equal((await sandbox.runTests(js.entry,signal,js)).ok,true);
let steps=0;
const execute=async(body,signal,send)=>{
  const work=files.prepareWorkspace(structuredClone(body));
  if(steps++){
    work.trial=body.trial;
    const result=files.applyEdits(work,edit(body.trial.target,'hello'),'Spark');
    send({changes:result.changes,diff:result.diff});
  }
  send({test:await sandbox.runTests(body.trial.entry,signal,body.trial)});
  send({text:'candidate',done:true});
};
execute.ready=()=>true;
let alerts=0;
const channel=server.createBridge({root:tmp,execute,models:()=>[{id:'spark4',installed:true,windows:[65536]}],notify:async()=>alerts++});
const op=(name,args={})=>channel({op:name,...args},signal);
const job=await op('trial',{...seed,prompt:'Fix greeting',quiet:true});
async function check(){
  for(let i=0;i<60;i++){
    const state=await op('read',{id:job.id});
    if(state.status==='awaiting_review')return state;
    if(state.status==='failed')throw Error(state.stage);
    await pause(150);
  }
  throw Error('task hung');
}
const first=await check();
assert.equal(first.tests.at(-1).ok,false);
const review=verdict=>op('review',{id:job.id,feedback:'Check again',verdict});
await assert.rejects(review('ready'),/passing/);
await review('revise');
const second=await check();assert.equal(second.tests.at(-1).ok,true);
assert.equal(second.diff[0].added,'hello');
assert.equal((await review('ready')).status,'completed');
assert.equal(alerts,0);
console.log('Passed isolated copy tests: filenames, explicit scope, locked test, stale hash, both sandboxes, failed check gate, revision, success, notification silence.');
