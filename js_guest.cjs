// Only the isolated QuickJS/Wasm environment evaluates project code.
// No Node bindings, network, host require, host file system or process environment are exposed.
const {join}=require('node:path');
const use=require('node:module').createRequire(join(process.env.LOCALAPPDATA,'OrbitLocal','bridge','package.json'));
const {getQuickJS}=use('quickjs-emscripten');
const {readFileSync}=require('node:fs');
const {files,entry}=JSON.parse(readFileSync(0,'utf8'));
async function run(){
  const mod=await getQuickJS();
  const rt=mod.newRuntime();
  rt.setMemoryLimit(96*1024*1024);
  rt.setMaxStackSize(512*1024);
  const until=Date.now()+4500;
  rt.setInterruptHandler(()=>Date.now()>until);
  const vm=rt.newContext();
  const log=vm.newFunction('log',handle=>{process.stdout.write(vm.getString(handle).slice(0,6000)+'\n')});
  vm.setProp(vm.global,'__out',log);log.dispose();
  // Each require resolves relative to the caller in this in-memory module table.
  const loader=function(sources,entry){
    const print=(...args)=>__out(args.map(v=>typeof v==='string'?v:JSON.stringify(v)).join(' '));
    globalThis.console={log:print,error:print,info:print,warn:print,debug:print};
    const cache=Object.create(null);
    function load(path){
      if(cache[path])return cache[path].exports;
      if(!Object.hasOwn(sources,path))throw Error('Module unavailable in the project snapshot: '+path);
      if(path.endsWith('.json'))return JSON.parse(sources[path]);
      const module=cache[path]={exports:{}};
      function relative(name){
        if(typeof name!=='string')throw Error('Pass a relative file name.');
        if(!name.startsWith('./')&&!name.startsWith('../'))throw Error('Host modules are unavailable: '+name);
        const parts=path.split('/');parts.pop();
        for(const piece of name.split('/')){
          if(piece==='..'){if(!parts.length)throw Error('Outside project');parts.pop()}
          else if(piece!=='.')parts.push(piece);
        }
        return parts.join('/');
      }
      function local(name){
        const file=relative(name);
        return load(Object.hasOwn(sources,file)?file:file+'.js');
      }
      function readProjectFile(name){
        const file=relative(name);
        if(!Object.hasOwn(sources,file))throw Error('Missing test input: '+name);
        return sources[file];
      }
      const exec=new Function('module','exports','require','__filename','__dirname','readProjectFile',sources[path]);
      exec(module,module.exports,local,path,path.split('/').slice(0,-1).join('/'),readProjectFile);
      return module.exports;
    }
    const result=load(entry);
    if(result&&typeof result.then==='function'){
      globalThis.__settledCheck='The exported promise did not settle.';
      Promise.resolve(result).then(()=>{globalThis.__settledCheck=''},e=>{
        globalThis.__settledCheck=String(e&&e.message||e||'Async test rejected').slice(0,2000)||'Async test rejected';
      });
    }
  };
  const handle=vm.evalCode('('+loader.toString()+')('+JSON.stringify(files)+','+JSON.stringify(entry)+')','project.js');
  try{
    if(handle.error){
      const e=vm.dump(handle.error);
      console.error(String(e?.message||e).slice(0,2000),String(e?.stack||'').slice(0,2000));
      handle.error.dispose();process.exitCode=1;
    }else handle.value.dispose();
    const jobs=rt.executePendingJobs();
    if(jobs.error){console.error('JavaScript job failed');jobs.error.dispose();process.exitCode=1}
    const status=vm.getProp(vm.global,'__settledCheck');
    const reason=vm.dump(status);status.dispose();
    if(reason){console.error(String(reason).slice(0,2000));process.exitCode=1}
  }finally{vm.dispose();rt.dispose()}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
