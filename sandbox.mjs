import {spawn} from 'node:child_process';
import {join,dirname,extname,resolve,sep} from 'node:path';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {projectSnapshot,trialSnapshot} from './workspace.mjs';
const home=dirname(fileURLToPath(import.meta.url));
const pool=join(process.env.LOCALAPPDATA,'OrbitLocal','scratch');
mkdirSync(pool,{recursive:true});
let occupied=false;
export async function runTests(entry,signal,trial){
  const ext=extname(entry).toLowerCase();
  if(!['.js','.cjs','.py'].includes(ext))throw Error('Run a Python or CommonJS JavaScript file.');
  const py=ext==='.py';
  if(trial&&entry!==trial.entry)throw Error('Use the trial verification file.');
  const {files,start}=trial?trialSnapshot(trial):projectSnapshot(entry,py);
  return runSnapshot(entry,py,files,start,signal);
}
// A scratch program receives only its own source. Never expose workspace files,
// the host shell, or the server's process environment to this guest.
export async function runSnippet(language,code,signal){
  if(!['python','javascript'].includes(language)||typeof code!=='string'||!code.trim()||Buffer.byteLength(code)>64000)
    throw Error('Supply up to 64 KB of Python or JavaScript code.');
  const py=language==='python',file=py?'snippet.py':'snippet.js';
  return runSnapshot(file,py,{[file]:code},file,signal);
}
export async function runIsolated(entry,files,signal){
  if(!/\.(js|cjs|py)$/i.test(entry)||!Object.hasOwn(files,entry))throw Error('Choose a supported test from the supplied snapshot.');
  let total=0;
  for(const [name,text] of Object.entries(files)){
    if(name.includes('\\')||name.includes(':')||name.split('/').some(p=>!p||p==='.'||p==='..')||typeof text!=='string')
      throw Error('Unsafe project snapshot.');
    total+=Buffer.byteLength(text);
  }
  if(total>12000000)throw Error('Select under 12 MB of test inputs.');
  return runSnapshot(entry,/\.py$/i.test(entry),files,entry,signal);
}
async function runSnapshot(entry,py,files,start,signal){
  signal?.throwIfAborted();
  if(occupied)throw Error('Another sandbox test is already running.');
  const temp=mkdtempSync(join(pool,'run-'));
  occupied=true;
  const began=Date.now();
  try{
    let stdin='';
    if(py){
      for(const [path,content] of Object.entries(files)){
        const file=resolve(temp,path);
        if(!file.startsWith(temp+sep))throw Error('File outside the test snapshot.');
        mkdirSync(dirname(file),{recursive:true});
        writeFileSync(file,content,{encoding:'utf8',flag:'wx'});
      }
    }else stdin=JSON.stringify({files,entry:start});
    const command=py?'C:\\Python312\\python.exe':process.execPath;
    const args=py?['-I','-S',join(home,'python_guest.py'),temp,start]:[join(home,'js_guest.cjs')];
    return await new Promise((resolve,reject)=>{
      const child=spawn(command,args,{cwd:home,windowsHide:true,stdio:'pipe',
        env:{LOCALAPPDATA:process.env.LOCALAPPDATA,SystemRoot:process.env.SystemRoot,
          TEMP:process.env.TEMP,TMP:process.env.TEMP,USERPROFILE:process.env.USERPROFILE,
          Path:join(process.env.SystemRoot,'System32')}});
      let text='',reason='';
      const stop=why=>{reason=why;child.kill()};
      const abort=()=>stop('Stopped.');
      signal?.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(()=>stop('Time limit reached.'),py?30000:7000);
      const output=chunk=>{
        if(reason)return;
        text+=chunk.toString('utf8');
        if(text.length>48000)stop('Output limit reached.');
      };
      child.stdout.on('data',output);child.stderr.on('data',output);
      child.on('error',reject);
      child.stdin.on('error',()=>{});
      child.stdin.end(stdin);
      child.once('close',code=>{
        clearTimeout(timer);signal?.removeEventListener('abort',abort);
        if(signal?.aborted)return reject(signal.reason);
        resolve({entry,engine:py?'CPython · Wasmtime':'QuickJS · WebAssembly',ok:!reason&&code===0,code,
          output:(reason?reason+'\n':'')+text.slice(0,48000),ms:Date.now()-began});
      });
    });
  }finally{
    occupied=false;
    const actual=realpathSync.native(temp);
    if(actual===temp&&dirname(actual)===realpathSync.native(pool))rmSync(actual,{recursive:true,force:true});
  }
}
