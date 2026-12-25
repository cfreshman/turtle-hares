/* Controller CLI. The MCP server never accepts a host path. Only the local manifest
   reader below can turn an explicit set of regular files into text snapshots. */
const {createRequire}=require('node:module');
const {join,resolve,relative,dirname,sep,isAbsolute}=require('node:path');
const {readFileSync,writeFileSync,lstatSync,realpathSync}=require('node:fs');
const {createHash}=require('node:crypto');
const use=require('./control/bridge-deps.cjs');
const {cliEnvironment}=require('./control/owner-cli.cjs');
const {Client}=use('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=use('@modelcontextprotocol/sdk/client/stdio.js');
const digest=s=>createHash('sha256').update(s).digest('hex');
const out=x=>process.stdout.write(JSON.stringify(x)+'\n');
const json=s=>JSON.parse(s.replace(/^\ufeff/,''));
const body=(arg)=>!arg?{}:arg==='-'?json(readFileSync(0,'utf8')):arg.startsWith('@')?json(readFileSync(arg.slice(1),'utf8')):json(arg);
const help=[
 'tools                                         list connected operations',
 'help NAME                                     exact input schema',
 'work_status                                   current tasks, checkpoints, holds and Git state',
 'NAME [JSON | - | @file.json]                 invoke an MCP tool',
 'owner NAME [JSON | - | @file.json]           explicit paired local owner context; same MCP tool names',
 'import @manifest.json                        explicit files only, no directory traversal',
 'delegate JSON | - | @file.json               scoped phone request, file snapshot, local worker and compact receipt',
 'wait TASK_ID [seconds]                       wait locally for a decision or result',
 'listen [seconds]                             return only when the shared queue needs attention',
 'photo MESSAGE_ID output.jpg [INDEX]          decrypt a photo (zero-based index) to a new file',
 'picture IMAGE_ID output.png                 verify and save a Mac render',
 'qr output.png                                one-use phone pairing QR, expires in ten minutes',
 'export TASK_ID [output.patch] [revision]      verified unified diff, refuses to overwrite'
];
async function withController(fn,{owner=false}={}){
  const c=new Client({name:'turtle-hares-controller',version:'2.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:[join(__dirname,'mcp.cjs')],env:cliEnvironment(process.env,owner)});
  await c.connect(transport);
  const call=async(name,args={})=>{
    const result=await c.callTool({name,arguments:args},undefined,{timeout:name==='voice_layer'?1800000:300000});
    if(name==='open_generated_image'&&!result.isError){
      const img=result.content.find(x=>x.type==='image'&&x.mimeType==='image/png');
      if(!img)throw Error('No original PNG returned.');
      return {png:Buffer.from(img.data,'base64'),...JSON.parse(result.content.find(x=>x.type==='text').text)};
    }
    if(name==='phone_pairing_qr'&&!result.isError){
      const img=result.content.find(x=>x.type==='image'&&x.mimeType==='image/png');
      if(!img)throw Error('QR unavailable.');
      return {png:Buffer.from(img.data,'base64'),...JSON.parse(result.content.find(x=>x.type==='text').text)};
    }
    if(name==='phone_dictation'&&!result.isError){
      const audio=result.content.find(x=>x.type==='audio'&&x.mimeType==='audio/wav')
      if(!audio)throw Error('No recording available.')
      return {bytes:Buffer.from(audio.data,'base64'),...JSON.parse(result.content.find(x=>x.type==='text').text)}
    }
    if(name==='phone_photo'&&!result.isError){
      const image=result.content.find(x=>x.type==='image');
      if(!image||image.mimeType!=='image/jpeg')throw Error('No JPEG returned.');
      return Buffer.from(image.data,'base64');
    }
    const data=result.content.find(x=>x.type==='text')?.text;
    if(result.isError)throw Error(data||'Controller request failed.');
    return JSON.parse(data);
  };
  try{return await fn(call,c)}finally{await c.close()}
}
async function importFiles(call,manifest,here){
  const {safePath,safeText,checkTree}=await import('./project-files.mjs');
  const {files,title,ref,origin,requestKey}=manifest;
  if(!Array.isArray(files)||!files.length||files.length>4000)throw Error('Provide a list of 1–4,000 named files.');
  if(!manifest.root||!title||!requestKey||!/^[A-Za-z0-9._:-]{8,96}$/.test(requestKey))throw Error('Provide root, title and a stable requestKey of 8–96 characters.');
  const root=resolve(here,manifest.root);
  const eq=(a,b)=>a.toLowerCase()===b.toLowerCase();
  if(!lstatSync(root).isDirectory()||!eq(root,realpathSync.native(root)))throw Error('Use an ordinary project directory.');
  const table=Object.create(null);
  for(const path of files){
    safePath(path);
    if(Object.hasOwn(table,path))throw Error('Duplicate path: '+path);
    table[path]='';
  }
  checkTree(table);
  const chunks=[];let group=[],total=0,groupSize=0;
  for(const path of Object.keys(table).sort()){
    const name=resolve(root,path);
    const rel=relative(root,name);
    if(isAbsolute(rel)||rel.startsWith('..'+sep))throw Error('Path outside project.');
    let p=root;
    for(const component of path.split('/')){
      p=join(p,component);
      if(lstatSync(p).isSymbolicLink())throw Error('Links are excluded.');
    }
    const stat=lstatSync(name);
    if(!stat.isFile()||stat.nlink!==1||!eq(realpathSync.native(name),name)||stat.size>1048576)throw Error('Expected a regular, unshared text file up to 1 MiB: '+path);
    const raw=readFileSync(name);
    total+=raw.length;if(total>33554432)throw Error('Select no more than 32 MiB.');
    const content=safeText(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw));
    const sha256=table[path]=digest(raw);
    const len=Buffer.byteLength(JSON.stringify(content));
    if(group.length&&(groupSize+len>4000000||group.length>=120)){chunks.push(group);group=[];groupSize=0}
    group.push({path,content,sha256});groupSize+=len;
  }
  if(group.length)chunks.push(group);
  const hash=digest(JSON.stringify(Object.fromEntries(Object.keys(table).sort().map(path=>[path,table[path]]))));
  let state=await call('project_create',{requestKey:requestKey+'.create',title,ref,origin});
  for(const [i,files] of chunks.entries())state=await call('project_add',{requestKey:requestKey+'.part.'+i,project:state.project,version:state.version,files});
  if(hash!==state.digest)throw Error('The file manifest changed. The draft was left unsealed.');
  return call('project_seal',{requestKey:requestKey+'.seal',project:state.project,version:state.version,count:files.length,digest:hash});
}
async function listen(call,seconds=3600){
  if(!Number.isFinite(seconds)||seconds<=0||seconds>86400)throw Error('Use 1–86400 seconds for a single local wait.');
  const until=Date.now()+seconds*1000;
  let inbox=await call('check_queue');
  while(!inbox.items.length&&Date.now()<until){
    const page=await call('wait_for_updates',{after:inbox.cursor,seconds:Math.max(1,Math.min(40,Math.ceil((until-Date.now())/1000)))});
    inbox=page.events.length?await call('check_queue'):{cursor:page.cursor,items:[]};
  }
  return inbox;
}
async function waitForTask(call,id,seconds=600){
  if(!Number.isFinite(seconds)||seconds<=0||seconds>86400)throw Error('Choose up to one day of local waiting.');
  const until=Date.now()+seconds*1000;
  let cursor=(await call('check_queue')).cursor;
  for(;;){
    const summary=await call('task_summary',{id});
    if(!['running','queued'].includes(summary.status))return summary;
    if(Date.now()>=until)return {...summary,timeout:true};
    const delta=await call('wait_for_updates',{after:cursor,seconds:Math.max(1,Math.min(40,Math.ceil((until-Date.now())/1000)))});
    cursor=delta.cursor;
  }
}
async function exportPatch(call,id,file,revision){
  let text='',offset=0,hash;
  do{
    const part=await call('candidate_diff',{id,revision,offset,chars:150000});
    revision=part.revision;hash=hash||part.sha256;
    if(hash!==part.sha256)throw Error('Patch changed during export.');
    text+=part.patch;offset=part.nextOffset;
  }while(offset!==null);
  if(digest(text)!==hash||!text.length)throw Error('No complete changes to export.');
  if(file&&file!=='-'){
    writeFileSync(file,text,{encoding:'utf8',flag:'wx'});
    return {file,revision,sha256:hash,bytes:Buffer.byteLength(text)};
  }
  process.stdout.write(text);
}
async function main(){
  const owner=process.argv[2]==='owner';
  const [op,arg,more,extra]=process.argv.slice(owner?3:2);
  if(!op||op==='help'&&!arg){console.log(help.join('\n'));return}
  if(op==='help'&&arg==='delegate')return out({
    description:'Run one scoped worker job from an active paired request. Only listed files enter the candidate. Use standard input, JSON or @file.json.',
    required:['sourceRequest','requestKey','root','title'],
    optional:['objective','contextMessages','read','edit','create','checks','seconds'],
    paths:'List each relative path once. Include at least one existing file and a readable or editable source. Checks are immutable .js, .cjs or .py files.',
    result:'Task ID, status, candidate revision, changed paths, local usage and checks. Read task_summary for the evidence. No automatic checkout writes.',
    guide:'docs/Local-work.md'
  })
  await withController(async(call,client)=>{
    if(op==='tools'||op==='help'){
      const {tools}=await client.listTools();
      if(op==='tools')out(tools.map(t=>t.name));
      else {const t=tools.find(t=>t.name===arg);if(!t)throw Error('Unknown tool.');out(t)}
      return;
    }
    if(op==='library-plan'){
      const {manage}=await import('./control/library-plan.mjs')
      return out(await manage(call,body(arg)))
    }
    if(op==='library-author'){
      const {localRevision}=await import('./control/library-author.mjs')
      return out(await localRevision(call,body(arg),{importFiles,waitForTask}))
    }
    if(op==='delegate'){
      const {delegate}=await import('./control/delegate.mjs')
      return out(await delegate(call,body(arg),arg?.startsWith('@')?dirname(resolve(arg.slice(1))):process.cwd(),{importFiles,waitForTask}))
    }
    if(op==='import')return out(await importFiles(call,body(arg),arg?.startsWith('@')?dirname(resolve(arg.slice(1))):process.cwd()));
    if(op==='wait')return out(await waitForTask(call,arg,more?Number(more):undefined));
    if(op==='listen')return out(await listen(call,arg?Number(arg):undefined));
    if(op==='phone_pairing_qr')throw Error('Use qr output.png to avoid sending the code to logs.');
    if(op==='qr'){
      if(!arg||!arg.toLowerCase().endsWith('.png'))throw Error('Choose a new .png file.');
      const {png,expires}=await call('phone_pairing_qr',{});
      writeFileSync(arg,png,{flag:'wx',mode:0o600});return out({file:arg,expires:new Date(expires).toISOString()});
    }
    if(op==='phone_photo')throw Error('Use photo MESSAGE_ID output.jpg so image bytes stay out of terminal logs.');
    if(op==='open_generated_image')throw Error('Use picture IMAGE_ID output.png to save the PNG.');
    if(op==='picture'){
      if(!more||!more.toLowerCase().endsWith('.png'))throw Error('Choose a new .png file.');
      const {png,...info}=await call('open_generated_image',{id:arg});
      if(digest(png)!==info.sha256)throw Error('Image transfer was incomplete.');
      writeFileSync(more,png,{flag:'wx',mode:0o600});return out({...info,file:more});
    }
    if(op==='phone_dictation')throw Error('Use dictation MESSAGE_ID output.wav [index].')
    if(op==='dictation'){
      if(!more||!/[.]wav$/i.test(more))throw Error('Choose a new .wav file.')
      const {bytes,...meta}=await call('phone_dictation',{message:arg,index:extra===undefined?0:Number(extra)})
      writeFileSync(more,bytes,{flag:'wx',mode:0o600})
      return out({...meta,bytes:bytes.length,file:more})
    }
    if(op==='photo'){
      if(!more||!/\.jpe?g$/i.test(more))throw Error('Choose a new .jpg file.');
      const content=await call('phone_photo',{message:arg,index:extra===undefined?0:Number(extra)});
      writeFileSync(more,content,{flag:'wx',mode:0o600});return out({bytes:content.length,file:more});
    }
    if(op==='export'){
      const result=await exportPatch(call,arg,more,extra!==undefined?Number(extra):undefined);
      if(result)out(result);
      return;
    }
    out(await call(op,body(arg)));
  },{owner});
}
module.exports={withController,importFiles,waitForTask,listen,exportPatch};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({error:e.message.slice(0,1200)}));process.exitCode=1});
